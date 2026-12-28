import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Suspense } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("@stellar/freighter-api", () => ({
  default: {
    isConnected: vi.fn().mockResolvedValue({ isConnected: false }),
    requestAccess: vi.fn(),
    signTransaction: vi.fn(),
  },
}));

import freighterApi from "@stellar/freighter-api";
import CheckoutClient from "./checkout-client";

const LINK_ID = "11111111-1111-4111-8111-111111111111";
const DEST = "G" + "A".repeat(55);
const ISSUER = "G" + "B".repeat(55);
const LINK = {
  merchant_name: "Ada's Bakery",
  description: "Cake",
  amount_usdc: "12.5000000",
  fee_usdc: "0",
  currency: "USDC",
  stellar_base_address: DEST,
  active: true,
  expires_at: null as string | null,
};
const PAY_URI = `web+stellar:pay?destination=${DEST}&amount=12.5&asset_code=USDC&asset_issuer=${ISSUER}&memo=42&memo_type=MEMO_ID`;
const FEE_REFUSAL =
  "this link carries a platform fee and cannot be paid via a SEP-7 QR code; use the prepared-transaction checkout instead";

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

function setPointer(coarse: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockImplementation((q: string) => ({
      matches: coarse && q.includes("coarse"),
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

interface Opts {
  link?: Partial<typeof LINK>;
  payUri?: () => Promise<Response>;
  session?: () => Promise<Response>;
}

function mockBackend({ link = {}, payUri, session }: Opts = {}) {
  const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
    if (url.endsWith(`/links/${LINK_ID}/public`)) return json({ ...LINK, ...link });
    if (url.endsWith(`/links/${LINK_ID}/sessions`) && init?.method === "POST") return json({}, 201);
    if (url.includes("/payments/pay-uri")) return payUri ? payUri() : json({ uri: PAY_URI });
    if (url.includes(`/links/${LINK_ID}/sessions/`)) return session ? session() : json({ confirmed: false, payment: null });
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function renderCheckout() {
  const params = Promise.resolve({ linkId: LINK_ID });
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <CheckoutClient params={params} />
      </Suspense>,
    );
  });
}

describe("CheckoutClient (phone-first)", () => {
  beforeEach(() => {
    sessionStorage.clear();
    setPointer(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(freighterApi.isConnected).mockResolvedValue({ isConnected: false } as never);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("offers a primary 'Pay with wallet' SEP-7 link on a phone, QR behind a toggle", async () => {
    mockBackend();
    await renderCheckout();
    const button = await screen.findByRole("link", { name: "Pay with wallet" });
    expect(button.getAttribute("href")).toMatch(/^web\+stellar:pay\?/);
    expect(button).toHaveClass("primary");
    expect(screen.queryByText("Scan with your Stellar wallet")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show QR code" }));
    expect(screen.getByText("Scan with your Stellar wallet")).toBeInTheDocument();
  });

  it("shows the QR first on desktop with the wallet link as secondary", async () => {
    setPointer(false);
    mockBackend();
    await renderCheckout();
    expect(await screen.findByText("Scan with your Stellar wallet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pay with wallet" })).toHaveClass("secondary");
  });

  it("hides the wallet link and QR when the backend refuses a fee-carrying link, with desktop instructions", async () => {
    mockBackend({ link: { fee_usdc: "0.1250000" }, payUri: () => json({ statusCode: 400, message: FEE_REFUSAL }, 400) });
    await renderCheckout();
    expect(await screen.findByText(/can't be paid from a phone wallet link or QR code/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pay with wallet" })).toBeNull();
    expect(screen.queryByText("Scan with your Stellar wallet")).toBeNull();
    expect(screen.getByRole("button", { name: "Copy page link" })).toBeInTheDocument();
    // Total = amount + fee, summed exactly then shown at USDC display precision.
    expect(screen.getByText("12.63 USDC")).toBeInTheDocument();
  });

  it("never renders a backend URI that isn't a SEP-7 pay request for this link", async () => {
    mockBackend({ payUri: () => json({ uri: PAY_URI.replace(DEST, ISSUER) }) });
    await renderCheckout();
    expect(await screen.findByText(/couldn't prepare the wallet payment/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pay with wallet" })).toBeNull();
  });

  it("shows the closed state for an expired link without reserving a session", async () => {
    const fetchMock = mockBackend({ link: { expires_at: "2000-01-01T00:00:00Z" } });
    await renderCheckout();
    expect(await screen.findByText(/no longer accepting payments/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/sessions"))).toBe(false);
  });

  it("shows not-found for an unknown link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => json({ message: "link not found" }, 404)));
    await renderCheckout();
    expect(await screen.findByText("This payment link could not be found.")).toBeInTheDocument();
  });

  it("flips to Konfirmed only when the backend session reports the payment", async () => {
    let confirmed = false;
    mockBackend({
      session: () =>
        json(confirmed ? { confirmed: true, payment: { tx_hash: "abc123" } } : { confirmed: false, payment: null }),
    });
    await renderCheckout();
    await screen.findByRole("link", { name: "Pay with wallet" });
    confirmed = true;
    expect(await screen.findByText("Konfirmed", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /stellar\.expert/ })).toHaveAttribute(
      "href",
      "https://stellar.expert/explorer/testnet/tx/abc123",
    );
  });

  it("after tapping, shows waiting, and falls back to manual details when no wallet app opened", async () => {
    mockBackend();
    await renderCheckout();
    const button = await screen.findByRole("link", { name: "Pay with wallet" });
    // jsdom can't navigate to a custom scheme; stop the default and keep the page visible.
    button.addEventListener("click", (e) => e.preventDefault());
    await act(async () => {
      button.click();
    });
    expect(screen.getByText(/Waiting for your payment to land/)).toBeInTheDocument();
    expect(await screen.findByText(/Nothing opened\?/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText(DEST)).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("Scan with your Stellar wallet")).toBeInTheDocument();
  });

  it("does not show the fallback when the wallet app took over (page hidden)", async () => {
    mockBackend();
    await renderCheckout();
    const button = await screen.findByRole("link", { name: "Pay with wallet" });
    button.addEventListener("click", (e) => e.preventDefault());
    await act(async () => {
      button.click();
      window.dispatchEvent(new Event("blur"));
    });
    await new Promise((r) => setTimeout(r, 2700));
    expect(screen.queryByText(/Nothing opened\?/)).toBeNull();
  });
});
