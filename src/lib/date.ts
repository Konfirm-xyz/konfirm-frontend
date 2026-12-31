/**
 * Unambiguous date + time with an explicit zone, e.g. "30 Dec 2026, 14:05 UTC"
 * (en-GB) or "Dec 30, 2026, 14:05 UTC" (en). Month is always spelled, the
 * clock is 24h, and the zone name is always printed. Without `timeZone` the
 * viewer's own zone is used. Unparseable input is returned unchanged.
 */
export function formatDateTime(iso: string, locale = "en", timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const opts: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
    ...(timeZone ? { timeZone } : {}),
  };
  try {
    return new Intl.DateTimeFormat(locale, opts).format(d);
  } catch {
    return new Intl.DateTimeFormat("en", opts).format(d);
  }
}

/** Calendar day in UTC with the month spelled, e.g. "Dec 30, 2026 UTC". */
export function formatUtcDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
  return `${day} UTC`;
}
