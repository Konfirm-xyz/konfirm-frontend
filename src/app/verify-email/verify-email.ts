import { API_BASE } from "@/lib/api";

export type VerifyOutcome = "verified" | "already" | "expired" | "invalid" | "rate_limited" | "network";

/**
 * Confirms a signup email token with the backend (POST /auth/confirm-email).
 * Never logs or reports the token.
 */
export async function confirmEmailToken(token: string): Promise<VerifyOutcome> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/auth/confirm-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ token }),
    });
  } catch {
    return "network";
  }
  if (res.ok) return "verified";
  if (res.status === 429) return "rate_limited";
  if (res.status >= 500) return "network";
  const body = (await res.json().catch(() => null)) as { message?: unknown } | null;
  const raw = Array.isArray(body?.message) ? body?.message.join(" ") : body?.message;
  const message = typeof raw === "string" ? raw.toLowerCase() : "";
  if (message.includes("already used")) return "already";
  if (message.includes("expired") && !message.includes("invalid")) return "expired";
  return "invalid";
}

/** Tokens are 20–200 chars (backend schema); anything else is not worth sending. */
export function plausibleToken(token: string | null): token is string {
  return !!token && token.length >= 20 && token.length <= 200 && /^[A-Za-z0-9_\-.~]+$/.test(token);
}
