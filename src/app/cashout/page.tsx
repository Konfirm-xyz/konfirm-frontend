"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { API_BASE } from "@/lib/api";
import { useRequireAuth } from "@/lib/useAuth";
import { reportError } from "@/lib/report-error";
import { useBeforeUnload } from "@/lib/use-before-unload";

type Currency = "XLM" | "USDC";
type View = "form" | "progress" | "success";

interface Merchant {
  stellar_base_address: string | null;
}

const STATUS_COPY: Record<string, [string, string]> = {
  incomplete: ["Waiting for you to finish the form…", "Complete the details in the popup window."],
  pending_user_transfer_start: ["Confirm the transfer in your wallet…", ""],
  pending_anchor: ["Your cash-out is processing…", "The partner is handling the transfer."],
  pending_external: ["Your cash-out is processing…", "The partner is handling the transfer."],
  pending_stellar: ["Sending your cash-out…", ""],
  pending_user: ["Action needed…", "Check the popup window for a next step."],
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
  }

  async function pollStatus(token: string, id: string) {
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
    try {
      setStatus("Connecting your wallet…");
      const { default: freighterApi } = await import("@stellar/freighter-api");
      const access = await freighterApi.requestAccess();
      if (cancelled.current) return;
      if (access.error) throw new Error(access.error);

      showProgress("Requesting a secure sign-in…");
      const challengeRes = await fetch(`${API_BASE}/withdrawals/challenge`, { credentials: "include" });
      if (cancelled.current) return;
      const challenge = await challengeRes.json();
      if (cancelled.current) return;
      if (!challengeRes.ok) throw Object.assign(new Error(challenge.message || "could not reach the cash-out partner"), { code: challenge.code });

      if (!merchantAddress.current) throw new Error("no Stellar address on file");
      showProgress("Approve the sign-in in your wallet…");
      signingInFlight.current = true;
      const signed = await freighterApi.signTransaction(challenge.xdr, {
        networkPassphrase: challenge.network_passphrase,
        address: merchantAddress.current,
      });
      signingInFlight.current = false;
      if (cancelled.current) return;
      if (signed.error) throw new Error(signed.error);

      showProgress("Starting your cash-out…");
      const startRes = await fetch(`${API_BASE}/withdrawals/start`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currency, signed_challenge: signed.signedTxXdr }),
      });
      if (cancelled.current) return;
      const start = await startRes.json();
      if (cancelled.current) return;
      if (!startRes.ok) throw Object.assign(new Error(start.message || "could not start the cash-out"), { code: start.code });

      await pollStatus(start.token, start.id);
    } catch (err) {
      if (cancelled.current) return;
      signingInFlight.current = false;
      reportError(err, { tags: { flow: "cashout", stage: "start" } });
      showFormError(friendlyMessage(err));
    } finally {
      signingInFlight.current = false;
      if (!cancelled.current) setStarting(false);
    }
  }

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
          <div className="progress" role="status" aria-live="polite">
            <p className="stage">{stage}</p>
            {hint && <p className="hint">{hint}</p>}
          </div>
        )}

        {view === "success" && (
          <div className="success-box">
            <div className="tick" aria-hidden="true">✓</div>
            <p className="success-title">Cash-out complete.</p>
            <button type="button" className="secondary" onClick={handleAnother}>
              Start another cash-out
            </button>
            <Link className="secondary" href="/activity">
              View your activity
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
