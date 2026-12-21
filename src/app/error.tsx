"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { isErrorReportingEnabled, reportError } from "@/lib/error-reporter";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname() ?? "";
  // A throw inside `admin/layout.tsx`'s render body bypasses `admin/error.tsx`
  // and surfaces here instead, so keep the fallback path-aware.
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  useEffect(() => {
    reportError(error, "error-boundary");
  }, [error]);

  const notified = isErrorReportingEnabled() ? " Our team has been notified." : "";

  return (
    <div className="empty" role="alert">
      <h1>Something went wrong</h1>
      <p>
        {isAdmin
          ? "The admin console hit an unexpected error. You can retry, or sign in again to recover."
          : "An unexpected error occurred. Our team has been notified. You can try again, or come back later."}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <button type="button" className="secondary" onClick={() => reset()}>
          Try again
        </button>
        {isAdmin ? (
          <>
            <Link href="/admin">Back to admin</Link>
            <Link href="/admin/login">Admin sign in</Link>
          </>
        ) : (
          <Link href="/login">Sign in</Link>
        )}
      </div>
    </div>
  );
}
