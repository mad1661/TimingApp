import { NextRequest, NextResponse } from "next/server";
import { verifySessionFromRequest } from "@/lib/auth-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Lightweight identity for the navbar Sign out control. */
export async function GET(request: NextRequest) {
  const user = await verifySessionFromRequest(request);
  if (!user) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    email: user.email,
    name: user.name ?? null,
  });
}
