import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { HttpError } from '../errors.ts';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';
import { safeText, safeWorldTargets } from '../text-policy.ts';
import type { AssertNewPublication } from '../publication-budget.ts';

// Structural boundaries let the store run the same engine as the HTTP/client
// without depending on provider drafts or reaching into another SQLite store.
type Direction = 'U' | 'D' | 'L' | 'R';
type WorldShape = {
  title: string; goal: string; hero: { name: string; emoji: string };
  kinds: Record<string, { char?: string; name: string; emoji: string }>;
  ground: readonly string[]; things: readonly string[];
  rules: readonly { when: string; do: readonly string[]; say?: string }[];
};
type StateShape = { hero: number; obj: [string, number][]; vars: Record<string, number>; end: '' | 'win' | 'lose' };
type CompiledShape<W, S> = { world: W; start: S; w: number; h: number };
export type CopyCredit = { originalAuthor: string; copyAuthor: string };
export type AiWorldDraft<W, S> = {
  kind: 'ai-world'; id: string; parentId: string | null; world: W; state: S;
  turn: number; canUndo: boolean; publicationId?: string; copyCredit?: CopyCredit;
  replayDirection?: Direction;
};
export type AiWorldMove<W, S> = AiWorldDraft<W, S> & { say?: string[] };
export type AiWorldPublic<W> = {
  kind: 'ai-world'; id: string; author: string; publishedAt: number; world: W;
  copyCredit?: CopyCredit; allowCopy: true;
};
export type AiWorldListing = { id: string; title: string; author: string; publishedAt: number; kind: 'ai-world' };

type Operation = 'create' | 'edit' | 'copy';
type DraftRow = {
  id: string; owner: string; parent_id: string | null; world: string; state: string;
  turn: number; replay_direction: Direction | null; copy_original: string | null; copy_author: string | null;
  publication_id?: string | null; can_undo?: number;
};
type PublicRow = {
  id: string; draft_id: string; author: string; published_at: number; world: string;
  copy_original: string | null; copy_author: string | null;
};
type HistoryRow = { turn: number; state: string; direction: Direction };
type DraftRequestRow = { operation: Operation; subject: string; draft_id: string; input_hash: string | null };
export type GenerationReceipt = { hash: string; aliases: readonly string[] };
export const AI_WORLD_REQUEST_ALIASES = 8; // Second taps and reconnects, not an unbounded allocation.

const HISTORY_LIMIT = 128;
const WORLD_LIMIT = 32768;
const STATE_LIMIT = 8192;
const validDirection = (v: unknown): v is Direction => v === 'U' || v === 'D' || v === 'L' || v === 'R';
const missing = () => new HttpError(404, 'ai_world_missing', 'Игра не найдена.');
const stale = () => new HttpError(409, 'ai_world_stale_turn', 'Игра уже изменилась. Открой её снова.');
const badKey = () => new HttpError(409, 'ai_world_request_conflict', 'Этот запрос уже использован для другого действия.');
const invalidSnapshotCode = 'ai_world_invalid_snapshot';
const corrupt = () => new HttpError(500, invalidSnapshotCode, 'Не получилось открыть сохранённую игру.');

