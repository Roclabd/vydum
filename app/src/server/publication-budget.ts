import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { HttpError } from './errors.ts';

const cap = 5;
const minute = 60_000;
export type AssertNewPublication = (owner: string, now: number) => void;

export class PublicationRateError extends HttpError {
  constructor() {
    super(429, 'rate_limit', 'За минуту можно опубликовать до пяти новых игр. Подожди немного.');
  }
}

function count(statement: StatementSync, owner: string, since: number): number {
  return Number(statement.get({ owner, since })?.n ?? 0);
}

/**
 * Called inside the same write transaction as a new public row, never for a
 * receipt or an already-visible version. The rows themselves are the meter:
 * all feeds share the window and restarts or withdrawal cannot reset it.
 */
export function publicationBudget(db: DatabaseSync): AssertNewPublication {
  // The format stores are initialized after this helper; AI remains lazy.
  let regular: StatementSync | undefined;
  let ai: StatementSync | undefined;
  let quests: StatementSync | undefined;
  const hasFormat = db.prepare("SELECT 1 FROM sqlite_schema WHERE name=? AND type='table'");
  return (owner, now) => {
    regular ??= db.prepare(`
      SELECT count(*) AS n FROM (
        SELECT 1 FROM publications p JOIN versions v ON v.id=p.version_id
          WHERE v.owner=:owner AND p.published_at>:since
        UNION ALL
        SELECT 1 FROM journey_publications p JOIN versions v ON v.id=p.version_id
          WHERE v.owner=:owner AND p.published_at>:since
        UNION ALL
        SELECT 1 FROM space_publications p JOIN space_versions v ON v.id=p.version_id
          WHERE v.owner=:owner AND p.published_at>:since
        UNION ALL
        SELECT 1 FROM private_save_publications
          WHERE owner=:owner AND published_at>:since
        LIMIT ${cap}
      )
    `);
    const used = count(regular, owner, now - minute);
    if (!ai && used < cap && hasFormat.get('ai_world_publications')) ai = db.prepare(`
      SELECT count(*) AS n FROM (
        SELECT 1 FROM ai_world_publications p JOIN ai_world_drafts d ON d.id=p.draft_id
          WHERE d.owner=:owner AND p.published_at>:since
        LIMIT ${cap}
      )
    `);
    const usedAi = used + (ai ? count(ai,owner,now-minute) : 0);
    if (!quests && usedAi < cap && hasFormat.get('ai_quest_publications')) quests = db.prepare(`
      SELECT count(*) AS n FROM (
        SELECT 1 FROM ai_quest_publications WHERE owner=:owner AND published_at>:since LIMIT ${cap}
      )
    `);
    if (usedAi >= cap || quests && usedAi + count(quests,owner,now-minute) >= cap) {
      throw new PublicationRateError();
    }
  };
}
