"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { API_BASE, apiGet } from "@/lib/api";
import { wouldMoveForward } from "@/lib/reconciler";
import { reportError } from "@/lib/report-error";
import { formatUtcTimestamp } from "@/lib/format";
import { wouldMoveForward } from "@/lib/reconciler-cursor";

interface ReconcilerStatus {
  value: string | null;
  updated_at: string | null;
}

function formatDate(iso: string | null): string {
  return iso ? formatUtcTimestamp(iso) : "—";
}

export default function AdminReconcilerPage() {
  const [status, setStatus] = useState<ReconcilerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const inFlight = useRef(false);

  async function load() {
    setLoading(true);
    try {
      const result = await apiGet<ReconcilerStatus>("/admin/reconciler/status");
      if (result.ok && result.data && typeof result.data === "object") {
        setStatus(result.data);
        setLoadError(false);
      } else {
        setStatus(null);
        setLoadError(true);
      }
    } catch (err) {
      reportError(err, { context: "admin reconciler status load failed" });
      setStatus(null);
      setLoadError(true);
    }
    setLoading(false);
  }

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, []);

  // Without a loaded status the rewind guard can't be checked, so the form is disabled.
  const statusUnknown = loading || !status;
  const validationError = wouldMoveForward(status?.value ?? null, target.trim());

  async function handleRewind(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    if (statusUnknown || validationError || !target.trim()) return;
    if (
      !window.confirm(
        "Rewinding the reconciler cursor is a rare, deliberately manual operation. It is safe and idempotent — already-recorded payments are never duplicated — but only rewind to a known-good position, and prefer doing it while the reconciler process is stopped so it doesn't race the new cursor. Continue?",
      )
    ) {
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    setError("");
    setResult("");
    try {
      const res = await fetch(`${API_BASE}/admin/reconciler/rewind`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cursor: target.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Could not rewind the cursor.");
      setResult(`Moved from ${body.previous} to ${body.value}.`);
      setTarget("");
      await load();
    } catch (err) {
      reportError(err, { context: "admin reconciler rewind failed" });
      setError(err instanceof Error ? err.message : "Could not rewind the cursor.");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div>
      <h1>Reconciler</h1>
      <p className="sub">
        The reconciler watches Horizon and writes confirmed payments — this is its saved position. Rewinding is safe and idempotent
        (already-recorded payments are never duplicated), but it is a rare, deliberately manual operation, not a routine control.
      </p>

      <div className="admin-section">
        {loading ? (
          <LoadingSpinner />
        ) : loadError ? (
          <div className="status error" role="alert">
            Couldn&apos;t load the current cursor — rewind is disabled until it loads.{" "}
            <button type="button" className="btn btn-ghost" onClick={() => load()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="admin-status-row">
            <div>
              <div className="stat-label">Current cursor</div>
              <div className="mono">{status?.value ?? "—"}</div>
            </div>
            <div>
              <div className="stat-label">Last moved</div>
              <div className="mono">{formatDate(status?.updated_at ?? null)}</div>
            </div>
          </div>
        )}

        <form onSubmit={handleRewind} className="admin-inline-form">
          <div className="field">
            <label htmlFor="cursor">Rewind to</label>
            <input
              id="cursor"
              type="text"
              placeholder="a Horizon paging token, or 'now'"
              autoComplete="off"
              spellCheck={false}
              value={target}
              disabled={statusUnknown}
              onChange={(e) => setTarget(e.target.value)}
            />
            {validationError && target && <div className="hint" style={{ color: "var(--error)" }}>{validationError}</div>}
          </div>
          <button type="submit" className="primary" disabled={statusUnknown || submitting || !target.trim() || !!validationError}>
            Rewind
          </button>
        </form>
        {result && <div className="status">{result}</div>}
        {error && <div className="status error">{error}</div>}
      </div>
    </div>
  );
}
