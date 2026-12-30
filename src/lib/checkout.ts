/**
 * Pure helpers for the payer-facing checkout flow (`/pay/[linkId]`), split
 * out of the client component so they're unit-testable without mounting
 * React or stubbing Freighter/fetch.
 */

import { STELLAR_NETWORK, type StellarNetwork } from "./network";

/**
 * Turns whatever a wallet call returned as its error into an Error. Freighter
 * (v6) returns `{ code, message }` objects, not strings; `new Error(obj)`
 * would read "[object Object]" and no mapping below would ever match.
 */
export function walletError(e: unknown): Error {
  if (e instanceof Error) return e;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
    return new Error((e as { message: string }).message);
  }
  return new Error(typeof e === "string" ? e : "wallet error");
}

/** Thrown when the wallet is on a different Stellar network than this checkout. */
export const WRONG_NETWORK = "wallet network mismatch";
/**
 * Thrown when the backend's prepared transaction is for a different network
 * than this build is pinned to. Not the payer's fault; we never sign it.
 */
export const BACKEND_NETWORK_MISMATCH = "prepared transaction network mismatch";

function networkName(network: StellarNetwork): string {
  return network === "public" ? "Mainnet (Public)" : "Testnet";
}

// Every status line here is written for the person paying, not for whoever's
// debugging this later — no "session," "reconciler," or "screening" ever
// reaches this screen. Technical detail still goes to the console.
export function friendlyMessage(err: unknown, network: StellarNetwork = STELLAR_NETWORK): string {
  const msg = String((err as Error)?.message || err || "");
  const lower = msg.toLowerCase();
  const knownSafe = [
    "link is not active",
    "link has expired",
    "link not found",
    "link is blocked",
    "this address is not permitted to pay",
    "pay-what-you-want links need an amount",
  ];
  if (knownSafe.some((s) => lower.includes(s))) return msg;
  if (lower.includes(BACKEND_NETWORK_MISMATCH)) {
    return `This checkout isn't set up for Stellar ${networkName(network)} right now, so we stopped before asking for a signature. Nothing was sent. Please try again later.`;
  }
  // Horizon result codes (op_* / tx_*), surfaced from a failed submission.
  if (/op_underfunded|tx_insufficient_balance|op_low_reserve/.test(lower)) {
    return "Your wallet doesn't have enough balance for this payment and its network fee. Add funds, then try again.";
  }
  if (/op_no_trust|op_src_no_trust|op_not_authorized|op_src_not_authorized|trustline/.test(lower)) {
    return "Your wallet can't hold this asset yet. Add it (a trustline) in your wallet, then try again.";
  }
  if (
    lower.includes(WRONG_NETWORK) ||
    lower.includes("tx_bad_auth") ||
    lower.includes("passphrase") ||
    /wrong network|network mismatch|different network/.test(lower)
  ) {
    return `Your wallet is on a different Stellar network. Switch it to ${networkName(network)}, then try again.`;
  }
  if (lower.includes("tx_bad_seq")) {
    return "Your wallet's transaction went out of date. Please try again.";
  }
  if (/declined|rejected|denied|cancel/.test(lower)) {
    return "You'll need to approve the payment in your wallet to continue.";
  }
  if (lower.includes("freighter") || lower.includes("wallet")) {
    return "We couldn't connect to your wallet. Make sure Freighter is installed and unlocked, then try again.";
  }
  return "Something didn't go through on our end. Please try again.";
}

/** How a failed GET of the public link should be shown. */
export type LinkLoadFailure = "notFound" | "unavailable";

/**
 * 404 (and other 4xx: a malformed id) means the link really isn't there.
 * 5xx, 429 or no response at all is our outage, not a missing link: say so,
 * and let the payer retry.
 */
export function classifyLinkLoadFailure(status: number | null): LinkLoadFailure {
  if (status === null || status >= 500 || status === 429 || status === 408) return "unavailable";
  return "notFound";
}

