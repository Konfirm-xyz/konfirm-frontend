"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { API_BASE } from "@/lib/api";
import { useRequireAuth } from "@/lib/useAuth";
import { reportError } from "@/lib/report-error";
import { useBeforeUnload } from "@/lib/use-before-unload";

type Currency = "XLM" | "USDC";
type View = "form" | "progress" | "success";

// Upper bound on how long we wait for the merchant to finish the anchor's
// SEP-24 form while the withdrawal sits in `incomplete`.
const INCOMPLETE_TIMEOUT_MS = 15 * 60 * 1000;

interface Merchant {
  stellar_base_address: string | null;
}

const STATUS_COPY: Record<string, [string, string]> = {
  incomplete: ["Waiting for you to finish the form…", "Complete the details in the partner form window."],
  pending_user_transfer_start: ["Confirm the transfer in your wallet…", ""],
  pending_anchor: ["Your cash-out is processing…", "The partner is handling the transfer."],
  pending_external: ["Your cash-out is processing…", "The partner is handling the transfer."],
  pending_stellar: ["Sending your cash-out…", ""],
  pending_user: ["Action needed…", "Check the partner form window for a next step."],
  on_hold: ["Your cash-out is on hold…", "The partner may need more information."],
};

// Curated, user-actionable validation codes whose backend `message` is safe
// to surface verbatim. Anything else falls back to a generic message so we
// never leak raw backend text (see #41) while still showing specific,
// self-correctable errors like amount-out-of-range (see #95).
const SAFE_ERROR_CODES = new Set([
  "amount_below_minimum",
  "amount_above_maximum",
  "amount_out_of_range",
  "invalid_amount",
  "amount_limit_exceeded",
]);

function friendlyMessage(err: unknown): string {
  const code = (err as { code?: unknown })?.code;
  const msg = String((err as Error)?.message || err || "");
  const lower = msg.toLowerCase();
  if (lower.includes("freighter") || lower.includes("wallet")) {
    return "We couldn't connect to your wallet. Make sure Freighter is installed and unlocked, then try again.";
  }
  if (lower.includes("declined") || lower.includes("rejected")) {
    return "You'll need to approve the signature in your wallet to continue.";
  }
  if (typeof code === "string" && SAFE_ERROR_CODES.has(code) && msg) {
    return msg;
  }
  return "Something didn't go through with the cash-out partner. Please try again.";
}

