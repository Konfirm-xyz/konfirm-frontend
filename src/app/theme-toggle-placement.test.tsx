import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RootLayout from "./layout";
import ActivityPage from "./activity/page";
import LinksPage from "./links/page";
import { apiFetch } from "@/lib/api";

vi.mock("next/font/google", () => ({
  Wix_Madefor_Display: () => ({ variable: "d" }),
  Wix_Madefor_Text: () => ({ variable: "t" }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/pay/abc",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api", async (original) => ({
  ...(await original<typeof import("@/lib/api")>()),
  apiFetch: vi.fn(),
  apiPost: vi.fn(),
}));

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [full] : [];
  });
}

describe("theme toggle placement", () => {
  const stored = new Map<string, string>();

  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
    });
    // useRequireAuth uses fetch directly; the pages' data goes through apiFetch.
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ merchant: { name: "A", status: "active" } }),
    }));
    document.documentElement.removeAttribute("data-theme");
    vi.mocked(apiFetch).mockResolvedValue({ ok: true, status: 200, data: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is not rendered by the root layout, so nothing floats over checkout", () => {
    const html = renderToStaticMarkup(<RootLayout params={Promise.resolve({})}>x</RootLayout>);
    expect(html).not.toContain("theme-toggle");
    expect(html).toContain("konfirm_theme"); // the saved choice still applies everywhere
  });

  it("is not imported anywhere under /pay", () => {
    for (const file of sources(path.join(__dirname, "pay"))) {
      expect(readFileSync(file, "utf8"), file).not.toContain("ThemeToggle");
    }
  });

  it("sits in the payment links nav", async () => {
    render(<LinksPage />);
    const toggle = await screen.findByRole("button", { name: /switch to (light|dark) mode/i });
    expect(toggle.closest(".header-row .nav")).not.toBeNull();
  });

  it("sits in the activity nav and persists the choice", async () => {
    const user = userEvent.setup();
    render(<ActivityPage />);
    await waitFor(() => expect(screen.getByRole("link", { name: "Payment links" })).toBeInTheDocument());
    const toggle = screen.getByRole("button", { name: "Switch to dark mode" });
    expect(toggle.closest(".header-row .nav-actions")).not.toBeNull();

    await user.click(toggle);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(stored.get("konfirm_theme")).toBe("dark");
    expect(screen.getByRole("button", { name: "Switch to light mode" })).toBeInTheDocument();
  });
});
