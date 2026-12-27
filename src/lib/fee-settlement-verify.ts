/**
 * Merchant-side guard for the fee-settlement flow, split out of
 * `components/fee-settlement.tsx` so it's unit-testable without mounting
 * React or stubbing Freighter/fetch.
 *
 * The transaction is built by the backend. Before the merchant is asked to
 * sign it, this checks it against values the backend does not control:
 * the merchant's own address, the platform fee account and network pinned
 * at build time, and the owed totals already shown on screen.
 */

import { FeeBumpTransaction, TransactionBuilder, Operation } from "@stellar/stellar-sdk";

export interface OwedTotal {
  asset_code: string;
  asset_issuer: string | null;
  amount: string;
  payments: number;
}

export interface SettlementPins {
  /** The merchant's Stellar address: the only account allowed to pay. */
  source: string;
  /** Platform fee account pinned at build time (NEXT_PUBLIC_FEE_ACCOUNT). */
  feeAccount: string;
  /** Network passphrase pinned at build time. */
  networkPassphrase: string;
}

const MISMATCH = "The fee payment doesn't match the fees shown. Nothing was signed.";

// Stellar amounts have 7 decimal places; compare as integer stroops.
const AMOUNT_RE = /^(\d{1,12})(?:\.(\d{1,7}))?$/;

export function toStroops(amount: string): bigint {
  const m = AMOUNT_RE.exec(amount);
  if (!m) throw new Error(`Invalid amount: ${JSON.stringify(amount)}`);
  return BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0"));
}

export function verifySettlementXdr(
  xdr: string,
  pins: SettlementPins,
  owed: OwedTotal[],
  opts: { backendPassphrase?: string } = {},
): void {
  if (!pins.feeAccount) {
    throw new Error("Fee settlement isn't configured for this app (no fee account). Nothing was signed.");
  }
  if (opts.backendPassphrase !== undefined && opts.backendPassphrase !== pins.networkPassphrase) {
    throw new Error("The fee payment is for a different Stellar network. Nothing was signed.");
  }
  const tx = TransactionBuilder.fromXDR(xdr, pins.networkPassphrase);
  // A fee-bump envelope exposes its inner transaction's operations, so the
  // payment checks below would pass it — but the merchant would be signing the
  // outer envelope, whose fee source and max fee the backend chose freely.
  // Settlements are always plain transactions; refuse anything else.
  if (tx instanceof FeeBumpTransaction) {
    throw new Error("The fee payment isn't a plain transaction. Nothing was signed.");
  }
  if (tx.source !== pins.source) {
    throw new Error("The fee payment isn't from your account. Nothing was signed.");
  }

  const expected = new Map<string, bigint>();
  for (const t of owed) {
    const key = `${t.asset_code}:${t.asset_issuer ?? ""}`;
    expected.set(key, (expected.get(key) ?? 0n) + toStroops(t.amount));
  }

  const seen = new Map<string, bigint>();
  for (const op of tx.operations) {
    if (op.type !== "payment") {
      throw new Error("The fee payment contains an unexpected operation. Nothing was signed.");
    }
    if (op.source !== undefined && op.source !== pins.source) {
      throw new Error("The fee payment moves funds from another account. Nothing was signed.");
    }
    const payment = op as Operation.Payment;
    if (payment.destination !== pins.feeAccount) {
      throw new Error("The fee payment's destination isn't the Konfirm fee account. Nothing was signed.");
    }
    const asset = payment.asset;
    const code = asset.isNative() ? "XLM" : asset.getCode();
    const issuer = asset.isNative() ? "" : asset.getIssuer();
    const key = `${code}:${issuer}`;
    seen.set(key, (seen.get(key) ?? 0n) + toStroops(payment.amount));
  }

  if (seen.size !== expected.size) throw new Error(MISMATCH);
  for (const [key, amount] of expected) {
    if (seen.get(key) !== amount) throw new Error(MISMATCH);
  }
}
