"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE } from "@/lib/api";
import { reportError } from "@/lib/report-error";
import { formatUtcTimestamp } from "@/lib/format";
import { verifySettlementXdr, type OwedTotal } from "@/lib/fee-settlement-verify";
import { NETWORK_PASSPHRASE, platformFeeAccount } from "@/lib/network";

// Merchant-side fee settlement. Shows what the merchant owes, then clears it in
// one transaction they sign in Freighter. The transaction moves money from the
// merchant's own account to the fee account, and Konfirm only submits what the
// merchant signed.

const FREIGHTER_REQUIRED_MESSAGE = (
  <>
    Freighter browser extension required. Open this page in Chrome or Firefox on desktop with{" "}
    <a href="https://freighter.app" target="_blank" rel="noopener noreferrer">Freighter installed</a>.
  </>
);

const FREIGHTER_REQUIRED_TEXT =
  "Freighter browser extension required. Open this page in Chrome or Firefox on desktop with Freighter installed.";

const RESULT_TEXT: Record<string, string> = {
  op_underfunded: "Your balance is too low to cover the owed fees. Add funds, then try again.",
  tx_insufficient_balance: "Your balance is too low to cover the owed fees. Add funds, then try again.",
  tx_bad_auth: "The signature didn't match this account. Check the account selected in Freighter.",
};

function describeFailure(body: { message?: unknown; result_codes?: unknown }): string {
  const codes = body.result_codes as { operations?: string[]; transaction?: string } | null;
  const first = codes?.operations?.find((c) => RESULT_TEXT[c]) ?? codes?.transaction;
  if (first && RESULT_TEXT[first]) return RESULT_TEXT[first];
  return typeof body.message === "string" ? body.message : "The settlement couldn't be completed. Please try again.";
}

export default function FeeSettlement({ address }: { address: string }) {
  const [totals, setTotals] = useState<OwedTotal[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error: boolean } | null>(null);
  const [freighterAvailable, setFreighterAvailable] = useState<boolean | null>(null);
  const [settledAt, setSettledAt] = useState<string | null>(null);

  useEffect(() => {
    import("@stellar/freighter-api").then(({ default: freighterApi }) => freighterApi.isConnected()).then((res) => {
      setFreighterAvailable(!res.error && res.isConnected !== false);
    }).catch(() => {
      setFreighterAvailable(false);
    });
  }, []);

  // Always-fresh reads: this is a balance check (fees owed), so a
  // cached/stale response could understate or overstate what's actually
  // owed right now.
  const load = useCallback(async () => {
    const res = await fetch(`${API_BASE}/fees/owed`, { cache: "no-store" });
    if (res.ok) {
      const body: { totals: OwedTotal[] } = await res.json();
      setTotals(body.totals);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState only runs after the await inside load(), not synchronously in the effect
    load().catch((err) => console.error("[konfirm fees] could not load owed fees", err));
  }, [load]);

  async function settle() {
    setBusy(true);
    setStatus(null);
    try {
      if (freighterAvailable !== true) {
        throw Object.assign(new Error(FREIGHTER_REQUIRED_TEXT), { handled: true });
      }

      const created = await fetch(`${API_BASE}/fees/settlements`, { method: "POST" });
      const body = await created.json().catch(() => ({}));
      if (!created.ok) throw Object.assign(new Error(describeFailure(body)), { handled: true });

      try {
        verifySettlementXdr(
          body.unsigned_xdr,
          { source: address, feeAccount: platformFeeAccount(), networkPassphrase: NETWORK_PASSPHRASE },
          totals ?? [],
          { backendPassphrase: body.network_passphrase },
        );
      } catch (err) {
        throw Object.assign(
          new Error(err instanceof Error ? err.message : "The fee payment couldn't be verified. Nothing was signed."),
          { handled: true },
        );
      }

      setStatus({ text: "Approve the fee payment in your wallet…", error: false });
      const { default: freighterApi } = await import("@stellar/freighter-api");
      const signed = await freighterApi.signTransaction(body.unsigned_xdr, {
        networkPassphrase: NETWORK_PASSPHRASE,
        address,
      });
      if (signed.error || !signed.signedTxXdr) {
        throw Object.assign(new Error("The wallet didn't sign the fee payment."), { handled: true });
      }

      setStatus({ text: "Sending the fee payment…", error: false });
      const submitted = await fetch(`${API_BASE}/fees/settlements/${body.settlement_id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signed_xdr: signed.signedTxXdr }),
      });
      const result = await submitted.json().catch(() => ({}));
      if (!submitted.ok) throw Object.assign(new Error(describeFailure(result)), { handled: true });

      setSettledAt(formatUtcTimestamp(new Date().toISOString()));
      setStatus({ text: "Fees settled. Thank you.", error: false });
      await load().catch((refreshErr) => {
        console.warn("[konfirm fees] totals refresh failed after successful settlement", refreshErr);
      });
    } catch (err) {
      reportError(err, { tags: { area: "fee-settlement", action: "settle" } });
      setStatus({
        text: err instanceof Error && (err as Error & { handled?: boolean }).handled
          ? err.message
          : "Something went wrong settling fees. Please try again.",
        error: true,
      });
    } finally {
      setBusy(false);
    }
  }

  const statusLine = status && (
    <div role="status" className={`status${status.error ? " error" : ""}`}>{status.text}</div>
  );
  const settledLine = settledAt && <div className="sub">Settled at {settledAt}</div>;

  if (!totals || totals.length === 0) {
    // Nothing owed and nothing settled this session: stay hidden. After a full
    // settlement the refreshed totals are empty too, but the merchant still
    // needs to see the confirmation, so keep the card (minus the button).
    if (!settledAt) return null;
    return (
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="merchant-label">Platform fees owed</div>
        {statusLine}
        {settledLine}
      </div>
    );
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="merchant-label">Platform fees owed</div>
      <div className="sub" style={{ marginBottom: 8 }}>
        {totals.map((t) => (
          <div key={`${t.asset_code}:${t.asset_issuer ?? ""}`}>
            {t.amount} {t.asset_code} <small>across {t.payments} payment{t.payments === 1 ? "" : "s"}</small>
          </div>
        ))}
      </div>
      {freighterAvailable === false ? (
        <div className="status error">
          {FREIGHTER_REQUIRED_MESSAGE}
        </div>
      ) : (
        <>
          {/* Clickable before the availability check resolves: settle() itself
              refuses with the install prompt unless Freighter is confirmed. */}
          <button type="button" className="primary" disabled={busy} onClick={settle}>
            Settle fees
          </button>
          {statusLine}
          {settledLine}
        </>
      )}
    </div>
  );
}
