import { describe, expect, it } from "vitest";
import {
  addDecimals,
  classifyLinkLoadFailure,
  classifyPayUriFailure,
  friendlyMessage,
  BACKEND_NETWORK_MISMATCH,
  walletError,
  WRONG_NETWORK,
  linkClosed,
  parsePayUri,
  randomMuxedId,
  sameDecimal,
} from "./checkout";

describe("friendlyMessage", () => {
  it("passes through known-safe backend messages verbatim", () => {
    expect(friendlyMessage(new Error("This link is not active"))).toBe("This link is not active");
    expect(friendlyMessage(new Error("Link not found"))).toBe("Link not found");
  });

  it("rewrites a wallet rejection into a plain-language prompt", () => {
    expect(friendlyMessage(new Error("User declined access"))).toMatch(/approve the payment/i);
  });

  it("rewrites a missing/locked Freighter error without naming it as a bug", () => {
    expect(friendlyMessage(new Error("Freighter is not installed"))).toMatch(/wallet/i);
  });

  // Never leak internal terms (session/reconciler/screening) to the payer,
  // even for an error this function has never seen before.
  it("falls back to a generic message for an unrecognized error, never leaking internals", () => {
    const msg = friendlyMessage(new Error("reconciler: no matching session for muxed_id"));
    expect(msg).not.toMatch(/reconciler|session|screening/i);
    expect(msg).toBe("Something didn't go through on our end. Please try again.");
  });

  it("handles a non-Error thrown value", () => {
    expect(friendlyMessage("link has expired")).toBe("link has expired");
    expect(friendlyMessage(undefined)).toBe("Something didn't go through on our end. Please try again.");
  });
});

describe("randomMuxedId", () => {
  it("returns a non-negative integer string within the signed 64-bit range", () => {
    const id = randomMuxedId();
    expect(id).toMatch(/^\d+$/);
    const value = BigInt(id);
    expect(value).toBeGreaterThanOrEqual(0n);
    expect(value).toBeLessThanOrEqual(9223372036854775807n); // i64::MAX
  });

  it("is not trivially constant across calls", () => {
    const ids = new Set(Array.from({ length: 20 }, () => randomMuxedId()));
    expect(ids.size).toBeGreaterThan(1);
  });
});


const DEST = "G" + "A".repeat(55);
const OTHER = "G" + "B".repeat(55);
const URI = `web+stellar:pay?destination=${DEST}&amount=12.5&asset_code=USDC&asset_issuer=${OTHER}&memo=123&memo_type=MEMO_ID&network_passphrase=Test%20SDF%20Network%20%3B%20September%202015`;

describe("classifyPayUriFailure", () => {
  it("detects the platform-fee refusal", () => {
    expect(
      classifyPayUriFailure(
        400,
        "this link carries a platform fee and cannot be paid via a SEP-7 QR code; use the prepared-transaction checkout instead",
      ),
    ).toBe("fee");
  });
  it.each([
    [404, "link not found"],
    [400, "link has expired"],
    [400, "link is not active"],
    [400, "link has already been used"],
  ])("treats %s %j as closed", (status, msg) => expect(classifyPayUriFailure(status, msg)).toBe("closed"));
  it("treats anything else as a generic error", () => {
    expect(classifyPayUriFailure(500, "boom")).toBe("error");
    expect(classifyPayUriFailure(400, "muxed_id must fit")).toBe("error");
  });
});

describe("parsePayUri", () => {
  it("accepts a URI matching the link's destination and amount", () => {
    expect(parsePayUri(URI, { destination: DEST, amount: "12.5000000" })).toMatchObject({
      destination: DEST,
      amount: "12.5",
      assetCode: "USDC",
      memo: "123",
    });
  });
  it.each([
    ["javascript:alert(1)//web+stellar:pay?"],
    ["https://evil.example/?destination=" + DEST],
    [URI.replace("web+stellar:pay", "web+stellar:tx")],
    [undefined],
    [42],
  ])("rejects a non-SEP-7-pay value %j", (uri) => {
    expect(parsePayUri(uri, { destination: DEST, amount: "12.5" })).toBeNull();
  });
  it("rejects a URI paying a different destination", () => {
    expect(parsePayUri(URI.replace(DEST, OTHER), { destination: DEST, amount: "12.5" })).toBeNull();
  });
  it("rejects a URI for a different amount", () => {
    expect(parsePayUri(URI.replace("amount=12.5", "amount=125"), { destination: DEST, amount: "12.5" })).toBeNull();
  });
});

