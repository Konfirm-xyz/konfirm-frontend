import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import FeeSettlement from "./fee-settlement";

vi.mock("@stellar/freighter-api", () => ({
  default: {
    isConnected: vi.fn().mockResolvedValue({ isConnected: true }),
    signTransaction: vi.fn().mockResolvedValue({ signedTxXdr: "signed-xdr" }),
  },
}));

const MERCHANT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const FEE_ACCOUNT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const USDC_ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();

const OWED = [{ asset_code: "USDC", asset_issuer: USDC_ISSUER, amount: "2.5000000", payments: 2 }];

// A real unsigned settlement matching OWED, so the component's XDR guard
// passes on its own merits rather than being stubbed out.
function settlementXdr(): string {
  return new TransactionBuilder(new Account(MERCHANT, "100"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: FEE_ACCOUNT, asset: new Asset("USDC", USDC_ISSUER), amount: "2.5" }))
    .setTimeout(300)
    .build()
    .toXDR();
}

function attackerXdr(): string {
  const attacker = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
  return new TransactionBuilder(new Account(MERCHANT, "100"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: attacker, asset: new Asset("USDC", USDC_ISSUER), amount: "2.5" }))
    .setTimeout(300)
    .build()
    .toXDR();
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("FeeSettlement", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("NEXT_PUBLIC_FEE_ACCOUNT", FEE_ACCOUNT);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = originalFetch;
    vi.mocked(console.error).mockRestore();
  });

  it("stays hidden when nothing is owed and nothing was settled this session", async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) return Promise.resolve(jsonResponse({ totals: [] }));
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<FeeSettlement address={MERCHANT} />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/backend/fees/owed", { cache: "no-store" }));
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/Platform fees owed/i)).not.toBeInTheDocument();
  });

  it("shows the install-Freighter prompt when clicked before the availability check resolves", async () => {
    const user = userEvent.setup();
    const { default: freighterApi } = await import("@stellar/freighter-api");
    // Availability check never resolves during this test.
    vi.mocked(freighterApi.isConnected).mockImplementationOnce(() => new Promise(() => {}));

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) return Promise.resolve(jsonResponse({ totals: OWED }));
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<FeeSettlement address={MERCHANT} />);

    const button = await screen.findByRole("button", { name: /Settle fees/i });
    if (!(button as HTMLButtonElement).disabled) {
      await user.click(button);
    }

    expect(await screen.findByText(/Freighter browser extension required/i)).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong settling fees/i)).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/backend/fees/settlements", expect.anything());
  });

  it("shows the install-Freighter prompt when Freighter is not installed", async () => {
    const { default: freighterApi } = await import("@stellar/freighter-api");
    vi.mocked(freighterApi.isConnected).mockResolvedValueOnce({ isConnected: false } as never);

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) return Promise.resolve(jsonResponse({ totals: OWED }));
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<FeeSettlement address={MERCHANT} />);

    expect(await screen.findByText(/Freighter browser extension required/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Settle fees/i })).not.toBeInTheDocument();
  });

  it("keeps the success message and timestamp visible after a full settlement empties the totals", async () => {
    const user = userEvent.setup();
    let owedCalls = 0;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) {
        owedCalls += 1;
        return Promise.resolve(jsonResponse({ totals: owedCalls === 1 ? OWED : [] }));
      }
      if (url.endsWith("/fees/settlements")) {
        return Promise.resolve(
          jsonResponse({ settlement_id: "s1", unsigned_xdr: settlementXdr(), network_passphrase: Networks.TESTNET }),
        );
      }
      if (url.endsWith("/fees/settlements/s1/submit")) return Promise.resolve(jsonResponse({ tx_hash: "abc" }));
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<FeeSettlement address={MERCHANT} />);

    const button = await screen.findByRole("button", { name: /Settle fees/i });
    await user.click(button);

    // The refresh after settlement returns no totals; the card must survive it.
    await waitFor(() => expect(owedCalls).toBe(2));
    expect(await screen.findByRole("status")).toHaveTextContent("Fees settled. Thank you.");
    expect(screen.getByText(/^Settled at .+ UTC$/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Settle fees/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/across 2 payments/)).not.toBeInTheDocument();

    const { default: freighterApi } = await import("@stellar/freighter-api");
    expect(freighterApi.signTransaction).toHaveBeenCalledWith(expect.any(String), {
      networkPassphrase: Networks.TESTNET,
      address: MERCHANT,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/backend/fees/settlements/s1/submit",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ signed_xdr: "signed-xdr" }) }),
    );
  });

  it("refuses to open the wallet when the settlement pays anyone but the fee account", async () => {
    const user = userEvent.setup();
    const { default: freighterApi } = await import("@stellar/freighter-api");
    vi.mocked(freighterApi.signTransaction).mockClear();
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) return Promise.resolve(jsonResponse({ totals: OWED }));
      if (url.endsWith("/fees/settlements")) {
        return Promise.resolve(
          jsonResponse({ settlement_id: "s2", unsigned_xdr: attackerXdr(), network_passphrase: Networks.TESTNET }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as unknown as typeof fetch;

    render(<FeeSettlement address={MERCHANT} />);
    await user.click(await screen.findByRole("button", { name: /Settle fees/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(/destination isn't the Konfirm fee account/);
    expect(freighterApi.signTransaction).not.toHaveBeenCalled();
  });

  it("refuses to sign when no fee account is configured in this build", async () => {
    vi.stubEnv("NEXT_PUBLIC_FEE_ACCOUNT", "");
    const user = userEvent.setup();
    const { default: freighterApi } = await import("@stellar/freighter-api");
    vi.mocked(freighterApi.signTransaction).mockClear();
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/fees/owed")) return Promise.resolve(jsonResponse({ totals: OWED }));
      if (url.endsWith("/fees/settlements")) {
        return Promise.resolve(
          jsonResponse({ settlement_id: "s3", unsigned_xdr: settlementXdr(), network_passphrase: Networks.TESTNET }),
        );
      }
      throw new Error(`unexpected fetch: ${url}`);
    }) as unknown as typeof fetch;

    render(<FeeSettlement address={MERCHANT} />);
    await user.click(await screen.findByRole("button", { name: /Settle fees/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(/isn't configured/);
    expect(freighterApi.signTransaction).not.toHaveBeenCalled();
  });
});
