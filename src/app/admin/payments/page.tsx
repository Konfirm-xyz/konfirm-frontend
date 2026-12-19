"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useRef, useState } from "react";
import { apiGet, apiPatch } from "@/lib/api";
import { formatAmount, formatUtcTimestamp } from "@/lib/format";
import { reportError } from "@/lib/report-error";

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

  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const requestIdRef = useRef(0);
  const hasLoadedRef = useRef(false);

  type PageResult = { ok: true; items: Payment[]; total: number | null } | { ok: false; message: string };

  async function fetchPage(status: string, offset: number, query: string): Promise<PageResult> {
    try {
      const result = await apiGet<Payment[] | { items?: Payment[]; total?: number }>("/admin/payments", {
        status: status || undefined,
        search: query || undefined,
        limit: PAGE_SIZE,
        offset,
      });
      if (!result.ok) return { ok: false, message: result.message };
      const body = result.data;
      if (Array.isArray(body)) return { ok: true, items: body, total: null };
      if (!body || typeof body !== "object") return { ok: false, message: "Unexpected response from server." };
      return {
        ok: true,
        items: Array.isArray(body.items) ? body.items : [],
        total: typeof body.total === "number" ? body.total : null,
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Network error." };
    }
  }

  // Reload the first page. The initial load shows the spinner; later reloads
  // (search/filter/after an action) keep the table mounted. A request id
  // guard drops responses that resolve after a newer request was started.
  async function reload(status: string, query: string) {
    const id = ++requestIdRef.current;
    if (hasLoadedRef.current) setRefreshing(true);
    else setLoading(true);
    const result = await fetchPage(status, 0, query);
    if (id !== requestIdRef.current) return;
    if (result.ok) {
      setPayments(result.items);
      setTotal(result.total);
      setLoadError(false);
    } else {
      reportError("admin-payments.load", { message: result.message });
      setPayments([]);
      setTotal(null);
      setLoadError(true);
    }
    setLoadMoreError("");
    hasLoadedRef.current = true;
    setLoading(false);
    setRefreshing(false);
  }

  async function loadMore() {
    const id = requestIdRef.current;
    setLoadingMore(true);
    setLoadMoreError("");
    const result = await fetchPage(filter, payments.length, debouncedSearch);
    if (id === requestIdRef.current) {
      if (result.ok) {
        setPayments((prev) => [...prev, ...result.items]);
        setTotal(result.total);
      } else {
        setLoadMoreError(result.message || "Could not load more payments.");
      }
    }
    setLoadingMore(false);
  }

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    sessionStorage.setItem("admin-payments-filter", filter);
    (async () => {
      await reload(filter, debouncedSearch);
    })();
  }, [filter, debouncedSearch]);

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
      await reload(filter, debouncedSearch);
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
        ) : loadError ? (
          <div className="empty" role="alert">
            Could not load payments.{" "}
            <button type="button" className="btn btn-ghost" disabled={refreshing} onClick={() => reload(filter, debouncedSearch)}>
              Try again
            </button>
          </div>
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
                          href={`https://stellar.expert/explorer/public/tx/${encodeURIComponent(p.tx_hash)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={p.tx_hash}
                        >
                          {shortHash(p.tx_hash)}
                        </a>
                      ) : (
                        <span style={{ color: "var(--text-lo)" }}>—</span>
                      )}
                    </td>
                    <td>
                      <span className={`status-pill ${p.status}`}>{p.status}</span>
                      {p.flag_reason && (
                        <div style={{ color: "var(--text-lo)", fontSize: 12, marginTop: 4 }}>
                          {FLAG_LABEL[p.flag_reason] ?? p.flag_reason}
                        </div>
                      )}
                    </td>
                    <td>{formatDate(p.created_at)}</td>
                    <td>
                      <select
                        aria-label="Payment status"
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

        {loadMoreError && <div className="form-error" role="alert">{loadMoreError}</div>}

        {!loading && !loadError && payments.length > 0 && (total !== null ? payments.length < total : payments.length % PAGE_SIZE === 0) && (
          <div style={{ marginTop: "1rem" }}>
            <button type="button" className="btn btn-ghost" disabled={loadingMore} onClick={loadMore}>
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}
      </div>
    </div>
  );
}