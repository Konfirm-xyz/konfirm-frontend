"use client";
import LoadingSpinner from "@/components/LoadingSpinner";

import { useEffect, useRef, useState } from "react";
import { apiFetch, apiPatch } from "@/lib/api";
import { useSessionFilter } from "@/lib/use-session-filter";

type ListingStatus = "pending" | "approved" | "rejected";

interface Listing {
  id: string;
  kind: "facilitator" | "resource";
  name: string | null;
  url: string;
  description: string;
  network: string;
  scheme: string;
  contact_email: string | null;
  status: ListingStatus;
  created_at: string;
  reviewed_at: string | null;
}

const STATUS_OPTIONS: ListingStatus[] = ["pending", "approved", "rejected"];
const FILTER_VALUES = ["", ...STATUS_OPTIONS] as const;

function formatDate(iso: string | null): string {
  return iso ? new Date(iso).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—";
}

export default function AdminBazaarPage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [filter, setFilter, filterRestored] = useSessionFilter<"" | ListingStatus>(
    "admin-bazaar-filter",
    FILTER_VALUES,
    "pending"
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Monotonically increasing id for each load() call. Used to discard a
  // response that resolves after a newer request has already been issued,
  // so a slow in-flight request can never clobber the result of a faster,
  // more recent one.
  const requestIdRef = useRef(0);

  async function load(status: string, opts?: { refresh?: boolean }) {
    const requestId = ++requestIdRef.current;
    // Only the true initial load toggles `loading` (which unmounts the table
    // and resets scroll). Row-action refetches use `refreshing` so the
    // `.admin-table-wrap` scroll container stays mounted and keeps scrollTop.
    if (opts?.refresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    const result = await apiFetch<Listing[]>(status ? `/admin/bazaar-listings?status=${status}` : "/admin/bazaar-listings");
    if (requestId !== requestIdRef.current) {
      // A newer load() has been issued since this one started; drop this
      // stale response instead of overwriting fresher data.
      return;
    }
    if (result.ok && result.data) {
      setListings(result.data);
    } else {
      setListings([]);
      setError(result.ok ? "Could not load listings — try again." : result.message || "Could not load listings — try again.");
    }
    setLoading(false);
    setRefreshing(false);
  }

  useEffect(() => {
    if (!filterRestored) return;
    (async () => {
      await load(filter);
    })();
  }, [filter, filterRestored]);

  async function handleReview(listing: Listing, status: "approved" | "rejected") {
    const listingName = listing.name || listing.url;
    const confirmationMessage =
      status === "approved"
        ? `Approve "${listingName}"? This publishes the listing to the public discovery manifest (/.well-known/x402-bazaar.json), making it visible to other agents.`
        : `Reject "${listingName}"? This keeps the listing out of the public discovery manifest (/.well-known/x402-bazaar.json).`;
    if (!window.confirm(confirmationMessage)) return;

    setPendingId(listing.id);
    setActionError(null);
    const verb = status === "approved" ? "approve" : "reject";
    try {
      const result = await apiPatch(`/admin/bazaar-listings/${listing.id}/status`, { status });
      if (!result.ok) {
        setActionError(result.message || `Could not ${verb} listing — try again.`);
        return;
      }
      await load(filter, { refresh: true });
    } catch {
      setActionError(`Could not ${verb} listing — check your connection and try again.`);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div>
      <h1>Bazaar</h1>
      <p className="sub">
        Third-party x402 facilitator and resource-server listings submitted via <code>POST /bazaar/listings</code>. A
        listing only appears in the public discovery manifest (<code>/.well-known/x402-bazaar.json</code>) once
        approved here — nothing is listed automatically.
      </p>

      <div className="filter-pills">
        <button
          type="button"
          className={`filter-pill ${filter === "" ? "active" : ""}`}
          aria-pressed={filter === ""}
          onClick={() => setFilter("")}
        >
          All
        </button>
        {STATUS_OPTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className={`filter-pill ${filter === s ? "active" : ""}`}
            aria-pressed={filter === s}
            onClick={() => setFilter(s)}
          >
            {s}
          </button>
        ))}
      </div>

      {actionError && (
        <div role="alert" className="empty">
          {actionError}
        </div>
      )}

      <div className="admin-section">
        {loading ? (
          <LoadingSpinner />
        ) : error ? (
          <div className="empty">{error}</div>
        ) : listings.length === 0 ? (
          <div className="empty">No listings match this filter.</div>
        ) : (
          <div className="admin-table-wrap" aria-busy={refreshing}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Name / URL</th>
                  <th>Description</th>
                  <th>Network</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th>Submitted (UTC)</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {listings.map((l) => (
                  <tr key={l.id}>
                    <td>{l.kind}</td>
                    <td>
                      {l.name && <div style={{ color: "var(--text-hi)" }}>{l.name}</div>}
                      <div className="mono">{l.url}</div>
                    </td>
                    <td>{l.description}</td>
                    <td className="mono">
                      {l.network} / {l.scheme}
                    </td>
                    <td>{l.contact_email || "—"}</td>
                    <td>
                      <span className={`status-pill ${l.status}`}>{l.status}</span>
                    </td>
                    <td>{formatDate(l.created_at)}</td>
                    <td>
                      {l.status === "pending" && (
                        <div className="button-group">
                          <button type="button" disabled={pendingId === l.id} onClick={() => handleReview(l, "approved")}>
                            Approve
                          </button>
                          <button type="button" disabled={pendingId === l.id} onClick={() => handleReview(l, "rejected")}>
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}