const schema = /* sql */ `
  CREATE TABLE IF NOT EXISTS ai_world_drafts (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id),
    parent_id TEXT REFERENCES ai_world_drafts(id), world TEXT NOT NULL CHECK(length(world)<=32768),
    state TEXT NOT NULL CHECK(length(state)<=8192), turn INTEGER NOT NULL CHECK(turn>=0),
    replay_direction TEXT CHECK(replay_direction IN ('U','D','L','R')),
    copy_original TEXT, copy_author TEXT, updated_at INTEGER NOT NULL,
    CHECK((copy_original IS NULL) = (copy_author IS NULL))
  ) STRICT;
  CREATE INDEX IF NOT EXISTS ai_world_drafts_owner ON ai_world_drafts(owner,updated_at DESC,id DESC);
  CREATE TABLE IF NOT EXISTS ai_world_history (
    draft_id TEXT NOT NULL REFERENCES ai_world_drafts(id), turn INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(length(state)<=8192), direction TEXT NOT NULL CHECK(direction IN ('U','D','L','R')),
    PRIMARY KEY (draft_id,turn)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ai_world_edit_prefixes (
    draft_id TEXT PRIMARY KEY REFERENCES ai_world_drafts(id),
    path TEXT NOT NULL CHECK(length(path) BETWEEN 1 AND ${HISTORY_LIMIT} AND path NOT GLOB '*[^UDLR]*')
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ai_world_draft_requests (
    owner TEXT NOT NULL REFERENCES sessions(id), request_key TEXT NOT NULL, operation TEXT NOT NULL,
    subject TEXT NOT NULL, draft_id TEXT NOT NULL REFERENCES ai_world_drafts(id),
    PRIMARY KEY (owner,request_key)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ai_world_generation_inputs (
    owner TEXT NOT NULL, request_key TEXT NOT NULL, input_hash TEXT NOT NULL CHECK(length(input_hash)=64),
    PRIMARY KEY (owner,request_key),
    FOREIGN KEY (owner,request_key) REFERENCES ai_world_draft_requests(owner,request_key)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ai_world_publications (
    id TEXT PRIMARY KEY, draft_id TEXT NOT NULL REFERENCES ai_world_drafts(id), author TEXT NOT NULL,
    world TEXT NOT NULL CHECK(length(world)<=32768), published_at INTEGER NOT NULL,
    removed_at INTEGER, copy_original TEXT, copy_author TEXT,
    CHECK((copy_original IS NULL) = (copy_author IS NULL))
  ) STRICT;
  CREATE UNIQUE INDEX IF NOT EXISTS ai_world_publication_active
    ON ai_world_publications(draft_id) WHERE removed_at IS NULL;
  CREATE INDEX IF NOT EXISTS ai_world_public_feed
    ON ai_world_publications(published_at DESC,id DESC) WHERE removed_at IS NULL;
  CREATE TABLE IF NOT EXISTS ai_world_publication_requests (
    owner TEXT NOT NULL REFERENCES sessions(id), request_key TEXT NOT NULL,
    publication_id TEXT NOT NULL REFERENCES ai_world_publications(id),
    PRIMARY KEY(owner,request_key)
  ) STRICT;
`;

function worldSafe(world: WorldShape) {
  // Syntax instructions and map glyphs are engine data, not displayed prose.
  const kinds = Object.values(world.kinds);
  const text = [
    world.title, world.goal, world.hero.name,
    ...kinds.map(({ name }) => name),
    ...world.rules.flatMap(r => r.say === undefined ? [] : [r.say]),
  ];
  return isAiWorldGlyph(world.hero.emoji) && kinds.every(kind => isAiWorldGlyph(kind.emoji)) && text.every(safeText) &&
    safeText(text.filter(Boolean).join(' ')) && safeWorldTargets(world);
}
function credit(row: Pick<DraftRow, 'copy_original' | 'copy_author'>): CopyCredit | undefined {
  const { copy_original: originalAuthor, copy_author: copyAuthor } = row;
  if (originalAuthor === null && copyAuthor === null) return;
  if (!originalAuthor || !copyAuthor || !safeText(originalAuthor) || !safeText(copyAuthor)) throw corrupt();
  return { originalAuthor, copyAuthor };
}
function equalRows(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((value, i) => value === right[i]);
}
function sameMap(old: WorldShape, next: WorldShape) {
  // Identical characters are insufficient: don't reinterpret an old cell
  // as a different kind by remapping the legend under the saved state.
  const legend = (w: WorldShape) => Object.entries(w.kinds)
    .flatMap(([kind, spec]) => spec.char === undefined ? [] : [spec.char + ':' + kind]).sort();
  return equalRows(old.ground, next.ground) && equalRows(old.things, next.things)
    && equalRows(legend(old), legend(next));
}

