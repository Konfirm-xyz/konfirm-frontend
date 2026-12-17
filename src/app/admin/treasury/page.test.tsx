import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminTreasuryPage from "./page";

vi.mock("@stellar/freighter-api", () => ({
  default: {
    signTransaction: vi.fn().mockResolvedValue({ signedTxXdr: "signed-xdr" }),
  },
}));

const STATUS = {
  contract_id: "CTREASURY",
  signers: ["GSIGNER1", "GSIGNER2", "GSIGNER3"],
  threshold: "2-of-3",
  usdc_balance: "100.0000000",
  reachable: true,
  wired_into_checkout: true,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("AdminTreasuryPage propose flow", () => {
  const originalFetch = globalThis.fetch;
  const originalConfirm = window.confirm;

  beforeEach(() => {
    // Not vi.restoreAllMocks() here: it would also reset the module-level
    // freighterApi.signTransaction mock's resolved value back to a no-op.
    window.confirm = vi.fn().mockReturnValue(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.confirm = originalConfirm;
  });

  it("confirms, signs, and submits a settlement proposal end to end", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/admin/treasury/status")) return Promise.resolve(jsonResponse(STATUS));
      if (url.endsWith("/admin/treasury/settlements")) return Promise.resolve(jsonResponse([]));
      if (url.endsWith("/admin/treasury/settlements/propose")) {
        return Promise.resolve(
          jsonResponse({ build_token: "tok", unsigned_xdr: "unsigned", network_passphrase: "Test SDF Network" }),
        );
      }
      if (url.endsWith("/admin/treasury/settlements/submit")) {
        return Promise.resolve(jsonResponse({ onchain_settlement_id: "7", tx_hash: "abc" }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AdminTreasuryPage />);

    await waitFor(() => expect(screen.getByText(/Propose settlement/i)).toBeInTheDocument());

    await user.type(screen.getByLabelText(/Acting as/i), "GSIGNER1");
    await user.type(screen.getByLabelText(/Merchant address/i), "GMERCHANT");
    await user.type(screen.getByLabelText(/Amount \(USDC\)/i), "10");
    await user.click(screen.getByRole("button", { name: /^Propose$/i }));

    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Settlement #7 proposed/i)).toBeInTheDocument());

    const calledUrls = fetchMock.mock.calls.map((call) => call[0]);
    expect(calledUrls).toContain("/api/backend/admin/treasury/settlements/propose");
    expect(calledUrls).toContain("/api/backend/admin/treasury/settlements/submit");
  });
});
