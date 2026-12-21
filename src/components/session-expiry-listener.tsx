"use client";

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
