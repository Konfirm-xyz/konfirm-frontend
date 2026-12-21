import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

import { useRequireAuth } from "./useAuth";

describe("useRequireAuth", () => {
  beforeEach(() => {
    push.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves data on success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ merchant: { name: "Acme" } }),
      }),
    );

    const { result } = renderHook(() =>
      useRequireAuth<{ name: string }>({
        meEndpoint: "/auth/me",
        loginPath: "/login",
        select: (body) => (body as { merchant: { name: string } }).merchant,
      }),
    );

    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.data).toEqual({ name: "Acme" });
    expect(result.current.error).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it("redirects to login with session_expired on 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({}) }),
    );

    const { result } = renderHook(() =>
      useRequireAuth({ meEndpoint: "/auth/me", loginPath: "/login" }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith("/login?reason=session_expired"));
    expect(result.current.error).toBeNull();
  });

  it("sets server_error without redirect on 5xx", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }),
    );

    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/login?reason=session_expired"));
    expect(result.current.resolved).toBe(false);
    const { result } = renderHook(() =>
      useRequireAuth({ meEndpoint: "/auth/me", loginPath: "/login" }),
    );

    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.error).toBe("server_error");
    expect(push).not.toHaveBeenCalled();
  });

  it("sets server_error on malformed body without redirect", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError("bad json");
        },
      }),
    );

    const { result } = renderHook(() =>
      useRequireAuth({ meEndpoint: "/auth/me", loginPath: "/login" }),
    );

    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(result.current.error).toBe("network");
    expect(push).not.toHaveBeenCalled();
  });

  it("re-checks on bfcache pageshow", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ merchant: { name: "Acme" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    renderHook(() =>
      useRequireAuth({ meEndpoint: "/auth/me", loginPath: "/login" }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const event = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(event, "persisted", { value: true });
    window.dispatchEvent(event);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("removes the pageshow listener on unmount", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ admin: { id: 1 } }),
    } as unknown as Response);

    const { unmount } = renderHook(() =>
      useRequireAuth({ meEndpoint: "/admin/auth/me", loginPath: "/admin/login" }),
    );

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));

    unmount();

    const event = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(event, "persisted", { value: true });
    window.dispatchEvent(event);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("does not leak pageshow listeners across retry() calls", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ admin: { id: 1 } }),
    } as unknown as Response);

    const { result } = renderHook(() =>
      useRequireAuth({ meEndpoint: "/admin/auth/me", loginPath: "/admin/login" }),
    );

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(1));

    result.current.retry();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));

    result.current.retry();
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(3));

    const event = new Event("pageshow") as PageTransitionEvent;
    Object.defineProperty(event, "persisted", { value: true });
    window.dispatchEvent(event);

    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(4));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });
});
