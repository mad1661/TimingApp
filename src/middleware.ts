import { NextRequest, NextResponse } from "next/server";
import {
  isPublicApiRequest,
  isPublicPagePath,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-public";

/**
 * Edge gate: cookie presence + public allowlist.
 * Real verification (signature, revocation, allowlist) runs in Node via
 * requireApiAuth / verifySession on every /api route and on /api/auth/me.
 * Middleware cannot load firebase-admin on the Edge runtime.
 *
 * AUTH_DEV_BYPASS is consulted only when K_SERVICE is unset (not Cloud Run).
 * Edge middleware cannot see K_SERVICE the same way on every host; the Node
 * handler re-checks isDevAuthBypassEnabled() before trusting a missing cookie.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const session = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const maybeDevBypass =
    process.env.AUTH_DEV_BYPASS === "1" && !process.env.K_SERVICE;

  if (pathname.startsWith("/api/")) {
    if (isPublicApiRequest(req.method, req.nextUrl)) {
      return NextResponse.next();
    }
    if (!session && !maybeDevBypass) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (isPublicPagePath(pathname)) {
    return NextResponse.next();
  }

  if (!session && !maybeDevBypass) {
    const login = new URL("/login", req.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
