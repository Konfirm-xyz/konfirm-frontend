import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SignupPage from "./signup/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn().mockResolvedValue({ ok: false, status: 401, message: "no", body: null }),
  apiPost: vi.fn(),
}));

describe("signup wallet help", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false })));
  afterEach(() => vi.unstubAllGlobals());

  it("explains the address and testnet, and is tied to the field", async () => {
    render(<SignupPage />);
    const field = await screen.findByLabelText("Your Stellar payout address");
    expect(field).toHaveAccessibleDescription(/public ID.*starting with G/);
    expect(field).toHaveAccessibleDescription(/runs on Stellar testnet/);
    expect(field).toHaveAccessibleDescription(/switch its network to Testnet/);
  });

  it("links only to Freighter's official site, safely", async () => {
    const { container } = render(<SignupPage />);
    const link = await screen.findByRole("link", { name: /get freighter/i });
    expect(link).toHaveAttribute("href", "https://www.freighter.app/");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(container.querySelectorAll('a[href^="http"]')).toHaveLength(1);
  });

  it("sizes auth tap targets to at least 44px", async () => {
    const { container } = render(<SignupPage />);
    await screen.findByLabelText("Business name");
    expect(container.querySelector(".page-center.auth")).not.toBeNull();
    const css = readFileSync(path.join(__dirname, "globals.css"), "utf8");
    expect(css).toMatch(/\.auth \.footer a,\s*\.auth \.wallet-link \{[^}]*min-height: 44px/);
  });
});
