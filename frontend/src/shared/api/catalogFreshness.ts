// Mirrors the backend's 30-day catalog freshness window. The server remains authoritative.
export const RECHECK_DAYS = 30;
const WINDOW_MS = RECHECK_DAYS * 86_400_000;

export function isFreshSourceCheck(value: string | null | undefined, now = Date.now()): boolean {
  const timestamp = Date.parse(value ?? "");
  return timestamp >= now - WINDOW_MS && timestamp <= now;
}

export function isFreshRevisionCheck(value: string | null | undefined, now = Date.now()): boolean {
  const timestamp = Date.parse(value ?? "");
  return timestamp > now - WINDOW_MS && timestamp <= now;
}
