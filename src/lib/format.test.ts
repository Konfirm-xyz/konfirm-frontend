import { describe, expect, it } from "vitest";
import { formatAmount, formatUtcTimestamp } from "./format";

describe("formatAmount", () => {
  it("formats USDC", () => {
    expect(formatAmount(1234.5, "USDC", "en-US")).toBe("1,234.50 USDC");
    expect(formatAmount(0, "USDC", "en-US")).toBe("0.00 USDC");
    expect(formatAmount("12", "usdc", "en-US")).toBe("12.00 USDC");
  });

  it("formats ISO currency codes", () => {
    expect(formatAmount(10, "USD", "en-US")).toBe("$10.00");
    expect(formatAmount(10, "EUR", "en-US")).toBe("€10.00");
  });

  it("returns a sentinel for missing or malformed values", () => {
    expect(formatAmount("abc", "USDC")).toBe("—");
    expect(formatAmount("", "USDC")).toBe("—");
    expect(formatAmount(null, "USDC")).toBe("—");
    expect(formatAmount(undefined, "USD")).toBe("—");
    expect(formatAmount(NaN, "USD")).toBe("—");
  });
});

describe("formatUtcTimestamp", () => {
  it("handles null and invalid input", () => {
    expect(formatUtcTimestamp(null)).toBe("—");
    expect(formatUtcTimestamp("nope")).toBe("—");
  });

  it("formats a valid timestamp in UTC", () => {
    expect(formatUtcTimestamp("2024-01-01T00:00:00Z")).toMatch(/ UTC$/);
  });
});
