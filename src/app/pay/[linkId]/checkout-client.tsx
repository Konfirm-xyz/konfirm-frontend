"use client";

import { use, useEffect, useRef, useState } from "react";
import freighterApi from "@stellar/freighter-api";
import qrcode from "qrcode-generator";
import { API_BASE } from "@/lib/api";
import { useCheckoutMessages, useLocale } from "@/lib/i18n";
import { formatDateTime } from "@/lib/date";
import {
  addDecimals,
  classifyLinkLoadFailure,
  classifyPayUriFailure,
  friendlyMessage,
  linkClosed,
  parsePayUri,
  randomMuxedId,
  BACKEND_NETWORK_MISMATCH,
  walletError,
  WRONG_NETWORK,
  type PayRequest,
  type PayUriFailure,
} from "@/lib/checkout";
import { explorerTxUrl } from "@/lib/stellar-explorer";
import { reportError } from "@/lib/report-error";
import { formatAmount } from "@/lib/format";
import { NETWORK_PASSPHRASE, STELLAR_NETWORK } from "@/lib/network";
import {
  clearReceipt,
  loadReceipt,
  saveReceipt,
  shortHash,
  type Receipt,
} from "@/lib/receipt";

const HORIZON_URL = "https://horizon-testnet.stellar.org";

// How long after tapping "Pay with wallet" we wait for the page to be hidden
// (the wallet app took over) before suggesting that no wallet handled the link.
const WALLET_OPEN_GRACE_MS = 2500;
// Ambient watch for the wallet/QR path: 300 × 2s = 10 minutes.
const AMBIENT_POLL_ATTEMPTS = 300;
const POLL_INTERVAL_MS = 2000;

interface LinkData {
  merchant_name: string;
  description: string | null;
  amount_usdc: string;
  fee_usdc: string | null;
  currency: string;
  stellar_base_address: string;
  active?: boolean | null;
  expires_at?: string | null;
}

interface ConfirmedPayment {
  tx_hash: string;
  muxed_id: string;
  /** When the payment landed, as the backend recorded it. */
  paid_at?: string;
  /** The matched payment's asset, as the backend recorded it. */
  asset_code?: string;
  /** What actually arrived, exactly, in asset_code units (backend net_amount). */
  net_amount?: string;
}

// A non-negative decimal with at most 7 places (one stroop): the only shape
// net_amount may take before it's printed on a receipt.
const EXACT_AMOUNT = /^\d{1,12}(\.\d{1,7})?$/;

type Phase = "loading" | "notFound" | "unavailable" | "closed" | "ready" | "confirmed";
type WatchState = "idle" | "waiting" | "stale";

