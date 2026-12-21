"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { apiPost } from "@/lib/api";
import { notifyLogout, useRequireAuth } from "@/lib/useAuth";

interface AdminMe {
  id: string;
  email: string;
  role: string;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { resolved, data, error, retry } = useRequireAuth<AdminMe>({
  const isLoginPage = pathname === "/admin/login";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  // Close the mobile sidebar whenever the route changes so the newly loaded
  // page isn't left covered by the open overlay.
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  // The login page itself never needs this check — running it there too
  // would just redirect straight back to itself.
  const { resolved, data: admin } = useRequireAuth<Admin>({
    meEndpoint: "/admin/auth/me",
    loginPath: "/admin/login",
  });
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    if (error) {
      // Auth check failed for a non-auth reason; surface retry UI below.
    }
  }, [error]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const result = await apiPost("/admin/auth/logout");
      if (!result.ok) {
        setLogoutError("Logout failed. Please try again.");
        return;
      }
      notifyLogout();
      router.push("/admin/login");
    } finally {
      setLoggingOut(false);
    }
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div role="alert" className="max-w-sm space-y-4 text-center">
          <p className="text-sm text-gray-600">
            Couldn&apos;t reach the server to verify your admin session.
          </p>
          <button
            type="button"
            onClick={retry}
            className="rounded-md bg-black px-4 py-2 text-sm font-medium text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!resolved || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-gray-500">Loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <span className="text-sm font-medium">Admin</span>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-600">{data.email}</span>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="rounded-md border px-3 py-1.5 text-sm"
          >
            {loggingOut ? "Logging out…" : "Log out"}
          </button>
        </div>
      </header>
      {logoutError && (
        <p className="px-6 py-2 text-sm text-red-600">{logoutError}</p>
      )}
      <main className="p-6">{children}</main>
    </div>
  );
}
