import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import { queryRuns, getRunFilters, getEvents } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
  // Read-only history for the standalone announcer site (getresults = history
  // only; live timing comes from RTDB). Same open-CORS precedent as /api/live-runs.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

async function optionsHandler() {
  return new NextResponse(null, { status: 204, headers: NO_STORE_HEADERS });
}

async function getHandler(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const eventCode = params.get("event_code") || "";
    const season = params.get("season") || "";

    if (!eventCode || !season) {
      const events = await getEvents();
      return NextResponse.json({
        runs: [],
        total: 0,
        filters: { categories: [], seasons: [], rounds: [], classes: [], days: [], events },
      }, { headers: NO_STORE_HEADERS });
    }

    // Thrown-out passes are left out unless the caller is a control that
    // restores them (the Runs page's Show Ignored, ET Finals' Round Review).
    const includeIgnored = params.get("include_ignored") === "1";

    const [result, filters, events] = await Promise.all([
      queryRuns({
        category: params.get("category") || undefined,
        name: params.get("name") || undefined,
        car_number: params.get("car_number") || undefined,
        event_code: eventCode,
        season: season,
        round: params.get("round") || undefined,
        class_index: params.get("class_index") || undefined,
        limit: params.get("limit") ? parseInt(params.get("limit")!) : 100,
        offset: params.get("offset") ? parseInt(params.get("offset")!) : 0,
        sort_by: params.get("sort_by") || "timestamp",
        sort_dir: (params.get("sort_dir") as "ASC" | "DESC") || "DESC",
        include_ignored: includeIgnored,
      }),
      getRunFilters(eventCode, season, includeIgnored),
      getEvents(),
    ]);

    return NextResponse.json({
      ...result,
      filters: { ...filters, seasons: [season], events },
    }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error("Runs query error:", error);
    return NextResponse.json({ error: "Failed to query runs" }, { status: 500, headers: NO_STORE_HEADERS });
  }
}

export const OPTIONS = withApiAuth(optionsHandler);
export const GET = withApiAuth(getHandler);
