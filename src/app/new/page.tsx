"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiPost } from "@/lib/api";
import { loginUrl } from "@/lib/login-url";
import { reportError } from "@/lib/report-error";
import { useRequireAuth } from "@/lib/useAuth";
import {
  CURRENCY_DECIMALS,
  CURRENCY_SYMBOLS,
  exceedsCurrencyPrecision,
  parseAmount,
  type Currency,
} from "@/lib/amount";
import ThemeToggle from "@/app/ThemeToggle";

const RECENT_LINK_KEY = "konfirm:recentLink";
const DRAFT_KEY = "konfirm:newPaymentDraft";

const COPY_FEEDBACK_MS = 4000;
const DRAFT_SAVE_DEBOUNCE_MS = 300;
// Amounts above this require an explicit confirmation before the link is created.
const LARGE_AMOUNT_THRESHOLD = 10000;

interface Merchant {
  name: string;
}

interface PaymentDraft {
  amount: string;
  currency: Currency;
  description: string;
}

function readDraft(): PaymentDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PaymentDraft>;
    const currency: Currency =
      parsed.currency === "USDC" || parsed.currency === "EURC" || parsed.currency === "XLM"
        ? parsed.currency
        : "XLM";
    return {
      amount: typeof parsed.amount === "string" ? parsed.amount : "",
      currency,
      description: typeof parsed.description === "string" ? parsed.description : "",
    };
  } catch {
    return null;
  }
}

function writeDraft(draft: PaymentDraft) {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // sessionStorage unavailable — ignore
  }
}

