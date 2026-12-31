"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { confirmEmailToken, plausibleToken, type VerifyOutcome } from "./verify-email";
import ThemeToggle from "@/app/ThemeToggle";

type ViewState = "verifying" | "missing" | VerifyOutcome;

const COPY: Record<Exclude<ViewState, "verifying">, { title: string; body: string }> = {
  verified: { title: "Email verified", body: "Your account is active. Log in to create your first payment link." },
  already: { title: "Already verified", body: "This link has already been used. Your account is active — just log in." },
  expired: {
    title: "This link has expired",
    body: "Verification links are valid for a limited time. Log in and we'll guide you to request a new one, or contact support@konfirm.xyz.",
  },
  invalid: {
    title: "This link isn't valid",
    body: "It may have been copied incompletely. Open the link straight from the email, or contact support@konfirm.xyz.",
  },
  missing: {
    title: "No verification code found",
    body: "Open the link from your signup email. If you pasted it, make sure the whole link was copied.",
  },
  rate_limited: { title: "Too many attempts", body: "Wait a minute, then try again." },
  network: { title: "We couldn't reach Konfirm", body: "Check your connection and try again." },
};

function VerifyEmail() {
  const [state, setState] = useState<ViewState>("verifying");
  // Held in memory only, so a retry works after the URL has been cleaned.
  const tokenRef = useRef<string | null>(null);
  const started = useRef(false);

  const run = useCallback(async () => {
    const token = tokenRef.current;
    if (!token) return;
    setState("verifying");
    setState(await confirmEmailToken(token));
  }, []);

  useEffect(() => {
    // Guard against React Strict Mode's double effect: the token is single-use,
    // so a second submit would report "already used".
    if (started.current) return;
    started.current = true;

    const url = new URL(window.location.href);
    const token = url.searchParams.get("token");
    // Remove the token from the address bar and history before anything else.
    if (url.searchParams.has("token")) {
      url.searchParams.delete("token");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    if (!plausibleToken(token)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL after hydration
      setState("missing");
      return;
    }
    tokenRef.current = token;
    void run();
  }, [run]);

  const done = state !== "verifying";
  const copy = done ? COPY[state] : null;
  const success = state === "verified" || state === "already";
  const canRetry = state === "network" || state === "rate_limited";

  return (
    <div className="page-center auth">
      <div className="card narrow">
        <div className="brand" style={{ marginBottom: 24 }}>
          <span className="mark">✓</span> Konfirm
          <ThemeToggle />
        </div>
        {!copy ? (
          <div role="status" aria-live="polite">
            <h1>Verifying your email…</h1>
            <p className="sub">This only takes a moment.</p>
          </div>
        ) : (
          <div role={success ? "status" : "alert"}>
            <h1>{copy.title}</h1>
            <p className="sub">{copy.body}</p>
          </div>
        )}
        {done && (
          <div className="actions-stack">
            {canRetry ? (
              <button type="button" className="primary" onClick={() => void run()}>
                Try again
              </button>
            ) : (
              <Link className="primary" href="/login">
                Log in
              </Link>
            )}
            {!success && (
              <Link className="secondary" href="/signup">
                Create an account
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return <VerifyEmail />;
}
