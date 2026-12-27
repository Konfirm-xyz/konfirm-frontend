import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  API_BASE,
  SESSION_EXPIRED_EVENT,
  SESSION_EXPIRED_MESSAGE,
  apiFetch,
  buildQuery,
  extractTotal,
  loadedOnlySearchHint,
} from "./api";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("apiFetch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns { ok, status, data } and prefixes the URL with API_BASE", async () => {
    const payload = { id: 1, name: "thing" };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(payload));

    const result = await apiFetch("/api/thing");

    expect(result).toEqual({ ok: true, status: 200, data: payload });
    const [url] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_BASE}/api/thing`);
  });

  it("defaults credentials to include and passes through omit", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({}));

    await apiFetch("/api/thing");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: "include" });

    await apiFetch("/api/thing", { credentials: "omit" });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ credentials: "omit" });
  });

  it("sets Content-Type: application/json for string bodies unless already set", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({}));

    await apiFetch("/api/thing", { method: "POST", body: JSON.stringify({ a: 1 }) });
    const defaultHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers as HeadersInit);
    expect(defaultHeaders.get("Content-Type")).toBe("application/json");

    await apiFetch("/api/thing", {
      method: "POST",
      body: JSON.stringify({ a: 1 }),
      headers: { "Content-Type": "application/vnd.custom+json" },
    });
    const customHeaders = new Headers(fetchMock.mock.calls[1][1]?.headers as HeadersInit);
    expect(customHeaders.get("Content-Type")).toBe("application/vnd.custom+json");
  });

  it("does not force Content-Type for FormData bodies", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({}));
    const form = new FormData();
    form.append("file", "x");

    await apiFetch("/api/upload", { method: "POST", body: form });

    const init = fetchMock.mock.calls[0][1];
    expect(init?.headers).toBeUndefined();
  });

  it("returns ok: false with the backend message for non-2xx JSON errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ message: "Not authorized" }, 403));

    const result = await apiFetch("/api/thing");

    expect(result).toEqual({
      ok: false,
      status: 403,
      message: "Not authorized",
      body: { message: "Not authorized" },
    });
  });

  it("falls back to request failed (status) for non-JSON error bodies", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("boom", { status: 500 }));

    const result = await apiFetch("/api/thing");

    expect(result).toEqual({
      ok: false,
      status: 500,
      message: "request failed (500)",
      body: null,
    });
  });

  it("returns SESSION_EXPIRED_MESSAGE and dispatches the session-expired event on 401", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ message: "Unauthorized" }, 401));
    const listener = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, listener);

    const result = await apiFetch("/api/thing");

    expect(result).toMatchObject({ ok: false, status: 401, message: SESSION_EXPIRED_MESSAGE });
    expect(listener).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener);
  });

  it("returns ok: true with data: null for 204/empty responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));

    const result = await apiFetch("/api/thing");

    expect(result).toEqual({ ok: true, status: 204, data: null });
  });
});

describe("buildQuery", () => {
  it("skips null and undefined values", () => {
    expect(buildQuery({ limit: 50, offset: undefined, cursor: null, active: true })).toBe(
      "?limit=50&active=true",
    );
  });

  it("returns an empty string when there are no params", () => {
    expect(buildQuery()).toBe("");
  });
});

describe("extractTotal", () => {
  it("reads total from { total }", () => {
    expect(extractTotal({ items: [], total: 42 })).toBe(42);
  });

  it("reads count from { count }", () => {
    expect(extractTotal({ data: [], count: 7 })).toBe(7);
  });

  it("returns null for bare arrays and missing totals", () => {
    expect(extractTotal([1, 2, 3])).toBeNull();
    expect(extractTotal({ items: [] })).toBeNull();
  });
});

describe("loadedOnlySearchHint", () => {
  it("returns a hint when only loaded rows are searchable", () => {
    expect(loadedOnlySearchHint("  acme ", 25)).toBe(
      'No match for "acme" in the 25 loaded rows. More rows exist on the server — load more to search them.',
    );
    expect(loadedOnlySearchHint("x", 1)).toContain("1 loaded row.");
  });
});