export default function NewPaymentPage() {
  const router = useRouter();
  const { data: merchant, resolved } = useRequireAuth<Merchant>({
    meEndpoint: "/auth/me",
    loginPath: "/login",
    select: (body) => (body as { merchant: Merchant }).merchant,
  });
  const [currency, setCurrency] = useState<Currency>("XLM");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState("");
  const [amountInvalid, setAmountInvalid] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [copyLabel, setCopyLabel] = useState("Copy");
  const [copyAnnouncement, setCopyAnnouncement] = useState("");
  const [showResult, setShowResult] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{ amountNum: number } | null>(null);
  const [justSignedUp, setJustSignedUp] = useState(false);
  const inFlight = useRef(false);
  const draftRestored = useRef(false);

  // Read ?welcome= after hydration (window.location, not useSearchParams, so
  // this statically-rendered page needs no Suspense boundary).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client-only read after hydration
    setJustSignedUp(new URLSearchParams(window.location.search).get("welcome") === "verify-email");
  }, []);

  // Restore any saved draft on mount (navigating away and back, or a
  // session-expiry re-login). sessionStorage only exists in the browser, so
  // this has to run after hydration rather than in a useState initializer.
  useEffect(() => {
    const draft = readDraft();
    if (draft) {
      /* eslint-disable react-hooks/set-state-in-effect -- one-time client-only restore after hydration */
      setAmount(draft.amount);
      setCurrency(draft.currency);
      setDescription(draft.description);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
    draftRestored.current = true;
  }, []);

  // Persist the draft (debounced) as the user types, once the initial restore has run.
  useEffect(() => {
    if (!draftRestored.current) return;
    const timer = setTimeout(() => {
      try {
        if (!amount && !description) {
          sessionStorage.removeItem(DRAFT_KEY);
          return;
        }
        const draft: PaymentDraft = { amount, currency, description };
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        // sessionStorage unavailable — ignore
      }
    }, DRAFT_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [amount, currency, description]);

  async function createLink(amountNum: number) {
    if (inFlight.current) return;

    inFlight.current = true;
    setSubmitting(true);
    try {
      const result = await apiPost<{ id: string }>("/links", {
        amount_usdc: amountNum.toFixed(CURRENCY_DECIMALS[currency]),
        currency,
        description: description.trim() || undefined,
      });
      if (!result.ok) {
        if (result.status === 401) {
          // Preserve the in-progress form so nothing is lost across re-login.
          writeDraft({ amount, currency, description });
          setStatus("Your session has expired — please log in again. Your draft has been saved.");
          router.push(loginUrl("/new"));
          return;
        }
        const bodyMessage = (result.body as { message?: unknown } | null)?.message;
        throw new Error(typeof bodyMessage === "string" ? bodyMessage : "Could not create that payment link.");
      }

      if (!result.data) {
        throw new Error("Could not create that payment link.");
      }
      const url = `${window.location.origin}/pay/${result.data.id}`;
      setLinkUrl(url);
      setShowResult(true);
      try {
        window.localStorage.setItem(RECENT_LINK_KEY, url);
      } catch {
        // localStorage may be unavailable (private mode, quota); the link is still shown.
      }
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // sessionStorage unavailable — ignore
      }
    } catch (err) {
      reportError(err, { tags: { area: "new-payment", action: "create-link" } });
      setStatus(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const amountRaw = amount.trim();
    setStatus("");
    setAmountInvalid(false);

    if (!amountRaw) {
      setStatus("Enter an amount greater than 0.");
      setAmountInvalid(true);
      return;
    }

    const amountNum = parseAmount(amountRaw);
    if (amountNum === null) {
      setStatus("Enter a valid amount, like 1234.56.");
      setAmountInvalid(true);
      return;
    }
    // Reject extra decimals instead of letting toFixed() silently round them.
    if (exceedsCurrencyPrecision(amountNum, currency)) {
      setStatus(`${currency} supports up to ${CURRENCY_DECIMALS[currency]} decimal places.`);
      setAmountInvalid(true);
      return;
    }
    if (amountNum <= 0) {
      setStatus("Enter an amount greater than 0.");
      setAmountInvalid(true);
      return;
    }

    if (amountNum >= LARGE_AMOUNT_THRESHOLD) {
      setPendingConfirm({ amountNum });
      return;
    }

    await createLink(amountNum);
  }

  async function handleConfirmLargeAmount() {
    if (!pendingConfirm) return;
    const { amountNum } = pendingConfirm;
    setPendingConfirm(null);
    await createLink(amountNum);
  }

  async function handleCopy() {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(linkUrl);
        setStatus("");
        setCopyLabel("Copied");
        setCopyAnnouncement("Link copied to clipboard.");
        setTimeout(() => {
          setCopyLabel("Copy");
          setCopyAnnouncement("");
        }, COPY_FEEDBACK_MS);
        return;
      } catch (err) {
        console.error("[konfirm new-payment] clipboard", err);
      }
    }

    // Fallback for browsers/contexts without the async Clipboard API.
    try {
      const textarea = document.createElement("textarea");
      textarea.value = linkUrl;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (!ok) throw new Error("execCommand copy failed");
      setStatus("");
      setCopyLabel("Copied");
      setCopyAnnouncement("Link copied to clipboard.");
      setTimeout(() => {
        setCopyLabel("Copy");
        setCopyAnnouncement("");
      }, COPY_FEEDBACK_MS);
    } catch (err) {
      console.error("[konfirm new-payment] clipboard fallback", err);
      setStatus("Couldn't copy — select and copy the link manually.");
    }
  }

  // Native share sheet on phones (WhatsApp, Messages, …); copy is the fallback
  // when the Web Share API is missing or refuses (desktop browsers, http).
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function handleShare() {
    if (!canShare) {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({
        title: merchant?.name ? `Pay ${merchant.name}` : "Payment request",
        text: description.trim() ? `Payment request: ${description.trim()}` : "Payment request",
        url: linkUrl,
      });
    } catch (err) {
      // AbortError = the user closed the share sheet; nothing to report.
      if ((err as { name?: string })?.name === "AbortError") return;
      await handleCopy();
    }
  }

  function handleAnother() {
    setAmount("");
    setDescription("");
    setShowResult(false);
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // sessionStorage unavailable — ignore
    }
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
          <Link className="back" href="/links">
            My links
          </Link>
          <ThemeToggle />
        </div>

        {justSignedUp && (
          <div className="callout" role="status">
            Account created. We sent you an email — open the link in it to verify your address. Meanwhile, create
            your first payment link.
          </div>
        )}

        {!showResult ? (
          <form onSubmit={handleSubmit}>
            <h1>Request a payment</h1>
            <p className="sub">
              {merchant?.name ? `Create a link you can send anyone — from ${merchant.name}.` : "Create a link you can send anyone."}
            </p>

            <div className="currency-toggle" role="group" aria-label="Currency">
              {(["XLM", "USDC", "EURC"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`ctoggle${currency === c ? " active" : ""}`}
                  aria-pressed={currency === c}
                  onClick={() => {
                    setCurrency(c);
                    setAmountInvalid(false);
                    setStatus("");
                  }}
                >
                  {c}
                </button>
              ))}
            </div>

            <div className="amount-row">
              <span className={`dollar${currency === "XLM" ? " hidden" : ""}`}>{CURRENCY_SYMBOLS[currency]}</span>
              <label htmlFor="amount-input" className="visually-hidden">
                Payment amount
              </label>
              <input
                id="amount-input"
                className="amount-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                enterKeyHint="next"
                placeholder={"0." + "0".repeat(CURRENCY_DECIMALS[currency])}
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={amountInvalid}
                aria-describedby={amountInvalid ? "form-status" : undefined}
              />
            </div>

            <div className="field">
              <label htmlFor="desc">What&apos;s it for?</label>
              <input
                id="desc"
                type="text"
                placeholder="e.g. A gift for Mom"
                autoComplete="off"
                enterKeyHint="done"
                maxLength={200}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {pendingConfirm ? (
              <div className="callout" role="alertdialog" aria-labelledby="confirm-large">
                <p id="confirm-large">
                  Create a link for {pendingConfirm.amountNum.toLocaleString()} {currency}? That&apos;s a large amount —
                  double-check it before sharing.
                </p>
                <button type="button" className="primary" onClick={() => void handleConfirmLargeAmount()} disabled={submitting}>
                  Yes, create it
                </button>
                <button type="button" className="secondary" onClick={() => setPendingConfirm(null)}>
                  Change amount
                </button>
              </div>
            ) : (
              <button className="primary" type="submit" disabled={submitting}>
                {submitting ? "Creating…" : "Create payment link"}
              </button>
            )}
            {status && (
              <p id="form-status" className="status" role="alert">
                {status}
              </p>
            )}
          </form>
        ) : (
          <div>
            <h1>Link ready</h1>
            <p className="sub">Share this link to get paid.</p>
            <div className="link-box">
              <input type="text" readOnly value={linkUrl} onFocus={(e) => e.target.select()} aria-label="Payment link" />
              <button className="secondary" type="button" onClick={handleCopy}>
                {copyLabel}
              </button>
            </div>
            <p className="visually-hidden" role="status" aria-live="polite">
              {copyAnnouncement}
            </p>
            <div className="share-actions">
              <button type="button" className="primary" onClick={() => void handleShare()} data-testid="share-link">
                {canShare ? "Share link" : copyLabel === "Copied" ? "Link copied" : "Copy link"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => window.open(linkUrl, "_blank", "noopener,noreferrer")}
              >
                Open checkout
              </button>
              <button type="button" className="secondary" onClick={handleAnother}>
                Create another
              </button>
            </div>
            {status && (
              <p className="status" role="alert">
                {status}
              </p>
            )}
            <Link className="secondary" href="/links">
              View my payments
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
