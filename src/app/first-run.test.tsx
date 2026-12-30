import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// First run: signup lands on the create-link page, and /activity has a real
// empty state with one primary "Create a payment link" action.

const m = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  search: new URLSearchParams(),
  auth: { resolved: true, data: { name: "Ada", stellar_base_address: "G" + "A".repeat(55) } as unknown },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => m.router,
  useSearchParams: () => m.search,
  usePathname: () => "/",
}));
vi.mock("@/lib/api", () => ({ API_BASE: "/api/backend", apiFetch: vi.fn(), apiPost: vi.fn() }));
vi.mock("@/lib/useAuth", () => ({
  useRequireAuth: () => ({ ...m.auth, error: null, retry: vi.fn() }),
  broadcastLogout: vi.fn(),
}));
vi.mock("@/components/fee-settlement", () => ({ default: () => null }));

import { apiFetch, apiPost } from "@/lib/api";
import SignupPage from "./signup/page";
import ActivityPage from "./activity/page";
import NewPaymentPage from "./new/page";

const ADDRESS = "G" + "A".repeat(55);

function jsonRes(body: unknown, status = 200) {
  return Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as Response);
}

function stubPayments(payments: unknown[] | "fail" | "hang") {
  const fetchMock = vi.fn((url: string) => {
    if (payments === "hang") return new Promise(() => {});
    if (payments === "fail") return jsonRes({ message: "boom" }, 503);
    if (url.endsWith("/payments/mine/pending")) return jsonRes({ pending: false });
    return jsonRes(payments);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const PAYMENT = {
  id: "p1",
  net_usdc: "12.50",
  net_amount: "12.5000000",
  fx_rate_to_usd: null,
  asset_code: "USDC",
  payer_address: ADDRESS,
  link_description: "Cake",
  status: "paid",
  flag_reason: null,
  fee_status: "none",
  fee_owed_raw: null,
  fee_asset_code: null,
  created_at: new Date().toISOString(),
};

beforeEach(() => {
  vi.clearAllMocks();
  m.search = new URLSearchParams();
  m.auth = { resolved: true, data: { name: "Ada", stellar_base_address: ADDRESS } };
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function fillSignup() {
  vi.mocked(apiFetch).mockResolvedValue({ ok: false, status: 401, message: "Unauthorized", body: null });
  const user = userEvent.setup();
  render(<SignupPage />);
  await user.type(await screen.findByLabelText("Business name"), "Ada's Bakery");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), "correct horse battery");
  await user.type(screen.getByLabelText("Your Stellar payout address"), ADDRESS);
  return { user, submit: screen.getByRole("button", { name: "Create account" }) };
}

describe("signup → first link", () => {
  it("sends a new merchant to the create-link page, not /activity", async () => {
    vi.mocked(apiPost).mockResolvedValue({ ok: true, status: 201, data: null });
    const { user, submit } = await fillSignup();
    await user.click(submit);
    await waitFor(() => expect(m.router.push).toHaveBeenCalledWith("/new?welcome=verify-email"));
    expect(m.router.push).not.toHaveBeenCalledWith(expect.stringMatching(/^\/activity/));
  });

  it("stays on signup and redirects nowhere when the backend rejects the signup", async () => {
    vi.mocked(apiPost).mockResolvedValue({ ok: false, status: 409, message: "Email already registered", body: null });
    const { user, submit } = await fillSignup();
    await user.click(submit);
    expect(await screen.findByText("Email already registered")).toBeInTheDocument();
    expect(m.router.push).not.toHaveBeenCalled();
  });

  it("double-submitting signup posts once and redirects once", async () => {
    type Result = Awaited<ReturnType<typeof apiPost>>;
    let resolve!: (v: Result) => void;
    vi.mocked(apiPost).mockReturnValue(new Promise<Result>((r) => (resolve = r)));
    const { user, submit } = await fillSignup();
    await user.click(submit);
    await user.click(submit);
    resolve({ ok: true, status: 201, data: null });
    await waitFor(() => expect(m.router.push).toHaveBeenCalledTimes(1));
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it("/new shows the verify-email reminder only after signup", async () => {
    window.history.replaceState(null, "", "/new?welcome=verify-email");
    render(<NewPaymentPage />);
    expect(await screen.findByText(/open the link in it to verify/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Request a payment" })).toBeInTheDocument();
    cleanup();
    window.history.replaceState(null, "", "/new");
    render(<NewPaymentPage />);
    expect(screen.queryByText(/open the link in it to verify/i)).not.toBeInTheDocument();
  });
});

describe("/activity empty state", () => {
  it("has an h1 and, with no payments, one primary Create a payment link action and no filters", async () => {
    stubPayments([]);
    render(<ActivityPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Activity" })).toBeInTheDocument();
    const cta = await screen.findByRole("link", { name: "Create a payment link" });
    expect(cta).toHaveAttribute("href", "/new");
    expect(cta).toHaveClass("primary");
    expect(screen.queryByRole("group", { name: "Filter by status" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Date range")).not.toBeInTheDocument();
  });

  it("does not flash the empty state before the first fetch answers", async () => {
    stubPayments("hang");
    render(<ActivityPage />);
    expect(await screen.findByText("Loading payments…")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create a payment link" })).not.toBeInTheDocument();
  });

  it("does not claim 'no payments' when the backend is failing", async () => {
    stubPayments("fail");
    render(<ActivityPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByText("Loading payments…")).toBeInTheDocument();
    expect(screen.queryByText(/No payments yet/)).not.toBeInTheDocument();
  });

  it("with payments, shows filters and says so when filters hide everything", async () => {
    stubPayments([PAYMENT]);
    const user = userEvent.setup();
    render(<ActivityPage />);
    expect(await screen.findByRole("group", { name: "Filter by status" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create a payment link" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Held" }));
    expect(screen.getByText("No payments match these filters.")).toBeInTheDocument();
  });

  it("admin preview gets the empty state without the create action", async () => {
    m.search = new URLSearchParams("admin_preview=1");
    stubPayments([]);
    render(<ActivityPage />);
    expect(await screen.findByText(/No payments yet/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create a payment link" })).not.toBeInTheDocument();
  });
});
