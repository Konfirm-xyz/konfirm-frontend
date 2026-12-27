"use client";

import { useCallback, useEffect, useState } from "react";
import freighterApi from "@stellar/freighter-api";
import { reportError } from "@/lib/report-error";
import { NETWORK_PASSPHRASE } from "@/lib/network";

const API_BASE = "/api/backend";

export interface TreasuryStatus {
  contract_id: string;
  signers: string[];
  threshold: string;
  usdc_balance: string;
  reachable: boolean;
  wired_into_checkout: boolean;
}

export interface Settlement {
  id: string;
  merchant_address: string;
  amount_usdc: string;
  status: string;
  approvals_count: number;
  tx_hash?: string | null;
}

function parseThreshold(threshold: string): number {
  const match = threshold.match(/^(\d+)\s*-?\s*of\s*-?\s*(\d+)$/i);
  if (match) return Number(match[1]);
  const numeric = Number(threshold);
  return Number.isFinite(numeric) ? numeric : Number.POSITIVE_INFINITY;
}

export default function AdminTreasuryPage() {
  const [status, setStatus] = useState<TreasuryStatus | null>(null);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [actingAs, setActingAs] = useState("");
  const [merchantAddress, setMerchantAddress] = useState("");
  const [amountUsdc, setAmountUsdc] = useState("");

  const load = useCallback(async () => {
    try {
      const [statusRes, settlementsRes] = await Promise.all([
        fetch(`${API_BASE}/admin/treasury/status`),
        fetch(`${API_BASE}/admin/treasury/settlements`),
      ]);
      if (!statusRes.ok) throw new Error(`status ${statusRes.status}`);
      if (!settlementsRes.ok) throw new Error(`settlements ${settlementsRes.status}`);
      setStatus(await statusRes.json());
      setSettlements(await settlementsRes.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load treasury data");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() only sets state after awaiting the fetches
    void load();
  }, [load]);

  async function handlePropose(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const normalizedAmount = amountUsdc.trim();
    const numericAmount = Number(normalizedAmount);
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalizedAmount) || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Enter a valid amount greater than zero.");
      return;
    }
    if (!window.confirm(`Propose a settlement of ${normalizedAmount} USDC to ${merchantAddress}?`)) return;
    setBusyAction("propose");
    try {
      const proposeRes = await fetch(`${API_BASE}/admin/treasury/settlements/propose`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acting_as: actingAs, merchant_address: merchantAddress, amount_usdc: normalizedAmount }),
      });
      if (!proposeRes.ok) throw new Error(`propose ${proposeRes.status}`);
      const proposal = await proposeRes.json();
      let signed: Awaited<ReturnType<typeof freighterApi.signTransaction>>;
      try {
        if (proposal.network_passphrase !== NETWORK_PASSPHRASE) {
          setError("The proposal is for a different Stellar network. Nothing was signed.");
          return;
        }
        signed = await freighterApi.signTransaction(proposal.unsigned_xdr, {
          networkPassphrase: NETWORK_PASSPHRASE,
          address: actingAs,
        });
      } catch (err) {
        reportError(err, { area: "admin-treasury", action: "propose" });
        setError("Couldn't reach your wallet — make sure Freighter is installed and unlocked.");
        return;
      }
      if (signed.error || !signed.signedTxXdr) {
        setError("The wallet didn't sign the proposal. Nothing was submitted.");
        return;
      }
      const submitRes = await fetch(`${API_BASE}/admin/treasury/settlements/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ build_token: proposal.build_token, signed_xdr: signed.signedTxXdr }),
      });
      if (!submitRes.ok) throw new Error(`submit ${submitRes.status}`);
      const submitted = await submitRes.json();
      setNotice(`Settlement #${submitted.onchain_settlement_id} proposed (tx ${submitted.tx_hash}).`);
      await load();
    } catch (err) {
      reportError(err, { area: "admin-treasury", action: "propose" });
      setError(err instanceof Error ? err.message : "Failed to propose settlement");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApprove(row: Settlement) {
    setError(null);
    setNotice(null);
    setBusyAction(`approve-${row.id}`);
    try {
      const res = await fetch(`${API_BASE}/admin/treasury/settlements/${row.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acting_as: actingAs }),
      });
      if (!res.ok) throw new Error(`approve ${res.status}`);
      await load();
    } catch (err) {
      reportError(err, { area: "admin-treasury", action: "approve" });
      setError(err instanceof Error ? err.message : "Failed to approve settlement");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExecute(row: Settlement) {
    setError(null);
    setNotice(null);
    if (
      !window.confirm(
        `This sends ${row.amount_usdc} USDC from the treasury to ${row.merchant_address} on-chain and cannot be reversed.`,
      )
    ) {
      return;
    }
    setBusyAction(`execute-${row.id}`);
    try {
      const res = await fetch(`${API_BASE}/admin/treasury/settlements/${row.id}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acting_as: actingAs }),
      });
      if (!res.ok) throw new Error(`execute ${res.status}`);
      await load();
    } catch (err) {
      reportError(err, { area: "admin-treasury", action: "execute" });
      setError(err instanceof Error ? err.message : "Failed to execute settlement");
    } finally {
      setBusyAction(null);
    }
  }

  const threshold = status ? parseThreshold(status.threshold) : Number.POSITIVE_INFINITY;

  return (
    <main className="mx-auto max-w-5xl space-y-8 p-6">
      <h1 className="text-2xl font-semibold">Treasury</h1>

      {error && <p role="alert" className="text-red-600">{error}</p>}
      {notice && <p className="text-green-700">{notice}</p>}

      {status && (
        <section className="space-y-2 rounded border p-4">
          <h2 className="text-lg font-medium">Treasury status</h2>
          <p>Contract: {status.contract_id}</p>
          <p>Threshold: {status.threshold}</p>
          <p>USDC balance: {status.usdc_balance}</p>
          <p>Reachable: {status.reachable ? "yes" : "no"}</p>
          <p>Wired into checkout: {status.wired_into_checkout ? "yes" : "no"}</p>
        </section>
      )}

      <section className="space-y-4 rounded border p-4">
        <h2 className="text-lg font-medium">Propose settlement</h2>
        <form onSubmit={handlePropose} className="space-y-3">
          <div>
            <label htmlFor="acting-as">Acting as</label>
            <input
              id="acting-as"
              value={actingAs}
              onChange={(e) => setActingAs(e.target.value)}
              className="block w-full rounded border p-2"
            />
          </div>
          <div>
            <label htmlFor="merchant-address">Merchant address</label>
            <input
              id="merchant-address"
              value={merchantAddress}
              onChange={(e) => setMerchantAddress(e.target.value)}
              className="block w-full rounded border p-2"
            />
          </div>
          <div>
            <label htmlFor="amount-usdc">Amount (USDC)</label>
            <input
              id="amount-usdc"
              value={amountUsdc}
              onChange={(e) => setAmountUsdc(e.target.value)}
              className="block w-full rounded border p-2"
            />
          </div>
          <button type="submit" disabled={busyAction !== null} className="rounded bg-black px-4 py-2 text-white">
            Propose
          </button>
        </form>
      </section>

      <section className="space-y-4 rounded border p-4">
        <h2 className="text-lg font-medium">Settlements</h2>
        <table className="w-full text-left">
          <thead>
            <tr>
              <th>ID</th>
              <th>Merchant</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Approvals</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {settlements.map((row) => {
              const isPending = row.status === "pending";
              const canExecute = isPending && row.approvals_count >= threshold;
              return (
                <tr key={row.id}>
                  <td>{row.id}</td>
                  <td>{row.merchant_address}</td>
                  <td>{row.amount_usdc}</td>
                  <td>{row.status}</td>
                  <td>{row.approvals_count}</td>
                  <td className="space-x-2">
                    {isPending && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleApprove(row)}
                        className="rounded border px-3 py-1"
                      >
                        Approve
                      </button>
                    )}
                    {canExecute && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => handleExecute(row)}
                        className="rounded border px-3 py-1"
                      >
                        Execute
                      </button>
                    )}
                    {!isPending && <span>—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </main>
  );
}
