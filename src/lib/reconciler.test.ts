import { describe, expect, it } from "vitest";
import { wouldMoveForward } from "./reconciler";

describe("wouldMoveForward", () => {
  it("allows anything valid when there is no saved position", () => {
    expect(wouldMoveForward(null, "now")).toBeNull();
    expect(wouldMoveForward("now", "123")).toBeNull();
  });
  it("rejects non-digit input", () => {
    expect(wouldMoveForward("100", "abc")).toMatch(/digits/);
  });
  it("rejects jumping to now from a real position", () => {
    expect(wouldMoveForward("100", "now")).toMatch(/now/);
  });
  it("rejects moving forward", () => {
    expect(wouldMoveForward("100", "101")).toMatch(/ahead/);
  });
  it("allows moving backward", () => {
    expect(wouldMoveForward("100", "99")).toBeNull();
  });
});
