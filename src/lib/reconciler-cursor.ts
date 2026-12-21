// Mirrors the backend's own guard (AdminReconcilerService) so an operator
// sees the constraint before the request round-trips, not after a 400.
//
// Paging tokens are large digit strings (well past 2^53), so comparisons must
// stay in BigInt. Do not replace with Number().

/**
 * Returns a human-readable reason the rewind is blocked, or null if allowed.
 * `current` is the reconciler's saved position (null/"now" means no real position).
 */
export function wouldMoveForward(current: string | null, target: string): string | null {
  if (!target) return null;
  if (target !== "now" && !/^\d+$/.test(target)) {
    return "Must be digits only, or the literal word \"now\".";
  }
  if (!current || current === "now") return null;
  if (!/^\d+$/.test(current)) {
    return "Current cursor is unreadable, so the rewind cannot be checked.";
  }
  if (target === "now") {
    return 'Cannot jump to "now" from a real position — that skips every unprocessed payment since then.';
  }
  if (BigInt(target) > BigInt(current)) {
    return "This is ahead of the current position — the cursor can only move backward.";
  }
  return null;
}
