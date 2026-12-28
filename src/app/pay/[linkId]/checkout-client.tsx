"use client";

import { use, useEffect, useRef, useState } from "react";
import freighterApi from "@stellar/freighter-api";
import qrcode from "qrcode-generator";
import { API_BASE } from "@/lib/api";
import { useCheckoutMessages, useLocale } from "@/lib/i18n";
import {
  addDecimals,
  classifyPayUriFailure,
  friendlyMessage,
  linkClosed,
  parsePayUri,
  randomMuxedId,
  type PayRequest,
  type PayUriFailure,
} from "@/lib/checkout";
import { explorerTxUrl } from "@/lib/stellar-explorer";
import { reportError } from "@/lib/report-error";
import { formatAmount } from "@/lib/format";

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
}

type Phase = "loading" | "notFound" | "closed" | "ready" | "confirmed";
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
  const [confirmed, setConfirmed] = useState<ConfirmedPayment | null>(null);
  const [freighterAvailable, setFreighterAvailable] = useState<boolean | null>(null);

  const alreadyConfirmed = useRef(false);
  const sharedMuxedId = useRef<string | null>(null);
  const connectInFlight = useRef(false);
  const cancelledRef = useRef(false);
  const watching = useRef(false);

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
    // The reserved session is spent once paid; drop it so reopening this
    // (reusable) link reserves a fresh muxed_id instead of replaying the old
    // receipt. The tx stays in component state for the success view.
    try {
      sessionStorage.removeItem(`konfirm:muxed_id:${linkId}`);
    } catch {
      // sessionStorage unavailable — ignore
    }
    setConfirmed(payment);
    setPhase("confirmed");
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
    for (let i = 0; i < attempts; i++) {
      if (cancelledRef.current || alreadyConfirmed.current) return null;
      try {
        const res = await fetch(
          `${API_BASE}/links/${encodeURIComponent(pollLinkId)}/sessions/${encodeURIComponent(muxedId)}`,
        );
        if (res.ok) {
          const body: { confirmed: boolean; payment: { tx_hash: string } | null } = await res.json();
          if (cancelledRef.current) return null;
          if (body.confirmed && body.payment) return { tx_hash: body.payment.tx_hash, muxed_id: muxedId };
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
    pollForConfirmation(linkId, muxedId, AMBIENT_POLL_ATTEMPTS, POLL_INTERVAL_MS).then((result) => {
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
  async function setupWalletPayment(muxedId: string, link: LinkData) {
    try {
      const query = new URLSearchParams({ linkId, muxed_id: muxedId });
      const res = await fetch(`${API_BASE}/payments/pay-uri?${query.toString()}`);
      const body = await res.json().catch(() => ({}));
      if (cancelledRef.current) return;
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
      if (cancelledRef.current) return;
      setQrSvg(qr.createSvgTag(5, 8));
      setPayRequest(request);
    } catch (err) {
      reportError("checkout: wallet payment setup failed", err);
      if (cancelledRef.current) return;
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
    try {
      setStatusMsg(t("stageConnect"));
      const access = await freighterApi.requestAccess();
      if (access.error) throw new Error(access.error);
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
      if (!prepRes.ok) throw new Error(prep.message || "could not prepare transaction");

      setStatusMsg(t("stageSign"));
      const signed = await freighterApi.signTransaction(prep.xdr, {
        networkPassphrase: prep.network_passphrase,
        address: payerAddress,
      });
      if (signed.error) throw new Error(signed.error);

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
      if (!submitRes.ok) {
        const codes = submitResult.extras?.result_codes;
        throw new Error(codes ? JSON.stringify(codes) : submitResult.title || "submission failed");
      }

      setStatusMsg(t("stageConfirm"));
      // Short, bounded wait — Horizon's submit call above only returns once
      // the transaction is already in a ledger, so this is just waiting on
      // our own reconciler to notice, typically a few seconds.
      const result = await pollForConfirmation(linkId, muxedId, 40, POLL_INTERVAL_MS);

      if (result) {
        showSuccess(result);
      } else {
        setStatusMsg(t("pendingConfirmation"), true);
      }
    } catch (err) {
      console.error("[konfirm checkout]", err);
      setStatusMsg(friendlyMessage(err), true);
    } finally {
      connectInFlight.current = false;
      setConnecting(false);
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

    async function init() {
      let res: Response;
      try {
        res = await fetch(`${API_BASE}/links/${encodeURIComponent(linkId)}/public`);
      } catch {
        if (!cancelled) setPhase("notFound");
        return;
      }
      if (cancelled) return;
      if (!res.ok) {
        setPhase("notFound");
        return;
      }
      const data: LinkData = await res.json();
      if (cancelled) return;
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
          sharedMuxedId.current = await reserveSessionWithRetry();
          sessionStorage.setItem(storageKey, sharedMuxedId.current);
        }
      } catch (err) {
        if (cancelled) return;
        if ((err as { status?: number }).status === 400) {
          setPhase("closed");
          return;
        }
        reportError("checkout: could not reserve a payment session", err);
        setStatusMsg(friendlyMessage(err), true);
        setPayUriFailure("error");
        return;
      }
      if (cancelled) return;
      await setupWalletPayment(sharedMuxedId.current, data);
      startAmbientWatch();
    }

    cancelledRef.current = false;
    init();
    return () => {
      cancelled = true;
      cancelledRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkId]);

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
        <div className="brand" style={{ marginBottom: 24 }}>
          <span className="mark">✓</span> Konfirm
        </div>

        {phase === "loading" && <div role="status">{t("loading")}</div>}
        {phase === "notFound" && <div role="alert">{t("notFound")}</div>}

        {linkData && (phase === "ready" || phase === "closed") && (
          <div>
            <div className="merchant-label">{t("payMerchantHeading", { merchant: linkData.merchant_name })}</div>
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

        {phase === "confirmed" && confirmed && (
          <div className="success-box" role="status">
            <div className="tick">✓</div>
            <div className="success-title">{t("successTitle")}</div>
            <div className="success-detail">{t("successDetail")}</div>
            <a className="txlink" href={explorerTxUrl(confirmed.tx_hash)} target="_blank" rel="noopener noreferrer">
              {t("viewOnExplorer")}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
