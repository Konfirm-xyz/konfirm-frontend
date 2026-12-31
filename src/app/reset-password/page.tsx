"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import PasswordInput from "@/components/PasswordInput";
import { apiPost } from "@/lib/api";
import ThemeToggle from "@/app/ThemeToggle";

function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState("");
  const [success, setSuccess] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [expired, setExpired] = useState(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (redirectTimer.current) clearTimeout(redirectTimer.current);
  }, []);

  function checkMismatch() {
    if (confirm && password !== confirm) {
      setMismatch(true);
      setStatus("The two passwords don't match.");
      setSuccess(false);
    } else {
      setMismatch(false);
      setStatus("");
      setSuccess(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setMismatch(true);
      setStatus("The two passwords don't match.");
      setSuccess(false);
      return;
    }
    setMismatch(false);
    setSubmitting(true);
    setStatus("");
    setSuccess(false);
    setExpired(false);
    try {
      const result = await apiPost("/auth/reset-password", { token, password });
      if (!result.ok) {
        setExpired([400, 404, 410].includes(result.status));
        setStatus(
          [400, 404, 410].includes(result.status)
            ? "This reset link is invalid or has expired."
            : result.message || "Could not reset your password. Please try again.",
        );
        setSubmitting(false);
        return;
      }
      setSuccess(true);
      setStatus("Password updated — redirecting to log in…");
      redirectTimer.current = setTimeout(() => router.push("/login"), 1500);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not reset your password. Please try again.");
      setSubmitting(false);
    }
  }

  if (!token) {
    return (
      <p className="sub">
        This reset link is incomplete. <Link href="/forgot-password">Request a new one</Link>.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="password">New password</label>
        <PasswordInput
          id="password"
          autoComplete="new-password"
          autoFocus
          minLength={8}
          maxLength={72}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={mismatch || Boolean(status)}
          aria-describedby={status ? "form-status" : undefined}
        />
      </div>
      <div className="field">
        <label htmlFor="confirm">Confirm new password</label>
        <PasswordInput
          id="confirm"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          onBlur={checkMismatch}
          aria-invalid={mismatch || Boolean(status)}
          aria-describedby={status ? "form-status" : undefined}
        />
      </div>
      <button type="submit" className="primary" disabled={submitting}>
        {submitting ? "Setting password…" : "Set new password"}
      </button>
      <div
        id="form-status"
        className={`status${status && !success ? " error" : ""}`}
        role="alert"
        aria-live={status ? "assertive" : "polite"}
      >
        {status}
        {expired && (
          <>
            {" "}
            <Link href="/forgot-password">Request a new link</Link>.
          </>
        )}
      </div>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="page-center auth">
      <div className="card narrow">
        <div className="brand" style={{ marginBottom: 24 }}>
          <span className="mark">✓</span> Konfirm
          <ThemeToggle />
        </div>
        <h1 style={{ marginBottom: 22 }}>Choose a new password</h1>
        <Suspense>
          <ResetPasswordForm />
        </Suspense>
        <div className="footer">
          <Link href="/login">Back to log in</Link>
        </div>
      </div>
    </div>
  );
}
