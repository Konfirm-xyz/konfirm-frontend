"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE } from "@/lib/api";

export type AuthFailureKind = "server_error" | "network";

const LOGOUT_EVENT = "auth:logout";

export function broadcastLogout() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOGOUT_EVENT, String(Date.now()));
  } catch {
    // localStorage may be unavailable (private mode); ignore.
  }
  window.dispatchEvent(new Event(LOGOUT_EVENT));
}

interface UseRequireAuthOptions<T> {
  meEndpoint: string;
  loginPath: string;
  skip?: boolean;
  select?: (body: unknown) => T;
}

interface UseRequireAuthResult<T> {
  resolved: boolean;
  data: T | null;
  error: AuthFailureKind | null;
  retry: () => void;
}

export function useRequireAuth<T = unknown>({
  meEndpoint,
  loginPath,
  skip = false,
  select,
}: UseRequireAuthOptions<T>): UseRequireAuthResult<T> {
  const router = useRouter();
  const [resolved, setResolved] = useState(false);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<AuthFailureKind | null>(null);
  const [attempt, setAttempt] = useState(0);
  const selectRef = useRef(select);
  // Held in a ref so an unstable router identity can never re-run the session
  // check in a loop (each check sets state → re-render → new deps → re-check).
  const routerRef = useRef(router);
  // Declared before the check effect so it always sees the latest values.
  useEffect(() => {
    selectRef.current = select;
    routerRef.current = router;
  });

  useEffect(() => {
    if (skip) return;
    let cancelled = false;

    async function check() {
      try {
        const res = await fetch(`${API_BASE}${meEndpoint}`, {
          credentials: "include",
        });
        if (cancelled) return;
        if (res.status === 401) {
          routerRef.current.push(`${loginPath}?reason=session_expired`);
          return;
        }
        if (!res.ok) {
          setError("server_error");
          setResolved(true);
          return;
        }
        const body = await res.json();
        if (cancelled) return;
        const selected = selectRef.current
          ? selectRef.current(body)
          : (body as T);
        setData(selected);
        setError(null);
        setResolved(true);
      } catch {
        if (cancelled) return;
        setError("network");
        setResolved(true);
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [meEndpoint, loginPath, skip, attempt]);

  // bfcache: when the page is restored from the back/forward cache, re-check
  // the session so a logged-out user can't see stale protected content.
  useEffect(() => {
    if (skip) return;
    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) setAttempt((n) => n + 1);
    }
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, [skip]);

  // Cross-tab logout: another tab broadcasting logout should send this tab to
  // the login page too.
  useEffect(() => {
    if (skip) return;
    function handleLogout() {
      routerRef.current.push(`${loginPath}?reason=session_expired`);
    }
    function handleStorage(event: StorageEvent) {
      if (event.key === LOGOUT_EVENT) handleLogout();
    }
    window.addEventListener(LOGOUT_EVENT, handleLogout);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(LOGOUT_EVENT, handleLogout);
      window.removeEventListener("storage", handleStorage);
    };
  }, [loginPath, skip]);

  return {
    resolved,
    data,
    error,
    retry: () => setAttempt((n) => n + 1),
  };
}
