import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { validateWorld3, verifyWorld3, type World3 } from '../shared/v6/world3d-gen/index.ts';
import type { Session } from './db.ts';
import { safeText } from './text-policy.ts';
import type { AssertNewPublication } from './publication-budget.ts';

type PublicRow = { id: string; game: string; author: string; published_at: number };

function worldOf(game: string): World3 | undefined {
  try {
    const checked = validateWorld3(JSON.parse(game)?.world3d);
    if (checked.ok && safeText(checked.world.title)) return checked.world;
  } catch {
    return undefined;
  }
}

export function openJourneyPublications(db: DatabaseSync, transaction: <T>(action: () => T) => T, assertNewPublication: AssertNewPublication) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS journey_publications (
      id TEXT PRIMARY KEY,
      version_id TEXT NOT NULL REFERENCES versions(id),
      author TEXT NOT NULL,
      published_at INTEGER NOT NULL,
      removed_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS journey_active_version ON journey_publications(version_id) WHERE removed_at IS NULL;
    CREATE INDEX IF NOT EXISTS journey_active_feed ON journey_publications(published_at DESC, id DESC) WHERE removed_at IS NULL;
    CREATE TABLE IF NOT EXISTS journey_publish_requests (
      owner TEXT NOT NULL REFERENCES sessions(id),
      request_key TEXT NOT NULL,
      publication_id TEXT NOT NULL REFERENCES journey_publications(id),
      PRIMARY KEY (owner, request_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS journey_sources (
      version_id TEXT PRIMARY KEY REFERENCES versions(id),
      publication_id TEXT NOT NULL REFERENCES journey_publications(id)
    ) STRICT;
  `);
  const visible = `SELECT p.id, p.author, p.published_at, v.game
    FROM journey_publications p JOIN versions v ON v.id=p.version_id
    WHERE p.removed_at IS NULL`;
  const queries = {
    public: db.prepare(visible + ' AND p.id=?'),
    feed: db.prepare(visible + ' ORDER BY p.published_at DESC, p.id DESC LIMIT 40'),
    owned: db.prepare('SELECT game FROM versions WHERE owner=? AND id=?'),
    active: db.prepare('SELECT id FROM journey_publications WHERE version_id=? AND removed_at IS NULL'),
    publish: db.prepare('INSERT INTO journey_publications VALUES (?,?,?,?,NULL)'),
    publishReceipt: db.prepare(`SELECT p.id,p.version_id,p.removed_at FROM journey_publications p
      JOIN journey_publish_requests r ON r.publication_id=p.id WHERE r.owner=? AND r.request_key=?`),
    rememberPublish: db.prepare('INSERT INTO journey_publish_requests VALUES (?,?,?)'),
    withdraw: db.prepare(`UPDATE journey_publications SET removed_at=COALESCE(removed_at,?) WHERE id=?
      AND version_id IN(SELECT id FROM versions WHERE owner=?)`),
    addCopy: db.prepare('INSERT INTO versions (id,owner,parent_id,game,request_key) VALUES (?,?,NULL,?,?)'),
    addSource: db.prepare('INSERT INTO journey_sources VALUES (?,?)'),
    copyReceipt: db.prepare(`SELECT v.id,v.game,s.publication_id FROM versions v
      LEFT JOIN journey_sources s ON s.version_id=v.id WHERE v.owner=? AND v.request_key=?`),
    source: db.prepare(`WITH RECURSIVE ancestry(id,parent_id) AS (
      SELECT id,parent_id FROM versions WHERE id=? AND owner=?
      UNION SELECT v.id,v.parent_id FROM versions v JOIN ancestry a ON v.id=a.parent_id WHERE v.owner=?
    )
    SELECT s.publication_id FROM ancestry a JOIN journey_sources s ON s.version_id=a.id LIMIT 1`),
  };
  function journeyPublished(id: string) {
    const row = queries.public.get(id) as PublicRow | undefined;
    const world = row && worldOf(row.game);
    if (!row || !world || !safeText(row.author)) return;
    const report = verifyWorld3(world);
    if (report.ok) return { id, author: row.author, publishedAt: row.published_at, world, report };
  }
  return {
    journeyPublished,
    journeyFeed() {
      return (queries.feed.all() as PublicRow[]).flatMap(row => {
        const world = worldOf(row.game);
        if (!world || !safeText(row.author)) return [];
        return [{ id: row.id, author: row.author, title: world.title, theme: world.theme, publishedAt: row.published_at }];
      });
    },
    journeyMetadata(owner: string, id: string) {
      const source = queries.source.get(id, owner, owner)?.publication_id;
      const publication = queries.active.get(id)?.id;
      return {
        sourceId: typeof source === 'string' ? source : null,
        publicationId: typeof publication === 'string' ? publication : null,
      };
    },
    publishJourney(owner: Session, versionId: string, key: string) {
      return transaction(() => {
        const game = queries.owned.get(owner.id, versionId)?.game;
        const world = typeof game === 'string' && worldOf(game);
        if (!world || !safeText(owner.nickname) || !verifyWorld3(world).ok) return;
        const prior = queries.publishReceipt.get(owner.id, key);
        if (prior) {
          return prior.version_id === versionId
            ? { id: String(prior.id), withdrawn: prior.removed_at !== null } : undefined;
        }
        const active = queries.active.get(versionId);
        const id = active ? String(active.id) : randomUUID();
        if (!active) {
          const now = Date.now();
          assertNewPublication(owner.id, now);
          queries.publish.run(id, versionId, owner.nickname, now);
        }
        queries.rememberPublish.run(owner.id, key, id);
        return { id, withdrawn: false };
      });
    },
    withdrawJourney(owner: string, id: string) {
      return Boolean(queries.withdraw.run(Date.now(), id, owner).changes);
    },
    copyJourney(owner: string, publicationId: string, key: string) {
      return transaction(() => {
        const prior = queries.copyReceipt.get(owner, key);
        if (prior) {
          const world = prior.publication_id === publicationId && worldOf(String(prior.game));
          if (world) return { created: false, draft: { id: String(prior.id), world, parentId: null, sourceId: publicationId } };
          return;
        }
        const source = journeyPublished(publicationId);
        if (!source) return;
        const id = randomUUID();
        queries.addCopy.run(id, owner, JSON.stringify({ world3d: source.world }), key);
        queries.addSource.run(id, publicationId);
        return { created: true, draft: { id, world: source.world, parentId: null, sourceId: publicationId } };
      });
    },
  };
}
