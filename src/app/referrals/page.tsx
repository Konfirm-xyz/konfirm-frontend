'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiFetch } from '@/lib/api';
import { formatAmount, maskEmail } from '@/lib/format';

interface Referral {
  id: string;
  referred_email: string;
  status: string;
  reward_amount: number;
  asset_code: string;
  createdAt: string;
}

interface Promo {
  active: boolean;
  feeBps: number | null;
}

interface ReferralsResponse {
  code: string;
  promo?: Promo | null;
  code: string | null;
  referrals: Referral[];
  total_earned: number;
  asset_code: string;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function promoLabel(promo: Pick<Promo, 'feeBps'>): string {
  if (promo.feeBps === null) return 'Promotional rate active';
  if (promo.feeBps === 0) return '0% fees';
  return `${(promo.feeBps / 100).toFixed(2)}% fees`;
}

function PromoBanner({ promo }: { promo: Promo }) {
  if (!promo.active) return null;
  return (
    <div className="callout" role="status">
      {promoLabel(promo)}
function daysLeft(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.ceil((ms - Date.now()) / (24 * 60 * 60 * 1000)));
}

function PromoBanner({ promo }: { promo: Promo }) {
  if (!promo.active) {
    return (
      <div className="hint" style={{ marginBottom: 24 }}>
        Your promotional rate has ended — standard fees now apply.
      </div>
    );
  }
  const days = promo.expiresAt ? daysLeft(promo.expiresAt) : null;
  return (
    <div className="callout" style={{ borderColor: "var(--accent)", marginBottom: 24 }}>
      <div style={{ fontWeight: 600, marginBottom: 4, color: "var(--text-hi)" }}>
        {promoLabel(promo)} active{days !== null ? ` — ${days} day${days === 1 ? "" : "s"} left` : ""}
      </div>
      {promo.volumeCapUsdc && (
        <div className="hint">
          {formatAmount(promo.volumeSoFarUsdc, "USDC")} of {formatAmount(promo.volumeCapUsdc, "USDC")} processed at
          this rate
        </div>
      )}
    </div>
  );
}

export default function ReferralsPage() {
  const [data, setData] = useState<ReferralsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resolved, setResolved] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch('/auth/me');
        if (active) setResolved(res.ok);
      } catch {
        if (active) setResolved(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadReferrals = useCallback(async () => {
    setError(null);
    try {
      const res = await apiFetch<ReferralsResponse>('/auth/me/referrals');
      if (!res.ok) {
        throw new Error(`Failed to load referrals (${res.status})`);
      }
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load referrals');
    }
  }, []);

  useEffect(() => {
    if (!resolved) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- setState only runs after the await inside loadReferrals(), not synchronously in the effect
    void loadReferrals();
  }, [resolved, loadReferrals]);

  const handleCopy = useCallback(async () => {
    if (!data?.code) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(data.code);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = data.code;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore copy failures
    }
  }, [data]);

  return (
    <div className="wrap">
      <div className="header-row">
        <div className="brand">
          <span className="mark">✓</span> Konfirm
        </div>
        <div className="nav">
          <Link href="/links">Links</Link>
          <Link href="/activity">Activity</Link>
        </div>
      </div>
      <h1>Referrals</h1>
      <p className="sub">Share your code and earn rewards when friends sign up.</p>

      {error && (
        <div role="alert" className="callout" style={{ borderColor: "var(--error)", color: "var(--error)" }}>
          {error}
          <button
            type="button"
            className="secondary"
            style={{ marginLeft: 12 }}
            onClick={() => void loadReferrals()}
          >
            Retry
          </button>
        </div>
      )}

      {error ? null : !data ? (
        <div className="empty">Loading…</div>
      ) : (
        <>
          {data.promo && <PromoBanner promo={data.promo} />}

          <div className="payment" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div className="desc">
              <div className="from">Your referral code</div>
              <div className="amount mono" style={{ fontSize: 20, wordBreak: "break-all" }}>{data.code}</div>
          {data.code ? (
            <div className="payment" style={{ flexDirection: "column", alignItems: "stretch" }}>
              <div className="desc">
                <div className="from">Your referral code</div>
                <div className="amount mono" style={{ fontSize: 20, wordBreak: "break-all" }}>{data.code}</div>
              </div>
              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn-secondary" onClick={() => void handleCopy()}>
                  {copied ? 'Copied!' : 'Copy code'}
                </button>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <button type="button" className="secondary" onClick={() => void handleCopy()}>
                {copied ? 'Copied!' : 'Copy code'}
              </button>
          ) : (
            <div className="empty">
              Your referral code isn&apos;t available yet. Contact support@konfirm.xyz and we&apos;ll set it up for you.
            </div>
          )}

          <div className="from" style={{ marginTop: 16 }}>
            Total earned: {formatAmount(data.total_earned, data.asset_code)}
          </div>

          {data.referrals.length === 0 ? (
            <div className="empty">No referrals yet.</div>
          ) : (
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {data.referrals.map((referral) => (
                <li key={referral.id} className="payment" style={{ flexDirection: "column", alignItems: "stretch" }}>
                  <div className="desc">
                    <div className="amount" style={{ fontSize: 16 }}>
                      {formatAmount(referral.reward_amount, referral.asset_code)}
                    </div>
                    <div>{maskEmail(referral.referred_email)}</div>
                    <div className="from">
                      {referral.status} · {formatDate(referral.createdAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
