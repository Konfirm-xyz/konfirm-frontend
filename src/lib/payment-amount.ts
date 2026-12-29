// What the merchant actually received, in the payment's own asset.
// The backend's *_usdc fields are USD equivalents for XLM/EURC (converted at
// fx_rate_to_usd); net_amount is in asset units. Older backends don't send
// net_amount — there net_usdc is only correct for USDC (no conversion), so
// fall back to it only when no conversion happened.
export interface PaymentAmountFields {
  net_usdc: string;
  net_amount?: string | null;
  fx_rate_to_usd?: string | null;
  asset_code: string;
}

export function receivedAmount(p: PaymentAmountFields): number | null {
  if (p.net_amount !== undefined && p.net_amount !== null && p.net_amount !== "") {
    const n = Number(p.net_amount);
    return Number.isFinite(n) ? n : null;
  }
  const converted = (p.fx_rate_to_usd ?? null) !== null || p.asset_code.toUpperCase() !== "USDC";
  if (converted) return null; // unknown in asset units — render "—", never a USD value under an XLM label
  const n = Number(p.net_usdc);
  return Number.isFinite(n) ? n : null;
}
