/**
 * Merchant-side guard for the fee-settlement flow, split out of
 * `components/fee-settlement.tsx` so it's unit-testable without mounting
 * React or stubbing Freighter/fetch.
 */

import { FeeBumpTransaction, TransactionBuilder, Operation } from "@stellar/stellar-sdk";

export interface OwedTotal {
  asset_code: string;
  asset_issuer: string | null;
  amount: string;
  payments: number;
}

// Decode the backend-supplied XDR and confirm every payment operation matches
// the owed totals already shown to the merchant. Fails closed on any mismatch
// so a compromised or buggy backend can't redirect the settlement.
export function verifySettlementXdr(xdr: string, networkPassphrase: string, owed: OwedTotal[]): void {
  const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
  // A fee-bump envelope exposes its inner transaction's operations, so the
  // payment checks below would pass it — but the merchant would be signing the
  // outer envelope, whose fee source and max fee the backend chose freely.
  // Settlements are always plain transactions; refuse anything else.
  if (tx instanceof FeeBumpTransaction) {
    throw new Error("The fee payment isn't a plain transaction. Nothing was signed.");
  }
  const ops = tx.operations;
  const expected = new Map<string, number>();
  for (const t of owed) {
    const key = `${t.asset_code}:${t.asset_issuer ?? ""}`;
    expected.set(key, (expected.get(key) ?? 0) + Number(t.amount));
  }
  const seen = new Map<string, number>();
  for (const op of ops) {
    if (op.type !== "payment") {
      throw new Error("The fee payment contains an unexpected operation. Nothing was signed.");
    }
    const payment = op as Operation.Payment;
    const asset = payment.asset;
    const code = asset.isNative() ? "XLM" : asset.getCode();
    const issuer = asset.isNative() ? "" : asset.getIssuer();
    const key = `${code}:${issuer}`;
    seen.set(key, (seen.get(key) ?? 0) + Number(payment.amount));
  }
  if (seen.size !== expected.size) {
    throw new Error("The fee payment doesn't match the fees shown. Nothing was signed.");
  }
  for (const [key, amount] of expected) {
    const got = seen.get(key);
    if (got === undefined || Math.abs(got - amount) > 1e-7) {
      throw new Error("The fee payment doesn't match the fees shown. Nothing was signed.");
    }
  }
}
