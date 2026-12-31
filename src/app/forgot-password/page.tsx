"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { apiPost } from "@/lib/api";
import ThemeToggle from "@/app/ThemeToggle";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await apiPost("/auth/forgot-password", { email });
      // Enumeration-safe: treat 404 the same as success.
      if (result.ok || result.status === 404) {
        setSent(true);
      } else if (result.status === 429) {
        setError("Too many requests — try again in a few minutes.");
      } else {
        setError("We couldn't send a reset link right now. Please try again.");
      }
    } catch {
      setError("We couldn't send a reset link right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-center auth">
      <div className="card narrow">
        <div className="brand" style={{ marginBottom: 24 }}>
          <span className="mark">✓</span> Konfirm
          <ThemeToggle />
        </div>
        <h1>Forgot password</h1>
        <p className="sub">Enter your email and we&apos;ll send you a reset link.</p>

        {sent ? (
          <div className="status" role="status">
            If an account exists for {email}, a reset link has been sent.
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="email"
                autoFocus
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "form-status" : undefined}
              />
            </div>
            <button type="submit" className="primary" disabled={submitting}>
              {submitting ? "Sending…" : "Send reset link"}
            </button>
            <div id="form-status" className={`status${error ? " error" : ""}`} role="alert">
              {error}
            </div>
          </form>
        )}

        <div className="footer">
          <Link href="/login">Back to log in</Link>
        </div>
      </div>
    </div>
  );
}
