import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { apiPost } from "@/lib/api";

const m = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
  params: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => m.router,
  useSearchParams: () => m.params,
}));
vi.mock("@/lib/api", () => ({ API_BASE: "/api/backend", apiFetch: vi.fn(), apiPost: vi.fn() }));

import LoginPage from "./page";

async function logIn() {
  const user = userEvent.setup();
  render(<LoginPage />);
  await user.type(await screen.findByLabelText("Email"), "m@example.com");
  await user.type(screen.getByLabelText("Password"), "securepass");
  await user.click(screen.getByRole("button", { name: /log in/i }));
}

describe("login ?next= redirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Not already signed in.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    vi.mocked(apiPost).mockResolvedValue({ ok: true, status: 200, data: null });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("returns to a same-origin path after login", async () => {
    m.params = new URLSearchParams({ next: "/new?currency=USDC" });
    await logIn();
    expect(m.router.push).toHaveBeenCalledWith("/new?currency=USDC");
  });

  it.each(["/\\evil.example", "/\t/evil.example", "//evil.example", "https://evil.example"])(
    "ignores off-site next=%j and goes to /activity",
    async (next) => {
      m.params = new URLSearchParams({ next });
      await logIn();
      expect(m.router.push).toHaveBeenCalledWith("/activity");
    },
  );
});