export default function CashoutPage() {
  const { data: merchant, resolved } = useRequireAuth<Merchant>({
    meEndpoint: "/auth/me",
    loginPath: "/login",
    select: (body) => (body as { merchant: Merchant }).merchant,
  });
  const [currency, setCurrency] = useState<Currency>("XLM");
  const [view, setView] = useState<View>("form");
  const [status, setStatus] = useState("");
  const [stage, setStage] = useState("");
  const [hint, setHint] = useState("");
  const [formUrl, setFormUrl] = useState("");
  const [starting, setStarting] = useState(false);
  const [freighterAvailable, setFreighterAvailable] = useState<boolean | null>(null);

  const merchantAddress = useRef<string | null>(null);
  const cancelled = useRef(false);
  const paymentSubmitted = useRef(false);
  const signingInFlight = useRef(false);
  const inFlight = useRef(false);
  useBeforeUnload(signingInFlight);

  useEffect(() => {
    import("@stellar/freighter-api").then(({ default: freighterApi }) => freighterApi.isConnected()).then((res) => {
      setFreighterAvailable(!res.error && res.isConnected !== false);
    }).catch(() => {
      setFreighterAvailable(false);
    });
  }, []);

  // Ref mutation (not React state) in response to an external value
  // arriving — the one part of the original effect that's genuinely
  // syncing with an outside system, not deriving UI. The "no address on
  // file" message below is computed at render time instead of via
  // setState in this effect, which would otherwise trigger an avoidable
  // cascading render.
  useEffect(() => {
    if (merchant?.stellar_base_address) {
      merchantAddress.current = merchant.stellar_base_address;
    }
  }, [merchant]);

  // Stop any in-flight polling when the component unmounts (e.g. the user
  // navigates away mid cash-out) so no further requests or state updates
  // happen after unmount.
  useEffect(() => {
    return () => {
      cancelled.current = true;
    };
  }, []);
  const missingAddressStatus =
    merchant && !merchant.stellar_base_address ? "Add a Stellar address to your account before cashing out." : "";

  function showProgress(s: string, h = "") {
    setView("progress");
    setStage(s);
    setHint(h);
  }

  function showFormError(msg: string) {
    inFlight.current = false;
    setView("form");
    setStatus(msg);
    setStarting(false);
  }

  async function sendWithdrawalPayment(token: string, id: string) {
    if (cancelled.current) return;
    showProgress("Preparing the transfer…");
    const prepRes = await fetch(`${API_BASE}/withdrawals/prepare-payment`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currency, token, id }),
    });
    if (cancelled.current) return;
    const prep = await prepRes.json();
    if (cancelled.current) return;
    if (!prepRes.ok) throw Object.assign(new Error(prep.message || "could not prepare the transfer"), { code: prep.code });

    if (!merchantAddress.current) throw new Error("no Stellar address on file");
    showProgress("Approve the transfer in your wallet…");
    const { default: freighterApi } = await import("@stellar/freighter-api");
    signingInFlight.current = true;
    try {
      const signed = await freighterApi.signTransaction(prep.xdr, {
        networkPassphrase: prep.network_passphrase,
        address: merchantAddress.current,
      });
      if (cancelled.current) return;
      if (signed.error) throw new Error(signed.error);

      showProgress("Sending your cash-out…");
      const submitRes = await fetch(`${API_BASE}/withdrawals/submit-tx`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ xdr: signed.signedTxXdr }),
      });
      if (cancelled.current) return;
      const submitResult = await submitRes.json();
      if (cancelled.current) return;
      if (!submitRes.ok) {
        const codes = submitResult.extras?.result_codes;
        throw new Error(codes ? JSON.stringify(codes) : submitResult.title || submitResult.message || "submission failed");
      }
    } finally {
      signingInFlight.current = false;
    }
  }

  async function pollStatus(token: string, id: string) {
    let incompleteSince: number | null = null;
    while (!cancelled.current) {
      const res = await fetch(`${API_BASE}/withdrawals/status?token=${encodeURIComponent(token)}&id=${encodeURIComponent(id)}`);
      if (cancelled.current) return;
      const txn = await res.json().catch(() => ({}));
      if (cancelled.current) return;
      if (!res.ok) {
        showFormError(friendlyMessage(Object.assign(new Error(txn.message), { code: txn.code })));
        return;
      }

      if (txn.status === "completed") {
        setView("success");
        return;
      }
      if (["error", "expired", "refunded"].includes(txn.status)) {
        showFormError("The cash-out partner could not complete this one. Please try again.");
        return;
      }

      if (txn.status === "incomplete") {
        if (incompleteSince === null) incompleteSince = Date.now();
        if (Date.now() - incompleteSince > INCOMPLETE_TIMEOUT_MS) {
          showFormError("The partner form wasn't completed in time. Start the cash-out again to get a new form.");
          return;
        }
      } else {
        incompleteSince = null;
      }

      if (txn.status === "pending_user_transfer_start" && !paymentSubmitted.current) {
        paymentSubmitted.current = true;
        try {
          await sendWithdrawalPayment(token, id);
          if (cancelled.current) return;
        } catch (err) {
          if (cancelled.current) return;
          reportError(err, { tags: { flow: "cashout", stage: "withdrawal_payment" } });
          showFormError(friendlyMessage(err));
          return;
        }
      }

      if (cancelled.current) return;
      const copy = STATUS_COPY[txn.status] ?? ["Working on it…", ""];
      showProgress(copy[0], copy[1]);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }

  async function handleStart() {
    if (inFlight.current || missingAddressStatus) return;
    inFlight.current = true;
    setStarting(true);
    paymentSubmitted.current = false;
    cancelled.current = false;
    setFormUrl("");
    try {
      setStatus("Connecting your wallet…");
      const { default: freighterApi } = await import("@stellar/freighter-api");
      const conn = await freighterApi.isConnected();
      if (conn.error || conn.isConnected === false) {
        throw new Error("freighter wallet not available");
      }
      const addrRes = await freighterApi.getAddress();
      if (addrRes.error || !addrRes.address) {
        throw new Error(addrRes.error || "could not read wallet address");
      }
      merchantAddress.current = addrRes.address;

        throw new Error("freighter not available");
      }
      const addrRes = await freighterApi.getAddress();
      if (addrRes.error || !addrRes.address) {
        throw new Error(addrRes.error || "wallet address unavailable");
      }
      const address = addrRes.address;
      setStatus("Starting your cash-out…");
      const startRes = await fetch(`${API_BASE}/withdrawals/start`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency, account: addrRes.address }),
      });
      const startBody = await startRes.json().catch(() => ({}));
      if (!startRes.ok) {
        throw Object.assign(new Error(startBody.message || "could not start the cash-out"), { code: startBody.code });
      }

      if (startBody.url) {
        window.open(startBody.url, "konfirm-cashout", "width=460,height=700,noopener,noreferrer");
      }

      showProgress("Waiting for the cash-out partner…");
      await pollStatus(startBody.token, startBody.id);
    } catch (err) {
      if (cancelled.current) return;
        body: JSON.stringify({ currency, account: address }),
      });
      const startBody = await startRes.json();
      if (!startRes.ok) {
        throw Object.assign(new Error(startBody.message || "could not start the cash-out"), { code: startBody.code });
      }
      const tokenRes = await fetch(`${API_BASE}/withdrawals/token`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: startBody.id }),
      });
      const tokenBody = await tokenRes.json();
      if (!tokenRes.ok) {
        throw Object.assign(new Error(tokenBody.message || "could not authorize the cash-out"), { code: tokenBody.code });
      }
      const popup = window.open(startBody.url, "konfirm-cashout", "width=460,height=700");
      if (!popup) {
        showFormError("Your browser blocked the popup. Please allow popups for this site and try again.");
        return;
      }
      pollStatus(tokenBody.token, startBody.id);
      if (cancelled.current) return;
      const start = await startRes.json();
      if (cancelled.current) return;
      if (!startRes.ok) throw Object.assign(new Error(start.message || "could not start the cash-out"), { code: start.code });

      // The anchor's interactive (SEP-24) form. Opened as a popup, and also
      // offered as a plain link below in case the browser blocks the popup
      // (we're past the user gesture by now, so blocking is likely).
      if (start.url) {
        setFormUrl(start.url);
        window.open(start.url, "konfirm-withdraw", "width=460,height=700,noopener,noreferrer");
      }

      await pollStatus(start.token, start.id);
    } catch (err) {
      reportError(err, { tags: { flow: "cashout", stage: "start" } });
      showFormError(friendlyMessage(err));
    }
  }

  if (!resolved) {
    return (
      <main className="mx-auto max-w-xl px-4 py-16">
      <main className="mx-auto max-w-xl px-6 py-16">
        <p className="text-sm text-slate-500">Loading…</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-xl px-4 py-16">
      <h1 className="text-2xl font-semibold text-slate-900">Cash out</h1>
      <p className="mt-2 text-sm text-slate-600">
        Convert your balance to {currency} and send it to your Stellar wallet.
    <main className="mx-auto max-w-xl px-6 py-16">
      <h1 className="text-2xl font-semibold text-slate-900">Cash out</h1>
      <p className="mt-2 text-sm text-slate-600">
        Withdraw funds from your account to your Stellar wallet.
      </p>

      {view === "form" && (
        <div className="mt-8 space-y-6">
          {missingAddressStatus && (
            <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {missingAddressStatus}
            </p>
          )}
          {status && (
            <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{status}</p>
          )}
          <div>
            <label htmlFor="currency" className="block text-sm font-medium text-slate-700">
            <label className="block text-sm font-medium text-slate-700" htmlFor="currency">
              Currency
            </label>
            <select
              id="currency"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="XLM">XLM</option>
              <option value="USDC">USDC</option>
            </select>
          </div>

          {missingAddressStatus && (
            <p className="text-sm text-amber-700">{missingAddressStatus}</p>
          )}
          {freighterAvailable === false && (
            <p className="text-sm text-amber-700">
              Freighter wallet not detected. Install it to continue.
            </p>
          )}
          {status && <p className="text-sm text-red-600">{status}</p>}

          {freighterAvailable === false && (
            <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Freighter wallet not detected. Install it to continue.
            </p>
          )}
          <button
            type="button"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            onClick={handleStart}
            disabled={starting || !!missingAddressStatus}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {starting ? "Starting…" : "Start cash-out"}
          </button>
        </div>
      )}
  function handleAnother() {
    inFlight.current = false;
    setView("form");
    setStatus("");
    setStarting(false);
  }

  if (!resolved) return null;

  return (
    <div className="page-center">
      <div className="card">
        <div className="top">
          <div className="brand">
            <span className="mark">✓</span> Konfirm
          </div>
          <Link className="back" href="/activity">
            ← Activity
          </Link>
        </div>

        {view === "form" && (
          <div>
            <h1>Cash out</h1>
            <p className="sub">Convert your balance to {currency} and send it to your wallet.</p>

            <div className="currency-toggle" role="group" aria-label="Currency">
              {(["XLM", "USDC"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={currency === c}
                  className={`ctoggle${currency === c ? " active" : ""}`}
                  aria-pressed={currency === c}
                  onClick={() => setCurrency(c)}
                  disabled={starting}
                >
                  {c}
                </button>
              ))}
            </div>
            <p className="limit-note">
              Cash-outs are limited to 1–10 units per request on testnet; you&apos;ll enter the amount in the
              partner&apos;s window. EURC cash-out isn&apos;t supported yet — see the <Link href="/docs">docs</Link>.
            </p>

            {freighterAvailable === false && (
              <p className="status" role="alert">
                Freighter isn&apos;t available in this browser.{" "}
                <a href="https://www.freighter.app/" target="_blank" rel="noopener noreferrer">
                  Install Freighter
                </a>{" "}
                to continue.
              </p>
            )}

            <button
              type="button"
              className="primary"
              onClick={handleStart}
              disabled={starting || !merchant?.stellar_base_address || freighterAvailable === false}
            >
              {starting ? "Starting…" : "Start cash-out"}
            </button>

            {(status || missingAddressStatus) && (
              <p className="status" role="alert">
                {status || missingAddressStatus}
              </p>
            )}
          </div>
        )}

      {view === "progress" && (
        <div className="mt-8 space-y-2">
          <p className="text-sm font-medium text-slate-900">{stage}</p>
          {hint && <p className="text-sm text-slate-600">{hint}</p>}
          {formUrl && (
            <a
              href={formUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-sm underline"
            >
              Open the partner form
            </a>
          )}
        </div>
      )}

      {view === "success" && (
        <div className="mt-8 space-y-4">
          <p className="text-sm font-medium text-emerald-700">Cash-out complete.</p>
          <Link href="/dashboard" className="text-sm text-slate-700 underline">
          <p className="text-sm font-medium text-emerald-700">Your cash-out is complete.</p>
          <Link href="/dashboard" className="text-sm text-slate-600 underline">
            Back to dashboard
          </Link>
        </div>
      )}
    </main>
  );
}
