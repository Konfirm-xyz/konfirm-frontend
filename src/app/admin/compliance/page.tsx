"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, apiPost } from "@/lib/api";
import { reportError } from "@/lib/report-error";
import { formatUtcTimestamp } from "@/lib/format";

interface BlockedAddress {
  id: string;
  stellar_address: string;
  reason: string;
  blocked_at: string;
}

const REASON_MAX_LENGTH = 500;
const STELLAR_ADDRESS_RE = /^G[A-Z2-7]{55}$/;

function formatDate(iso: string): string {
  return formatUtcTimestamp(iso);
}

function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export default function AdminCompliancePage() {
  const [blocked, setBlocked] = useState<BlockedAddress[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [newAddress, setNewAddress] = useState("");
  const [newReason, setNewReason] = useState("");
  const [blocking, setBlocking] = useState(false);
  const [blockError, setBlockError] = useState("");

  async function load() {
    const result = await apiFetch<BlockedAddress[]>("/admin/compliance/blocked-addresses");
    if (result.ok && result.data) {
      setBlocked(result.data);
      setLoadError(false);
    } else {
      setLoadError(true);
    }
    setLoading(false);
  }

  useEffect(() => {
    (async () => {
      await load();
    })();
  }, []);

  async function handleBlock(e: FormEvent) {
    e.preventDefault();
    if (blocking) return;
    const address = newAddress.trim().toUpperCase();
    const reason = newReason.trim();
    if (!STELLAR_ADDRESS_RE.test(address)) {
      setBlockError("Enter a valid Stellar address (G followed by 55 characters).");
      return;
    }
    if (!reason) {
      setBlockError("A reason is required.");
      return;
    }
    if (reason.length > REASON_MAX_LENGTH) {
      setBlockError(`Reason must be ${REASON_MAX_LENGTH} characters or fewer (was ${reason.length}).`);
      return;
    }
    if (!window.confirm(`Block ${address}? Payments from this address will be held for review.`)) return;

    setBlocking(true);
    setBlockError("");
    const result = await apiPost("/admin/compliance/blocked-addresses", { stellar_address: address, reason });
    if (result.ok) {
      setNewAddress("");
      setNewReason("");
      await load();
    } else {
      reportError("admin.compliance.block", { message: result.message });
      setBlockError(result.message || "Could not block this address.");
    }
    setBlocking(false);
  }

  async function handleUnblock(entry: BlockedAddress) {
    if (!window.confirm(`Unblock ${entry.stellar_address}?`)) return;

    const reason = window.prompt(
      `Reason (optional, shown in the activity log, max ${REASON_MAX_LENGTH} chars):`,
      ""
    );
    if (reason === null) return;
    if (reason.trim().length > REASON_MAX_LENGTH) {
      setError(`Reason must be ${REASON_MAX_LENGTH} characters or fewer (was ${reason.trim().length}).`);
      return;
    }

    setPendingId(entry.id);
    setError("");
    const result = await apiFetch(`/admin/compliance/blocked-addresses/${entry.id}`, {
      method: "DELETE",
      body: JSON.stringify({ reason: reason.trim() || undefined }),
    });
    if (result.ok) {
      await load();
    } else {
      reportError("admin.compliance.unblock", { entryId: entry.id, message: result.message });
      setError(result.message || "Could not unblock this address.");
    }
    setPendingId(null);
  }

  return (
    <div>
      <h1>Compliance</h1>

      <div className="admin-section">
        <h2>Block an address</h2>
        <form onSubmit={handleBlock} className="admin-inline-form" noValidate>
          <div className="field">
            <label htmlFor="block-address">Stellar address</label>
            <input
              id="block-address"
              type="text"
              placeholder="G…"
              autoComplete="off"
              spellCheck={false}
              required
              maxLength={56}
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="block-reason">Reason</label>
            <input
              id="block-reason"
              type="text"
              required
              maxLength={REASON_MAX_LENGTH}
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
            />
          </div>
          <button type="submit" className="primary" disabled={blocking}>
            {blocking ? "Blocking…" : "Block"}
          </button>
        </form>
        {blockError && <div className="form-error" role="alert">{blockError}</div>}
      </div>

      <div className="admin-section">
        {loading ? (
          <LoadingSpinner />
        ) : loadError ? (
          <div className="empty">Could not load blocked addresses — try again.</div>
        ) : blocked.length === 0 ? (
          <div className="empty">No blocked addresses.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">Address</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Blocked (UTC)</th>
                  <th scope="col"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {blocked.map((entry) => (
                  <tr key={entry.id}>
                    <td className="mono">{shortAddress(entry.stellar_address)}</td>
                    <td>{entry.reason}</td>
                    <td>{formatDate(entry.blocked_at)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={pendingId === entry.id}
                        onClick={() => handleUnblock(entry)}
                      >
                        {pendingId === entry.id ? "Unblocking…" : "Unblock"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </div>
  );
}
