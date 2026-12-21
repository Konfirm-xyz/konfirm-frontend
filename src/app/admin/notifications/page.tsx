"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatUtcTimestamp } from "@/lib/format";

type Severity = "critical" | "warning" | "info";

interface Notification {
  id: string;
  type: string;
  severity: Severity;
  message: string;
  created_at: string;
}

const KNOWN_SEVERITIES: readonly Severity[] = ["critical", "warning", "info"];

function isKnownSeverity(value: unknown): value is Severity {
  return typeof value === "string" && (KNOWN_SEVERITIES as readonly string[]).includes(value);
}

function severityPillClass(severity: string): string {
  switch (severity) {
    case "critical":
      return "failed";
    case "warning":
      return "held";
    case "info":
      return "active";
    default:
      // Unrecognized severity: never fall through to the success/active styling.
      return "unknown";
  }
}

const PAGE_SIZE = 50;

export default function AdminNotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    (async () => {
      const result = await apiFetch<Notification[]>(`/admin/notifications?limit=${PAGE_SIZE}&offset=0`);
      if (result.ok && result.data) {
        setItems(result.data);
        setOffset(result.data.length);
        setHasMore(result.data.length === PAGE_SIZE);
        setError(false);
      } else {
        setError(true);
      }
      setLoading(false);
    })();
  }, []);

  async function loadMore() {
    setLoadingMore(true);
    setLoadMoreError(false);
    const result = await apiFetch<Notification[]>(`/admin/notifications?limit=${PAGE_SIZE}&offset=${offset}`);
    if (result.ok && result.data) {
      setItems((prev) => [...prev, ...result.data!]);
      setOffset((prev) => prev + result.data!.length);
      setHasMore(result.data.length === PAGE_SIZE);
    } else {
      setLoadMoreError(true);
    }
    setLoadingMore(false);
  }

  const critical = items.filter((n) => n.severity === "critical").length;
  const warning = items.filter((n) => n.severity === "warning").length;
  const unknown = items.filter((n) => !isKnownSeverity(n.severity)).length;
  const partialLabel = hasMore ? `of first ${items.length} loaded` : null;

  return (
    <div>
      <h1>Notifications</h1>
      <p className="sub">
        Consequential events derived live from existing data — failed or held x402 settlements, disputed payments, stuck
        withdrawals, and compliance blocks. There is no separate event log; each row is a real record that already exists for
        its own reason. Sentry error tracking is not yet configured for this deployment, so this feed is the current
        substitute for admin-visible alerting.
      </p>

      <div className="admin-section">
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-label">Total{partialLabel ? ` (${partialLabel})` : ""}</div>
            <div className="stat-value">{error ? "—" : items.length}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Critical{partialLabel ? ` (${partialLabel})` : ""}</div>
            <div className="stat-value stat-bad">{error ? "—" : critical}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Warning{partialLabel ? ` (${partialLabel})` : ""}</div>
            <div className="stat-value">{error ? "—" : warning}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Unknown{partialLabel ? ` (${partialLabel})` : ""}</div>
            <div className="stat-value">{unknown}</div>
          </div>
        </div>
        {partialLabel && (
          <p className="hint">
            Counts reflect only the {items.length} notification{items.length === 1 ? "" : "s"} loaded so far — more may
            exist. Use &ldquo;Load more&rdquo; to widen the window.
          </p>
        )}
      </div>

      <div className="admin-section">
        {loading ? (
          <LoadingSpinner />
        ) : error ? (
          <div className="empty">Could not load notifications — try again.</div>
        ) : items.length === 0 ? (
          <div className="empty">Nothing to flag right now.</div>
        ) : (
          <>
            <ul className="activity-feed">
              {items.map((n) => (
                <li key={`${n.type}-${n.id}`}>
                  <span className="when">{formatUtcTimestamp(n.created_at)}</span>
                  <span className={`status-pill ${severityPillClass(n.severity)}`}>
                    {n.severity}
                  </span>{" "}
                  {n.message}
                </li>
              ))}
            </ul>
            <div className="pagination">
              <span className="sub">
                Showing {items.length}
                {hasMore ? "+" : ""} notification{items.length === 1 ? "" : "s"}
                {hasMore ? " — there may be more" : ""}
              </span>
              {hasMore && (
                <button type="button" className="secondary" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              )}
              {loadMoreError && (
                <p role="alert" className="hint" style={{ color: "var(--bad, #c0392b)" }}>
                  Could not load more — try again.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}