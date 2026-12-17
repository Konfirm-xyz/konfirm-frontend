"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { reportError } from "@/lib/report-error";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname();
  // A throw inside `admin/layout.tsx`'s render body bypasses `admin/error.tsx`
  // (error boundaries do not wrap the layout above them in the same segment)
  // and surfaces here instead. Keep the fallback path-aware so admin users
  // still get admin-appropriate recovery destinations.
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  useEffect(() => {
    reportError(error, "error-boundary");
  }, [error]);

  return (
    <div className="empty" role="alert">
      <h1>Something went wrong</h1>
      <p>
        {isAdmin
          ? "The admin console hit an unexpected error. You can retry, or sign in again to recover."
          : "An unexpected error occurred. Our team has been notified. You can try again, or come back later."}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 12 }}>
        <button type="button" className="btn-secondary" onClick={() => reset()}>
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
