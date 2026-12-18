import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AdminLayout from "./layout";

const push = jest.fn();
const apiPost = jest.fn();
const notifyLogout = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/admin/payments",
}));

jest.mock("@/lib/api", () => ({
  apiPost: (...args: unknown[]) => apiPost(...args),
}));

jest.mock("@/lib/useAuth", () => ({
  notifyLogout: (...args: unknown[]) => notifyLogout(...args),
  useRequireAuth: () => ({ user: { id: "admin-1" }, loading: false }),
}));

jest.mock("@/components/admin/AdminNav", () => ({
  __esModule: true,
  default: ({ onLogout }: { onLogout: () => void }) => (
    <button type="button" onClick={onLogout}>
      Log out
    </button>
  ),
}));

describe("AdminLayout logout", () => {
  beforeEach(() => {
    push.mockReset();
    apiPost.mockReset();
    notifyLogout.mockReset();
  });

  it("broadcasts logout and redirects on success", async () => {
    apiPost.mockResolvedValue({ ok: true });

    render(<AdminLayout>content</AdminLayout>);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));

    await waitFor(() => expect(notifyLogout).toHaveBeenCalledTimes(1));
    expect(apiPost).toHaveBeenCalledWith("/admin/auth/logout");
    expect(push).toHaveBeenCalledWith("/admin/login");
  });

  it("does not broadcast logout on failure", async () => {
    apiPost.mockResolvedValue({ ok: false, error: "boom" });

    render(<AdminLayout>content</AdminLayout>);
    await userEvent.click(screen.getByRole("button", { name: /log out/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("boom"));
    expect(notifyLogout).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});
