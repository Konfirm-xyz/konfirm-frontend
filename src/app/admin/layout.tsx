"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import AdminNav from "@/components/admin/AdminNav";
import { apiPost } from "@/lib/api";
import { notifyLogout, useRequireAuth } from "@/lib/useAuth";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useRequireAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!sidebarOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSidebarOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    if (sidebarOpen) {
      const firstFocusable = sidebarRef.current?.querySelector<HTMLElement>(
        'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      firstFocusable?.focus();
    } else {
      toggleRef.current?.focus();
    }
  }, [sidebarOpen]);

  const handleLogout = async () => {
    setError(null);
    const result = await apiPost("/admin/auth/logout");
    if (result.ok) {
      notifyLogout();
      router.push("/admin/login");
    } else {
      setError(result.error ?? "Logout failed");
    }
  };

  if (loading) {
    return <div className="admin-loading">Loading…</div>;
  }

  if (!user) {
    return null;
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <button
          ref={toggleRef}
          type="button"
          className="admin-nav-toggle"
          aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={sidebarOpen}
          aria-controls="admin-sidebar"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          ☰
        </button>
        <span className="admin-title">Admin</span>
      </header>

      <aside
        id="admin-sidebar"
        ref={sidebarRef}
        className="admin-sidebar"
        data-open={sidebarOpen}
      >
        <AdminNav onLogout={handleLogout} />
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className="admin-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <main
        className="admin-main"
        aria-hidden={sidebarOpen || undefined}
        inert={sidebarOpen ? "" : undefined}
      >
        {error && (
          <div role="alert" className="admin-error">
            {error}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
