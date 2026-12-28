/**
 * Pure helpers for the payer-facing checkout flow (`/pay/[linkId]`), split
 * out of the client component so they're unit-testable without mounting
 * React or stubbing Freighter/fetch.
 */

// Every status line here is written for the person paying, not for whoever's
// debugging this later — no "session," "reconciler," or "screening" ever
// reaches this screen. Technical detail still goes to the console.
export function friendlyMessage(err: unknown): string {
  const msg = String((err as Error)?.message || err || "");
  const knownSafe = [
    "link is not active",
    "link has expired",
    "link not found",
    "link is blocked",
    "this address is not permitted to pay",
    "pay-what-you-want links need an amount",
  ];
  if (knownSafe.some((s) => msg.toLowerCase().includes(s))) return msg;
  if (msg.toLowerCase().includes("declined") || msg.toLowerCase().includes("rejected")) {
    return "You'll need to approve the payment in your wallet to continue.";
  }
  if (msg.toLowerCase().includes("freighter") || msg.toLowerCase().includes("wallet")) {
    return "We couldn't connect to your wallet. Make sure Freighter is installed and unlocked, then try again.";
  }
  return "Something didn't go through on our end. Please try again.";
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
