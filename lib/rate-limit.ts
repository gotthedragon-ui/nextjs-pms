// In-memory sliding-window limiter. Enough for the hotel's single server process;
// running several instances would need this moved into the database (or Redis).

const g = globalThis as unknown as { __pmsRateHits?: Map<string, number[]> };
const hits = (g.__pmsRateHits ??= new Map<string, number[]>());

export type RateCheck = { ok: true } | { ok: false; retryAfterSec: number };

/** Has `key` already used up `limit` hits within the last `windowMs`? (Does not record a hit.) */
export function checkRate(key: string, limit: number, windowMs: number, now = Date.now()): RateCheck {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length) hits.set(key, recent);
  else hits.delete(key);
  if (recent.length >= limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000)) };
  }
  return { ok: true };
}

/** Upper bound on tracked keys, so a flood of made-up addresses cannot exhaust server memory. */
const MAX_KEYS = 20_000;

export function recordHit(key: string, now = Date.now()): void {
  if (!hits.has(key) && hits.size >= MAX_KEYS) {
    // Drop the oldest-inserted keys (Map keeps insertion order); they are the least likely to still matter.
    const drop = Math.ceil(MAX_KEYS / 10);
    let i = 0;
    for (const k of hits.keys()) {
      if (i++ >= drop) break;
      hits.delete(k);
    }
  }
  const list = hits.get(key) ?? [];
  list.push(now);
  hits.set(key, list.slice(-1000));
}

/**
 * Check and count in one synchronous step (no `await` in between), so parallel requests cannot all pass
 * the check before any of them is counted. Returns the timestamp to hand to releaseHit if the attempt fails.
 */
export function reserveHit(key: string, limit: number, windowMs: number, now = Date.now()): RateCheck & { at?: number } {
  const check = checkRate(key, limit, windowMs, now);
  if (!check.ok) return check;
  recordHit(key, now);
  return { ok: true, at: now };
}

/** Gives back one hit taken by reserveHit (the attempt did not count after all). */
export function releaseHit(key: string, at: number): void {
  const list = hits.get(key);
  if (!list) return;
  const i = list.lastIndexOf(at);
  if (i >= 0) list.splice(i, 1);
  if (list.length === 0) hits.delete(key);
}

export function resetHits(key: string): void {
  hits.delete(key);
}

/** For tests. */
export function resetAllHits(): void {
  hits.clear();
}

/**
 * Client address as seen behind a reverse proxy; falls back to one shared bucket when unknown.
 * X-Forwarded-For can be typed by the client itself, so every per-address limit below is paired
 * with an overall limit that no forged header can get around.
 */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return (req.headers.get("x-real-ip") ?? "local").slice(0, 64);
}

export const LOGIN_LIMIT = { max: 5, windowMs: 15 * 60_000 };
/** Failed logins for one username from all addresses together (stops guessing with forged X-Forwarded-For). */
export const LOGIN_USER_LIMIT = { max: 20, windowMs: 15 * 60_000 };
/** Wrong "current password" on the change-password form, per signed-in account. */
export const PASSWORD_CHANGE_LIMIT = { max: 5, windowMs: 15 * 60_000 };
export const PUBLIC_BOOKING_LIMIT = { max: 3, windowMs: 60 * 60_000 };
/** All web bookings together, whatever address they claim — a 30-room hotel never gets this many genuine ones in an hour. */
export const PUBLIC_BOOKING_TOTAL_LIMIT = { max: 30, windowMs: 60 * 60_000 };
export const PUBLIC_SEARCH_LIMIT = { max: 30, windowMs: 60_000 };
