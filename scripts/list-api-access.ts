import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { isPublicApiRequest } from "../src/lib/auth-public";

function walk(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (ent.name === "route.ts") out.push(p);
  }
  return out;
}

const files = walk("src/app/api").sort();
for (const file of files) {
  const route = file
    .replace(/\\/g, "/")
    .replace(/^src\/app/, "")
    .replace(/\/route\.ts$/, "");
  const text = readFileSync(file, "utf8");
  const methods = new Set<string>();
  for (const m of text.matchAll(
    /export const (GET|POST|PUT|PATCH|DELETE|OPTIONS) = /g,
  )) {
    methods.add(m[1]);
  }
  for (const m of text.matchAll(
    /export async function (GET|POST|PUT|PATCH|DELETE|OPTIONS)/g,
  )) {
    methods.add(m[1]);
  }
  for (const method of [...methods].sort()) {
    const url = new URL(`http://local${route}`);
    let access = "protected";
    let reason = "requires allowlisted session";
    if (route.startsWith("/api/auth/")) {
      access = "public";
      reason = "auth bootstrap / session exchange";
    } else if (route === "/api/stats" && method === "GET") {
      access = "conditional";
      reason = "public only when `type=schedule` (day page); else protected";
    } else if (isPublicApiRequest(method, url)) {
      access = "public";
      if (route === "/api/runs" || route === "/api/live-runs") {
        reason = "announcer / external read-only (CORS *)";
      } else if (route === "/api/public-fetch") {
        reason = "public /share schedule";
      } else if (route === "/api/et-finals") {
        reason = "public points boards";
      } else if (route === "/api/schedule-plan") {
        reason = "public /day/* plan (GET only; POST protected)";
      } else {
        reason = "explicit allowlist";
      }
    }
    console.log(`| \`${method}\` | \`${route}\` | ${access} | ${reason} |`);
  }
}
