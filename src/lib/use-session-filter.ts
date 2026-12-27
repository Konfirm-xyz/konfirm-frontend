"use client";
import { useEffect, useState } from "react";

/**
 * Filter state persisted to sessionStorage. Starts at `fallback` on both the
 * server and the first client render (no hydration mismatch), then restores a
 * validated stored value after mount.
 */
export function useSessionFilter<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
) {
  const [value, setValue] = useState<T>(fallback);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    const stored = sessionStorage.getItem(key);
    /* eslint-disable react-hooks/set-state-in-effect -- sessionStorage is client-only; restore once after hydration */
    if (stored !== null && (allowed as readonly string[]).includes(stored))
      setValue(stored as T);
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [key, allowed]);

  useEffect(() => {
    if (restored) sessionStorage.setItem(key, value);
  }, [key, value, restored]);

  return [value, setValue, restored] as const;
}
