import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Keypair } from "@stellar/stellar-sdk";
import freighterApi from "@stellar/freighter-api";
import AddressVerification from "./address-verification";

vi.mock("@stellar/freighter-api", () => ({
  default: {
    isConnected: vi.fn(),
    signMessage: vi.fn(),
  },
}));

const ADDRESS = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const OTHER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const MESSAGE = `Konfirm address verification\nmerchant: m\naddress: ${ADDRESS}\nexpires: x\nnonce: n`;
const SIGNATURE = Buffer.alloc(64, 5).toString("base64");

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const wallet = vi.mocked(freighterApi);

describe("AddressVerification", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    wallet.isConnected.mockResolvedValue({ isConnected: true });
    fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith("/merchants/me/address-challenge")) return Promise.resolve(jsonResponse({ message: MESSAGE, address: ADDRESS }, 201));
      if (url.endsWith("/merchants/me/address-verify")) {
        const body = JSON.parse(String(init?.body));
        expect(body).toEqual({ message: MESSAGE, signature: SIGNATURE });
        return Promise.resolve(jsonResponse({ address: ADDRESS, address_verified: true, address_verified_at: "2027-01-01T00:00:00.000Z" }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.mocked(console.error).mockRestore();
    vi.clearAllMocks();
  });

  it("shows the verified state without a button", () => {
    render(<AddressVerification address={ADDRESS} verified />);
    expect(screen.getByText(/payout address verified/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("verifies with the wallet and shows Verified", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: SIGNATURE, signerAddress: ADDRESS });
    const onVerified = vi.fn();
    render(<AddressVerification address={ADDRESS} verified={false} onVerified={onVerified} />);
    expect(screen.getByText(/needs a desktop browser wallet/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    await waitFor(() => expect(screen.getByText(/payout address verified/i)).toBeInTheDocument());
    expect(wallet.signMessage).toHaveBeenCalledWith(MESSAGE, expect.objectContaining({ address: ADDRESS }));
    expect(onVerified).toHaveBeenCalled();
  });

  it("accepts a Buffer-shaped signature from an older wallet", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: Buffer.alloc(64, 5), signerAddress: ADDRESS });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    await waitFor(() => expect(screen.getByText(/payout address verified/i)).toBeInTheDocument());
  });

  it("explains a declined request", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: null, signerAddress: "", error: { code: -4, message: "The user rejected this request." } });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/declined/i);
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("address-verify"), expect.anything());
  });

  it("explains a missing wallet without calling the backend", async () => {
    wallet.isConnected.mockResolvedValue({ isConnected: false });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/no wallet found/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(wallet.signMessage).not.toHaveBeenCalled();
  });

  it("explains the wrong account being selected", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: SIGNATURE, signerAddress: OTHER });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/isn't your payout address/i);
    expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining("address-verify"), expect.anything());
  });

  it("suggests a wallet update when the right account's signature is refused", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: SIGNATURE, signerAddress: ADDRESS });
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/merchants/me/address-challenge")) return Promise.resolve(jsonResponse({ message: MESSAGE, address: ADDRESS }, 201));
      return Promise.resolve(jsonResponse({ message: "the signature does not match this payout address — sign with the payout account" }, 400));
    });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/update freighter \(varial\)/i);
  });

  it("shows the backend's reason when verification is refused", async () => {
    wallet.signMessage.mockResolvedValue({ signedMessage: SIGNATURE, signerAddress: ADDRESS });
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/merchants/me/address-challenge")) return Promise.resolve(jsonResponse({ message: MESSAGE, address: ADDRESS }, 201));
      return Promise.resolve(jsonResponse({ message: "this payout address is already verified by another account" }, 409));
    });
    render(<AddressVerification address={ADDRESS} verified={false} />);
    await userEvent.click(screen.getByRole("button", { name: /verify with wallet/i }));
    expect(await screen.findByRole("status")).toHaveTextContent("this payout address is already verified by another account");
  });
});
