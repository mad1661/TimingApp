/**
 * Smoke-check auth gates against a running `next start` (default
 * http://127.0.0.1:3000). Does not write to production.
 *
 *   AUTH_DEV_BYPASS=1 npm run build && AUTH_DEV_BYPASS=1 npm run start
 *   npx tsx scripts/auth-route-check.ts
 *
 * With AUTH_DEV_BYPASS=1 (and no K_SERVICE), protected routes must not return
 * 401. Without the bypass, they must return 401 / redirect to /login.
 */
import {
  isPublicApiRequest,
  PUBLIC_API_ALLOWLIST_DOC,
} from "../src/lib/auth-public";
import {
  isDevAuthBypassEnabled,
  isEmailAllowed,
  parseAllowedEmails,
} from "../src/lib/auth-allowlist";

const BASE = process.env.AUTH_CHECK_BASE || "http://127.0.0.1:3000";

type Check = { name: string; ok: boolean; detail: string };
const results: Check[] = [];

function record(name: string, ok: boolean, detail: string) {
  results.push({ name, ok, detail });
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}: ${detail}`);
}

async function fetchStatus(
  path: string,
  init?: RequestInit,
): Promise<{ status: number; location: string | null; corsOrigin: string | null }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    redirect: "manual",
    headers: { ...(init?.headers || {}) },
  });
  return {
    status: res.status,
    location: res.headers.get("location"),
    corsOrigin: res.headers.get("access-control-allow-origin"),
  };
}

function unitChecks() {
  const allowed = parseAllowedEmails("A@Ex.Com,  b@ex.com,,");
  record(
    "allowlist parse",
    allowed.size === 2 && allowed.has("a@ex.com") && allowed.has("b@ex.com"),
    `size=${allowed.size}`,
  );

  const prev = process.env.AUTH_ALLOWED_EMAILS;
  process.env.AUTH_ALLOWED_EMAILS = "mark@example.com";
  record(
    "allowlist match",
    isEmailAllowed("Mark@Example.com") && !isEmailAllowed("other@example.com"),
    "case-insensitive match",
  );
  process.env.AUTH_ALLOWED_EMAILS = "";
  record("allowlist empty denies", !isEmailAllowed("mark@example.com"), "empty list");
  process.env.AUTH_ALLOWED_EMAILS = prev;

  const schedule = new URL("http://x/api/stats?type=schedule");
  const dash = new URL("http://x/api/stats?type=dashboard");
  record(
    "public stats schedule only",
    isPublicApiRequest("GET", schedule) && !isPublicApiRequest("GET", dash),
    "type=schedule public; dashboard protected",
  );
  record(
    "public runs GET",
    isPublicApiRequest("GET", new URL("http://x/api/runs")),
    "announcer",
  );
  record(
    "protected tech-cards",
    !isPublicApiRequest("GET", new URL("http://x/api/tech-cards?all=1")),
    "PII",
  );
  record(
    "protected schedule-plan POST",
    !isPublicApiRequest("POST", new URL("http://x/api/schedule-plan")),
    "writes stay gated",
  );

  console.log("\nPublic API allowlist (from code):");
  for (const row of PUBLIC_API_ALLOWLIST_DOC) {
    console.log(`  ${row.methods.padEnd(12)} ${row.route} — ${row.reason}`);
  }
}

async function httpChecks() {
  const bypass = isDevAuthBypassEnabled();
  console.log(`\nHTTP against ${BASE} (AUTH_DEV_BYPASS effective=${bypass})\n`);

  // Pages
  const contacts = await fetchStatus("/contacts");
  if (bypass) {
    record(
      "GET /contacts (bypass)",
      contacts.status === 200 || contacts.status === 307 || contacts.status === 308,
      `status=${contacts.status}`,
    );
  } else {
    const toLogin =
      (contacts.status === 307 || contacts.status === 302 || contacts.status === 308) &&
      (contacts.location || "").includes("/login");
    record("GET /contacts → /login", toLogin, `status=${contacts.status} loc=${contacts.location}`);
  }

  const login = await fetchStatus("/login");
  record("GET /login public", login.status === 200, `status=${login.status}`);

  const share = await fetchStatus("/share");
  record(
    "GET /share public",
    share.status === 200 || share.status === 307,
    `status=${share.status}`,
  );

  // Protected APIs
  for (const path of ["/api/tech-cards?all=1", "/api/events"]) {
    const r = await fetchStatus(path);
    if (bypass) {
      record(
        `GET ${path} (bypass, not 401)`,
        r.status !== 401 && r.status !== 403,
        `status=${r.status}`,
      );
    } else {
      record(`GET ${path} → 401`, r.status === 401, `status=${r.status}`);
    }
  }

  const ignore = await fetchStatus("/api/ignore-run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (bypass) {
    record(
      "POST /api/ignore-run (bypass, not 401)",
      ignore.status !== 401 && ignore.status !== 403,
      `status=${ignore.status}`,
    );
  } else {
    record("POST /api/ignore-run → 401", ignore.status === 401, `status=${ignore.status}`);
  }

  // Public APIs (auth layer must not 401; Firestore may 500 without credentials)
  for (const path of [
    "/api/runs?limit=1",
    "/api/stats?type=schedule&event_code=x&season=2026",
    "/api/et-finals?event_code=x&season=2026",
    "/api/schedule-plan?event_key=x",
  ]) {
    const r = await fetchStatus(path);
    record(
      `GET ${path} not 401`,
      r.status !== 401 && r.status !== 403,
      `status=${r.status}`,
    );
  }

  const runsCors = await fetchStatus("/api/runs?limit=1");
  record(
    "GET /api/runs CORS *",
    runsCors.corsOrigin === "*",
    `ACAOrigin=${runsCors.corsOrigin}`,
  );

  // Session reject without token
  const session = await fetchStatus("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: "not-a-real-token" }),
  });
  record(
    "POST /api/auth/session bad token",
    session.status === 401 || session.status === 500,
    `status=${session.status} (500 if Admin SDK creds missing)`,
  );
}

async function main() {
  unitChecks();
  try {
    await httpChecks();
  } catch (err) {
    record("HTTP reachability", false, String(err));
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    process.exitCode = 1;
  }
}

main();
