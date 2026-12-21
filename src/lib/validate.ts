// Shared client-side validation helpers for Stellar addresses and payment amounts.
// Every form that collects an address or an amount should call these instead of
// inlining its own regex or Number(...) parsing.

const STELLAR_ADDRESS_RE = /^G[A-Z2-7]{55}$/;

// Reject scientific notation (e.g. "1e5") and other non-plain numeric forms.
const PLAIN_DECIMAL_RE = /^\d+(\.\d+)?$/;

// Default decimal-place cap; callers may pass a tighter cap per asset.
export const DEFAULT_MAX_DECIMALS = 7;

export function isValidStellarAddress(s: string): boolean {
  return STELLAR_ADDRESS_RE.test(s.trim());
}

export interface ParseAmountResult {
  ok: boolean;
  value: number | null;
  error: string | null;
}

export function parseAmount(
  s: string,
  maxDecimals: number = DEFAULT_MAX_DECIMALS,
): ParseAmountResult {
  const raw = s.trim();
  if (!raw) {
    return { ok: false, value: null, error: "Enter an amount greater than 0." };
  }
  if (!PLAIN_DECIMAL_RE.test(raw)) {
    return { ok: false, value: null, error: "Enter a valid amount, like 1234.56." };
  }
  const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
  if (decimals > maxDecimals) {
    return {
      ok: false,
      value: null,
      error: `Use at most ${maxDecimals} decimal places.`,
    };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    return { ok: false, value: null, error: "Enter a valid amount, like 1234.56." };
  }
  if (value <= 0) {
    return { ok: false, value: null, error: "Enter an amount greater than 0." };
  }
  return { ok: true, value, error: null };
}
