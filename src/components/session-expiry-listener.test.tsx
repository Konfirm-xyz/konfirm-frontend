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
});
