// Minimal i18n utility for the checkout flow.
// Reads the browser's navigator.language at runtime and resolves the best
// matching locale from the set of shipped message files. Falls back to "en".
//
// Usage (client components only — uses navigator):
//   import { useCheckoutMessages, useLocale } from "@/lib/i18n";
//   const t = useCheckoutMessages();
//   t("scanQr")  // → locale-appropriate string

import { useEffect, useState } from "react";
import enMessages from "../../messages/en.json";

type CheckoutMessages = typeof enMessages.checkout;
export type CheckoutMessageKey = keyof CheckoutMessages;

// Add new locales here as messages/*.json files are added.
const SUPPORTED_LOCALES = ["pt-BR", "en"] as const;
type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function bestLocale(lang: string): SupportedLocale {
  // Exact match first (e.g. "pt-BR")
  if ((SUPPORTED_LOCALES as readonly string[]).includes(lang)) return lang as SupportedLocale;
  // Language-only match (e.g. "pt" → "pt-BR"). An empty navigator.language
  // yields an empty prefix, which must not match anything.
  const prefix = lang.split("-")[0].toLowerCase();
  if (!prefix) return "en";
  // Exact, case-insensitive comparison: "p" must not match "pt-BR".
  const found = SUPPORTED_LOCALES.find((l) => l.split("-")[0].toLowerCase() === prefix);
  return found ?? "en";
}

async function loadMessages(locale: SupportedLocale): Promise<CheckoutMessages> {
  try {
    const mod = await import(`../../messages/${locale}.json`);
    return ((mod.default ?? mod) as typeof enMessages).checkout;
  } catch {
    return enMessages.checkout;
  }
}

/**
 * Returns a translation function for the checkout namespace.
 * Before locale messages have loaded, returns English strings (bundled at
 * build time to avoid a loading flash on the common case).
 */
export function useCheckoutMessages(): (key: CheckoutMessageKey, vars?: Record<string, string>) => string {
  const [msgs, setMsgs] = useState<CheckoutMessages | null>(null);

  useEffect(() => {
    const lang = typeof navigator !== "undefined" ? navigator.language : "en";
    const locale = bestLocale(lang);

    // No async load needed for English — it's the build-time default.
    if (locale === "en") return;

    loadMessages(locale).then(setMsgs).catch(() => {});
  }, []);

  return (key: CheckoutMessageKey, vars?: Record<string, string>) => {
    // Fall back to the English string per-key when the loaded locale is
    // missing that specific key, not only when the whole locale hasn't loaded.
    const raw = ((msgs?.[key] ?? enMessages.checkout[key]) as string);
    if (!vars) return raw;
    return Object.entries(vars).reduce((acc, [k, v]) => acc.replaceAll(`{${k}}`, v), raw);
  };
}

/**
 * Returns the BCP 47 locale tag matching the browser's language preference,
 * restricted to what we actually ship.
 */
export function useLocale(): SupportedLocale {
  const [locale, setLocale] = useState<SupportedLocale>("en");
  useEffect(() => {
    const lang = typeof navigator !== "undefined" ? navigator.language : "en";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- navigator is unavailable during SSR; this recomputes the locale once, after mount, on the client only
    setLocale(bestLocale(lang));
  }, []);
  return locale;
}
