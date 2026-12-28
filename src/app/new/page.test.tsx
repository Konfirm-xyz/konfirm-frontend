import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const m = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  apiPost: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => m.router, usePathname: () => "/new" }));
vi.mock("@/lib/api", () => ({ apiPost: (...a: unknown[]) => m.apiPost(...a) }));
vi.mock("@/lib/useAuth", () => ({
  useRequireAuth: () => ({ resolved: true, data: { name: "Ada" }, error: null, retry: vi.fn() }),
}));

import NewPaymentPage from "./page";

const LINK_ID = "11111111-1111-4111-8111-111111111111";

async function createLink(amount = "12.5") {
  const user = userEvent.setup();
  render(<NewPaymentPage />);
  await user.click(screen.getByRole("button", { name: "USDC" }));
  await user.type(screen.getByLabelText("Payment amount"), amount);
  await user.type(screen.getByLabelText("What's it for?"), "Cake");
  await user.click(screen.getByRole("button", { name: "Create payment link" }));
  return user;
}

describe("/new create + share", () => {
  beforeEach(() => {
    sessionStorage.clear();
    m.apiPost.mockReset().mockResolvedValue({ ok: true, status: 201, data: { id: LINK_ID } });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    // navigator.share is defined per test via defineProperty
    delete (navigator as { share?: unknown }).share;
  });

  it("creates the link with an exact 2dp USDC amount and opens the native share sheet", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const user = await createLink();
    expect(m.apiPost).toHaveBeenCalledWith("/links", { amount_usdc: "12.50", currency: "USDC", description: "Cake" });
    await user.click(await screen.findByRole("button", { name: "Share link" }));
    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: `${window.location.origin}/pay/${LINK_ID}`, title: "Pay Ada" }),
    );
  });

  it("falls back to copying the link when Web Share is unavailable", async () => {
    const user = await createLink();
    // After userEvent.setup(), which installs its own clipboard stub.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(await screen.findByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/pay/${LINK_ID}`);
    expect(await screen.findByRole("button", { name: "Link copied" })).toBeInTheDocument();
  });

  it("does not copy when the user dismisses the share sheet", async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("cancel"), { name: "AbortError" }));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    const user = await createLink();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await user.click(await screen.findByRole("button", { name: "Share link" }));
    expect(writeText).not.toHaveBeenCalled();
  });

  it("asks for confirmation before creating a large link, and creates only once", async () => {
    const user = await createLink("25000");
    expect(m.apiPost).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(/large amount/);
    await user.click(screen.getByRole("button", { name: "Yes, create it" }));
    expect(await screen.findByText("Link ready")).toBeInTheDocument();
    expect(m.apiPost).toHaveBeenCalledTimes(1);
  });

  it("rejects bad input without calling the backend", async () => {
    await createLink("abc");
    expect(screen.getByRole("alert")).toHaveTextContent(/valid amount/);
    expect(m.apiPost).not.toHaveBeenCalled();
  });
});