export function randomMuxedId(): string {
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  // Keep it within the positive int64 range Soroban/Stellar expect.
  const high = BigInt(buf[0] & 0x7fffffff);
  const low = BigInt(buf[1]);
  return ((high << 32n) | low).toString();
}

// ---------------------------------------------------------------------------
// Phone checkout: SEP-7 `web+stellar:pay` deep link.
// ---------------------------------------------------------------------------

/** Why GET /payments/pay-uri didn't return a URI. */
export type PayUriFailure = "fee" | "closed" | "error";

/**
 * The backend refuses a SEP-7 URI for links that carry a platform fee (a
 * `pay` request can only express one payment). Those links can only be paid
 * with the prepared-transaction (Freighter) checkout.
 */
export function classifyPayUriFailure(status: number, message: unknown): PayUriFailure {
  const text = (Array.isArray(message) ? message.join(" ") : String(message ?? "")).toLowerCase();
  if (status === 400 && text.includes("platform fee")) return "fee";
  if (
    status === 404 ||
    (status === 400 &&
      (text.includes("not active") ||
        text.includes("expired") ||
        text.includes("already been used") ||
        text.includes("not payable") ||
        text.includes("suspended")))
  ) {
    return "closed";
  }
  return "error";
}

export interface PayRequest {
  uri: string;
  destination: string;
  amount: string;
  assetCode: string;
  memo: string | null;
}

const G_ADDRESS = /^G[A-Z2-7]{55}$/;

/**
 * Validates a backend-supplied SEP-7 URI before it is ever used as an href or
 * QR payload: the scheme must be exactly `web+stellar:pay` (never a script or
 * web URL), and the destination and amount must match the link the payer is
 * looking at. Returns null on any mismatch.
 */
export function parsePayUri(
  uri: unknown,
  expected: { destination: string; amount: string },
): PayRequest | null {
  if (typeof uri !== "string" || !uri.startsWith("web+stellar:pay?")) return null;
  const params = new URLSearchParams(uri.slice("web+stellar:pay?".length));
  const destination = params.get("destination") ?? "";
  const amount = params.get("amount") ?? "";
  if (!G_ADDRESS.test(destination) || destination !== expected.destination) return null;
  if (!sameDecimal(amount, expected.amount)) return null;
  return {
    uri,
    destination,
    amount,
    assetCode: params.get("asset_code") ?? "XLM",
    memo: params.get("memo"),
  };
}

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** Exact decimal equality ("12.5" === "12.5000000"), no float coercion. */
export function sameDecimal(a: string, b: string): boolean {
  const ma = DECIMAL.exec(a.trim());
  const mb = DECIMAL.exec(b.trim());
  if (!ma || !mb) return false;
  const intA = ma[1].replace(/^0+(?=\d)/, "");
  const intB = mb[1].replace(/^0+(?=\d)/, "");
  const fracA = (ma[2] ?? "").replace(/0+$/, "");
  const fracB = (mb[2] ?? "").replace(/0+$/, "");
  return intA === intB && fracA === fracB;
}

/** Exact decimal sum of two non-negative amounts, as a plain string. */
export function addDecimals(a: string, b: string): string | null {
  const ma = DECIMAL.exec(a.trim());
  const mb = DECIMAL.exec(b.trim());
  if (!ma || !mb) return null;
  const scale = Math.max((ma[2] ?? "").length, (mb[2] ?? "").length);
  const toInt = (m: RegExpExecArray) => BigInt(m[1] + (m[2] ?? "").padEnd(scale, "0"));
  const sum = (toInt(ma) + toInt(mb)).toString().padStart(scale + 1, "0");
  if (scale === 0) return sum;
  const whole = sum.slice(0, sum.length - scale);
  const frac = sum.slice(sum.length - scale).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

/** Link is no longer payable based on its public projection. */
export function linkClosed(link: { active?: boolean | null; expires_at?: string | null }, now = Date.now()): boolean {
  if (link.active === false) return true;
  if (link.expires_at) {
    const t = new Date(link.expires_at).getTime();
    if (!Number.isNaN(t) && t <= now) return true;
  }
  return false;
}
