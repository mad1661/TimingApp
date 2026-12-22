import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import {
  deleteEtFinalsRoster,
  getEtFinalsRosters,
  recodeEtFinalsRoster,
  saveEtFinalsRoster,
} from "@/lib/db";
import { parseEtFinalsRosterWorkbooks } from "@/lib/et-finals-parse";

export const dynamic = "force-dynamic";

async function getHandler(request: NextRequest) {
  const season = request.nextUrl.searchParams.get("season") || undefined;
  try {
    const rosters = await getEtFinalsRosters(season);
    // Entries are dropped here — the list view only needs the counts, and a
    // full division's rosters is a lot of rows to ship for a summary.
    return NextResponse.json({
      rosters: rosters.map((r) => ({
        id: r.id,
        track_code: r.track_code,
        track_name: r.track_name,
        team_name: r.team_name,
        captain: r.captain,
        season: r.season,
        event_name: r.event_name,
        source_file: r.source_file,
        uploaded_at: r.uploaded_at,
        bigEntries: r.entries.filter((e) => e.division === "big").length,
        jrEntries: r.entries.filter((e) => e.division === "jr").length,
        jrPointsEntries: r.entries.filter((e) => e.division === "jr" && e.points_eligible).length,
      })),
    });
  } catch (err) {
    console.error("ET Finals roster list error:", err);
    return NextResponse.json({ error: "Failed to load rosters" }, { status: 500 });
  }
}

async function postHandler(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ error: "No file provided" }, { status: 400 });

    const buffer = Buffer.from(await file.arrayBuffer());
    // One workbook is one team on the per-track template, but the divisional
    // flat sheet carries every team in the division at once.
    const rosters = parseEtFinalsRosterWorkbooks(buffer, {
      fileName: file.name,
      trackCode: (formData.get("track_code") as string) || undefined,
      teamName: (formData.get("team_name") as string) || undefined,
      season: (formData.get("season") as string) || undefined,
    }).filter((r) => r.entries.length > 0);

    if (rosters.length === 0) {
      return NextResponse.json(
        { error: "No roster entries found — is this the ET Finals roster template?" },
        { status: 400 },
      );
    }

    const saved = [];
    for (const roster of rosters) {
      const id = await saveEtFinalsRoster(roster);
      saved.push({
        id,
        track_code: roster.track_code,
        track_name: roster.track_name,
        team_name: roster.team_name,
        season: roster.season,
        bigEntries: roster.entries.filter((e) => e.division === "big").length,
        jrEntries: roster.entries.filter((e) => e.division === "jr").length,
        jrPointsEntries: roster.entries.filter((e) => e.division === "jr" && e.points_eligible).length,
        warnings: roster.warnings || [],
      });
    }
    // Top-level fields describe the first team so older callers still read
    // a single-team upload the same way; `rosters` lists every team saved.
    return NextResponse.json({ success: true, ...saved[0], rosters: saved });
  } catch (err) {
    console.error("ET Finals roster upload error:", err);
    return NextResponse.json({ error: "Failed to process roster file" }, { status: 500 });
  }
}

// Re-key a roster onto a different track code. Needed when a template arrives
// with the code cell blank and the roster lands under a guessed code that the
// tech cards don't share.
async function patchHandler(request: NextRequest) {
  try {
    const body = (await request.json()) as { id?: string; track_code?: string };
    if (!body.id || !body.track_code) {
      return NextResponse.json({ error: "id and track_code are required" }, { status: 400 });
    }
    const newId = await recodeEtFinalsRoster(body.id, body.track_code);
    return NextResponse.json({ success: true, id: newId });
  } catch (err) {
    console.error("ET Finals roster recode error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to change the track code" },
      { status: 500 },
    );
  }
}

async function deleteHandler(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  try {
    await deleteEtFinalsRoster(id);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("ET Finals roster delete error:", err);
    return NextResponse.json({ error: "Failed to delete roster" }, { status: 500 });
  }
}

export const GET = withApiAuth(getHandler);
export const POST = withApiAuth(postHandler);
export const PATCH = withApiAuth(patchHandler);
export const DELETE = withApiAuth(deleteHandler);
