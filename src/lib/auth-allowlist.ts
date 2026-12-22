/**
 * Server-side allowlist for who may hold a TimingApp session.
 * Source: AUTH_ALLOWED_EMAILS (comma-separated). Never hard-code emails —
 * the repo is public.
 */

export function parseAllowedEmails(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  for (const part of raw.split(",")) {
    const email = part.trim().toLowerCase();
    if (email) set.add(email);
  }
  return set;
}

export function getAllowedEmails(): Set<string> {
  return parseAllowedEmails(process.env.AUTH_ALLOWED_EMAILS);
}

export function isEmailAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  const allowed = getAllowedEmails();
  if (allowed.size === 0) return false;
  return allowed.has(email.trim().toLowerCase());
}

/**
 * Dev-only bypass for local `next dev` / `next start` without Firebase Auth.
 * Impossible on App Hosting / Cloud Run: those always set K_SERVICE, so a lone
 * AUTH_DEV_BYPASS=1 in production config cannot open the gate.
 */
export function isDevAuthBypassEnabled(): boolean {
  if (process.env.AUTH_DEV_BYPASS !== "1") return false;
  // Cloud Run (Firebase App Hosting) always sets this.
  if (process.env.K_SERVICE) return false;
  return true;
}
