/**
 * Shared money-formatting helpers.
 *
 * All user-facing money values must go through these helpers so that amounts
 * render with locale-correct grouping and decimal conventions via
 * `Intl.NumberFormat`, instead of manual `toFixed(2)` + hardcoded "$".
 */

import { CURRENCY_DECIMALS, type Currency } from "./amount";

const USDC_CODE = "USDC";

function isStellarAsset(code: string): code is Currency {
  return Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, code);
}

/**
 * App currencies that are not ISO 4217 codes. `Intl.NumberFormat`'s currency
 * style throws a RangeError for these, so they are formatted directly as a
 * decimal number with a manual code suffix instead of relying on the
 * try/catch fallback for expected control flow.
 */
const NON_ISO_CURRENCIES = new Set([USDC_CODE, "XLM", "EURC"]);

/**
 * Format a monetary amount for display.
 *
 * - Stellar assets (XLM, USDC, EURC) are not ISO 4217 currencies. They are
 *   formatted as decimals at their own precision (see `CURRENCY_DECIMALS`)
 *   with a manual " <CODE>" suffix. Intl must not see them: it accepts "XLM"
 *   as a currency and would round it to 2dp with an "XLM " prefix.
 * - ISO 4217 currency codes (e.g. "USD", "EUR", "GBP") use
 *   `Intl.NumberFormat` with `style: "currency"`.
 *
 * @param value    The amount to format (string or number).
 * @param currency The currency code (ISO 4217, or "USDC"/"XLM"/"EURC").
 * @param locale   Optional BCP 47 locale. Defaults to `undefined`, which lets
 *                 `Intl.NumberFormat` use the runtime/browser locale.
 * @returns The formatted amount string.
 */
export function formatAmount(
  value: string | number | null | undefined,
  currency: string,
  locale?: string
): string {
  // Missing/malformed amounts render as a sentinel, never as a fake zero.
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" && value.trim() === "") return "—";
  const safeValue = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(safeValue)) return "—";

  const code = (currency || "").trim().toUpperCase();

  if (NON_ISO_CURRENCIES.has(code)) {
  if (isStellarAsset(code)) {
    const decimals = CURRENCY_DECIMALS[code];
    const formatted = new Intl.NumberFormat(locale, {
      style: "decimal",
      minimumFractionDigits: Math.min(2, decimals),
      maximumFractionDigits: decimals,
    }).format(safeValue);
    return `${formatted} ${code}`;
  }

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
    }).format(safeValue);
  } catch {
    // Fall back to a plain decimal rendering if the currency code is invalid
    // for `Intl.NumberFormat` (e.g. malformed or unsupported code).
    const formatted = new Intl.NumberFormat(locale, {
      style: "decimal",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safeValue);
    return code ? `${formatted} ${code}` : formatted;
  }
}

/**
 * Convenience wrapper for formatting USDC amounts.
 *
 * @param value  The amount to format (string or number).
 * @param locale Optional BCP 47 locale. Defaults to the runtime/browser locale.
 * @returns The formatted amount string with a " USDC" suffix.
 */
export function formatUsdc(
  value: string | number | null | undefined,
  locale?: string
): string {
  return formatAmount(value, USDC_CODE, locale);
}

/**
 * Mask an email address for display, keeping only the first character of the
 * local part and the full domain (e.g. "jane@example.com" -> "j***@example.com").
 *
 * Values without a usable "local@domain" shape are fully masked ("***") so
 * nothing identifying is ever rendered.
 */
export function maskEmail(email: string | null | undefined): string {
  const trimmed = (email || "").trim();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0 || at === trimmed.length - 1) return "***";
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.charAt(0)}***@${domain}`;
}

/**
 * Single shared timestamp formatter for admin pages. The backend stores
 * timestamps in UTC, so every admin-visible timestamp is pinned to UTC
 * explicitly (rather than implicitly using the viewer's browser-local zone)
 * and labelled with a visible "UTC" suffix so it's unambiguous without
 * relying on the viewer's own clock. Returns "—" for missing/invalid values.
 *
 * (Recovered from a duplicate, never-wired-up implementation left behind in
 * `useAuth.ts` under the name `formatTimestamp` — the real logic already
 * existed, it just was never exported from the module every call site
 * actually imports from.)
 */
export function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${date.toLocaleString(undefined, { timeZone: "UTC" })} UTC`;
}

/**
 * Compact a Stellar address or tx hash for table cells: first 4, an ellipsis,
 * and last 4. Values of 12 characters or fewer are returned unchanged so a
 * short string is never rewritten into a longer `abcd…wxyz` form — the length
 * guard two admin copies already had, now shared so every call site matches.
 * Nullish or empty values render as an em dash, same as the other helpers here.
 */
export function shortAddress(address: string | null | undefined): string {
  if (!address) return "—";
  return address.length > 12 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}