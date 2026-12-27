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
          jsonResponse({ build_token: "tok", unsigned_xdr: "unsigned", network_passphrase: "Test SDF Network ; September 2015" }),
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

  it.each([
    ["a different network", { network_passphrase: "Public Global Stellar Network ; September 2015" }, null, /different Stellar network/],
    ["a wallet error", {}, { error: "User declined" }, /didn't sign/],
  ])("does not submit when the proposal has %s", async (_label, overrides, walletResult, message) => {
    const user = userEvent.setup();
    const { default: freighterApi } = await import("@stellar/freighter-api");
    if (walletResult) vi.mocked(freighterApi.signTransaction).mockResolvedValueOnce(walletResult as never);
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/admin/treasury/status")) return Promise.resolve(jsonResponse(STATUS));
      if (url.endsWith("/admin/treasury/settlements")) return Promise.resolve(jsonResponse([]));
      if (url.endsWith("/admin/treasury/settlements/propose")) {
        return Promise.resolve(
          jsonResponse({
            build_token: "tok",
            unsigned_xdr: "unsigned",
            network_passphrase: "Test SDF Network ; September 2015",
            ...overrides,
          }),
        );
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

    await waitFor(() => expect(screen.getByText(message)).toBeInTheDocument());
    const calledUrls = fetchMock.mock.calls.map((call) => call[0]);
    expect(calledUrls).not.toContain("/api/backend/admin/treasury/settlements/submit");
  });

  it("gates Approve and Execute buttons based on settlement status and approvals", async () => {
    const settlements = [
      { id: "1", merchant_address: "GM1", amount_usdc: "10", status: "pending", approvals_count: 1 },
      { id: "2", merchant_address: "GM2", amount_usdc: "20", status: "pending", approvals_count: 2 },
      { id: "3", merchant_address: "GM3", amount_usdc: "30", status: "executed", approvals_count: 2 },
    ];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith("/admin/treasury/status")) return Promise.resolve(jsonResponse(STATUS));
      if (url.endsWith("/admin/treasury/settlements")) return Promise.resolve(jsonResponse(settlements));
      throw new Error(`unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AdminTreasuryPage />);

    await waitFor(() => expect(screen.getByText("GM1")).toBeInTheDocument());

    const rows = screen.getAllByRole("row");
    // rows[0] is the header row; data rows follow.
    const pendingUnder = rows[1];
    const pendingAt = rows[2];
    const executed = rows[3];

    expect(pendingUnder.querySelectorAll("button")).toHaveLength(1);
    expect(pendingUnder.textContent).toContain("Approve");
    expect(pendingUnder.textContent).not.toContain("Execute");

    expect(pendingAt.querySelectorAll("button")).toHaveLength(2);
    expect(pendingAt.textContent).toContain("Approve");
    expect(pendingAt.textContent).toContain("Execute");

    expect(executed.querySelectorAll("button")).toHaveLength(0);
    expect(executed.textContent).toContain("—");
  });
});
