// Single source of truth for why the reconciler holds a payment.
// Keys mirror the backend's flag_reason codes. Keep this in sync with the
// reconciler (konfirm-backend reconciler/src/store.rs and the Verdict::held
// call sites). Unknown codes fall back at the call site.
export interface HoldReason {
  // Plain-language line shown to the merchant on /activity.
  merchantText: string;
  // Short label shown to reviewers on /admin/payments.
  adminLabel: string;
}

export const HOLD_REASONS: Record<string, HoldReason> = {
  amount_mismatch: {
    merchantText: "Amount didn't match the payment link — under review",
    adminLabel: "Amount differs from the link",
  },
  asset_mismatch: {
    merchantText: "Paid in a different asset than the link — under review",
    adminLabel: "Different asset from the link",
  },
  issuer_mismatch: {
    merchantText: "Asset didn't match the expected token — under review",
    adminLabel: "Asset issuer doesn't match (possible fake token)",
  },
  no_session: {
    merchantText: "Not linked to a payment link — under review",
    adminLabel: "No payment link matched",
  },
  link_inactive: {
    merchantText: "Link was deactivated before this payment — under review",
    adminLabel: "Link was deactivated",
  },
  no_fixed_amount: {
    merchantText: "Open-amount link — under review",
    adminLabel: "Open-amount link (not checkable)",
  },
  blocked_address: {
    merchantText: "Payer flagged by compliance — under review",
    adminLabel: "Payer is blocked",
  },
  duplicate_session: {
    merchantText: "A second payment for the same checkout — under review",
    adminLabel: "Duplicate payment for an already-paid session",
  },
};