export function openAiWorldStore<C extends CompiledShape<WorldShape, StateShape>>(
  db: DatabaseSync, engine: {
    compile: (input: unknown) => C | { err: readonly string[] };
    step: (g: C, state: C['start'], direction: Direction) => C['start'];
    advance?: (g: C, state: C['start'], direction: Direction) => { state: C['start']; say: readonly string[] };
  },
  assertNewPublication?: AssertNewPublication,
  art?: { publish:(draft:string,publication:string)=>void; edit:(parent:string,draft:string)=>void; copy:(publication:string,draft:string)=>void },
) {
  type W = C['world'];
  type S = C['start'];
  db.exec(schema);
  const draftFields = /* sql */ `SELECT d.*, ap.id AS publication_id,
    EXISTS(SELECT 1 FROM ai_world_history h WHERE h.draft_id=d.id) AS can_undo
    FROM ai_world_drafts d
    LEFT JOIN ai_world_publications ap ON ap.draft_id=d.id AND ap.removed_at IS NULL`;
  const q = {
    session: db.prepare('SELECT nickname FROM sessions WHERE id = ? AND expires_at > ?'),
    draft: db.prepare(draftFields + ' WHERE d.owner=? AND d.id=?'),
    drafts: db.prepare(draftFields + ' WHERE d.owner=? ORDER BY d.updated_at DESC,d.id DESC LIMIT 60'),
    insert: db.prepare(`INSERT INTO ai_world_drafts
      (id,owner,parent_id,world,state,turn,replay_direction,copy_original,copy_author,updated_at)
      VALUES (?,?,?,?,?,0,?,?,?,?)`),
    update: db.prepare(`UPDATE ai_world_drafts SET state=?,turn=turn+1,replay_direction=?,updated_at=?
      WHERE owner=? AND id=? AND turn=?`),
    last: db.prepare('SELECT turn,state,direction FROM ai_world_history WHERE draft_id=? ORDER BY turn DESC LIMIT 1'),
    moves: db.prepare('SELECT turn,state,direction FROM ai_world_history WHERE draft_id=? ORDER BY turn'),
    prefix: db.prepare('SELECT path FROM ai_world_edit_prefixes WHERE draft_id=?'),
    savePrefix: db.prepare('INSERT INTO ai_world_edit_prefixes(draft_id,path) VALUES (?,?)'),
    clearPrefix: db.prepare('DELETE FROM ai_world_edit_prefixes WHERE draft_id=?'),
    remember: db.prepare('INSERT INTO ai_world_history(draft_id,turn,state,direction) VALUES (?,?,?,?)'),
    forget: db.prepare('DELETE FROM ai_world_history WHERE draft_id=? AND turn=?'),
    clear: db.prepare('DELETE FROM ai_world_history WHERE draft_id=?'),
    trim: db.prepare(`DELETE FROM ai_world_history WHERE draft_id=? AND turn NOT IN (
      SELECT turn FROM ai_world_history WHERE draft_id=? ORDER BY turn DESC LIMIT ${HISTORY_LIMIT})`),
    draftRequest: db.prepare(`SELECT r.operation,r.subject,r.draft_id,i.input_hash FROM ai_world_draft_requests r
      LEFT JOIN ai_world_generation_inputs i ON i.owner=r.owner AND i.request_key=r.request_key
      WHERE r.owner=? AND r.request_key=?`),
    saveDraftRequest: db.prepare('INSERT INTO ai_world_draft_requests(owner,request_key,operation,subject,draft_id) VALUES (?,?,?,?,?)'),
    saveGenerationInput: db.prepare('INSERT INTO ai_world_generation_inputs(owner,request_key,input_hash) VALUES (?,?,?)'),
    public: db.prepare('SELECT * FROM ai_world_publications WHERE id=? AND removed_at IS NULL'),
    listing: db.prepare('SELECT * FROM ai_world_publications WHERE removed_at IS NULL ORDER BY published_at DESC,id DESC LIMIT 60'),
    active: db.prepare('SELECT * FROM ai_world_publications WHERE draft_id=? AND removed_at IS NULL'),
    publish: db.prepare(`INSERT INTO ai_world_publications
      (id,draft_id,author,world,published_at,copy_original,copy_author) VALUES (?,?,?,?,?,?,?)`),
    withdrawal: db.prepare(`UPDATE ai_world_publications SET removed_at=? WHERE id=? AND removed_at IS NULL
      AND draft_id IN (SELECT id FROM ai_world_drafts WHERE owner=?)`),
    publicationRequest: db.prepare(`SELECT p.* FROM ai_world_publication_requests r
      JOIN ai_world_publications p ON p.id=r.publication_id
      WHERE r.owner=? AND r.request_key=?`),
    savePublicationRequest: db.prepare('INSERT INTO ai_world_publication_requests(owner,request_key,publication_id) VALUES (?,?,?)'),
  };

  function transaction<T>(change: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = change();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function verified(input: unknown, fromSnapshot = false): C {
    const compiled = engine.compile(input);
    if ('err' in compiled) {
      if (fromSnapshot) throw corrupt();
      throw new HttpError(422, 'ai_world_invalid_world', 'Эта игра не прошла проверку.');
    }
    if (!worldSafe(compiled.world) || JSON.stringify(compiled.world).length > WORLD_LIMIT) {
      if (fromSnapshot) throw corrupt();
      throw new HttpError(422, 'ai_world_unsafe_world', 'Текст игры нельзя показывать.');
    }
    return compiled;
  }

  function json(raw: string): unknown {
    try { return JSON.parse(raw); } catch { throw corrupt(); }
  }

  function validState(state: unknown, compiled: C): state is S {
    if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
    const s = state as StateShape;
    const cell = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < compiled.w * compiled.h;
    return Object.keys(s).length === 4 && cell(s.hero) && (s.end === '' || s.end === 'win' || s.end === 'lose')
      && Array.isArray(s.obj) && s.obj.length <= 64 && s.obj.every(o =>
        Array.isArray(o) && o.length === 2 && typeof o[0] === 'string' && Object.hasOwn(compiled.world.kinds, o[0]) && cell(o[1]))
      && !!s.vars && typeof s.vars === 'object' && !Array.isArray(s.vars) && Object.keys(s.vars).length <= 128
      && Object.entries(s.vars).every(([k, v]) => /^[a-z][a-z0-9]{0,11}$/.test(k) && k !== 'constructor'
        && k !== 'prototype' && Number.isSafeInteger(v) && v >= 0 && v <= 99);
  }

  function stateOf(raw: string, g: C): S {
    const state = json(raw);
    if (!validState(state, g)) throw corrupt();
    return state;
  }

  function stateJson(state: S, g: C) {
    if (!validState(state, g)) throw corrupt();
    const out = JSON.stringify(state);
    if (out.length > STATE_LIMIT) throw corrupt();
    return out;
  }

  function snapshot(row: DraftRow, g = verified(json(row.world), true)): AiWorldDraft<W, S> {
    const copyCredit = credit(row);
    return {
      kind: 'ai-world', id: row.id, parentId: row.parent_id, world: g.world,
      state: stateOf(row.state, g), turn: row.turn, canUndo: row.can_undo === 1,
      ...(row.publication_id ? { publicationId: row.publication_id } : {}),
      ...(copyCredit ? { copyCredit } : {}),
      ...(validDirection(row.replay_direction) ? { replayDirection: row.replay_direction } : {}),
    };
  }

  function publicSnapshot(row: PublicRow): AiWorldPublic<W> {
    if (!safeText(row.author)) throw corrupt();
    const copyCredit = credit(row);
    return { kind: 'ai-world', id: row.id, author: row.author, publishedAt: row.published_at,
      world: verified(json(row.world), true).world, ...(copyCredit ? { copyCredit } : {}), allowCopy: true };
  }

  function authenticatedName(owner: string, proposed?: string): string {
    const row = q.session.get(owner, Date.now()) as { nickname: string } | undefined;
    if (!row) throw new HttpError(401, 'ai_world_session_required', 'Сначала выбери псевдоним.');
    if (!safeText(row.nickname) || (proposed !== undefined && proposed !== row.nickname)) {
      throw new HttpError(422, 'ai_world_invalid_author', 'Не удалось подтвердить псевдоним.');
    }
    return row.nickname;
  }

  function load(owner: string, id: string) {
    return q.draft.get(owner, id) as DraftRow | undefined;
  }

  function owned(owner: string, id: string) {
    const row = load(owner, id);
    if (!row) throw missing();
    return row;
  }

  function atTurn(owner: string, id: string, expectedTurn: number) {
    const row = owned(owner, id);
    if (!Number.isSafeInteger(expectedTurn) || expectedTurn < 0 || expectedTurn !== row.turn) throw stale();
    return row;
  }

  function requireKey(key: string) {
    if (typeof key !== 'string' || !key || key.length > 200) {
      throw new HttpError(400, 'ai_world_invalid_key', 'Нужно повторить запрос с ключом операции.');
    }
  }

  function replayRequest(owner: string, key: string, operation: Operation, subject: string, inputHash?: string) {
    requireKey(key);
    const previous = q.draftRequest.get(owner, key) as DraftRequestRow | undefined;
    if (!previous) return;
    if (previous.operation !== operation || previous.subject !== subject ||
        previous.input_hash !== null && inputHash !== undefined && previous.input_hash !== inputHash) throw badKey();
    return snapshot(owned(owner, previous.draft_id));
  }

  function save(owner: string, g: C, operation: Operation, subject: string, key: string, parent: string | null, state: S,
    copy: CopyCredit | undefined, replay: Direction | null, receipt?: GenerationReceipt) {
    const keys = new Set([key, ...(receipt?.aliases ?? [])]);
    if (keys.size > AI_WORLD_REQUEST_ALIASES || receipt && !/^[a-f0-9]{64}$/.test(receipt.hash)) throw badKey();
    for (const alias of keys) {
      requireKey(alias);
      if (q.draftRequest.get(owner, alias)) throw badKey();
    }
    const id = randomUUID();
    q.insert.run(id, owner, parent, JSON.stringify(g.world), stateJson(state, g), replay,
      copy?.originalAuthor ?? null, copy?.copyAuthor ?? null, Date.now());
    for (const alias of keys) {
      q.saveDraftRequest.run(owner, alias, operation, subject, id);
      if (receipt) q.saveGenerationInput.run(owner, alias, receipt.hash);
    }
    return snapshot(owned(owner, id), g);
  }

  function update(row: DraftRow, state: S, g: C, replay: Direction | null) {
    if (q.update.run(stateJson(state, g), replay, Date.now(), row.owner, row.id, row.turn).changes !== 1) throw stale();
    return snapshot(owned(row.owner, row.id), g);
  }

  function prior(owner: string, key: string, parentId?: string, inputHash?: string) {
    return replayRequest(owner, key, parentId === undefined ? 'create' : 'edit', parentId ?? '', inputHash);
  }

  function getDraft(owner: string, id: string) {
    const row = load(owner, id);
    return row ? snapshot(row) : undefined;
  }

  function listDrafts(owner: string) {
    const drafts: ReturnType<typeof snapshot>[] = [];
    for (const row of q.drafts.all(owner) as DraftRow[]) {
      try {
        drafts.push(snapshot(row));
      } catch (error) {
        // Keep healthy drafts visible when a legacy snapshot no longer passes
        // validation; opening that individual draft still fails closed.
        if (error instanceof HttpError && error.status === 500 && error.code === invalidSnapshotCode) continue;
        throw error;
      }
    }
    return drafts;
  }

  function create(owner: string, world: W, key: string, receipt?: GenerationReceipt) {
    return transaction(() => {
      authenticatedName(owner);
      const old = replayRequest(owner, key, 'create', '', receipt?.hash);
      if (old) return old;
      const g = verified(world);
      return save(owner, g, 'create', '', key, null, g.start, undefined, null, receipt);
    });
  }

  function move(owner: string, id: string, expectedTurn: number, direction: Direction): AiWorldMove<W, S> {
    if (!validDirection(direction)) throw new HttpError(400, 'ai_world_invalid_direction', 'Нужно выбрать направление хода.');
    return transaction(() => {
      const row = atTurn(owner, id, expectedTurn);
      const g = verified(json(row.world), true);
      const before = stateOf(row.state, g);
      if (before.end) return snapshot(row, g);
      const advanced = engine.advance?.(g, before, direction);
      const after = advanced?.state ?? engine.step(g, before, direction);
      // A blocked move can still be the one to try on a revised map, so keep its input.
      q.remember.run(id, row.turn, row.state, direction);
      q.trim.run(id, id);
      const result = update(row, after, g, null);
      const say = advanced?.say.filter(safeText).slice(0, 8);
      return say?.length ? { ...result, say } : result;
    });
  }

  function undo(owner: string, id: string, expectedTurn: number) {
    return transaction(() => {
      const row = atTurn(owner, id, expectedTurn);
      const last = q.last.get(id) as HistoryRow | undefined;
      if (!last) return snapshot(row);
      const g = verified(json(row.world), true);
      const priorState = stateOf(last.state, g);
      q.forget.run(id, last.turn);
      return update(row, priorState, g, null);
    });
  }

  function reset(owner: string, id: string, expectedTurn: number) {
    return transaction(() => {
      const row = atTurn(owner, id, expectedTurn);
      const g = verified(json(row.world), true);
      q.clear.run(id);
      q.clearPrefix.run(id);
      return update(row, g.start, g, null);
    });
  }

  // An edit starts with an empty undo stack. Keep its bounded, private input
  // prefix separately: a later edit must not depend on a mutable parent draft.
  function replayPoint(row: DraftRow, original: C, next: C) {
    const history = q.moves.all(row.id) as HistoryRow[];
    if (!history.length && row.replay_direction) {
      history.push({ turn: row.turn, state: row.state, direction: row.replay_direction });
    }
    if (!history.length || !isDeepStrictEqual(original.start, next.start)) return;
    const inherited = (q.prefix.get(row.id) as { path: string } | undefined)?.path ?? '';
    const path = inherited + history.map(h => h.direction).join('');
    if (path.length > HISTORY_LIMIT) return;

    let old = original.start, state = next.start;
    let change: { state: S; direction: Direction; prefix: string } | undefined;
    for (let i = 0; i < path.length; i++) {
      const direction = path[i];
      if (!validDirection(direction)) throw corrupt();
      const saved = history[i - inherited.length];
      // A trimmed history or an older edit without its prefix is not evidence.
      if (old.end || (saved && !isDeepStrictEqual(old, stateOf(saved.state, original)))) return;
      if (i === path.length - 1) return change ?? { state, direction, prefix: path.slice(0, i) };
      old = engine.step(original, old, direction);
      if (!change) {
        const after = engine.step(next, state, direction);
        // Full equality, not the solver key: even an unobserved counter may
        // become meaningful in a later edit. Never copy a previous rule's effect.
        if (!isDeepStrictEqual(old, after)) change = { state, direction, prefix: path.slice(0, i) };
        else state = after;
      }
    }
  }

  function edit(owner: string, id: string, expectedTurn: number, newWorld: W, key: string, receipt?: GenerationReceipt) {
    return transaction(() => {
      const old = replayRequest(owner, key, 'edit', id, receipt?.hash);
      if (old) return old;
      const row = atTurn(owner, id, expectedTurn);
      const original = verified(json(row.world), true);
      const next = verified(newWorld);
      if (!sameMap(original.world, next.world)) {
        throw new HttpError(422, 'ai_world_changed_map', 'В правке можно менять правило, но не расположение предметов.');
      }
      // Offer the first divergent input (otherwise the last one), never
      // auto-apply it. Without a verified prefix, start fresh with no replay.
      const point = replayPoint(row, original, next);
      const state = point?.state ?? next.start;
      if (!validState(state, next)) {
        throw new HttpError(422, 'ai_world_changed_saved_objects', 'Правка не подходит к сохранённому ходу.');
      }
      const draft = save(owner, next, 'edit', id, key, id, state, credit(row), point?.direction ?? null, receipt);
      if (point?.prefix) q.savePrefix.run(draft.id, point.prefix);
      try { art?.edit(id,draft.id); } catch { /* Optional decoration must not block editing. */ }
      return draft;
    });
  }

  function publish(owner: string, id: string, author: string, key?: string) {
    return transaction(() => {
      const nickname = authenticatedName(owner, author);
      const row = owned(owner, id);
      if (key !== undefined) {
        requireKey(key);
        const old = q.publicationRequest.get(owner, key) as PublicRow | undefined;
        if (old) {
          if (old.draft_id !== id) throw badKey();
          return publicSnapshot(old); // A retry does not revive a withdrawn publication.
        }
      }
      let active = q.active.get(id) as PublicRow | undefined;
      if (!active) {
        const g = verified(json(row.world), true);
        const copy = credit(row);
        const now = Date.now();
        assertNewPublication?.(owner, now);
        active = { id: randomUUID(), draft_id: id, author: nickname, world: JSON.stringify(g.world),
          published_at: now, copy_original: copy?.originalAuthor ?? null, copy_author: copy?.copyAuthor ?? null };
        q.publish.run(active.id, id, nickname, active.world, active.published_at, active.copy_original, active.copy_author);
        try { art?.publish(id,active.id); } catch { /* No approved artwork is a valid snapshot. */ }
      }
      if (key !== undefined) q.savePublicationRequest.run(owner, key, active.id);
      return publicSnapshot(active);
    });
  }

  function withdraw(owner: string, publicationId: string) {
    return q.withdrawal.run(Date.now(), publicationId, owner).changes === 1;
  }

  function copy(owner: string, publicationId: string, maker: string, key: string) {
    return transaction(() => {
      const nickname = authenticatedName(owner, maker);
      const old = replayRequest(owner, key, 'copy', publicationId);
      if (old) return old;
      const row = q.public.get(publicationId) as PublicRow | undefined;
      if (!row) throw missing();
      const p = publicSnapshot(row);
      const g = verified(p.world, true);
      const copy=save(owner, g, 'copy', publicationId, key, null, g.start, {
        originalAuthor: p.copyCredit?.originalAuthor ?? p.author, copyAuthor: nickname,
      }, null);
      try { art?.copy(publicationId,copy.id); } catch { /* Copy remains playable. */ }
      return copy;
    });
  }

  function getPublic(publicationId: string) {
    const row = q.public.get(publicationId) as PublicRow | undefined;
    return row ? publicSnapshot(row) : undefined;
  }

  function listPublic(): AiWorldListing[] {
    const games: AiWorldListing[] = [];
    for (const row of q.listing.all() as PublicRow[]) {
      let p: AiWorldPublic<W>;
      try {
        p = publicSnapshot(row);
      } catch (error) {
        // An older row may no longer pass today's decoder or moderation.
        // Skip just that listing; opening or copying it still fails closed.
        if (error instanceof HttpError && error.status === 500 && error.code === invalidSnapshotCode) continue;
        throw error;
      }
      games.push({ id: p.id, title: p.world.title, author: p.author, publishedAt: p.publishedAt, kind: 'ai-world' });
    }
    return games;
  }

  return { create, prior, getDraft, listDrafts, move, undo, reset, edit, publish, withdraw, copy, getPublic, listPublic };
}
