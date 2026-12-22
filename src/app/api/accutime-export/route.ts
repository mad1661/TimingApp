import { NextRequest, NextResponse } from "next/server";
import { withApiAuth } from "@/lib/auth-session";
import { getAllTechCards } from "@/lib/db";
import type { EdataTechCard } from "@/lib/edata-export";
import {
  accuEventGroups,
  accuPackConflict,
  applyAccuClassPick,
  mergeAccuTimeSessions,
  parseAccuTimePack,
  sanitizeAccuSessions,
  type AccuTimeSession,
} from "@/lib/accutime";
import { buildAccuTimeArtifacts } from "@/lib/accutime-export";
import type { ProEventScale } from "@/lib/accutime-points";

const PRO_SCALES: ProEventScale[] = ["regular", "indy", "countdown", "PC2"];

export const dynamic = "force-dynamic";
export const revalidate = 0;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

/**
 * POST /api/accutime-export  (multipart: files[], prior_sessions?, event_name?)
 *
 * Parses AccuTime session files — the unlocked text export (…dat.txt /
 * …qly.txt / Driversdbf.txt, one folder per class), an Access .mdb export
 * (one Logging table per class, or a zip of it), or the Jet .dat / .qly /
 * Class.ini / Drivers.dbf, loose or zipped; the password-locked .acc is
 * skipped with a warning — merges the shared tech_cards store, and returns the
 * Compulink export package as JSON: QDAT + EDAT text files plus base64 finals
 * / qualifying PDFs. The client saves them individually or as a RACEDATA.zip.
 *
 * `prior_sessions` is the client's saved class pack (the `sessionsFull` from
 * an earlier response, kept in the browser): the fresh parse MERGES into it by
 * class — same class replaces just that class, a new class is added — and the
 * whole package rebuilds from the full set, so dropping Top Fuel later never
 * wipes the Funny Car already built. With prior sessions and no files this is
 * a pure rebuild (class pick / series header / logo changes after a refresh).
 *
 * Two questions come back instead of a package (`choice`), answered by
 * re-posting the same files: a drop holding more than one event
 * (`event_pick` = the chosen event's key), and a drop from a different race
 * than the pack's classes (`pack_mode` = "replace" starts a new pack,
 * "merge" adds to the current one anyway).
 */