describe("decimal helpers", () => {
  it.each([
    ["12.5", "12.5000000", true],
    ["0012.50", "12.5", true],
    ["12", "12.0", true],
    ["12.5", "12.50001", false],
    ["1e1", "10", false],
  ])("sameDecimal(%s, %s) = %s", (a, b, r) => expect(sameDecimal(a, b)).toBe(r));
  it.each([
    ["0.1", "0.2", "0.3"],
    ["10", "0.0000001", "10.0000001"],
    ["12.5000000", "0.1250000", "12.625"],
    ["1", "2", "3"],
  ])("addDecimals(%s, %s) = %s", (a, b, r) => expect(addDecimals(a, b)).toBe(r));
  it("rejects malformed input", () => expect(addDecimals("abc", "1")).toBeNull());
});

describe("linkClosed", () => {
  it("is closed when inactive or past expiry", () => {
    expect(linkClosed({ active: false })).toBe(true);
    expect(linkClosed({ active: true, expires_at: "2000-01-01T00:00:00Z" })).toBe(true);
    expect(linkClosed({ active: true, expires_at: "2999-01-01T00:00:00Z" })).toBe(false);
    expect(linkClosed({})).toBe(false);
  });
});

describe("friendlyMessage: wallet and Horizon errors", () => {
  const horizon = (ops: string[], tx = "tx_failed") => new Error(JSON.stringify({ transaction: tx, operations: ops }));

  it("maps an underfunded payment to insufficient balance", () => {
    expect(friendlyMessage(horizon(["op_underfunded"]))).toMatch(/enough balance/);
    expect(friendlyMessage(horizon([], "tx_insufficient_balance"))).toMatch(/enough balance/);
  });

  it("maps a missing trustline to adding the asset", () => {
    expect(friendlyMessage(horizon(["op_no_trust"]))).toMatch(/trustline/);
    expect(friendlyMessage(horizon(["op_src_no_trust"]))).toMatch(/trustline/);
  });

  it("maps a wrong-network wallet to switching networks, naming the right one", () => {
    expect(friendlyMessage(new Error(WRONG_NETWORK), "testnet")).toMatch(/Switch it to Testnet/);
    expect(friendlyMessage(new Error(WRONG_NETWORK), "public")).toMatch(/Switch it to Mainnet/);
    expect(friendlyMessage(horizon([], "tx_bad_auth"), "testnet")).toMatch(/different Stellar network/);
  });

  it("names the right network when the backend's transaction is for another one", () => {
    expect(friendlyMessage(new Error(BACKEND_NETWORK_MISMATCH), "testnet")).toMatch(/isn't set up for Stellar Testnet/);
    expect(friendlyMessage(new Error(BACKEND_NETWORK_MISMATCH), "public")).toMatch(/isn't set up for Stellar Mainnet/);
    expect(friendlyMessage(new Error(BACKEND_NETWORK_MISMATCH))).not.toMatch(/your wallet/i);
  });

  it("maps a stale sequence to a plain retry", () => {
    expect(friendlyMessage(horizon([], "tx_bad_seq"))).toMatch(/out of date/);
  });

  it("maps a user rejection to approving in the wallet", () => {
    expect(friendlyMessage(new Error("The user rejected this request."))).toMatch(/approve the payment/);
    expect(friendlyMessage(new Error("User declined access"))).toMatch(/approve the payment/);
  });

  it("never leaks raw result codes to the payer", () => {
    for (const code of ["op_underfunded", "op_no_trust", "tx_bad_auth", "tx_bad_seq", "op_no_destination"]) {
      expect(friendlyMessage(horizon([code]))).not.toMatch(/op_|tx_/);
    }
  });
});

describe("walletError", () => {
  it("reads Freighter's { code, message } error objects", () => {
    const e = walletError({ code: -4, message: "The user rejected this request." });
    expect(e.message).toBe("The user rejected this request.");
    expect(friendlyMessage(e)).toMatch(/approve the payment/);
  });

  it("handles strings, Errors and junk", () => {
    expect(walletError("nope").message).toBe("nope");
    const err = new Error("x");
    expect(walletError(err)).toBe(err);
    expect(walletError(42).message).toBe("wallet error");
  });
});

describe("classifyLinkLoadFailure", () => {
  it("treats 404 and other 4xx as not found", () => {
    expect(classifyLinkLoadFailure(404)).toBe("notFound");
    expect(classifyLinkLoadFailure(400)).toBe("notFound");
  });

  it("treats 5xx, 429 and no response as unavailable", () => {
    expect(classifyLinkLoadFailure(500)).toBe("unavailable");
    expect(classifyLinkLoadFailure(503)).toBe("unavailable");
    expect(classifyLinkLoadFailure(429)).toBe("unavailable");
    expect(classifyLinkLoadFailure(null)).toBe("unavailable");
  });
});
