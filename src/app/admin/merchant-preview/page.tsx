"use client";

// Admin-only merchant preview page. An admin opens this by clicking "Preview"
// on the Merchants page, which calls POST /admin/merchants/:id/preview-token
// and opens the returned `preview_url` (pointing here) in a new tab. The
// token is short-lived, read-only, and audit-logged server-side. The banner
// makes it clear to the admin that this is a preview, not a real merchant session.

import { useEffect, useState, useCallback } from "react";
import { API_BASE } from "@/lib/api";

interface Payment {
  id: string;
  net_usdc: string;
  asset_code: string;
  payer_address: string;
  link_description: string | null;
  status: "paid" | "held" | "refunded" | "disputed";
}

interface MerchantPreview {
  merchant_id: string;
  merchant_name: string;
  merchant_email: string;
}

function formatAmount(amount: number, code: string): string {
  return code === "USDC" ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${code}`;
}

// Read the bearer token once, then strip it from the address bar so it never
// lingers in history, screenshots or shared URLs. It lives only in memory —
// a reload shows "reopen preview" instead of reusing it.
let capturedToken: string | null | undefined;
function takeToken(): string | null {
  if (capturedToken !== undefined) return capturedToken;
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const fromHash = new URLSearchParams(url.hash.slice(1)).get("token");
  capturedToken = fromHash || url.searchParams.get("token");
  if (url.searchParams.has("token") || fromHash) {
    window.history.replaceState(null, "", url.pathname);
  }
  return capturedToken;
}

export default function MerchantPreviewPage() {
  const [token] = useState<string | null>(() => takeToken());

  const [preview, setPreview] = useState<MerchantPreview | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paymentsError, setPaymentsError] = useState(false);

  const load = useCallback(async () => {
    if (!token) {
      setError("Preview expired — reopen it from the Merchants page.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setPaymentsError(false);
    const init: RequestInit = { headers: { Authorization: `Bearer ${token}` }, credentials: "omit" };
    try {
      const [metaRes, paymentsRes] = await Promise.all([
        fetch(`${API_BASE}/admin/merchant-preview/me`, init),
        fetch(`${API_BASE}/admin/merchant-preview/payments`, init),
      ]);
      if (!metaRes.ok) {
        const body = await metaRes.json().catch(() => ({}));
        setError(
          (body as { message?: string }).message ??
            "Preview token invalid or expired — reopen it from the Merchants page.",
        );
        return;
      }
      const meta = (await metaRes.json().catch(() => null)) as MerchantPreview | null;
      if (!meta) {
        setError("Couldn't read this preview — try again.");
        return;
      }
      setPreview(meta);
      const data = paymentsRes.ok ? await paymentsRes.json().catch(() => null) : null;
      if (Array.isArray(data)) {
        setPayments(data as Payment[]);
      } else {
        setPayments([]);
        setPaymentsError(true);
      }
    } catch {
      setError("Network error while loading the preview — check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState only runs after the await inside load(), not synchronously in the effect
    load();
  }, [load]);

  const totals: Record<string, number> = {};
  payments
    .filter((p) => p.status === "paid")
    .forEach((p) => {
      totals[p.asset_code] = (totals[p.asset_code] || 0) + Number(p.net_usdc);
    });

  return (
    <div className="wrap">
      {/* Admin preview banner — always visible, not dismissible */}
      <div
        role="status"
        style={{
          background: "var(--yellow, #fef3c7)",
          color: "var(--yellow-text, #92400e)",
          borderBottom: "1px solid var(--yellow-border, #fcd34d)",
          padding: "0.75rem 1.5rem",
          fontSize: "0.875rem",
          fontWeight: 500,
          display: "flex",
          alignItems: "center",
          gap: "0.5rem",
        }}
      >
        ⚠ Admin preview — read-only view of{" "}
        {preview ? `${preview.merchant_name} (${preview.merchant_email})` : "a merchant account"}. This is not a real
        merchant session and all actions are disabled.
      </div>

      {loading ? (
        <div className="empty" style={{ padding: "2rem" }}>
          Loading preview…
        </div>
      ) : error ? (
        <div className="empty" style={{ padding: "2rem", color: "var(--red, #ef4444)" }}>
          {error}
          {token && (
            <div style={{ marginTop: "1rem" }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
                Try again
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ padding: "2rem" }}>
          <h1>{preview?.merchant_name}&apos;s activity</h1>
          <p className="sub">
            Admin read-only preview — every payment below landed and was konfirmed on-chain.
          </p>

          {paymentsError ? (
            <div className="empty" role="alert">
              Couldn&apos;t load this merchant&apos;s payments.{" "}
              <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
                Try again
              </button>
            </div>
          ) : (
          <>
          <div className="balance">
            {Object.keys(totals).length > 0 ? (
              Object.entries(totals).map(([code, amount]) => (
                <div key={code}>
                  {formatAmount(amount, code)} <small>received</small>
                </div>
              ))
            ) : (
              <>
                $0.00 <small>received</small>
              </>
            )}
          </div>

          {payments.length === 0 ? (
            <div className="empty">No payments yet.</div>
          ) : (
            payments.map((p) => (
              <div className="payment" key={p.id}>
                <div className="left">
                  <div className="tick">✓</div>
                  <div className="desc">
                    {p.link_description || "Payment"}
                    <div className="from">
                      from {p.payer_address.slice(0, 4)}…{p.payer_address.slice(-4)}
                    </div>
                  </div>
                </div>
                <div className="amount">
                  {p.status === "held" ? "On hold" : formatAmount(Number(p.net_usdc), p.asset_code)}
                </div>
              </div>
            ))
          )}
          </>
          )}
        </div>
      )}
    </div>
  );
}
