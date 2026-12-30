/**
 * The payer's receipt for one checkout, kept in sessionStorage so a reload
 * (or coming back to the tab) after "Konfirmed" shows what was paid instead
 * of a fresh "Pay with wallet" button for the same reusable link — which
 * invites paying twice.
 *
 * Display-only, and never used to decide that a payment succeeded. The tx
 * hash and time come from the backend's answer for the payer's own session.
 * The amount, asset, payee and description come from the link the payer
 * was asked to pay, because the session endpoint's amount_usdc is a USD
 * equivalent rather than asset units. The reference is the SEP-7 memo, or
 * the session's muxed id on the Freighter path.
 */

export interface Receipt {
  tx_hash: string;
  /** Exact decimal amount the link asked for (incl. any fee), in `asset` units. */
  amount: string;
  /** Asset code (the link's currency). */
  asset: string;
  merchant: string;
  description: string | null;
  /** ISO-8601 time the payment landed. */
  paid_at: string;
  /** Memo / reference the payment was matched by, if known. */
  reference: string | null;
}

export function receiptStorageKey(linkId: string): string {
  return `konfirm:receipt:${linkId}`;
}

const DECIMAL = /^\d+(?:\.\d+)?$/;

function str(v: unknown, max = 512): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= max;
}

/** Optional text: "" and missing both mean "none" (a link may have description ""). */
function optional(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function normalise(r: Receipt): Receipt {
  return { ...r, description: optional(r.description), reference: optional(r.reference) };
}

/**
 * Parses a stored receipt. Anything malformed (bad JSON, wrong shape, a value
 * that isn't what we would have written) returns null so the page falls back
 * to a normal checkout rather than rendering garbage.
 */
export function parseReceipt(raw: string | null): Receipt | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  if (!str(r.tx_hash, 128) || !/^[0-9a-zA-Z]+$/.test(r.tx_hash)) return null;
  if (!str(r.amount, 64) || !DECIMAL.test(r.amount)) return null;
  if (!str(r.asset, 12)) return null;
  if (!str(r.merchant)) return null;
  if (!str(r.paid_at, 64) || Number.isNaN(new Date(r.paid_at).getTime())) return null;
  if (r.description != null && (typeof r.description !== "string" || r.description.length > 2000)) return null;
  if (r.reference != null && (typeof r.reference !== "string" || r.reference.length > 128)) return null;
  return {
    tx_hash: r.tx_hash,
    amount: r.amount,
    asset: r.asset,
    merchant: r.merchant,
    description: optional(r.description),
    paid_at: r.paid_at,
    reference: optional(r.reference),
  };
}

export function loadReceipt(linkId: string): Receipt | null {
  try {
    const raw = sessionStorage.getItem(receiptStorageKey(linkId));
    const receipt = parseReceipt(raw);
    if (raw && !receipt) sessionStorage.removeItem(receiptStorageKey(linkId));
    return receipt;
  } catch {
    return null; // sessionStorage unavailable
  }
}

export function saveReceipt(linkId: string, receipt: Receipt): void {
  try {
    sessionStorage.setItem(receiptStorageKey(linkId), JSON.stringify(normalise(receipt)));
  } catch {
    // sessionStorage unavailable or full — the in-memory receipt still shows.
  }
}

export function clearReceipt(linkId: string): void {
  try {
    sessionStorage.removeItem(receiptStorageKey(linkId));
  } catch {
    // ignore
  }
}

/**
 * Unambiguous date + time with an explicit zone, e.g. "30 Dec 2026, 14:05 UTC"
 * (en-GB) or "Dec 30, 2026, 14:05 UTC" (en). Month is always spelled, the
 * clock is 24h, and the zone name is always printed.
 */
export function formatReceiptTime(iso: string, locale: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    ...(timeZone ? { timeZone } : {}),
  };
  try {
    return new Intl.DateTimeFormat(locale, opts).format(d);
  } catch {
    return new Intl.DateTimeFormat("en", opts).format(d);
  }
}

/** "117b1d…b356c" — enough to match against an explorer, short enough to read. */
export function shortHash(hash: string): string {
  return hash.length > 14 ? `${hash.slice(0, 6)}…${hash.slice(-5)}` : hash;
}
