import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import { getEvents, getFetchLog } from "@/lib/db";

async function getHandler() {
  try {
    const [events, fetchLog] = await Promise.all([getEvents(), getFetchLog()]);
    return NextResponse.json({ events, fetchLog });
  } catch (error) {
    console.error("Events query error:", error);
    return NextResponse.json({ error: "Failed to query events" }, { status: 500 });
  }
}

export const GET = withApiAuth(getHandler);
