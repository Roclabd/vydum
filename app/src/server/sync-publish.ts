import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { cloudGarden } from '../shared/v6/cloud.ts';
import type { GameV6 } from '../shared/v6/contract.ts';
import type { SaveRevision, SaveSlot } from './sync.ts';
import type { AssertNewPublication } from './publication-budget.ts';

type CopyRow = SaveRevision & { id: string; slot: SaveSlot; owner: string; author: string; sourceId: string; gardenBase: string | null };
type Publication = Omit<CopyRow, 'revision' | 'sourceId'> & { sourceId: string | null; publishedAt: number };
type PublishSource = SaveRevision & { sourceKey: string; slot: SaveSlot; author: string; sourceId: string | null; gardenBase?: string | null };

export function openSavePublications(db: DatabaseSync, transaction: <T>(action: () => T) => T, assertNewPublication: AssertNewPublication) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS private_save_publications (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL REFERENCES sessions(id),
      slot TEXT NOT NULL,
      author TEXT NOT NULL,
      snapshot TEXT,
      garden_base TEXT,
      source_id TEXT REFERENCES private_save_publications(id),
      source_key TEXT NOT NULL,
      source_revision INTEGER NOT NULL,
      published_at INTEGER NOT NULL,
      withdrawn_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS active_save_publications
      ON private_save_publications(owner, source_key, source_revision) WHERE withdrawn_at IS NULL;
    CREATE INDEX IF NOT EXISTS save_publication_feed
      ON private_save_publications(published_at DESC, id DESC) WHERE withdrawn_at IS NULL;
    CREATE TABLE IF NOT EXISTS private_save_copies (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL REFERENCES sessions(id),
      slot TEXT NOT NULL,
      snapshot TEXT,
      garden_base TEXT,
      source_id TEXT NOT NULL REFERENCES private_save_publications(id),
      revision INTEGER NOT NULL,
      UNIQUE (owner, source_id)
    ) STRICT;
  `);
  const publicationDetails = 'id, owner, slot, author, snapshot, garden_base AS gardenBase, source_id AS sourceId, published_at AS publishedAt';
  const publicRow = db.prepare(`SELECT ${publicationDetails} FROM private_save_publications WHERE id = ? AND withdrawn_at IS NULL`);
  const copyRow = db.prepare(`
    SELECT c.id, owner, slot, nickname AS author, snapshot, garden_base AS gardenBase, source_id AS sourceId, revision
    FROM private_save_copies c JOIN sessions ON sessions.id = c.owner WHERE c.id = ? AND owner = ?
  `);
  const active = db.prepare(`
    SELECT id FROM private_save_publications WHERE owner = ? AND source_key = ? AND source_revision = ? AND withdrawn_at IS NULL
  `);
  const publish = db.prepare(`
    INSERT OR IGNORE INTO private_save_publications
      (id, owner, slot, author, snapshot, garden_base, source_id, source_key, source_revision, published_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id
  `);
  const withdraw = db.prepare(`
    UPDATE private_save_publications SET withdrawn_at = ?
    WHERE id = ? AND owner = ? AND withdrawn_at IS NULL RETURNING id
  `);
  const copy = db.prepare(`
    INSERT INTO private_save_copies (id, owner, slot, snapshot, garden_base, source_id, revision)
    SELECT ?, ?, slot, snapshot, garden_base, id, 1 FROM private_save_publications
    WHERE id = ? AND withdrawn_at IS NULL
    ON CONFLICT (owner, source_id) DO NOTHING RETURNING id
  `);
  const findCopy = db.prepare(`
    SELECT c.id FROM private_save_copies c JOIN private_save_publications p ON p.id = c.source_id
    WHERE c.owner = ? AND c.source_id = ? AND p.withdrawn_at IS NULL
  `);
  const updateCopy = db.prepare(`
    UPDATE private_save_copies SET revision = revision + 1, snapshot = ?
    WHERE id = ? AND owner = ? AND revision = ? RETURNING revision, snapshot
  `);
  const feed = db.prepare(`
    SELECT id, slot, author, published_at AS publishedAt, source_id AS sourceId FROM private_save_publications
    WHERE withdrawn_at IS NULL ORDER BY published_at DESC, id DESC LIMIT 40
  `);
  const mine = db.prepare(`
    SELECT id, slot, source_id AS sourceId FROM private_save_copies
    WHERE owner = ? ORDER BY rowid DESC LIMIT 40
  `);
  function ownCopy(owner: string, id: string) { return copyRow.get(id, owner) as CopyRow | undefined; }
  function activeSavePublication(owner: string, sourceKey: string, revision: number) {
    return active.get(owner, sourceKey, revision)?.id as string | undefined;
  }
  return {
    ownCopy,
    activeSavePublication,
    savedGallery(owner?: string) { return { games: feed.all(), mine: owner ? mine.all(owner) : [] }; },
    sharedSave(id: string, viewer?: string) {
      const entry = publicRow.get(id) as Publication | undefined;
      if (entry) {
        return {
          id, slot: entry.slot, snapshot: entry.snapshot, author: entry.author, sourceId: entry.sourceId,
          gardenBase: entry.gardenBase ? JSON.parse(entry.gardenBase) as GameV6 : null,
          owned: entry.owner === viewer, publicationId: id, revision: null,
        };
      }
      const own = viewer && ownCopy(viewer, id);
      if (!own) return undefined;
      return {
        id, slot: own.slot, snapshot: own.snapshot, author: own.author, sourceId: own.sourceId,
        gardenBase: own.gardenBase ? JSON.parse(own.gardenBase) as GameV6 : null,
        owned: true, publicationId: activeSavePublication(viewer, id, own.revision) ?? null, revision: own.revision,
      };
    },
    publishSave(owner: string, source: PublishSource) {
      return transaction(() => {
        const existing = activeSavePublication(owner, source.sourceKey, source.revision);
        if (existing) return existing;
        const now = Date.now();
        assertNewPublication(owner, now);
        const base = source.slot === 'garden' ? source.gardenBase ?? JSON.stringify(cloudGarden()) : null;
        return publish.get(randomUUID(), owner, source.slot, source.author, source.snapshot, base, source.sourceId,
          source.sourceKey, source.revision, now)?.id as string | undefined;
      });
    },
    withdrawSave(owner: string, id: string) { return Boolean(withdraw.get(Date.now(), id, owner)); },
    copySave(owner: string, publication: string) {
      return (copy.get(randomUUID(), owner, publication)?.id ?? findCopy.get(owner, publication)?.id) as string | undefined;
    },
    writeCopy(owner: string, id: string, revision: number, snapshot: string | null) {
      const next = updateCopy.get(snapshot, id, owner, revision) as SaveRevision | undefined;
      const current = next ?? ownCopy(owner, id);
      if (!current) return undefined;
      return { revision: current.revision, snapshot: current.snapshot, conflict: current.snapshot !== snapshot };
    },
  };
}
