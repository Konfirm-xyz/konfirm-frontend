import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const pathname = vi.hoisted(() => ({ value: "/" }));
const reportError = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));
vi.mock("@/lib/error-reporter", () => ({
  reportError,
  isErrorReportingEnabled: () => false,
}));

import RootError from "./error";

describe("RootError", () => {
  beforeEach(() => reportError.mockClear());

  it("renders admin copy and links on admin routes", () => {
    pathname.value = "/admin/payments";
    render(<RootError error={new Error("x")} reset={() => {}} />);
    expect(screen.getByText(/admin console/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to admin" })).toHaveAttribute("href", "/admin");
    expect(screen.getByRole("link", { name: "Admin sign in" })).toHaveAttribute("href", "/admin/login");
  });

  it("renders merchant copy and login link elsewhere", () => {
    pathname.value = "/activity";
    render(<RootError error={new Error("x")} reset={() => {}} />);
    expect(screen.getByText(/unexpected error occurred/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("calls reset once on Try again", () => {
    const reset = vi.fn();
    render(<RootError error={new Error("x")} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("reports once per distinct error", () => {
    const err = new Error("a");
    const { rerender } = render(<RootError error={err} reset={() => {}} />);
    rerender(<RootError error={err} reset={() => {}} />);
    expect(reportError).toHaveBeenCalledTimes(1);
    rerender(<RootError error={new Error("b")} reset={() => {}} />);
    expect(reportError).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenLastCalledWith(expect.any(Error), "error-boundary");
  });
});
