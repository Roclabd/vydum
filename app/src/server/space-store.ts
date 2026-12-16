import type {Activity} from '../shared/activity.ts';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AssertNewPublication } from './publication-budget.ts';
import { progressSchema, spaceSchema, type Progress, type Space } from '../shared/space.ts';
import { validSpace } from '../shared/space-gen.ts';
import type { Session } from './db.ts';
import { safeText } from './text-policy.ts';

type Snapshot = { world: Space|Activity; progress: Progress };
export type SpaceDraft = Snapshot & { id: string; parentId: string | null; sourceId: string | null; publicationId?: string };
type SpacePublic = Snapshot & { id: string; author: string };
type DraftRow = {
  id: string; snapshot: string; parent_id: string | null; source_id: string | null;
  fingerprint: string; publication_id?: string | null;
};
type PublicRow = { id: string; snapshot: string; author: string };
type SpaceChange = (Snapshot & { baseId?: string }) | { copyId: string } | { remixId: string };
type Result = { draft: SpaceDraft; created: boolean };

function decode(snapshot: string): Snapshot | undefined {
  try {
    const { world, progress } = JSON.parse(snapshot);
    const checkedWorld = spaceSchema.safeParse(world);
    const checkedProgress = progressSchema.safeParse(progress);
    if (world?.version===2 && ['robot','race','city','rail','gravity','pets'].includes(world.theme)
        && spaceSchema.shape.seed.safeParse(world.seed).success && world.hero==='builder'
        && Array.isArray(world.levels) && world.levels.length===3 && checkedProgress.success) {
      return {world,progress:checkedProgress.data};
    }
    if (checkedWorld.success && checkedProgress.success) {
      return { world: checkedWorld.data, progress: checkedProgress.data };
    }
  } catch {
    return undefined;
  }
}

function draftOf(row?: DraftRow): SpaceDraft | undefined {
  const snapshot = row && decode(row.snapshot);
  if (!row || !snapshot) return;
  return {
    ...snapshot, id: row.id, parentId: row.parent_id, sourceId: row.source_id,
    ...(row.publication_id ? { publicationId: row.publication_id } : {}),
  };
}

function publicOf(row?: PublicRow): SpacePublic | undefined {
  const snapshot = row && decode(row.snapshot);
  if (!row || !snapshot || !safeText(row.author)) return;
  return { ...snapshot, id: row.id, author: row.author };
}

