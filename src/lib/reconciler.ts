// Mirrors the backend's own guard (AdminReconcilerService) so an operator
// sees the constraint before the request round-trips, not after a 400.
// Callers must not invoke this until the current cursor has loaded — an
// unknown cursor here means "no saved position", not "load failed".
export function wouldMoveForward(current: string | null, target: string): string | null {
  if (!target) return null;
  if (target !== "now" && !/^\d+$/.test(target)) {
    return "Must be digits only, or the literal word \"now\".";
  }
  if (!current || current === "now") return null;
  if (target === "now") {
    return 'Cannot jump to "now" from a real position — that skips every unprocessed payment since then.';
  }
  if (BigInt(target) > BigInt(current)) {
    return "This is ahead of the current position — the cursor can only move backward.";
  }
  return null;
}
