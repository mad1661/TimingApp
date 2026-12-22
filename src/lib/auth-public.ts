/**
 * Explicit public allowlist for pages and APIs that must work without a
 * session (share boards, day schedule, announcer history, login/auth).
 * Everything else requires an allowlisted Firebase session.
 *
 * Keep this list short and reviewable. Prefer read-only exceptions.
 */

export const SESSION_COOKIE_NAME = "__session";

/** Page path prefixes that skip the login redirect. Exact `/login` plus prefixes. */
const PUBLIC_PAGE_PREFIXES = [
  "/login",
  "/share",
  "/p/",
  "/day/",
] as const;

/** Exact public page paths (in addition to prefixes). */
const PUBLIC_PAGE_EXACT = new Set(["/login"]);

/**
 * API routes that are public for specific methods (and optional query gates).
 * Paths are without trailing slash; matching is pathname-exact unless noted.
 */
type PublicApiRule = {
  path: string;
  methods: ReadonlyArray<string>;
  /** If set, the request is public only when this returns true. */
  when?: (url: URL) => boolean;
};

const PUBLIC_API_RULES: ReadonlyArray<PublicApiRule> = [
  // Auth endpoints must be reachable before a session exists.
  { path: "/api/auth/session", methods: ["POST"] },
  { path: "/api/auth/logout", methods: ["POST"] },
  { path: "/api/auth/me", methods: ["GET"] },

  // Public share: scrape/refresh schedule without client credentials.
  { path: "/api/public-fetch", methods: ["GET", "POST"] },

  // Points board (/p/*, /share/points, /share/team-points).
  { path: "/api/et-finals", methods: ["GET"] },

  // Day schedule page.
  { path: "/api/schedule-plan", methods: ["GET"] },
  {
    path: "/api/stats",
    methods: ["GET"],
    when: (url) => url.searchParams.get("type") === "schedule",
  },

  // Announcer history (CORS *). Live-runs is the same class of external reader.
  { path: "/api/runs", methods: ["GET", "OPTIONS"] },
  { path: "/api/live-runs", methods: ["GET", "OPTIONS"] },
];

export function isPublicPagePath(pathname: string): boolean {
  if (PUBLIC_PAGE_EXACT.has(pathname)) return true;
  // Static / framework assets — never gate these.
  if (
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/favicon") ||
    pathname === "/robots.txt" ||
    pathname === "/manifest.json"
  ) {
    return true;
  }
  for (const prefix of PUBLIC_PAGE_PREFIXES) {
    if (prefix.endsWith("/")) {
      if (pathname === prefix.slice(0, -1) || pathname.startsWith(prefix)) {
        return true;
      }
    } else if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function isPublicApiRequest(method: string, url: URL): boolean {
  const path = url.pathname.replace(/\/$/, "") || "/";
  const m = method.toUpperCase();
  for (const rule of PUBLIC_API_RULES) {
    if (rule.path !== path) continue;
    if (!rule.methods.includes(m)) continue;
    if (rule.when && !rule.when(url)) continue;
    return true;
  }
  return false;
}

/** Snapshot for PR / docs — every public API exception with its reason. */
export const PUBLIC_API_ALLOWLIST_DOC: ReadonlyArray<{
  route: string;
  methods: string;
  reason: string;
}> = [
  {
    route: "/api/auth/session",
    methods: "POST",
    reason: "Create session cookie after Firebase sign-in",
  },
  {
    route: "/api/auth/logout",
    methods: "POST",
    reason: "Clear session cookie",
  },
  {
    route: "/api/auth/me",
    methods: "GET",
    reason: "Report signed-in identity (or 401) for the navbar",
  },
  {
    route: "/api/public-fetch",
    methods: "GET, POST",
    reason: "Public /share schedule refresh (server NHRA credentials)",
  },
  {
    route: "/api/et-finals",
    methods: "GET",
    reason: "Public points boards (/p/*, /share/points)",
  },
  {
    route: "/api/schedule-plan",
    methods: "GET",
    reason: "Public /day/* schedule plan",
  },
  {
    route: "/api/stats?type=schedule",
    methods: "GET",
    reason: "Public /day/* schedule data only; other stats types stay protected",
  },
  {
    route: "/api/runs",
    methods: "GET, OPTIONS",
    reason: "Announcer history (CORS *); read-only",
  },
  {
    route: "/api/live-runs",
    methods: "GET, OPTIONS",
    reason: "External read-only live scrape helper (CORS *)",
  },
];
