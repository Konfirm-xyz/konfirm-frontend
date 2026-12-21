import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { apiFetch, apiPatch } from "@/lib/api";
import AdminBazaarPage from "./page";

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
  apiPatch: vi.fn(),
}));

const LISTING = {
  id: "listing-1",
  kind: "resource" as const,
  name: "Example Resource",
  url: "https://example.com",
  description: "An example listing",
  network: "stellar",
  scheme: "exact",
  contact_email: null,
  status: "pending" as const,
  created_at: "2026-01-01T00:00:00.000Z",
  reviewed_at: null,
};

describe("AdminBazaarPage review flow", () => {
  const originalConfirm = window.confirm;

  beforeEach(() => {
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, status: 200, data: [LISTING] });
    vi.mocked(apiPatch).mockResolvedValue({ ok: true, status: 200, data: null });
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.confirm = originalConfirm;
  });

  it("does not reject a listing when the rejection confirmation is cancelled", async () => {
    const user = userEvent.setup();
    window.confirm = vi.fn().mockReturnValue(false);

    render(<AdminBazaarPage />);
    await user.click(await screen.findByRole("button", { name: "Reject" }));

    expect(window.confirm).toHaveBeenCalledWith(
      'Reject "Example Resource"? This keeps the listing out of the public discovery manifest (/.well-known/x402-bazaar.json).',
    );
    expect(apiPatch).not.toHaveBeenCalled();
  });

  it("submits a rejection only after it is confirmed", async () => {
    const user = userEvent.setup();
    window.confirm = vi.fn().mockReturnValue(true);

    render(<AdminBazaarPage />);
    await user.click(await screen.findByRole("button", { name: "Reject" }));

    await waitFor(() => {
      expect(apiPatch).toHaveBeenCalledWith("/admin/bazaar-listings/listing-1/status", { status: "rejected" });
    });
  });
});
