"use client";

import { useEffect } from "react";
import Link from "next/link";
import { reportError } from "@/lib/report-error";

// NOTE: This boundary wraps admin/*/page.tsx and nested segments, but NOT
// admin/layout.tsx itself. A synchronous throw inside the admin layout's
// render body bypasses this file and is caught by the root src/app/error.tsx,
// which is path-aware and links back to /admin/login for /admin crashes.
// Keep admin/layout.tsx's render body trivial/guarded so this remains the
// documented behavior.
export default function AdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error);
  }, [error]);

  return (
    <div className="empty" role="alert">
      <h1>Admin error</h1>
      <p>Something went wrong loading this admin page.</p>
      <button type="button" className="primary" onClick={() => reset()}>
      <button type="button" className="secondary" onClick={() => reset()}>
        Try again
      </button>
      <p>
        <Link href="/admin">Back to Overview</Link>
      </p>
    </div>
  );
}
