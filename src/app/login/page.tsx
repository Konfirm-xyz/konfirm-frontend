"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import PasswordInput from "@/components/PasswordInput";
import { API_BASE, apiPost } from "@/lib/api";
import { reportError } from "@/lib/report-error";
import { safeNextPath } from "@/lib/safe-redirect";
import ThemeToggle from "@/app/ThemeToggle";

type LoginField = "email" | "password";
type LoginFieldErrors = Partial<Record<LoginField, string>>;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [credentialsRejected, setCredentialsRejected] = useState(false);
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  // Surface a distinct banner when the user was bounced here by a real
  // session expiry (401), as opposed to a backend outage or network error.
  const reason = searchParams.get("reason");
  const sessionExpired = reason === "session_expired";

  // Preserve the return path so a bounced user lands back where they were
  // (e.g. /new with a restored draft) instead of the default /activity.
  const rawNext = searchParams.get("next");
  const nextPath = safeNextPath(
    rawNext,
    typeof window !== "undefined" ? window.location.origin : "http://localhost",
  );

  // Already-authenticated visitors shouldn't see the login form — bounce
  // them straight to the app instead. Shown only after the check completes
  // so they never see a flash of the login UI.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/me`, { credentials: "include" });
        if (!cancelled && res.ok) {
          router.replace(nextPath);
          return;
        }
      } catch {
        // Network error — just show the form.
      }
      if (!cancelled) setCheckingAuth(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [router, nextPath]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errors: LoginFieldErrors = {};
    const emailInput = e.currentTarget.elements.namedItem("email");
    if (emailInput instanceof HTMLInputElement) {
      if (emailInput.validity.valueMissing) errors.email = "Enter your email address.";
      else if (emailInput.validity.typeMismatch) errors.email = "Enter a valid email address.";
    }
    if (!password) errors.password = "Enter your password.";

    setStatus("");
    setCredentialsRejected(false);
    setFieldErrors(errors);
    const firstInvalidField = (Object.keys(errors) as LoginField[])[0];
    if (firstInvalidField) {
      document.getElementById(firstInvalidField)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiPost("/auth/login", { email, password });
      if (!result.ok) {
        setStatus(result.message);
        setCredentialsRejected(result.status === 401);
        return;
      }
      router.push(nextPath);
    } catch (err) {
      reportError("login", err);
      setStatus(err instanceof Error ? err.message : "Could not log in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingAuth) return null;

  return (
    <div className="page-center auth">
      <div className="card">
        <div className="brand" style={{ marginBottom: 24 }}>
          <span className="mark">✓</span> Konfirm
          <ThemeToggle />
        </div>
        <h1 style={{ marginBottom: 22 }}>Log in</h1>
        {sessionExpired && (
          <div className="status error" role="alert" aria-live="assertive" style={{ marginBottom: 16 }}>
            Your session expired. Please log in again.
          </div>
        )}
        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setFieldErrors((current) => ({ ...current, email: undefined }));
                setCredentialsRejected(false);
                setStatus("");
              }}
              aria-invalid={fieldErrors.email || credentialsRejected ? true : undefined}
              aria-describedby={
                [fieldErrors.email ? "email-error" : "", credentialsRejected ? "form-status" : ""]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {fieldErrors.email && <div id="email-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.email}</div>}
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              maxLength={72}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErrors((current) => ({ ...current, password: undefined }));
                setCredentialsRejected(false);
                setStatus("");
              }}
              aria-invalid={fieldErrors.password || credentialsRejected ? true : undefined}
              aria-describedby={
                [fieldErrors.password ? "password-error" : "", credentialsRejected ? "form-status" : ""]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
            {fieldErrors.password && <div id="password-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.password}</div>}
          </div>
          <button type="submit" className="primary" disabled={submitting}>
            {submitting ? "Logging in…" : "Log in"}
          </button>
          <div
            id="form-status"
            className={`status${status ? " error" : ""}`}
            role="alert"
            aria-live={status ? "assertive" : "polite"}
          >
            {status}
          </div>
        </form>
        <div className="footer">
          <Link href="/forgot-password">Forgot your password?</Link>
          <br />
          New here? <Link href="/signup">Create an account</Link>
        </div>
      </div>
    </div>
  );
}

// useSearchParams() requires a Suspense boundary in the app router — same
// pattern used in src/app/signup/page.tsx and src/app/reset-password/page.tsx.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
