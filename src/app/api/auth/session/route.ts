import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookieOptions,
  createSessionCookie,
  SESSION_MAX_AGE_MS,
  sessionCookieOptions,
} from "@/lib/auth-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Exchange a Firebase ID token for an HttpOnly session cookie.
 * Allowlist enforced here (email_verified is not required for console-created
 * email/password accounts). Rejected users get no cookie.
 */
export async function POST(request: NextRequest) {
  let idToken = "";
  try {
    const body = await request.json();
    idToken = typeof body?.idToken === "string" ? body.idToken : "";
  } catch {
    return NextResponse.json({ error: "Expected JSON body" }, { status: 400 });
  }

  if (!idToken) {
    return NextResponse.json({ error: "idToken required" }, { status: 400 });
  }

  const result = await createSessionCookie(idToken);
  if ("error" in result) {
    const res = NextResponse.json(
      { error: result.error },
      { status: result.status },
    );
    // Ensure any prior cookie is cleared on reject.
    res.cookies.set({ ...clearSessionCookieOptions(), value: "" });
    return res;
  }

  const res = NextResponse.json({
    ok: true,
    email: result.user.email,
    name: result.user.name ?? null,
  });
  res.cookies.set({
    ...sessionCookieOptions(Math.floor(SESSION_MAX_AGE_MS / 1000)),
    value: result.cookie,
  });
  return res;
}
