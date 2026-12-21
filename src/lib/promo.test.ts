import { describe, expect, it } from "vitest";
import { promoLabel } from "./promo";

describe("promoLabel", () => {
  it("does not fabricate a percentage when feeBps is null", () => {
    const label = promoLabel({ feeBps: null });
    expect(label).toBe("Promotional rate");
    expect(label).not.toMatch(/%/);
  });

  it("renders a zero rate as free", () => {
    expect(promoLabel({ feeBps: 0 })).toBe("0% fees");
  });

  it("renders basis points as a two-decimal percentage", () => {
    expect(promoLabel({ feeBps: 150 })).toBe("1.50% fees");
    expect(promoLabel({ feeBps: 25 })).toBe("0.25% fees");
  });

  it("treats a non-finite rate like an unknown one", () => {
    expect(promoLabel({ feeBps: Number.NaN })).toBe("Promotional rate");
  });
});
