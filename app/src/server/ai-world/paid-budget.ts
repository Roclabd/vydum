import type { DatabaseSync } from 'node:sqlite';

const maxVeniceDailyLimit = 1_000;

function isActiveVeniceDailyLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maxVeniceDailyLimit;
}

/** Explicit zero disables Venice. Missing or invalid settings use the hard cap. */
export function veniceDailyLimit(configured: string | number | undefined, warnInvalid?: () => void): number {
  if (configured === undefined) return maxVeniceDailyLimit;
  const value = typeof configured === 'string' && /^[0-9]+$/u.test(configured.trim()) ? Number(configured) : configured;
  if (value === 0) return 0;
  if (isActiveVeniceDailyLimit(value)) return value;
  warnInvalid?.();
  return maxVeniceDailyLimit;
}

/** Counts attempts before transport, including failures; never reserves funds or reloads a key. */
export function openPaidAiWorldBudget(db: DatabaseSync, now: () => Date = () => new Date()) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_world_paid_daily(
    day TEXT PRIMARY KEY, attempts INTEGER NOT NULL CHECK(attempts >= 0)
  ) STRICT`);
  const take = db.prepare(`INSERT INTO ai_world_paid_daily(day,attempts) VALUES(?,1)
      ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts < ? RETURNING attempts`);
  return (limit: number) => isActiveVeniceDailyLimit(limit) &&
    !!take.get(now().toISOString().slice(0,10),limit);
}
