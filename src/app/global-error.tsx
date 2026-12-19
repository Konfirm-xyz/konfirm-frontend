'use client';

import { useEffect } from 'react';
import { isErrorReportingEnabled, reportError } from '@/lib/error-reporter';

/**
 * Root error boundary. Catches render-time crashes that escape the route-level
 * `error.tsx` (e.g. failures in the root layout). Reports the error via
 * `@/lib/error-reporter` (a no-op unless NEXT_PUBLIC_ERROR_REPORT_ENDPOINT is
 * set), then renders a minimal recovery UI.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportError(error, 'global-error-boundary');
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main
          style={{
            display: 'flex',
            minHeight: '100vh',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1rem',
            padding: '2rem',
            fontFamily: 'system-ui, sans-serif',
            textAlign: 'center',
          }}
        >
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600 }}>
            Something went wrong
          </h1>
          <p style={{ maxWidth: '32rem', color: '#555' }}>
            An unexpected error occurred.
            {isErrorReportingEnabled() ? ' Our team has been notified.' : ''} Please
            try again, and if the problem persists, contact support.
          </p>
          {error.digest ? (
            <p style={{ fontSize: '0.75rem', color: '#888' }}>
              Reference: {error.digest}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => reset()}
            style={{
              cursor: 'pointer',
              borderRadius: '0.375rem',
              border: '1px solid #ccc',
              padding: '0.5rem 1rem',
              fontSize: '0.875rem',
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

