import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  apiPost: vi.fn(),
  broadcastLogout: vi.fn(),
  auth: { resolved: true, data: { name: "Ada" }, error: null as string | null, retry: vi.fn() },
  pathname: "/admin/payments",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: m.push }),
  usePathname: () => m.pathname,
}));
vi.mock("@/lib/api", () => ({ apiPost: (...a: unknown[]) => m.apiPost(...a) }));
vi.mock("@/lib/useAuth", () => ({
  broadcastLogout: () => m.broadcastLogout(),
  useRequireAuth: () => m.auth,
}));

import AdminLayout from "./layout";

describe("AdminLayout", () => {
  beforeEach(() => {
    m.push.mockReset();
    m.apiPost.mockReset();
    m.broadcastLogout.mockReset();
    m.auth = { resolved: true, data: { name: "Ada" }, error: null, retry: vi.fn() };
    m.pathname = "/admin/payments";
  });
  afterEach(() => cleanup());

  it("broadcasts logout and redirects on success", async () => {
    m.apiPost.mockResolvedValue({ ok: true });
    render(<AdminLayout>content</AdminLayout>);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));
    await waitFor(() => expect(m.broadcastLogout).toHaveBeenCalledTimes(1));
    expect(m.apiPost).toHaveBeenCalledWith("/admin/auth/logout");
    expect(m.push).toHaveBeenCalledWith("/admin/login");
  });

  it("does not broadcast logout on failure", async () => {
    m.apiPost.mockResolvedValue({ ok: false, error: "boom" });
    render(<AdminLayout>content</AdminLayout>);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/couldn't log out/i));
    expect(m.broadcastLogout).not.toHaveBeenCalled();
    expect(m.push).not.toHaveBeenCalled();
  });

  it("shows a retry state when the session check fails for a non-auth reason", async () => {
    m.auth = { ...m.auth, resolved: true, data: null as never, error: "network" };
    render(<AdminLayout>content</AdminLayout>);
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't reach the server/i);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(m.auth.retry).toHaveBeenCalled();
    expect(screen.queryByText("content")).toBeNull();
  });

  it("renders the login page without the shell", () => {
    m.pathname = "/admin/login";
    render(<AdminLayout>login-form</AdminLayout>);
    expect(screen.getByText("login-form")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /log out/i })).toBeNull();
  });

  it("closes the drawer on Escape", async () => {
    render(<AdminLayout>content</AdminLayout>);
    const toggle = screen.getByRole("button", { name: /open navigation/i });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
