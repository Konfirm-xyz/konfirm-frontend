import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import VerifyEmailPage from "./page";

const TOKEN = "tok_" + "a".repeat(40);

function respond(status: number, body: unknown = {}) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

describe("/verify-email", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.history.replaceState(null, "", `/verify-email?token=${TOKEN}&utm=mail`);
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });

  function expectTokenNotLogged() {
    for (const call of [...errorSpy.mock.calls, ...logSpy.mock.calls]) {
      expect(JSON.stringify(call)).not.toContain(TOKEN);
    }
  }

  it("confirms the token once, strips it from the URL, and shows success", async () => {
    fetchMock.mockImplementation(() => respond(200, { status: "active" }));
    render(<VerifyEmailPage />);
    expect(await screen.findByRole("heading", { name: "Email verified" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/backend/auth/confirm-email");
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ token: TOKEN }) });
    expect(window.location.search).toBe("?utm=mail");
    expect(window.location.href).not.toContain(TOKEN);
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/login");
    expectTokenNotLogged();
  });

  it.each([
    ["verification token expired", "This link has expired"],
    ["verification token already used", "Already verified"],
    ["invalid or expired verification token", "This link isn't valid"],
  ])("maps backend 400 %j to %j", async (message, heading) => {
    fetchMock.mockImplementation(() => respond(400, { statusCode: 400, message }));
    render(<VerifyEmailPage />);
    expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
    expect(window.location.href).not.toContain(TOKEN);
    expectTokenNotLogged();
  });

  it("shows a retry on network failure and retries with the in-memory token", async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    fetchMock.mockImplementationOnce(() => respond(200, { status: "active" }));
    render(<VerifyEmailPage />);
    expect(await screen.findByRole("heading", { name: "We couldn't reach Konfirm" })).toBeInTheDocument();
    expect(window.location.href).not.toContain(TOKEN);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Email verified" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ body: JSON.stringify({ token: TOKEN }) });
  });

  it("treats a 5xx as a retryable network problem", async () => {
    fetchMock.mockImplementation(() => respond(503));
    render(<VerifyEmailPage />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("does not call the backend when the link has no token", async () => {
    window.history.replaceState(null, "", "/verify-email");
    render(<VerifyEmailPage />);
    expect(await screen.findByRole("heading", { name: "No verification code found" })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send an implausible token", async () => {
    window.history.replaceState(null, "", "/verify-email?token=short");
    render(<VerifyEmailPage />);
    await waitFor(() => expect(screen.getByRole("heading", { name: "No verification code found" })).toBeInTheDocument());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });
});
