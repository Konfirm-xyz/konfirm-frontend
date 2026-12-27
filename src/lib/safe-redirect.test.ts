import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-redirect";

const ORIGIN = "https://app.konfirm.test";

describe("safeNextPath", () => {
  it.each([
    ["/links", "/links"],
    ["/new?currency=USDC", "/new?currency=USDC"],
    ["/pay/abc#top", "/pay/abc#top"],
    ["/activity", "/activity"],
  ])("keeps same-origin path %s", (raw, expected) => {
    expect(safeNextPath(raw, ORIGIN)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/%5Cevil.example",
    "/%5cevil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    " /evil",
    "https://evil.example/activity",
    "javascript:alert(1)",
    "data:text/html,hi",
    "evil.example",
    "/%2F%2Fevil.example",
    "/login",
    "/login?next=/activity",
  ])("falls back to /activity for %j", (raw) => {
    expect(safeNextPath(raw as string | null, ORIGIN)).toBe("/activity");
  });
});