/** Снимки Space хранятся отдельно: они крупнее записей прежних игр. */
export function openSpaceStore(db: DatabaseSync, transaction: <T>(run: () => T) => T, assertNewPublication: AssertNewPublication) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS space_versions (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL REFERENCES sessions(id),
      parent_id TEXT REFERENCES space_versions(id),
      source_id TEXT,
      snapshot TEXT NOT NULL CHECK (length(snapshot) <= 65536),
      request_key TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      UNIQUE (owner, request_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS activity_stages (
      version_id TEXT PRIMARY KEY REFERENCES space_versions(id) ON DELETE CASCADE,
      stage INTEGER NOT NULL CHECK (stage BETWEEN 0 AND 2)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS space_children ON space_versions(parent_id);
    CREATE TABLE IF NOT EXISTS space_publications (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL REFERENCES space_versions(id),
      author TEXT NOT NULL,
      published_at INTEGER NOT NULL,
      removed_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS space_active_version ON space_publications(version_id) WHERE removed_at IS NULL;
    CREATE INDEX IF NOT EXISTS space_active_feed ON space_publications(published_at DESC, id DESC) WHERE removed_at IS NULL;
    CREATE TABLE IF NOT EXISTS space_publication_requests (
      owner TEXT NOT NULL REFERENCES sessions(id),
      request_key TEXT NOT NULL,
      publication_id TEXT NOT NULL REFERENCES space_publications(id),
      PRIMARY KEY (owner, request_key)
    ) STRICT;
  `);
  const own = `SELECT v.*, p.id AS publication_id FROM space_versions v
    LEFT JOIN space_publications p ON p.version_id = v.id AND p.removed_at IS NULL
    WHERE v.owner = ?`;
  const published = `SELECT p.id, p.author, v.snapshot FROM space_publications p
    JOIN space_versions v ON v.id = p.version_id WHERE p.removed_at IS NULL`;
  const select = {
    stage: db.prepare('SELECT stage FROM activity_stages WHERE version_id=?'),
    setStage: db.prepare('INSERT INTO activity_stages VALUES (?,?) ON CONFLICT(version_id) DO UPDATE SET stage=excluded.stage'),
    draft: db.prepare(own + ' AND v.id = ?'),
    prior: db.prepare('SELECT * FROM space_versions WHERE owner = ? AND request_key = ?'),
    mine: db.prepare(own + ' ORDER BY v.rowid DESC LIMIT 40'),
    public: db.prepare(published + ' AND p.id = ?'),
    feed: db.prepare(published + ' ORDER BY p.published_at DESC, p.id DESC LIMIT 40'),
    add: db.prepare('INSERT INTO space_versions VALUES (?, ?, ?, ?, ?, ?, ?)'),
    active: db.prepare('SELECT id FROM space_publications WHERE version_id = ? AND removed_at IS NULL'),
    publish: db.prepare('INSERT INTO space_publications VALUES (?, ?, ?, ?, NULL)'),
    receipt: db.prepare(`SELECT p.id, p.version_id, p.removed_at FROM space_publications p
      JOIN space_publication_requests r ON r.publication_id = p.id WHERE r.owner = ? AND r.request_key = ?`),
    remember: db.prepare('INSERT INTO space_publication_requests VALUES (?, ?, ?)'),
    withdraw: db.prepare(`UPDATE space_publications SET removed_at = COALESCE(removed_at, ?) WHERE id = ?
      AND version_id IN (SELECT id FROM space_versions WHERE owner = ?)`),
  };
  const getDraft = (owner: string, id: string) => draftOf(select.draft.get(owner, id) as DraftRow | undefined);
  const getPublished = (id: string) => publicOf(select.public.get(id) as PublicRow | undefined);
  function priorSpace(owner: string, key: string) {
    const row = select.prior.get(owner, key) as DraftRow | undefined;
    const draft = draftOf(row);
    if (row && draft) return { draft, fingerprint: row.fingerprint };
  }
  return {
    spaceDraft(owner:string,id:string) {
      const draft=getDraft(owner,id);
      if (draft?.world.version!==2) return draft;
      return {...draft,stage: Number(select.stage.get(id)?.stage ?? 0)};
    },
    setActivityStage(owner:string,id:string,stage:number) {
      const draft=getDraft(owner,id);
      if(draft?.world.version!==2 || !Number.isInteger(stage) || stage<0 || stage>=draft.world.levels.length) return false;
      select.setStage.run(id,stage);
      return true;
    },
    spacePublished: getPublished,
    priorSpace,
    saveSpace(owner: string, change: SpaceChange, key: string, fingerprint: string): Result | undefined {
      return transaction(() => {
        const prior = priorSpace(owner, key);
        if (prior) return prior.fingerprint === fingerprint ? { draft: prior.draft, created: false } : undefined;

        let snapshot: Snapshot;
        let sourceId: string | null = null;
        let parentId: string | null = null;
        if ('copyId' in change || 'remixId' in change) {
          const source = 'copyId' in change ? getDraft(owner, change.copyId) : getPublished(change.remixId);
          if (!source) return;
          snapshot = source;
          sourceId = source.id;
        } else {
          if (change.baseId) {
            const base = getDraft(owner, change.baseId);
            if (!base || base.world.version !== change.world.version ||
                (base.world.version===2 && base.world.theme!==change.world.theme)) return;
            parentId = base.id;
            sourceId = base.sourceId;
          }
          snapshot = change;
        }
        const saved = decode(JSON.stringify({world:snapshot.world,progress:snapshot.progress}));
        if (!saved) return;
        const {world,progress} = saved;
        if (world.version===1 && !validSpace(world)) return;
        const itemIds = new Set(world.version===1 ? world.items.map(item=>item.id) : []);
        if (new Set(progress.done).size !== progress.done.length || progress.done.some(id=>!itemIds.has(id))) return;
        const id = randomUUID();
        select.add.run(id, owner, parentId, sourceId, JSON.stringify(saved), key, fingerprint);
        return { draft: { ...saved, id, parentId, sourceId }, created: true };
      });
    },
    listSpaces(owner?: string) {
      const mine = owner ? (select.mine.all(owner) as DraftRow[]).flatMap((row) => {
        const draft = draftOf(row);
        if (!draft) return [];
        const { id, publicationId, world: { theme, hero } } = draft;
        return [{ id, theme, hero, ...(publicationId ? { publicationId } : {}) }];
      }) : [];
      const feed = (select.feed.all() as PublicRow[]).flatMap((row) => {
        const entry = publicOf(row);
        if (!entry) return [];
        const { id, author, world: { theme, hero } } = entry;
        return [{ id, author, theme, hero }];
      });
      return { mine, feed };
    },
    publishSpace(owner: Session, versionId: string, key: string): { id: string; withdrawn: boolean } | undefined {
      return transaction(() => {
        if (!safeText(owner.nickname) || !getDraft(owner.id, versionId)) return;
        const prior = select.receipt.get(owner.id, key);
        if (prior) {
          return prior.version_id === versionId ? { id: String(prior.id), withdrawn: prior.removed_at !== null } : undefined;
        }
        const active = select.active.get(versionId);
        const id = active ? String(active.id) : randomUUID();
        if (!active) {
          const now = Date.now();
          assertNewPublication(owner.id, now);
          select.publish.run(id, versionId, owner.nickname, now);
        }
        select.remember.run(owner.id, key, id);
        return { id, withdrawn: false };
      });
    },
    withdrawSpace(owner: string, publicationId: string) {
      return Boolean(select.withdraw.run(Date.now(), publicationId, owner).changes);
    },
  };
}
