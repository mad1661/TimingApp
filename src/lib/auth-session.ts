import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp } from "@/lib/firebase-admin";
import {
  isDevAuthBypassEnabled,
  isEmailAllowed,
} from "@/lib/auth-allowlist";
import {
  isPublicApiRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/auth-public";

export const SESSION_MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

export type SessionUser = {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
};

export function sessionCookieOptions(maxAgeSec: number) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSec,
  };
}

export function clearSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };
}

function adminAuth() {
  return getAuth(getAdminApp());
}

/**
 * Verify the Firebase session cookie and re-check the allowlist.
 * Returns null when missing/invalid; throws nothing for bad cookies.
 *
 * email_verified is NOT required: accounts are created in the Firebase
 * console (email/password), where the verified flag is often false until
 * the user clicks a verification link. The allowlist is the access gate.
 */
export async function verifySession(
  sessionCookie: string | undefined,
): Promise<SessionUser | null> {
  if (isDevAuthBypassEnabled()) {
    return {
      uid: "dev-bypass",
      email: "dev-bypass@localhost",
      emailVerified: true,
      name: "Dev Bypass",
    };
  }

  if (!sessionCookie) return null;

  try {
    const decoded = await adminAuth().verifySessionCookie(sessionCookie, true);
    if (decoded.firebase?.sign_in_provider === "anonymous") return null;
    const email = (decoded.email || "").toLowerCase();
    if (!email || !isEmailAllowed(email)) return null;
    return {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === "string" ? decoded.name : undefined,
    };
  } catch {
    return null;
  }
}

export async function verifySessionFromRequest(
  req: NextRequest,
): Promise<SessionUser | null> {
  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySession(cookie);
}

/**
 * Gate an API handler. Returns a 401/403 response when the request is not
 * public and has no allowlisted session; otherwise null (continue).
 */
export async function requireApiAuth(
  req: NextRequest,
): Promise<NextResponse | null> {
  const url = req.nextUrl;
  if (isPublicApiRequest(req.method, url)) return null;

  if (isDevAuthBypassEnabled()) return null;

  const cookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!cookie) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const decoded = await adminAuth().verifySessionCookie(cookie, true);
    const email = (decoded.email || "").toLowerCase();
    if (!email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (decoded.firebase?.sign_in_provider === "anonymous") {
      return NextResponse.json(
        { error: "Anonymous sign-in is not allowed" },
        { status: 403 },
      );
    }
    // Allowlisted email/password accounts created in the console may have
    // email_verified=false; do not require verification.
    if (!isEmailAllowed(email)) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    return null;
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}

/** Wrap a route handler so every call runs requireApiAuth first. */
export function withApiAuth(
  handler: (req: NextRequest, ...args: unknown[]) => Promise<Response> | Response,
): (req: NextRequest, ...args: unknown[]) => Promise<Response> {
  return async (req: NextRequest, ...args: unknown[]) => {
    const denied = await requireApiAuth(req);
    if (denied) return denied;
    return handler(req, ...args);
  };
}

export async function createSessionCookie(idToken: string): Promise<{
  cookie: string;
  user: SessionUser;
} | { error: string; status: number }> {
  let decoded;
  try {
    // checkRevoked = true
    decoded = await adminAuth().verifyIdToken(idToken, true);
  } catch {
    return { error: "Invalid or expired ID token", status: 401 };
  }

  if (decoded.firebase?.sign_in_provider === "anonymous") {
    return { error: "Anonymous sign-in is not allowed", status: 403 };
  }

  const email = (decoded.email || "").toLowerCase();
  if (!email) {
    return { error: "No email on account", status: 403 };
  }

  // Allowlist is the gate. Console-created email/password users often have
  // email_verified=false; requiring verification would lock them out.
  if (!isEmailAllowed(email)) {
    return { error: "This account is not allowlisted", status: 403 };
  }

  const cookie = await adminAuth().createSessionCookie(idToken, {
    expiresIn: SESSION_MAX_AGE_MS,
  });

  return {
    cookie,
    user: {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === "string" ? decoded.name : undefined,
    },
  };
}