function isTouchDevice(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export default function CheckoutClient({ params }: { params: Promise<{ linkId: string }> }) {
  const { linkId } = use(params);
  const t = useCheckoutMessages();
  const locale = useLocale();

  // Keep <html lang> in sync with the active locale, and put the root layout's
  // hardcoded "en" back when this checkout unmounts.
  useEffect(() => {
    document.documentElement.lang = locale;
    return () => {
      document.documentElement.lang = "en";
    };
  }, [locale]);

  const [phase, setPhase] = useState<Phase>("loading");
  const [linkData, setLinkData] = useState<LinkData | null>(null);
  const [payRequest, setPayRequest] = useState<PayRequest | null>(null);
  const [payUriFailure, setPayUriFailure] = useState<PayUriFailure | null>(null);
  const [qrSvg, setQrSvg] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [walletNotOpened, setWalletNotOpened] = useState(false);
  const [watch, setWatch] = useState<WatchState>("idle");
  const [copied, setCopied] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [statusIsError, setStatusIsError] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [freighterAvailable, setFreighterAvailable] = useState<boolean | null>(null);
  // Bumped to start a brand-new checkout session ("Make another payment").
  const [sessionNonce, setSessionNonce] = useState(0);

  const alreadyConfirmed = useRef(false);
  const sharedMuxedId = useRef<string | null>(null);
  const connectInFlight = useRef(false);
  const cancelledRef = useRef(false);
  const watching = useRef(false);
  // Read from async callbacks (poll loops started inside init), which would
  // otherwise see the state captured by a stale render.
  const linkRef = useRef<LinkData | null>(null);
  const memoRef = useRef<string | null>(null);
  // Incremented per checkout session; poll loops from an older session stop
  // instead of reporting that session's (already receipted) payment again.
  const sessionGen = useRef(0);

  const feeAmount = linkData?.fee_usdc ?? "0";
  const hasFee = Boolean(linkData?.fee_usdc) && !/^0*(\.0*)?$/.test(feeAmount);
  const amountDisplay = linkData ? formatAmount(linkData.amount_usdc, linkData.currency, locale) : "";
  // The backend builds the fee leg in the same asset as the payment, so the
  // fee is denominated in the link's currency, not always USDC.
  const feeDisplay = hasFee && linkData ? formatAmount(feeAmount, linkData.currency, locale) : "";
  const totalExact = linkData && hasFee ? addDecimals(linkData.amount_usdc, feeAmount) : null;
  const totalDisplay = linkData ? formatAmount(totalExact ?? linkData.amount_usdc, linkData.currency, locale) : "";

  function setStatusMsg(msg: string, isError = false) {
    if (cancelledRef.current) return;
    setStatus(msg);
    setStatusIsError(isError);
  }

  function showSuccess(payment: ConfirmedPayment) {
    if (cancelledRef.current) return;
    if (alreadyConfirmed.current) return; // either path can win; only act on the first
    alreadyConfirmed.current = true;
    // The reserved session is spent once paid; drop it so a new payment
    // reserves a fresh muxed_id. What was paid is kept as a receipt instead,
    // so reloading this (reusable) link shows the receipt rather than a fresh
    // "Pay with wallet" that invites paying twice.
    try {
      sessionStorage.removeItem(`konfirm:muxed_id:${linkId}`);
    } catch {
      // sessionStorage unavailable — ignore
    }
    const link = linkRef.current;
    const fee = link?.fee_usdc && !/^0*(\.0*)?$/.test(link.fee_usdc) ? link.fee_usdc : null;
    // The amount is what actually arrived (the session's net_amount, exact
    // asset units) plus any fee, falling back to the link's amount for
    // payments recorded before net_amount existed. Never amount_usdc: that
    // is a USD equivalent (leg × fx_rate_to_usd), not asset units. The reconciler only matches a
    // payment in the link's asset, so a different asset here is a bug worth
    // hearing about, not something to show the payer.
    if (link && payment.asset_code && payment.asset_code.toUpperCase() !== link.currency.toUpperCase()) {
      reportError("checkout: receipt asset differs from the link", { link: link.currency, payment: payment.asset_code });
    }
    const sameAsset = !payment.asset_code || (link && payment.asset_code.toUpperCase() === link.currency.toUpperCase());
    const received = (l: NonNullable<typeof link>) =>
      payment.net_amount && sameAsset && EXACT_AMOUNT.test(payment.net_amount) ? payment.net_amount : l.amount_usdc;
    const paidAt = payment.paid_at && !Number.isNaN(new Date(payment.paid_at).getTime()) ? payment.paid_at : null;
    const next: Receipt = {
      tx_hash: payment.tx_hash,
      amount: link ? ((fee ? addDecimals(received(link), fee) : null) ?? received(link)) : "0",
      asset: link?.currency ?? "",
      merchant: link?.merchant_name ?? "",
      description: link?.description || null,
      paid_at: paidAt ?? new Date().toISOString(),
      reference: memoRef.current ?? payment.muxed_id,
    };
    if (link) saveReceipt(linkId, next);
    setReceipt(next);
    setPhase("confirmed");
  }

  // Explicitly starts a new checkout for this link: the old receipt goes,
  // and init runs again to reserve a fresh session.
  function handleMakeAnotherPayment() {
    clearReceipt(linkId);
    try {
      sessionStorage.removeItem(`konfirm:muxed_id:${linkId}`);
    } catch {
      // ignore
    }
    sessionGen.current += 1;
    alreadyConfirmed.current = false;
    watching.current = false;
    sharedMuxedId.current = null;
    memoRef.current = null;
    // A Freighter connect still waiting from the old session bails on its
    // own (see handleConnect); the new session gets a usable button now.
    connectInFlight.current = false;
    setConnecting(false);
    setReceipt(null);
    setPayRequest(null);
    setPayUriFailure(null);
    setQrSvg("");
    setQrOpen(false);
    setWalletNotOpened(false);
    setWatch("idle");
    setStatus("");
    setStatusIsError(false);
    setPhase("loading");
    setSessionNonce((n) => n + 1);
  }

  // Asks only about this payer's own session, so a checkout page never
  // sees anyone else's payments. A 404 (session not yet visible) just means
  // keep waiting. Only the backend reconciler (via Horizon) decides
  // "confirmed" — never this page.
  async function pollForConfirmation(
    pollLinkId: string,
    muxedId: string,
    attempts: number,
    intervalMs: number,
  ): Promise<ConfirmedPayment | null> {
    const gen = sessionGen.current;
    for (let i = 0; i < attempts; i++) {
      if (cancelledRef.current || alreadyConfirmed.current || gen !== sessionGen.current) return null;
      try {
        const res = await fetch(
          `${API_BASE}/links/${encodeURIComponent(pollLinkId)}/sessions/${encodeURIComponent(muxedId)}`,
        );
        if (res.ok) {
          const body: {
            confirmed: boolean;
            payment: { tx_hash: string; created_at?: string; asset_code?: string; net_amount?: string | null } | null;
          } = await res.json();
          if (cancelledRef.current || gen !== sessionGen.current) return null;
          if (body.confirmed && body.payment) {
            return {
              tx_hash: body.payment.tx_hash,
              muxed_id: muxedId,
              paid_at: typeof body.payment.created_at === "string" ? body.payment.created_at : undefined,
              asset_code: typeof body.payment.asset_code === "string" ? body.payment.asset_code : undefined,
              net_amount: typeof body.payment.net_amount === "string" ? body.payment.net_amount : undefined,
            };
          }
        }
      } catch {
        // A network blip or malformed body must not reject the chain; keep polling.
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    return null;
  }

  // Long, silent watch for the wallet/QR path, which has no "just submitted"
  // moment to bound the wait against. Restartable via "Check again".
  function startAmbientWatch() {
    const muxedId = sharedMuxedId.current;
    if (!muxedId || watching.current || alreadyConfirmed.current) return;
    watching.current = true;
    const gen = sessionGen.current;
    pollForConfirmation(linkId, muxedId, AMBIENT_POLL_ATTEMPTS, POLL_INTERVAL_MS).then((result) => {
      if (gen !== sessionGen.current) return; // a newer session owns the watch now
      watching.current = false;
      if (result) showSuccess(result);
      else if (!cancelledRef.current && !alreadyConfirmed.current) setWatch((w) => (w === "waiting" ? "stale" : w));
    });
  }

  // The one server round trip reserves the payer-chosen muxed_id against
  // this link. A collision is astronomically unlikely with a real random
  // 64-bit value, but the correct response was always "pick a new one and
  // retry" — this is that retry, actually wired up client-side.
  async function reserveSessionWithRetry(maxAttempts = 3): Promise<string> {
    let lastError: Error | undefined;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const candidateId = randomMuxedId();
      const res = await fetch(`${API_BASE}/links/${encodeURIComponent(linkId)}/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ muxed_id: candidateId }),
      });
      if (res.ok) return candidateId;
      const body = await res.json().catch(() => ({}));
      lastError = Object.assign(new Error(body.message || "session reservation failed"), { status: res.status });
      if (res.status !== 409) throw lastError; // only retry on a genuine collision
    }
    throw lastError;
  }

  // Builds the SEP-7 `web+stellar:pay` request used by both the "Pay with
  // wallet" button (phones) and the QR code (desktop → phone). The URI is
  // validated against the link before use; a link with a platform fee can't
  // be expressed as one SEP-7 payment, so the backend refuses it and only the
  // prepared-transaction (Freighter) path remains.
  async function setupWalletPayment(muxedId: string, link: LinkData, isStale: () => boolean) {
    try {
      const query = new URLSearchParams({ linkId, muxed_id: muxedId });
      const res = await fetch(`${API_BASE}/payments/pay-uri?${query.toString()}`);
      const body = await res.json().catch(() => ({}));
      if (isStale()) return;
      if (!res.ok) {
        const failure = classifyPayUriFailure(res.status, body.message);
        if (failure === "closed") {
          setPhase("closed");
          return;
        }
        setPayUriFailure(failure);
        if (failure === "error") reportError("checkout: pay-uri failed", { status: res.status });
        return;
      }
      const request = parsePayUri(body.uri, { destination: link.stellar_base_address, amount: link.amount_usdc });
      if (!request) {
        reportError("checkout: pay-uri did not match the link", { status: res.status });
        setPayUriFailure("error");
        return;
      }
      const qr = qrcode(0, "M");
      qr.addData(request.uri);
      qr.make();
      if (isStale()) return;
      setQrSvg(qr.createSvgTag(5, 8));
      memoRef.current = request.memo;
      setPayRequest(request);
    } catch (err) {
      if (isStale()) return;
      reportError("checkout: wallet payment setup failed", err);
      setPayUriFailure("error");
    }
  }

  function handlePayWithWallet() {
    // The anchor's href does the navigation; this only arms the fallback and
    // the "waiting" state. The page being hidden means a wallet took over.
    setWalletNotOpened(false);
    setWatch("waiting");
    startAmbientWatch();
    let hidden = false;
    const onHide = () => {
      if (document.visibilityState === "hidden") hidden = true;
    };
    const onBlur = () => {
      hidden = true;
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("blur", onBlur);
    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("blur", onBlur);
      if (!hidden && !cancelledRef.current && !alreadyConfirmed.current) {
        setWalletNotOpened(true);
        setQrOpen(true);
      }
    }, WALLET_OPEN_GRACE_MS);
  }

  function handleRetryLoad() {
    setPhase("loading");
    setSessionNonce((n) => n + 1);
  }

  function handleCheckAgain() {
    setWatch("waiting");
    startAmbientWatch();
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 3000);
    } catch {
      setCopied(null);
    }
  }

  async function handleConnect() {
    if (connectInFlight.current) return;
    connectInFlight.current = true;
    setConnecting(true);
    // "Make another payment" (or the other path landing this session) while
    // a step below is awaiting makes this run stale: it must not prepare,
    // sign or report anything into the session that replaced it.
    const gen = sessionGen.current;
    const superseded = () => cancelledRef.current || gen !== sessionGen.current;
    const stale = () => superseded() || alreadyConfirmed.current;
    try {
      setStatusMsg(t("stageConnect"));
      const access = await freighterApi.requestAccess();
      if (stale()) return;
      if (access.error) throw walletError(access.error);
      const payerAddress = access.address;

      setStatusMsg(t("stagePrep"));
      // Reserved once for the whole checkout (see init below) so the QR
      // code and this button race toward the same session — whichever the
      // payer actually completes is the one that lands.
      const muxedId = sharedMuxedId.current;
      if (!muxedId) {
        throw new Error("Your payment session isn't ready yet. Please wait a moment and try again.");
      }

      const prepQuery = new URLSearchParams({ linkId, muxed_id: muxedId, payer: payerAddress });
      const prepRes = await fetch(`${API_BASE}/payments/prepare-tx?${prepQuery.toString()}`);
      const prep = await prepRes.json();
      if (stale()) return;
      if (!prepRes.ok) throw new Error(prep.message || "could not prepare transaction");

      // The network is pinned at build time (src/lib/network.ts); the
      // backend never decides it. A prepared transaction for any other
      // network is refused before the wallet is even asked.
      if (prep.network_passphrase !== NETWORK_PASSPHRASE) {
        reportError("checkout: prepared transaction is for another network", {
          expected: STELLAR_NETWORK,
        });
        throw new Error(BACKEND_NETWORK_MISMATCH);
      }
      // Catch a wallet on the other network before asking for a signature
      // it can't usefully give. Older wallets without this call just skip it.
      try {
        const net = await freighterApi.getNetworkDetails();
        if (stale()) return;
        if (!net.error && net.networkPassphrase && net.networkPassphrase !== NETWORK_PASSPHRASE) {
          throw new Error(WRONG_NETWORK);
        }
      } catch (e) {
        if ((e as Error)?.message === WRONG_NETWORK) throw e;
      }
      if (stale()) return;

      setStatusMsg(t("stageSign"));
      const signed = await freighterApi.signTransaction(prep.xdr, {
        networkPassphrase: NETWORK_PASSPHRASE,
        address: payerAddress,
      });
      if (superseded()) return; // signed or not, this session is gone
      if (signed.error) throw walletError(signed.error);

      setStatusMsg(t("stageSend"));
      // Raw Horizon REST call rather than the SDK's Server class — kept
      // this way even after moving off the CDN import, since it's fewer
      // moving parts to be wrong about.
      const submitRes = await fetch(`${HORIZON_URL}/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `tx=${encodeURIComponent(signed.signedTxXdr)}`,
      });
      const submitResult = await submitRes.json();
      if (superseded()) return;
      if (!submitRes.ok) {
        const codes = submitResult.extras?.result_codes;
        throw new Error(codes ? JSON.stringify(codes) : submitResult.title || "submission failed");
      }

      setStatusMsg(t("stageConfirm"));
      // Short, bounded wait — Horizon's submit call above only returns once
      // the transaction is already in a ledger, so this is just waiting on
      // our own reconciler to notice, typically a few seconds.
      const result = await pollForConfirmation(linkId, muxedId, 40, POLL_INTERVAL_MS);
      if (superseded()) return;

      if (result) {
        showSuccess(result);
      } else if (!alreadyConfirmed.current) {
        // (If the other path already landed this session, the receipt is up.)
        setStatusMsg(t("pendingConfirmation"), true);
      }
    } catch (err) {
      console.error("[konfirm checkout]", err);
      if (superseded()) return;
      setStatusMsg(friendlyMessage(err), true);
    } finally {
      // A superseded run must not release the new session's double-tap guard.
      if (!superseded()) {
        connectInFlight.current = false;
        setConnecting(false);
      }
    }
  }

  // Detect Freighter availability and touch input once, after hydration.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- matchMedia is client-only; read once after hydration
    setMobile(isTouchDevice());
    // isConnected() throws / returns an error object on browsers where the
    // extension is categorically absent (Safari, mobile, Firefox without the
    // add-on). Any failure path means Freighter is unavailable.
    freighterApi
      .isConnected()
      .then((res) => {
        if (cancelledRef.current) return;
        setFreighterAvailable(!res.error && res.isConnected !== false);
      })
      .catch(() => {
        setFreighterAvailable(false);
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Persisted so a page refresh resumes polling the same session instead
    // of reserving a new, unrelated one — losing track of a payment that
    // may already be in flight (scanned, signed, or even submitted) against
    // the old muxed_id.
    const storageKey = `konfirm:muxed_id:${linkId}`;
    // Per-run fence: the shared cancelledRef is reset by the next run, so a
    // still-awaiting older run checks its own generation instead.
    sessionGen.current += 1;
    const runGen = sessionGen.current;
    const isStale = () => cancelled || runGen !== sessionGen.current;

    async function init() {
      // Already paid in this tab: show that receipt, not a new checkout.
      const saved = loadReceipt(linkId);
      if (saved) {
        setReceipt(saved);
        setPhase("confirmed");
        return;
      }
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/links/${encodeURIComponent(linkId)}/public`);
      } catch {
        // No response at all: our outage (or the payer's connection), not a
        // missing link.
        if (!cancelled) setPhase(classifyLinkLoadFailure(null));
        return;
      }
      if (cancelled) return;
      if (!res.ok) {
        const failure = classifyLinkLoadFailure(res.status);
        if (failure === "unavailable") reportError("checkout: link load failed", { status: res.status });
        setPhase(failure);
        return;
      }
      let data: LinkData;
      try {
        data = await res.json();
      } catch {
        if (!cancelled) setPhase("unavailable");
        return;
      }
      if (cancelled) return;
      linkRef.current = data;
      setLinkData(data);
      if (linkClosed(data)) {
        setPhase("closed");
        return;
      }
      setPhase("ready");
      try {
        const existing = sessionStorage.getItem(storageKey);
        if (existing) {
          sharedMuxedId.current = existing;
        } else {
          const reserved = await reserveSessionWithRetry();
          if (isStale()) return;
          sharedMuxedId.current = reserved;
          sessionStorage.setItem(storageKey, reserved);
        }
      } catch (err) {
        if (isStale()) return;
        if ((err as { status?: number }).status === 400) {
          setPhase("closed");
          return;
        }
        reportError("checkout: could not reserve a payment session", err);
        setStatusMsg(friendlyMessage(err), true);
        setPayUriFailure("error");
        return;
      }
      if (isStale()) return;
      await setupWalletPayment(sharedMuxedId.current, data, isStale);
      if (isStale()) return;
      startAmbientWatch();
    }

    cancelledRef.current = false;
    init();
    return () => {
      cancelled = true;
      cancelledRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkId, sessionNonce]);

  // A persistent live region for the payment landing, so it is announced even
  // though the receipt view is freshly mounted. (Error states use role=alert,
  // which is announced on insertion.)
  const announcement =
    phase === "confirmed" && receipt
      ? t("announceConfirmed", {
          merchant: receipt.merchant,
          amount: formatAmount(receipt.amount, receipt.asset, locale),
        })
      : "";

  const qrBlock = payRequest && (
    <div className="qr-section">
      <div className="qr-label">{t("scanQr")}</div>
      <a
        className="qr-box"
        href={payRequest.uri}
        aria-label={t("qrAriaLabel")}
        dangerouslySetInnerHTML={{ __html: qrSvg }}
      />
      <div className="qr-hint">{t("qrHint")}</div>
    </div>
  );

  const freighterBlock =
    freighterAvailable === true ? (
      <>
        <button
          type="button"
          className={payRequest && mobile ? "secondary" : "primary"}
          disabled={connecting}
          onClick={handleConnect}
        >
          {t("connectFreighter")}
        </button>
        <div className={`status${statusIsError ? " error" : ""}`} role="status">
          {status}
        </div>
      </>
    ) : freighterAvailable === false && !mobile && !payRequest ? (
      <div className="status error">{t("freighterUnavailable")}</div>
    ) : (
      status && <div className={`status${statusIsError ? " error" : ""}`}>{status}</div>
    );

  return (
    <div className="page-center">
      <div className="card checkout-card">
        <div className="brand checkout-brand" style={{ marginBottom: 24 }}>
          <span>
            <span className="mark">✓</span> Konfirm
          </span>
          {STELLAR_NETWORK === "testnet" && (
            <span className="network-badge" title={t("testnetBadgeHint")}>
              {t("testnetBadge")}
            </span>
          )}
        </div>

        <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {phase === "loading" && <div role="status">{t("loading")}</div>}
        {phase === "notFound" && (
          <div role="alert">
            <h1 className="checkout-message">{t("notFound")}</h1>
          </div>
        )}
        {phase === "unavailable" && (
          <div role="alert">
            <h1 className="checkout-message">{t("unavailableTitle")}</h1>
            <p className="sub">{t("unavailableDetail")}</p>
            <button type="button" className="primary" onClick={handleRetryLoad}>
              {t("retry")}
            </button>
          </div>
        )}

        {linkData && (phase === "ready" || phase === "closed") && (
          <div>
            <h1 className="merchant-label">{t("payMerchantHeading", { merchant: linkData.merchant_name })}</h1>
            <div className="desc-label">{linkData.description || t("defaultDescription")}</div>
            {hasFee ? (
              <>
                <div className="amount-display">{totalDisplay}</div>
                <div className="sub" style={{ marginTop: -8, marginBottom: 16 }}>
                  {t("feeBreakdown", { amount: amountDisplay, fee: feeDisplay })}
                </div>
              </>
            ) : (
              <div className="amount-display">{amountDisplay}</div>
            )}

            {phase === "closed" && (
              <div className="status error" role="alert">
                {t("linkClosed")}
              </div>
            )}

            {phase === "ready" && (
              <>
                {payRequest && (
                  <>
                    {mobile ? (
                      <>
                        <a
                          className="primary pay-with-wallet"
                          href={payRequest.uri}
                          onClick={handlePayWithWallet}
                          data-testid="pay-with-wallet"
                        >
                          {t("payWithWallet")}
                        </a>
                        <p className="sub center">{t("payWithWalletHint")}</p>
                        {walletNotOpened && (
                          <div className="status" role="alert">
                            {t("walletNotOpened")}
                          </div>
                        )}
                        {(walletNotOpened || qrOpen) && (
                          <div className="manual-pay">
                            <div className="manual-row">
                              <span className="from">{t("manualAddress")}</span>
                              <span className="mono break">{payRequest.destination}</span>
                              <button
                                type="button"
                                className="secondary small"
                                onClick={() => void copy(payRequest.destination, "address")}
                              >
                                {copied === "address" ? t("copied") : t("copyAddress")}
                              </button>
                            </div>
                            {payRequest.memo && (
                              <div className="manual-row">
                                <span className="from">{t("manualMemo")}</span>
                                <span className="mono">{payRequest.memo}</span>
                                <button
                                  type="button"
                                  className="secondary small"
                                  onClick={() => void copy(payRequest.memo!, "memo")}
                                >
                                  {copied === "memo" ? t("copied") : t("copyMemo")}
                                </button>
                              </div>
                            )}
                            <div className="manual-row">
                              <span className="from">{t("manualAmount")}</span>
                              <span className="mono">
                                {payRequest.amount} {payRequest.assetCode}
                              </span>
                            </div>
                          </div>
                        )}
                        <button
                          type="button"
                          className="secondary"
                          aria-expanded={qrOpen}
                          onClick={() => setQrOpen((o) => !o)}
                        >
                          {qrOpen ? t("hideQr") : t("showQr")}
                        </button>
                        {qrOpen && qrBlock}
                      </>
                    ) : (
                      <>
                        {qrBlock}
                        <a className="secondary pay-with-wallet" href={payRequest.uri} onClick={handlePayWithWallet}>
                          {t("payWithWallet")}
                        </a>
                      </>
                    )}
                    {freighterAvailable === true && <div className="divider">{t("orDivider")}</div>}
                  </>
                )}

                {payUriFailure === "fee" && (
                  <div className="callout" role="note">
                    <p>{t("feeDesktopOnly")}</p>
                    {mobile && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => void copy(window.location.href, "page")}
                      >
                        {copied === "page" ? t("copied") : t("copyPageLink")}
                      </button>
                    )}
                  </div>
                )}
                {payUriFailure === "error" && (
                  <div className="status error" role="alert">
                    {t("payUriError")}
                  </div>
                )}

                {freighterBlock}

                {watch === "waiting" && (
                  <div className="status" role="status" aria-live="polite">
                    {t("waitingForPayment")}
                  </div>
                )}
                {watch === "stale" && (
                  <div className="status" role="status">
                    {t("stillWaiting")}{" "}
                    <button type="button" className="secondary" onClick={handleCheckAgain}>
                      {t("checkAgain")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {phase === "confirmed" && receipt && (
          <div className="receipt">
            <div className="success-box">
              <div className="tick" aria-hidden="true">
                ✓
              </div>
              <h1 className="success-title">{t("successTitle")}</h1>
              <p className="success-detail">{t("receiptReceived", { merchant: receipt.merchant })}</p>
            </div>
            <section className="receipt-card" aria-label={t("receiptLabel")}>
              <p className="receipt-amount">{formatAmount(receipt.amount, receipt.asset, locale)}</p>
              <dl className="receipt-rows">
                {receipt.description && (
                  <div>
                    <dt>{t("receiptFor")}</dt>
                    <dd>{receipt.description}</dd>
                  </div>
                )}
                <div>
                  <dt>{t("receiptPaidTo")}</dt>
                  <dd>{receipt.merchant}</dd>
                </div>
                <div>
                  <dt>{t("receiptWhen")}</dt>
                  <dd>
                    <time dateTime={receipt.paid_at}>{formatDateTime(receipt.paid_at, locale)}</time>
                  </dd>
                </div>
                {receipt.reference && (
                  <div>
                    <dt>{t("receiptReference")}</dt>
                    <dd className="mono">{receipt.reference}</dd>
                  </div>
                )}
                <div>
                  <dt>{t("receiptTransaction")}</dt>
                  <dd className="mono" title={receipt.tx_hash}>
                    {shortHash(receipt.tx_hash)}
                  </dd>
                </div>
                <div>
                  <dt>{t("receiptNetwork")}</dt>
                  <dd>{STELLAR_NETWORK === "public" ? t("networkPublic") : t("networkTestnet")}</dd>
                </div>
              </dl>
            </section>
            <a
              className="primary receipt-action"
              href={explorerTxUrl(receipt.tx_hash)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("viewOnExplorer")}
            </a>
            <p className="sub center">{t("receiptKeepHint")}</p>
            <button type="button" className="secondary" onClick={handleMakeAnotherPayment}>
              {t("makeAnotherPayment")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
