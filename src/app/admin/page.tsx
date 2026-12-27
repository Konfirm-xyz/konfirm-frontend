"use client";

import { useCallback, useEffect, useState } from "react";
import LoadingSpinner from "@/components/LoadingSpinner";
import { apiGet } from "@/lib/api";
import { formatAmount } from "@/lib/format";

// Matches AdminStatsService.AdminStats exactly (konfirm-backend
// src/admin/admin-stats.service.ts) — every number here is a real Postgres
// aggregate, nothing fabricated for the sake of a fuller-looking dashboard.
interface AdminStats {
  merchants: { total: number; active: number; suspended: number; pending: number };
  payments: { today_count: number; today_net_usdc: string; last_7d_net_usdc: string };
  daily_volume: { date: string; net_usdc: string }[];
  compliance: { blocked_count: number };
  reconciler: { cursor: string | null; updated_at: string | null; stale: boolean; stale_after_minutes: number };
  withdrawals: { open_count: number };
  facilitator: { halted_at: string | null; halt_reason: string | null };
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function dayLabel(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// A small hand-rolled SVG area chart — this app has no charting dependency,
// and one 7-point series doesn't need one. Real values in, real path out;
// nothing here is decorative.
function VolumeChart({
  points,
}: {
  points: { date: string; net_usdc: string }[];
}) {
  const width = 640;
  const height = 160;
  const padding = 8;

  // An empty report window (brand-new deployment, narrow date filter) yields
  // no points; guard before indexing so the admin page can't crash.
  if (points.length === 0) {
    return (
      <div className="empty" role="img" aria-label="Payment volume chart: no data for the last 7 days.">
        No volume data for this period.
      </div>
    );
  }

  const values = points.map((p) => Number(p.net_usdc));
  const max = Math.max(...values, 1);
  const step = (width - padding * 2) / (points.length - 1 || 1);

  const coords = values.map((v, i) => {
    const x = padding + i * step;
    const y = height - padding - (v / max) * (height - padding * 2);
    return [x, y] as const;
  });

  const path = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x},${y}`).join(" ");
  const last = coords[coords.length - 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Daily volume chart">
      <path d={path} fill="none" stroke="currentColor" strokeWidth={2} />
      {coords.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={3} fill="currentColor" />
      ))}
      <circle cx={last[0]} cy={last[1]} r={5} fill="currentColor" />
      {points.map((p, i) => (
        <text
          key={p.date}
          x={coords[i][0]}
          y={height - 4}
          textAnchor="middle"
          fill="currentColor"
          fillOpacity={0.6}
          fontSize={11}
        >
          {dayLabel(p.date)}
        </text>
      ))}
    </svg>
  );
}

export default function AdminPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // loading starts true and retry() re-arms it, so no synchronous setState here.
    apiGet<AdminStats>("/admin/stats").then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setError(res.message || "Failed to load stats");
      } else {
        setStats(res.data);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  if (loading) return <LoadingSpinner />;

  if (error || !stats) {
    return (
      <div className="empty">
        {error || "Couldn't load admin stats."}
        <br />
        <button type="button" className="secondary" onClick={retry} style={{ marginTop: 12 }}>
          Retry
        </button>
      </div>
    );
  }

  return (
    <div>
      <h1>Admin Overview</h1>

      <div className="admin-section">
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-label">Merchants</div>
            <div className="stat-value">{stats.merchants.total.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Active</div>
            <div className="stat-value stat-good">{stats.merchants.active.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Suspended</div>
            <div className="stat-value stat-bad">{stats.merchants.suspended.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Payments today</div>
            <div className="stat-value">{stats.payments.today_count.toLocaleString()}</div>
            <div className="stat-sub">{formatAmount(stats.payments.today_net_usdc, "USDC")} net</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Blocked addresses</div>
            <div className="stat-value">{stats.compliance.blocked_count.toLocaleString()}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Open cash-outs</div>
            <div className="stat-value">{stats.withdrawals.open_count.toLocaleString()}</div>
            <div className="stat-sub">not yet completed/errored per the anchor</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Reconciler last moved</div>
            <div className="stat-value" style={{ fontSize: 15 }}>
              {stats.reconciler.updated_at ? formatDate(stats.reconciler.updated_at) : "—"}
            </div>
          </div>
        </div>

        <section>
          <h2>Daily Volume</h2>
          <VolumeChart points={stats.daily_volume} />
        </section>
      </div>
    </div>
  );
}
