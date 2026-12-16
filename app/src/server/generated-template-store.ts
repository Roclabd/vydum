import { createHmac, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { generatedPlanSchema } from '../shared/v6/generated-plan.ts';

const CAPACITY = 512;
const MAX_BYTES = 32 * 1024;
const isDigest = (key: string) => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key);

function isDay(day: string): boolean {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const utc = new Date(day + 'T00:00:00Z');
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === day;
}

/**
 * Shared across players, never across installations. The caller supplies the UTC day
 * and a versioned canonical string (not sent to SQLite). Only the compiled plan's
 * closed vocabulary is persisted, not a game, a model reply or a player's text.
 * The caller must certify playability before put and recompile again on get.
 */
export function generatedTemplateStore(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS generated_salt_v1 (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      salt BLOB NOT NULL CHECK(length(salt) = 32)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS generated_templates_v1 (
      digest TEXT PRIMARY KEY CHECK(length(digest) = 64 AND digest NOT GLOB '*[^a-f0-9]*'),
      plan TEXT NOT NULL CHECK(length(CAST(plan AS BLOB)) <= ${MAX_BYTES} AND json_valid(plan))
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS generated_templates_bound_v1 AFTER INSERT ON generated_templates_v1
    BEGIN
      DELETE FROM generated_templates_v1 WHERE rowid IN
        (SELECT rowid FROM generated_templates_v1 ORDER BY rowid DESC LIMIT -1 OFFSET ${CAPACITY});
    END;
    CREATE TABLE IF NOT EXISTS generated_calls_v1 (
      day TEXT PRIMARY KEY,
      used INTEGER NOT NULL CHECK(used > 0)
    ) STRICT;
  `);

  const salt = db.prepare('SELECT salt FROM generated_salt_v1 WHERE id = 1');
  const init = db.prepare('INSERT INTO generated_salt_v1 VALUES (1, ?) ON CONFLICT(id) DO NOTHING');
  const read = db.prepare('SELECT plan FROM generated_templates_v1 WHERE digest = ?');
  const write = db.prepare(`
    INSERT INTO generated_templates_v1 (digest, plan) VALUES (?, ?)
    ON CONFLICT(digest) DO UPDATE SET plan = excluded.plan
  `);
  const usedForDay = db.prepare('SELECT used FROM generated_calls_v1 WHERE day = ?');
  const reserve = db.prepare(`
    INSERT INTO generated_calls_v1 (day, used) VALUES (?, 1)
    ON CONFLICT(day) DO UPDATE SET used = used + 1 WHERE used < ?
  `);

  return {
    keyFor(canonical: string): string {
      let key = salt.get()?.salt;
      if (!key) {
        init.run(randomBytes(32));
        // A different connection may have won the race to initialize the DB.
        key = salt.get()?.salt;
      }
      if (!(key instanceof Uint8Array) || key.length !== 32) throw new Error('Кэш игр недоступен');
      return createHmac('sha256', key).update(canonical).digest('hex');
    },
    get(key: string): unknown | undefined {
      if (!isDigest(key)) return undefined;
      try {
        const json = read.get(key)?.plan;
        if (typeof json !== 'string' || Buffer.byteLength(json) > MAX_BYTES) return undefined;
        const checked = generatedPlanSchema.safeParse(JSON.parse(json));
        return checked.success ? checked.data : undefined;
      } catch {
        return undefined;
      }
    },
    put(key: string, plan: object): boolean {
      if (!isDigest(key)) return false;
      try {
        const checked = generatedPlanSchema.safeParse(plan);
        if (!checked.success) return false;
        const json = JSON.stringify(checked.data);
        return Buffer.byteLength(json) <= MAX_BYTES && write.run(key, json).changes === 1;
      } catch {
        return false; // A cache miss or a full disk must not discard an already verified game.
      }
    },
    callsUsed(day: string): number | undefined {
      if (!isDay(day)) return undefined;
      try {
        const used = usedForDay.get(day)?.used ?? 0;
        return typeof used === 'number' && Number.isSafeInteger(used) && used >= 0 ? used : undefined;
      } catch {
        return undefined;
      }
    },
    reserveCall(day: string, dailyLimit: number): boolean {
      if (!isDay(day) || !Number.isSafeInteger(dailyLimit) || dailyLimit <= 0) return false;
      try {
        // One atomic autocommit *before* dispatch. Never refund a timeout: it may be billable.
        return !db.isTransaction && reserve.run(day, dailyLimit).changes === 1;
      } catch {
        return false; // Never spend if the reservation could not be committed.
      }
    },
  };
}
