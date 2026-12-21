import { describe, it, expect, vi, afterEach } from "vitest";
import { reportError } from "./error-reporter";

describe("reportError", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does not fetch when the endpoint is unset", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORT_ENDPOINT", "");
    const fetchMock = vi.fn(() => Promise.resolve(new Response()));
    vi.stubGlobal("fetch", fetchMock);
    reportError(new Error("boom"), "global-error-boundary");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs once with the source when the endpoint is set", () => {
    vi.stubEnv("NEXT_PUBLIC_ERROR_REPORT_ENDPOINT", "https://example.test/errors");
    const fetchMock = vi.fn((..._args: unknown[]) => Promise.resolve(new Response()));
    vi.stubGlobal("fetch", fetchMock);
    reportError(new Error("boom"), "global-error-boundary");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.test/errors");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toMatchObject({
      source: "global-error-boundary",
      message: "boom",
    });
  });
});
