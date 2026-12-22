import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import { loginAndFetch, fetchEventList } from "@/lib/scraper";
import { excludeIgnoredRuns, getIgnoredKeys } from "@/lib/db";
import { eventWindow, inEventWindow } from "@/lib/race-day";

export const runtime = "nodejs";
export const maxDuration = 120;

// Public read-only endpoint for Mark's standalone tools (e.g. the No Show
// report on markdawson-playground). Uses the server-side getresults
// credentials — they are never exposed to the caller.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function optionsHandler() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

async function getHandler(request: NextRequest) {
  try {
    // Secrets can carry a trailing newline from Secret Manager — trim them.
    const username = process.env.NHRA_USERNAME?.trim();
    const password = process.env.NHRA_PASSWORD?.trim();
    if (!username || !password) {
      return NextResponse.json({ error: "Server credentials not configured" }, { status: 500, headers: CORS });
    }

    const params = request.nextUrl.searchParams;
    const season = params.get("season") || String(new Date().getFullYear());
    const eventType = params.get("type") || "N";

    if (params.get("list") === "1") {
      const events = await fetchEventList(username, password, season, eventType);
      return NextResponse.json({ events }, { headers: CORS });
    }

    const eventCode = params.get("code") || "";
    const startDate = params.get("start") || "";
    const eventName = params.get("name") || "";
    if (!eventCode || !startDate) {
      return NextResponse.json({ error: "code and start are required (or pass list=1)" }, { status: 400, headers: CORS });
    }

    const [scraped, ignoredKeys] = await Promise.all([
      loginAndFetch({ username, password, season, eventType, eventCode, startDate, eventName }),
      getIgnoredKeys(eventCode, season),
    ]);
    const window = eventWindow(startDate);
    const runs = excludeIgnoredRuns(scraped, ignoredKeys).filter((r) => inEventWindow(r, window));
    return NextResponse.json({ runs, count: runs.length }, { headers: CORS });
  } catch (error) {
    console.error("live-runs error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch live runs" },
      { status: 500, headers: CORS }
    );
  }
}

export const OPTIONS = withApiAuth(optionsHandler);
export const GET = withApiAuth(getHandler);
