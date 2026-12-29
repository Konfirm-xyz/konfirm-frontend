import { describe, expect, it } from "vitest";
import { receivedAmount } from "./payment-amount";

describe("receivedAmount", () => {
  it("uses net_amount (asset units) for a converted XLM payment, not the USD equivalent", () => {
    expect(receivedAmount({ net_usdc: "1.88469375", net_amount: "1.2500000", fx_rate_to_usd: "1.507755", asset_code: "XLM" })).toBe(1.25);
  });
  it("USDC: net_amount and net_usdc agree", () => {
    expect(receivedAmount({ net_usdc: "10", net_amount: "10", fx_rate_to_usd: null, asset_code: "USDC" })).toBe(10);
  });
  it("older backend without net_amount: USDC falls back to net_usdc", () => {
    expect(receivedAmount({ net_usdc: "10", asset_code: "USDC" })).toBe(10);
  });
  it("older backend without net_amount: XLM/EURC is unknown rather than a mislabelled USD value", () => {
    expect(receivedAmount({ net_usdc: "1.88", asset_code: "XLM" })).toBeNull();
    expect(receivedAmount({ net_usdc: "1.08", asset_code: "EURC", fx_rate_to_usd: "1.08" })).toBeNull();
  });
  it("malformed amounts are null, never 0", () => {
    expect(receivedAmount({ net_usdc: "x", net_amount: "abc", asset_code: "XLM" })).toBeNull();
  });
});
