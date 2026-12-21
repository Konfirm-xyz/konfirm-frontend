import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { SESSION_EXPIRED_EVENT } from "@/lib/api";
import SessionExpiryListener from "./session-expiry-listener";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => window.location.pathname,
}));

function fire(path: string) {
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { path } }));
}

describe("SessionExpiryListener", () => {
  beforeEach(() => replace.mockReset());
  afterEach(() => cleanup());

  it("redirects to login with a return path", () => {
    window.history.pushState({}, "", "/links");
    render(<SessionExpiryListener />);
    fire("/links");
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/login?reason=session_expired&next=%2Flinks");
  });

  it("de-duplicates bursts of events", () => {
    window.history.pushState({}, "", "/links");
    render(<SessionExpiryListener />);
    fire("/links");
    fire("/links");
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("does not redirect when already on /login", () => {
    window.history.pushState({}, "", "/login");
    render(<SessionExpiryListener />);
    fire("/login");
    expect(replace).not.toHaveBeenCalled();
  });
import React from "react";
import { render } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SESSION_EXPIRED_EVENT } from "@/lib/api";
import SessionExpiryListener from "./session-expiry-listener";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => window.location.pathname,
}));

function expire() {
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { path: "/links" } }));
}

beforeEach(() => {
  router.replace.mockReset();
  window.history.replaceState(null, "", "/links");
});

it("redirects once per expiry and preserves the page and query string", () => {
  const view = render(<SessionExpiryListener />);
  expire();
  expire();
  expect(router.replace.mock.calls).toEqual([["/login?reason=session_expired&next=%2Flinks"]]);

  window.history.replaceState(null, "", "/login");
  view.rerender(<SessionExpiryListener />);
  window.history.replaceState(null, "", "/links?filter=late");
  view.rerender(<SessionExpiryListener />);
  expire();
  expect(router.replace).toHaveBeenLastCalledWith("/login?reason=session_expired&next=%2Flinks%3Ffilter%3Dlate");
});

it.each(["/login", "/signup", "/admin", "/admin/login", "/admin/users"])(
  "leaves %s in its own authentication flow", (path) => {
    window.history.replaceState(null, "", path);
    render(<SessionExpiryListener />);
    expire();
    expect(router.replace).not.toHaveBeenCalled();
  },
);

it("removes the listener on unmount", () => {
  render(<SessionExpiryListener />).unmount();
  expire();
  expect(router.replace).not.toHaveBeenCalled();
});
