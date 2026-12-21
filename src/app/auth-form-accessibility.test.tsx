import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import LoginPage from "./login/page";
import SignupPage from "./signup/page";
import { apiFetch, apiPost } from "@/lib/api";

const { router } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
  apiPost: vi.fn(),
}));

describe("authentication form validation accessibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiFetch).mockResolvedValue({
      ok: false,
      status: 401,
      message: "Unauthorized",
      body: null,
    });
    vi.mocked(apiPost).mockResolvedValue({ ok: true, status: 200, data: null });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("associates signup email validation with the invalid email field", async () => {
    const user = userEvent.setup();
    render(<SignupPage />);

    await user.type(await screen.findByLabelText("Business name"), "Acme");
    const email = screen.getByLabelText("Email");
    await user.type(email, "not-an-email");
    await user.type(screen.getByLabelText("Password"), "securepass");
    await user.type(screen.getByLabelText("Your Stellar payout address"), `G${"A".repeat(55)}`);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(email).toHaveAttribute("aria-invalid", "true");
    const errorId = email.getAttribute("aria-describedby");
    expect(errorId).toBe("email-error");
    expect(document.getElementById(errorId!)).toHaveTextContent("Enter a valid email address.");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("does not mark every signup field invalid for a form-level server error", async () => {
    vi.mocked(apiPost).mockResolvedValueOnce({
      ok: false,
      status: 500,
      message: "Could not create your account. Please try again.",
      body: null,
    });
    const user = userEvent.setup();
    render(<SignupPage />);

    await user.type(await screen.findByLabelText("Business name"), "Acme");
    const email = screen.getByLabelText("Email");
    await user.type(email, "merchant@example.com");
    const password = screen.getByLabelText("Password");
    await user.type(password, "securepass");
    const address = screen.getByLabelText("Your Stellar payout address");
    await user.type(address, `G${"A".repeat(55)}`);
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Could not create your account. Please try again.")).toBeVisible();
    expect(email).not.toHaveAttribute("aria-invalid", "true");
    expect(password).not.toHaveAttribute("aria-invalid", "true");
    expect(address).not.toHaveAttribute("aria-invalid", "true");
  });

  it("associates login email validation with the invalid email field", async () => {
    const user = userEvent.setup();
    render(<LoginPage />);

    const email = await screen.findByLabelText("Email");
    await user.type(email, "not-an-email");
    await user.type(screen.getByLabelText("Password"), "securepass");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(email).toHaveAttribute("aria-invalid", "true");
    const errorId = email.getAttribute("aria-describedby");
    expect(errorId).toBe("email-error");
    expect(document.getElementById(errorId!)).toHaveTextContent("Enter a valid email address.");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("associates rejected login credentials with both credential fields", async () => {
    vi.mocked(apiPost).mockResolvedValueOnce({
      ok: false,
      status: 401,
      message: "Invalid email or password.",
      body: null,
    });
    const user = userEvent.setup();
    render(<LoginPage />);

    const email = await screen.findByLabelText("Email");
    const password = screen.getByLabelText("Password");
    await user.type(email, "merchant@example.com");
    await user.type(password, "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => {
      expect(email).toHaveAttribute("aria-invalid", "true");
      expect(password).toHaveAttribute("aria-invalid", "true");
    });
    expect(email.getAttribute("aria-describedby")).toContain("form-status");
    expect(password.getAttribute("aria-describedby")).toContain("form-status");
    expect(screen.getByText("Invalid email or password.")).toBeVisible();
  });
});
