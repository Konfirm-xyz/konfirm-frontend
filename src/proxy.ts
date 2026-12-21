import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// Next.js 16 renamed the `middleware` file convention to `proxy` — same
// mechanics, different file/export name (confirmed against this version's
// own bundled docs, not assumed from older training data).
//
// A cheap, edge-level presence check only — not a real auth verification.
// The actual check still happens exactly as before: each protected page's
// useRequireAuth hook calls the real /auth/me or /admin/auth/me endpoint
// and redirects on failure. This only spares an unauthenticated visitor
// the round trip of downloading the client bundle, mounting the page, and
// running that effect before redirecting — the flash of protected UI and
// wasted JS execution that happened on every protected page load without
// this. A present-but-expired-or-invalid cookie still passes this check
// and gets redirected by the real client-side check instead, same
// end result as before this file existed.
const ADMIN_COOKIE = "konfirm_admin_session";
const MERCHANT_COOKIE = "konfirm_session";
const MERCHANT_PROTECTED_PATHS = ["/new", "/activity", "/cashout", "/referrals", "/links"];
const MERCHANT_PROTECTED_PATH_SET = new Set(MERCHANT_PROTECTED_PATHS);

// Every authenticated-only route group gets X-Robots-Tag: noindex, nofollow.
// Derived from MERCHANT_PROTECTED_PATHS plus the admin and pay route groups so
// the noindex list can't drift from the protected-path list.
const NOINDEX_PREFIXES = ["/admin", "/pay", ...MERCHANT_PROTECTED_PATHS];

function isNoindexPath(pathname: string): boolean {
  return NOINDEX_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/admin") && pathname !== "/admin/login") {
    if (!request.cookies.has(ADMIN_COOKIE)) {
      return NextResponse.redirect(new URL("/admin/login", request.url));
    }
    const response = NextResponse.next();
    if (isNoindexPath(pathname)) {
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return response;
  }

  if (MERCHANT_PROTECTED_PATH_SET.has(pathname) && !request.cookies.has(MERCHANT_COOKIE)) {
    // `pathname` is already known to be in MERCHANT_PROTECTED_PATH_SET here, so
    // only allowlisted paths can ever be placed in `next`. The login page
    // re-validates it as a same-origin relative path before using it.
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(loginUrl);
  }

  const response = NextResponse.next();
  if (isNoindexPath(pathname)) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

// Next's compiler statically parses this array at build time without
// executing any JS — a spread of MERCHANT_PROTECTED_PATHS here (even
// though it's a plain const two lines up) isn't something it can
// evaluate, and fails every request with a 500 ("can't recognize the
// exported `config` field"). Must be a literal; kept in sync with
// MERCHANT_PROTECTED_PATHS by hand, which proxy()'s own matching logic
// above still uses as the single source of truth for behavior.
export const config = {
  matcher: ["/admin/:path*", "/pay/:path*", "/new", "/activity", "/cashout", "/referrals", "/links"],
};
