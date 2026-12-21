"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SESSION_EXPIRED_EVENT } from "@/lib/api";

// Routes that must never bounce to the merchant login on a 401: the auth pages
// themselves, and /admin/* which has its own login flow.
function isExcluded(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/signup" ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/")
  );
}

/**
 * Turns the app-wide `SESSION_EXPIRED_EVENT` (dispatched by `apiFetch` on a
 * 401) into a single redirect to `/login?reason=session_expired&next=…`.
 */
export default function SessionExpiryListener() {
  const router = useRouter();
  const pathname = usePathname();
  const redirecting = useRef(false);

  // A new route means any previous redirect has completed.
  useEffect(() => {
    redirecting.current = false;
  }, [pathname]);

  useEffect(() => {
    function onExpired() {
      if (redirecting.current) return;
      const { pathname: current, search } = window.location;
      if (isExcluded(current)) return;
      redirecting.current = true;
      router.replace(
        `/login?reason=session_expired&next=${encodeURIComponent(current + search)}`,
      );
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [router]);
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { SESSION_EXPIRED_EVENT } from "@/lib/api";

export default function SessionExpiryListener() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!pathname || pathname === "/login" || pathname === "/signup" ||
        pathname === "/admin" || pathname.startsWith("/admin/")) return;

    let redirecting = false;
    function onExpiry() {
      if (redirecting) return;
      redirecting = true;
      const next = window.location.pathname + window.location.search;
      router.replace("/login?reason=session_expired&next=" + encodeURIComponent(next));
    }

    window.addEventListener(SESSION_EXPIRED_EVENT, onExpiry);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpiry);
  }, [pathname, router]);

  return null;
}
