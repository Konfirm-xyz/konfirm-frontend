"use client";

import { useEffect, useState } from "react";
import { explorerTxUrl } from "@/lib/stellar-explorer";
import { formatUtcTimestamp } from "@/lib/format";

interface WithdrawalRow {
  id: string;
  user_id: string;
  amount: string;
  asset: string;
  status: string;
  anchor_tx_id: string | null;
  stellar_transaction_id?: string | null;
  network?: string | null;
  created_at: string;
}

export default function AdminWithdrawalsPage() {
  const [rows, setRows] = useState<WithdrawalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/admin/withdrawals");
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);
        const data = await res.json();
        if (!cancelled) setRows(Array.isArray(data) ? data : data.withdrawals ?? []);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load withdrawals");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Withdrawals</h1>
        <p className="text-sm text-muted-foreground">
          Cash-outs are a live proxy to Stellar&apos;s reference anchor (SEP-24 interactive flow).
        </p>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Loading withdrawals…</p>}
      {error && <p className="text-sm text-red-500">{error}</p>}

      {!loading && !error && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-3">User</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Asset</th>
                <th className="p-3">Status</th>
                <th className="p-3">Anchor Tx</th>
                <th className="p-3">Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className="border-b last:border-0">
                  <td className="p-3 font-mono text-xs">{a.user_id}</td>
                  <td className="p-3">{a.amount}</td>
                  <td className="p-3">{a.asset}</td>
                  <td className="p-3">{a.status}</td>
                  <td className="p-3">
                    {a.stellar_transaction_id ? (
                      <a
                        href={explorerTxUrl(a.stellar_transaction_id, a.network)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-blue-600 hover:underline"
                        title={a.stellar_transaction_id}
                      >
                        {a.stellar_transaction_id}
                      </a>
                    ) : a.anchor_tx_id ? (
                      <span className="font-mono text-xs" title={a.anchor_tx_id}>
                        {a.anchor_tx_id}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="p-3 text-xs text-muted-foreground">
                    {formatUtcTimestamp(a.created_at)}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-3 text-center text-muted-foreground">
                    No withdrawals found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
