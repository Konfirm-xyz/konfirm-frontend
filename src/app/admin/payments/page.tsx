"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useState } from "react";
import { API_BASE, apiPatch } from "@/lib/api";
import { formatAmount, formatUtcTimestamp } from "@/lib/format";
import { reportError } from "@/lib/report-error";
import { explorerTxUrl } from "@/lib/stellar-explorer";

type PaymentStatus = "paid" | "held" | "disputed";

interface Payment {
  id: string;
  amount_usdc: string;
  asset_code: string;
  payer_address: string;
  status: PaymentStatus;
  flag_reason: string | null;
  tx_hash: string;
  created_at: string;
  merchant_name: string;
  merchant_email: string;
}

const STATUS_OPTIONS: PaymentStatus[] = ["paid", "held", "disputed"];
const REASON_MAX_LENGTH = 500;

// Why the reconciler held a payment, in plain words for the reviewer.
const FLAG_LABEL: Record<string, string> = {
  no_session: "No payment link matched",
  amount_mismatch: "Amount differs from the link",
  asset_mismatch: "Different asset from the link",
  issuer_mismatch: "Asset issuer doesn't match (possible fake token)",
  link_inactive: "Link was deactivated",
  no_fixed_amount: "Open-amount link (not checkable)",
  blocked_address: "Payer is blocked",
  fee_leg_missing: "Platform fee not included",
};

function formatDate(iso: string): string {
  return formatUtcTimestamp(iso);
}

function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

function shortHash(hash: string): string {
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

const PAGE_SIZE = 50;

export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [filter, setFilter] = useState<"" | PaymentStatus>("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [total, setTotal] = useState<number | null>(null);

  async function fetchPage(status: string, offset: number, query: string): Promise<Payment[]> {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (query) params.set("search", query);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(offset));
    const res = await fetch(`${API_BASE}/admin/payments?${params.toString()}`, { credentials: "include" });
    if (!res.ok) return [];
    const body = await res.json();
    if (Array.isArray(body)) {
      setTotal(null);
      return body;
    }
    setTotal(typeof body.total === "number" ? body.total : null);
    return Array.isArray(body.items) ? body.items : [];
  }

  async function load(status: string, query: string) {
    setLoading(true);
    setPayments(await fetchPage(status, 0, query));
    setLoading(false);
  }

  // Refetch without unmounting the table so the scroll position is preserved.
  async function refresh(status: string, query: string) {
    setRefreshing(true);
    setPayments(await fetchPage(status, 0, query));
    setRefreshing(false);
  }

  async function loadMore() {
    setLoadingMore(true);
    const next = await fetchPage(filter, payments.length, search.trim());
    setPayments((prev) => [...prev, ...next]);
    setLoadingMore(false);
  }

  useEffect(() => {
    sessionStorage.setItem("admin-payments-filter", filter);
    (async () => {
      await load(filter, search.trim());
    })();
  }, [filter, search]);

  async function changeStatus(payment: Payment, status: PaymentStatus) {
    if (status === payment.status) return;

    const flagDescription = payment.flag_reason
      ? FLAG_LABEL[payment.flag_reason] ?? payment.flag_reason
      : null;
    const consequence =
      status === "paid" && (payment.status === "disputed" || payment.status === "held")
        ? `This will clear the "${payment.status}" flag${flagDescription ? ` (${flagDescription})` : ""} and mark the payment as paid.`
        : `This will change the payment status from "${payment.status}" to "${status}".`;
    if (!window.confirm(`${consequence}\n\nAre you sure?`)) return;

    const reason = window.prompt(
      `Reason for marking this payment "${status}" (required, shown in the activity log, max ${REASON_MAX_LENGTH} chars):`,
      ""
    );
    if (reason === null) return;
    if (!reason.trim()) {
      setError("A reason is required for every payment status change.");
      return;
    }
    if (reason.trim().length > REASON_MAX_LENGTH) {
      setError(`Reason must be ${REASON_MAX_LENGTH} characters or fewer (was ${reason.trim().length}).`);
      return;
    }

    setPendingId(payment.id);
    setError("");
    const result = await apiPatch(`/admin/payments/${payment.id}/status`, { status, reason: reason.trim() });
    if (result.ok) {
      await refresh(filter, search.trim());
    } else {
      reportError("admin-payments.payment-status-change", { paymentId: payment.id, message: result.message });
      setError(result.message || "Could not update this payment.");
    }
    setPendingId(null);
  }

  const q = search.trim().toLowerCase();
  const visible = q
    ? payments.filter(
        (p) =>
          p.merchant_name.toLowerCase().includes(q) ||
          p.merchant_email.toLowerCase().includes(q) ||
          p.payer_address.toLowerCase().includes(q) ||
          p.tx_hash.toLowerCase().includes(q),
      )
    : payments;

  return (
    <div>
      <title>Payments · Konfirm Admin</title>
      <h1>Payments</h1>

      <div className="admin-inline-form">
        <div className="field">
          <label htmlFor="filter">Filter by status</label>
          <select id="filter" value={filter} onChange={(e) => setFilter(e.target.value as "" | PaymentStatus)}>
            <option value="">All</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="payments-search">Search</label>
          <input
            id="payments-search"
            type="search"
            placeholder="Merchant, payer address, or tx hash…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="admin-section">
        {loading ? (
          <LoadingSpinner stallThreshold={3000} />
        ) : error && payments.length === 0 ? (
          <div className="empty">Could not load payments — try again.</div>
        ) : visible.length === 0 ? (
          <div className="empty">
            {q
              ? "No payments match this search. Search covers all payments on the server."
              : "No payments match this filter."}
          </div>
        ) : (
          <div className="admin-table-wrap" aria-busy={refreshing}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Merchant</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Payer</th>
                  <th scope="col">Tx hash</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ color: "var(--text-hi)" }}>{p.merchant_name}</div>
                      <div className="mono">{p.merchant_email}</div>
                    </td>
                    <td className="mono">{formatAmount(p.amount_usdc, p.asset_code)}</td>
                    <td className="mono" title={p.payer_address}>{shortAddress(p.payer_address)}</td>
                    <td className="mono">
                      {p.tx_hash ? (
                        <a
                          href={explorerTxUrl(p.tx_hash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={p.tx_hash}
                        >
                          {shortHash(p.tx_hash)}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <span className={`badge badge-${p.status}`}>{p.status}</span>
                      {p.flag_reason && (
                        <div className="mono" style={{ fontSize: "0.75rem", color: "var(--text-mid)" }}>
                          {FLAG_LABEL[p.flag_reason] ?? p.flag_reason}
                        </div>
                      )}
                    </td>
                    <td className="mono">{formatDate(p.created_at)}</td>
                    <td>
                      <select
                        aria-label={`Change status for payment ${p.id}`}
                        value={p.status}
                        disabled={pendingId === p.id}
                        onChange={(e) => changeStatus(p, e.target.value as PaymentStatus)}
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error && payments.length > 0 && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        {total !== null && payments.length < total && (
          <div className="admin-load-more">
            <button type="button" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? "Loading…" : `Load more (${payments.length} of ${total})`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
