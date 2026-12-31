"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { apiPost } from "@/lib/api";
import { broadcastLogout, useRequireAuth } from "@/lib/useAuth";
import ThemeToggle from "@/app/ThemeToggle";

interface Admin {
  name: string;
}

const NAV_GROUPS = [
  {
    label: "Platform",
    items: [
      { href: "/admin", label: "Overview" },
      { href: "/admin/merchants", label: "Merchants" },
      { href: "/admin/users", label: "Users" },
    ],
  },
  {
    label: "Finance",
    items: [
      { href: "/admin/payments", label: "Payments" },
      { href: "/admin/fee-revenue", label: "Fee Revenue" },
      { href: "/admin/fees-owed", label: "Fees Owed" },
      { href: "/admin/exchange-rate", label: "Exchange Rate" },
      { href: "/admin/pay-links", label: "Pay Links" },
      { href: "/admin/x402-settlements", label: "x402 Settlements" },
      { href: "/admin/withdrawals", label: "Withdrawals" },
    ],
  },
  {
    label: "Infrastructure",
    items: [
      { href: "/admin/compliance", label: "Compliance" },
      { href: "/admin/reconciler", label: "Reconciler" },
      { href: "/admin/blockchain", label: "Blockchain" },
      { href: "/admin/wallets", label: "Wallets" },
      { href: "/admin/treasury", label: "Treasury" },
      { href: "/admin/facilitator", label: "Facilitator" },
      { href: "/admin/notifications", label: "Notifications" },
    ],
  },
  {
    label: "Growth",
    items: [
      { href: "/admin/referrals", label: "Referrals" },
      { href: "/admin/bazaar", label: "Bazaar" },
    ],
  },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLoginPage = pathname === "/admin/login";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close the mobile sidebar whenever the route changes so the newly loaded
  // page isn't left covered by the open overlay (state adjusted during render,
  // React's recommended alternative to a setState-in-effect).
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setSidebarOpen(false);
  }

  // Escape closes the mobile drawer and returns focus to the toggle (#298).
  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSidebarOpen(false);
        toggleRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  // The login page itself never needs this check — running it there too
  // would just redirect straight back to itself.
  const { resolved, data: admin, error, retry } = useRequireAuth<Admin>({
    meEndpoint: "/admin/auth/me",
    loginPath: "/admin/login",
    skip: isLoginPage,
    select: (body) => (body as { admin: Admin }).admin,
  });

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const result = await apiPost("/admin/auth/logout");
      if (!result.ok) {
        setLogoutError("Couldn't log out — try again");
        return;
      }
      // Tell other tabs (and this tab's auth listeners) the session ended (#402).
      broadcastLogout();
      router.push("/admin/login");
    } catch {
      setLogoutError("Couldn't log out — try again");
    } finally {
      setLoggingOut(false);
    }
  }

  if (isLoginPage) return <>{children}</>;
  if (error) {
    // The auth check failed for a non-auth reason (5xx / network) (#403).
    return (
      <div className="admin-main">
        <div role="alert" className="hint">
          <p>Couldn&apos;t reach the server to verify your admin session.</p>
          <button type="button" onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (!resolved) return null;

  return (
    <div className={`admin-shell${sidebarOpen ? " sidebar-open" : ""}`}>
      <button
        ref={toggleRef}
        type="button"
        className="admin-sidebar-toggle"
        aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={sidebarOpen}
        aria-controls="admin-sidebar"
        onClick={() => setSidebarOpen((open) => !open)}
      >
        <span aria-hidden="true">{sidebarOpen ? "✕" : "☰"}</span>
      </button>
      <aside id="admin-sidebar" className="admin-sidebar">
        <div className="brand">
          <span className="mark">✓</span> Konfirm Admin
        </div>
        <nav className="admin-sidebar-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="admin-sidebar-group">
              <div className="admin-sidebar-group-label">{group.label}</div>
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={pathname === item.href ? "active" : ""}
                  aria-current={pathname === item.href ? "page" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          {admin && <div className="hint">{admin.name}</div>}
          <ThemeToggle />
          {logoutError && (
            <div className="hint" role="alert">
              {logoutError}
            </div>
          )}
          <button type="button" onClick={handleLogout} disabled={loggingOut}>
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </aside>
      <div className="admin-main">{children}</div>
      {sidebarOpen && (
        <button
          type="button"
          className="admin-sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
    </div>
  );
}
