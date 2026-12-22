import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import { loginAndFetch } from "@/lib/scraper";
import { fetchEventRunsViaApi } from "@/lib/nhra-api";
import { storeScrapedRuns, insertEvent, logFetch, purgeEventRuns, invalidateEventCache } from "@/lib/db";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "Pragma": "no-cache",
  "Expires": "0",
};

async function postHandler(request: NextRequest) {
  try {
    const body = await request.json();
    const { username, password, season, eventType, eventCode, startDate, eventName, dateFilter, purge, dataSource } = body;

    // Data source: "scraper" (getresults.nhradata.com, default) or "api"
    // (official api.nhra.com). Both produce identical RunRows, so everything
    // downstream — persistence, dedup, the entire app — is source-agnostic.
    const source: "api" | "scraper" = dataSource === "api" ? "api" : "scraper";

    if (!season || !eventType || !eventCode || !startDate || !eventName) {
      return NextResponse.json({ error: "Event details are required" }, { status: 400 });
    }
    // The scraper needs the user's getresults credentials; the API authenticates
    // with the server-side NHRA_API_KEY, so it doesn't.
    if (source === "scraper" && (!username || !password)) {
      return NextResponse.json({ error: "Username and password are required" }, { status: 400 });
    }

    if (purge) {
      const purged = await purgeEventRuns(eventCode, season);
      console.log(`[FetchData] Purged ${purged} batch docs for ${eventCode} season ${season}`);
    }

    // Drop this worker's in-memory event cache so we observe runs persisted by
    // any other Cloud Run instance since this worker last loaded. Without this,
    // a refresh routed to a worker with stale cache returns yesterday's data.
    invalidateEventCache(eventCode, season);

    const runs =
      source === "api"
        ? await fetchEventRunsViaApi({ eventCode, eventName, eventType, season, startDate })
        : await loginAndFetch({ username, password, season, eventType, eventCode, startDate, eventName, dateFilter });
    console.log(`[FetchData] [${source}] fetched ${runs.length} runs for event ${eventCode} (${eventName}), season ${season}, type ${eventType}`);

    // Log first and last few timestamps to verify scrape order
    const withTs = runs.filter(r => r.timestamp);
    if (withTs.length > 0) {
      const first5 = withTs.slice(0, 5).map(r => `seq=${r._scrape_seq} ts=${r.timestamp} cat=${r.category} round=${r.round}`);
      const last5 = withTs.slice(-5).map(r => `seq=${r._scrape_seq} ts=${r.timestamp} cat=${r.category} round=${r.round}`);
      console.log(`[FetchData] First runs: ${first5.join(" | ")}`);
      console.log(`[FetchData] Last runs: ${last5.join(" | ")}`);
    }
    await insertEvent({ event_code: eventCode, event_type: eventType, event_name: eventName, season, start_date: startDate });
    const { inserted, outOfWindow } = await storeScrapedRuns({ event_code: eventCode, season, start_date: startDate }, runs);
    if (inserted > 0) {
      await logFetch(eventCode, season, eventType, inserted);
    }
    console.log(`[FetchData] Inserted ${inserted} new runs (${runs.length} total parsed)`);

    return NextResponse.json(
      { success: true, source, totalParsed: runs.length, inserted, outOfWindow, purged: !!purge, fetchedAt: new Date().toISOString() },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("Fetch data error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to fetch data" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export const POST = withApiAuth(postHandler);
