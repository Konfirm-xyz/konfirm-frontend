import { afterEach, describe, expect, it } from "vitest";
import {
  clearReceipt,
  formatReceiptTime,
  loadReceipt,
  parseReceipt,
  receiptStorageKey,
  saveReceipt,
  shortHash,
  type Receipt,
} from "./receipt";

const LINK = "11111111-1111-4111-8111-111111111111";
const GOOD: Receipt = {
  tx_hash: "a".repeat(64),
  amount: "12.5",
  asset: "USDC",
  merchant: "Ada's Bakery",
  description: "Cake",
  paid_at: "2026-12-30T14:05:00.000Z",
  reference: "42",
};

describe("parseReceipt", () => {
  it("round-trips a receipt we wrote", () => {
    expect(parseReceipt(JSON.stringify(GOOD))).toEqual(GOOD);
  });

  it("accepts an empty description or reference as null (links can have description \"\")", () => {
    expect(parseReceipt(JSON.stringify({ ...GOOD, description: "", reference: "" }))).toEqual({
      ...GOOD,
      description: null,
      reference: null,
    });
  });

  it("defaults missing optional fields to null", () => {
    const rest: Partial<Receipt> = { ...GOOD };
    delete rest.description;
    delete rest.reference;
    expect(parseReceipt(JSON.stringify(rest))).toEqual({ ...GOOD, description: null, reference: null });
  });

  it.each([
    ["null", null],
    ["empty", ""],
    ["not JSON", "{not json"],
    ["an array", "[]"],
    ["a number", "7"],
    ["missing tx hash", JSON.stringify({ ...GOOD, tx_hash: undefined })],
    ["tx hash with markup", JSON.stringify({ ...GOOD, tx_hash: "<img src=x>" })],
    ["non-decimal amount", JSON.stringify({ ...GOOD, amount: "1e9" })],
    ["negative amount", JSON.stringify({ ...GOOD, amount: "-1" })],
    ["unparseable time", JSON.stringify({ ...GOOD, paid_at: "yesterday" })],
    ["empty merchant", JSON.stringify({ ...GOOD, merchant: "" })],
    ["non-string reference", JSON.stringify({ ...GOOD, reference: 42 })],
  ])("rejects %s", (_label, raw) => {
    expect(parseReceipt(raw as string | null)).toBeNull();
  });
});

describe("load/save/clear", () => {
  afterEach(() => sessionStorage.clear());

  it("stores an empty description as null", () => {
    saveReceipt(LINK, { ...GOOD, description: "" });
    expect(JSON.parse(sessionStorage.getItem(receiptStorageKey(LINK))!).description).toBeNull();
    expect(loadReceipt(LINK)).toEqual({ ...GOOD, description: null });
  });

  it("saves and loads per link", () => {
    saveReceipt(LINK, GOOD);
    expect(loadReceipt(LINK)).toEqual(GOOD);
    expect(loadReceipt("other")).toBeNull();
    clearReceipt(LINK);
    expect(loadReceipt(LINK)).toBeNull();
  });

  it("drops a corrupt stored value instead of keeping it around", () => {
    sessionStorage.setItem(receiptStorageKey(LINK), "{oops");
    expect(loadReceipt(LINK)).toBeNull();
    expect(sessionStorage.getItem(receiptStorageKey(LINK))).toBeNull();
  });
});

describe("formatReceiptTime", () => {
  it("prints an unambiguous date, 24h time and the zone", () => {
    expect(formatReceiptTime(GOOD.paid_at, "en-GB", "UTC")).toBe("30 Dec 2026, 14:05 UTC");
  });

  it("spells the month in every locale (no 12/30 vs 30/12 ambiguity)", () => {
    const out = formatReceiptTime(GOOD.paid_at, "en", "UTC");
    expect(out).toMatch(/Dec/);
    expect(out).toMatch(/14:05/);
    expect(out).toMatch(/UTC/);
  });

  it("returns the raw value for an invalid date rather than 'Invalid Date'", () => {
    expect(formatReceiptTime("nope", "en", "UTC")).toBe("nope");
  });
});

describe("shortHash", () => {
  it("keeps the head and tail of a long hash", () => {
    expect(shortHash("117b1d" + "0".repeat(53) + "b356c")).toBe("117b1d…b356c");
    expect(shortHash("abc123")).toBe("abc123");
  });
});