async function postHandler(request: NextRequest) {
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    const eventName = (form.get("event_name") as string) || "";
    const eventCode = (form.get("event_code") as string) || "";
    const season = (form.get("season") as string) || "";
    // Page-level overrides: the user-picked class (applied only to sessions
    // whose Class.ini gave no code) and the per-event series banner.
    const classCode = (form.get("class_code") as string) || "";
    const seriesHeader = (form.get("series_header") as string) || "";

    // Header logos: PNG/JPEG data URLs the client rasterized, one per slot of
    // the three-logo row (left / event / right). A bad value can't break the
    // PDFs — but a skipped logo is reported, never dropped silently (that
    // silence was half of the "logos missing from the finals PDF" bug).
    const logoWarnings: string[] = [];
    const logo = (field: string, label: string): string | undefined => {
      const v = form.get(field);
      if (v === null) return undefined;
      if (typeof v !== "string" || !/^data:image\/(png|jpe?g);base64,/.test(v)) {
        logoWarnings.push(`${label} header logo isn't a PNG/JPEG image — the PDFs print without it.`);
        return undefined;
      }
      if (v.length > 3_000_000) {
        logoWarnings.push(`${label} header logo is too large — the PDFs print without it. Re-add it with a smaller image.`);
        return undefined;
      }
      return v;
    };
    const logos = {
      left: logo("logo_left", "Left"),
      center: logo("logo_center", "Event"),
      right: logo("logo_right", "Right"),
    };

    // The browser's saved class pack — the accumulated sessions from earlier
    // drops. A corrupt value never fails the upload; the fresh files still
    // build (with a warning that the saved classes weren't included).
    const priorWarnings: string[] = [];
    let priorSessions: AccuTimeSession[] = [];
    const priorRaw = form.get("prior_sessions");
    if (typeof priorRaw === "string" && priorRaw) {
      try {
        priorSessions = sanitizeAccuSessions(JSON.parse(priorRaw));
      } catch {
        priorWarnings.push(
          "The class data saved in this browser couldn't be read — this package holds only the files just dropped. Re-drop the missing classes.",
        );
      }
    }
    // A class picked after the fact has to reach stored sessions too — a
    // rebuild from the pack never goes back through parseAccuTimePack.
    priorSessions = applyAccuClassPick(priorSessions, classCode);

    if (files.length === 0 && priorSessions.length === 0) {
      return NextResponse.json({ error: "No files uploaded" }, { status: 400, headers: NO_STORE_HEADERS });
    }

    let newSessions: AccuTimeSession[] = [];
    let parseWarnings: string[] = [];
    if (files.length > 0) {
      const packFiles = await Promise.all(
        files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })),
      );
      ({ sessions: newSessions, warnings: parseWarnings } = parseAccuTimePack(packFiles, {
        eventCode,
        eventName,
        season,
        classCode,
      }));

      // One event per pack: a drop with several asks which one to build.
      const events = accuEventGroups(newSessions);
      if (events.length > 1) {
        const pick = events.find((e) => e.key === form.get("event_pick"));
        if (!pick) {
          return NextResponse.json(
            {
              choice: {
                kind: "event",
                events: events.map(({ key, label, raceDate, classes }) => ({ key, label, raceDate, classes })),
              },
              warnings: parseWarnings,
            },
            { headers: NO_STORE_HEADERS },
          );
        }
        newSessions = pick.sessions;
      }

      const packMode = form.get("pack_mode");
      if (packMode === "replace") {
        priorSessions = [];
      } else if (packMode !== "merge") {
        const conflict = accuPackConflict(priorSessions, newSessions);
        if (conflict) {
          return NextResponse.json(
            { choice: { kind: "pack", ...conflict }, warnings: parseWarnings },
            { headers: NO_STORE_HEADERS },
          );
        }
      }
    }

    const { sessions, merge } = mergeAccuTimeSessions(priorSessions, newSessions);

    // Merge in the shared tech-card store (every-card read, v1.40.1).
    let storedCards: EdataTechCard[] = [];
    try {
      storedCards = (await getAllTechCards()) as unknown as EdataTechCard[];
    } catch (err) {
      console.error("AccuTime export: tech cards unavailable:", err);
    }

    const artifacts = buildAccuTimeArtifacts(sessions, storedCards, {
      eventName,
      seriesHeader,
      logos,
      calcPoints: form.get("calc_points") !== "0",
      incompleteRace: form.get("incomplete_race") === "1",
      pointsRaceCode: (form.get("points_race_code") as string) || "",
      proScale: PRO_SCALES.find((s) => s === form.get("pro_scale")) || "regular",
    });

    const toB64 = (bytes: Uint8Array | null) =>
      bytes ? Buffer.from(bytes).toString("base64") : null;

    return NextResponse.json(
      {
        sessions: sessions.map((s) => ({
          classCode: s.classCode,
          className: s.className,
          seriesName: s.seriesName,
          raceDate: s.raceDate,
          qualifiers: s.qualifying.length,
          qualSessions: s.qualSessions,
          elimRounds: s.elimRounds.map((r) => r.round),
          drivers: s.drivers.length,
          treeBase: s.treeBase,
          warnings: s.warnings,
        })),
        edat: artifacts.edat.map((f) => ({
          filename: f.filename,
          category: f.category,
          rounds: f.rounds,
          pairs: f.pairs,
          runs: f.runs,
          enriched: f.enriched,
          content: f.content,
        })),
        qdat: artifacts.qdat,
        finalsPdfBase64: toB64(artifacts.finalsPdf),
        qualifyingPdfBase64: toB64(artifacts.qualifyingPdf),
        coverage: artifacts.coverage,
        points: artifacts.points,
        pointsSkipped: artifacts.pointsSkipped,
        idx: artifacts.idx,
        // The full merged pack, for the browser to save and post back with the
        // next drop — plus what this drop did to it and which event it holds.
        sessionsFull: sessions,
        merge,
        packEvents: accuEventGroups(sessions).map(({ key, label, raceDate, classes }) => ({
          key,
          label,
          raceDate,
          classes,
        })),
        warnings: [...priorWarnings, ...parseWarnings, ...artifacts.warnings, ...logoWarnings],
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("AccuTime export failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Export failed" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export const POST = withApiAuth(postHandler);
