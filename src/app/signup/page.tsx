"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import PasswordInput from "@/components/PasswordInput";
import { apiFetch, apiPost } from "@/lib/api";
import { reportError } from "@/lib/report-error";
import { STELLAR_NETWORK } from "@/lib/network";
import ThemeToggle from "@/app/ThemeToggle";

const SIGNUP_REDIRECT = "/new?welcome=verify-email";

type SignupField = "name" | "email" | "password" | "address";
type SignupFieldErrors = Partial<Record<SignupField, string>>;

function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SignupFieldErrors>({});
  const [status, setStatus] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Already-authenticated visitors shouldn't see the signup form — bounce
  // them straight to the app instead.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch("/auth/me");
        if (!cancelled && res.ok) {
          router.replace("/activity");
          return;
        }
      } catch {
        // Ignore — just means we stay on the signup page.
      }
      if (!cancelled) setCheckingAuth(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Present only when someone arrived via another merchant's referral
  // link (see /referrals) — an invalid/expired code is rejected silently
  // server-side, not surfaced as an error here, since it should never
  // block signing up.
  const referralCode = searchParams.get("ref");

  function clearFieldError(field: SignupField) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setStatus("");
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const addressTrimmed = address.trim();
    const errors: SignupFieldErrors = {};
    const emailInput = e.currentTarget.elements.namedItem("email");

    if (!name.trim()) errors.name = "Enter your business name.";
    if (emailInput instanceof HTMLInputElement) {
      if (emailInput.validity.valueMissing) errors.email = "Enter your email address.";
      else if (emailInput.validity.typeMismatch) errors.email = "Enter a valid email address.";
    }
    if (password.length < 8) errors.password = "Use at least 8 characters for your password.";
    if (!/^G[A-Z2-7]{55}$/.test(addressTrimmed)) errors.address = "Enter a valid Stellar G... address.";

    setStatus("");
    setFieldErrors(errors);
    const firstInvalidField = (Object.keys(errors) as SignupField[])[0];
    if (firstInvalidField) {
      document.getElementById(firstInvalidField)?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiPost("/auth/signup", {
        name,
        email,
        password,
        stellar_base_address: addressTrimmed,
        ...(referralCode ? { referral_code: referralCode } : {}),
      });
      if (!result.ok) {
        throw new Error(result.message || "Check your details — something in that form was not right.");
      }
      // New accounts are 'pending' until the emailed link (/verify-email) is
      // opened. First run goes straight to creating a link (the one thing a
      // new merchant came to do); /new shows the verify-email reminder.
      router.push(SIGNUP_REDIRECT);
    } catch (err) {
      reportError("signup", err);
      setStatus(err instanceof Error ? err.message : "Could not create your account. Please try again.");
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
        <h1 style={{ marginBottom: 22 }}>Create your account</h1>
        {referralCode && (
          <div className="status" style={{ marginBottom: 16, background: "var(--surface)", padding: "10px 14px", borderRadius: 8 }}>
            You were referred by another merchant — this is credited automatically, nothing else to do.
          </div>
        )}
        <form onSubmit={handleSubmit} noValidate>
          <div className="field">
            <label htmlFor="name">Business name</label>
            <input
              id="name"
              type="text"
              autoComplete="organization"
              autoFocus
              required
              maxLength={120}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clearFieldError("name");
              }}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? "name-error" : undefined}
            />
            {fieldErrors.name && <div id="name-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.name}</div>}
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? "email-error" : undefined}
            />
            {fieldErrors.email && <div id="email-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.email}</div>}
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <PasswordInput
              id="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFieldError("password");
              }}
              aria-invalid={fieldErrors.password ? true : undefined}
              aria-describedby={fieldErrors.password ? "password-error password-hint" : "password-hint"}
            />
            {fieldErrors.password && <div id="password-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.password}</div>}
            <div id="password-hint" className="hint">At least 8 characters (72 max).</div>
          </div>
          <div className="field">
            <label htmlFor="address">Your Stellar payout address</label>
            <input
              id="address"
              type="text"
              placeholder="G..."
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              required
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                clearFieldError("address");
              }}
              aria-invalid={fieldErrors.address ? true : undefined}
              aria-describedby={fieldErrors.address ? "address-error address-hint wallet-help" : "address-hint wallet-help"}
            />
            {fieldErrors.address && <div id="address-error" className="hint" style={{ color: "var(--error)" }}>{fieldErrors.address}</div>}
            <div id="address-hint" className="hint">This is where your payments land — Konfirm never holds your funds.</div>
            <div id="wallet-help" className="hint">
              A Stellar address is your wallet&apos;s public ID: 56 characters starting with G. Never paste a secret
              key (it starts with S).
              {STELLAR_NETWORK !== "public" && (
                <>
                  {" "}
                  Konfirm runs on Stellar testnet (test money only). No address yet? Install Freighter, create an
                  account, switch its network to Testnet, then copy your address. Fund it with free test XLM so it can
                  receive payments.
                </>
              )}
            </div>
            <a className="wallet-link" href="https://www.freighter.app/" target="_blank" rel="noopener noreferrer">
              Get Freighter, now called Varial (official site)
            </a>
          </div>
          <button type="submit" className="primary" disabled={submitting}>
            {submitting ? "Creating account…" : "Create account"}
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
          Already have an account? <Link href="/login">Log in</Link>
        </div>
      </div>
    </div>
  );
}

// useSearchParams() requires a Suspense boundary in the app router — same
// pattern already used in src/app/reset-password/page.tsx for the same reason.
export default function SignupPage() {
  return (
    <Suspense fallback={null}>
      <SignupForm />
    </Suspense>
  );
}
