// Post-login redirect target validation.
//
// Only same-origin paths are allowed. Anything that a browser or the WHATWG
// URL parser could turn into a different origin (protocol-relative "//x",
// backslash variants "/\x", control characters that parsers strip, schemes)
// falls back to the default.

export const DEFAULT_AFTER_LOGIN = "/activity";

// C0 controls, DEL and whitespace: URL parsers strip tabs/newlines, which turns
// "/\t/evil" into "//evil".
const UNSAFE_CHARS = /[\u0000-\u0020\u007f\\]/;
// Percent-encoded slash or backslash: decoded by some routers/servers.
const ENCODED_SEPARATOR = /%(2f|5c)/i;

export function safeNextPath(raw: string | null | undefined, origin: string): string {
  if (!raw || typeof raw !== "string") return DEFAULT_AFTER_LOGIN;
  if (!raw.startsWith("/") || raw.startsWith("//")) return DEFAULT_AFTER_LOGIN;
  if (UNSAFE_CHARS.test(raw) || ENCODED_SEPARATOR.test(raw)) return DEFAULT_AFTER_LOGIN;

  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== new URL(origin).origin) return DEFAULT_AFTER_LOGIN;
  // Never bounce back into the login page itself.
  if (url.pathname === "/login") return DEFAULT_AFTER_LOGIN;
  return url.pathname + url.search + url.hash;
}
