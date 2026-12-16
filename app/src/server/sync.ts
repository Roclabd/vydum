import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

export const saveSlot = z.enum(['island', 'volcanic', 'garden']);
export type SaveSlot = z.infer<typeof saveSlot>;

const indices = (limit: number) => z.array(z.number().int().min(0).max(limit - 1)).max(limit)
  .refine(values => new Set(values).size === values.length);
const islandWorld = z.strictObject({
  version: z.literal(1),
  awake: z.boolean(),
  rescued: z.boolean(),
  bridges: indices(3),
  houses: indices(6),
});
const islandSnapshot = z.strictObject({
  version: z.literal(2),
  world: islandWorld,
  mode: z.enum(['search', 'race', 'build']),
  raceEnabled: z.boolean(),
  volcanic: z.boolean(),
}).refine(value => value.mode !== 'race' || value.raceEnabled);

export const saveWrite = z.strictObject({
  profile: z.uuid(),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
  snapshot: z.string().max(1024).nullable(),
});

export function checkedSnapshot(slot: SaveSlot, value: string | null): boolean {
  if (value === null) return true;
  if (slot === 'garden') return value === 'lakes-help';
  try {
    const result = islandSnapshot.safeParse(JSON.parse(value));
    return result.success && result.data.volcanic === (slot === 'volcanic');
  } catch {
    return false;
  }
}

export type SaveRevision = { revision: number; snapshot: string | null };

export function openSaveSync(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS private_game_saves (
      owner TEXT NOT NULL REFERENCES sessions(id),
      slot TEXT NOT NULL CHECK(slot IN ('island', 'volcanic', 'garden')),
      revision INTEGER NOT NULL CHECK(revision > 0),
      snapshot TEXT CHECK(length(snapshot) <= 1024),
      PRIMARY KEY (owner, slot)
    ) STRICT;
  `);
  const find = db.prepare('SELECT revision, snapshot FROM private_game_saves WHERE owner = ? AND slot = ?');
  const insert = db.prepare(`
    INSERT INTO private_game_saves (owner, slot, revision, snapshot) VALUES (?, ?, 1, ?)
    ON CONFLICT (owner, slot) DO NOTHING RETURNING revision, snapshot
  `);
  const update = db.prepare(`
    UPDATE private_game_saves SET revision = revision + 1, snapshot = ?
    WHERE owner = ? AND slot = ? AND revision = ? RETURNING revision, snapshot
  `);
  function readSave(owner: string, slot: SaveSlot): SaveRevision {
    return find.get(owner, slot) as SaveRevision | undefined ?? { revision: 0, snapshot: null };
  }
  return {
    readSave,
    writeSave(owner: string, slot: SaveSlot, revision: number, snapshot: string | null) {
      const written = (revision === 0 ? insert.get(owner, slot, snapshot) : update.get(snapshot, owner, slot, revision)) as
        SaveRevision | undefined;
      const current = written ?? readSave(owner, slot);
      return { conflict: current.snapshot !== snapshot, ...current };
    },
  };
}
