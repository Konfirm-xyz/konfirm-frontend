import { describe, expect, it } from "vitest";
import { signatureToBase64 } from "./signed-message";

const raw = Uint8Array.from({ length: 64 }, (_, i) => i);
const b64 = Buffer.from(raw).toString("base64");

describe("signatureToBase64", () => {
  it("passes a base64 signature through", () => {
    expect(signatureToBase64(b64)).toBe(b64);
  });
  it("converts hex", () => {
    expect(signatureToBase64(Buffer.from(raw).toString("hex"))).toBe(b64);
  });
  it("converts a Uint8Array / Buffer", () => {
    expect(signatureToBase64(raw)).toBe(b64);
    expect(signatureToBase64(Buffer.from(raw))).toBe(b64);
  });
  it("converts a serialised Buffer", () => {
    expect(signatureToBase64({ type: "Buffer", data: Array.from(raw) })).toBe(b64);
  });
  it("rejects anything that is not 64 bytes", () => {
    expect(signatureToBase64(null)).toBeNull();
    expect(signatureToBase64("")).toBeNull();
    expect(signatureToBase64(Buffer.alloc(32).toString("base64"))).toBeNull();
    expect(signatureToBase64("not base64!")).toBeNull();
    expect(signatureToBase64({ type: "Buffer", data: [1, 2] })).toBeNull();
  });
});
