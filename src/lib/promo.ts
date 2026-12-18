// Shape of `promo` returned by GET /auth/me/referrals (see the backend's
// AuthService.myReferrals). `feeBps` is nullable in the contract, so the
// label must never assume a number is present.
export interface Promo {
  active: boolean;
  feeBps: number | null;
  expiresAt: string | null;
  volumeCapUsdc: string | null;
  volumeSoFarUsdc: string;
}

/**
 * Human label for an active promo's fee rate.
 *
 * `feeBps: null` means the backend didn't state a rate. Rendering it as
 * "0.00% fees" would be a free-fee claim nobody made, so we fall back to a
 * rate-less label instead.
 */
export function promoLabel(promo: Pick<Promo, "feeBps">): string {
  const { feeBps } = promo;
  if (feeBps === null || !Number.isFinite(feeBps)) return "Promotional rate";
  if (feeBps === 0) return "0% fees";
  return `${(feeBps / 100).toFixed(2)}% fees`;
}
