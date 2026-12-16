import { openGeneratedReceipts, type GeneratedOutput } from './generated-receipt.ts';
import { generatedTemplateStore } from './generated-template-store.ts';
import { openSavePublications } from './sync-publish.ts';
import { publicationBudget } from './publication-budget.ts';
import { HttpError } from './errors.ts';
import { openSaveSync } from './sync.ts';
import {keyOf} from './core-policy.ts';
import {certify,programSchema,type Plan} from '../shared/core.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Game } from '../shared/game.ts';
import type { MixRecord, StoredGame } from '../shared/stored.ts';
import type { Hero, Mode } from '../shared/mix/index.ts';
import type { Act, ActMode } from '../shared/act/index.ts';
import { playableStored, safeText } from './moderation.ts';
import { parseV6, type GameV6 } from '../shared/v6/index.ts';
import { openV6Registry, type V6Proof } from './v6-registry.ts';
import { openHeroReview } from './hero-review.ts';
import { validateWorld3, verifyWorld3, type World3 } from '../shared/v6/world3d-gen/index.ts';
import { openSpaceStore } from './space-store.ts';
import { openJourneyPublications } from './journey-publish.ts';
import { canonicalNickname } from '../shared/nickname.ts';
import { openAiWorldStore } from './ai-world/store.ts';
import { openQuestStore } from './quest/store.ts';
import { openQuestArtStore } from './quest-art/store.ts';
import { openAiWorldBackgroundStore } from './ai-world/background.ts';
import { openPaidAiWorldBudget } from './ai-world/paid-budget.ts';
import { advance as advanceAiWorld, compile as compileAiWorld, step as stepAiWorld, type CompiledWorld } from '../shared/ai-world/engine.ts';

export type Session = { id: string; nickname: string };
type DraftOf<G> = { id: string; game: G; parentId: string | null; publicationId?: string | null };
type PublishedOf<G> = { id: string; author: string; publishedAt: number; game: G };
/** v1: формат, который ждёт текущий клиент. Listing v1 без поля version — прежняя форма ответа. */
export type Draft = DraftOf<Game>;
export type Published = PublishedOf<Game>;
export type Listing = {
  id: string;
  title: string;
  theme: Game['theme'];
  goal: Game['goal'];
  author: string;
  publishedAt: number;
};
/** v2: пошаговые игры mix. */
export type MixDraft = DraftOf<MixRecord>;
export type MixPublished = PublishedOf<MixRecord>;
export type MixListing = { id: string; version: 2; title: string; hero: Hero; mode: Mode; author: string; publishedAt: number };
/** Любая версия: так отвечает хранилище, разбор по полю game.version. */
export type AnyDraft = DraftOf<StoredGame>;
export type AnyPublished = PublishedOf<StoredGame>;
/** v4: взаимодействия act1. */
export type ActListing = { id: string; version: 4; title: string; hero: Hero; mode: ActMode; act: Act; author: string; publishedAt: number };
export type AnyListing = Listing | MixListing | ActListing | {id:string;version:5;title:string;author:string;publishedAt:number};
type VersionRow = { id: string; game: string; parent_id: string | null; publication_id?: string | null };
type PublicRow = { id: string; version_id: string; author: string; published_at: number; game: string };
type Receipt = { id: string; withdrawn: boolean };

const schema = /* sql */ `
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    secret_hash TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE versions (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES sessions(id),
    parent_id TEXT REFERENCES versions(id),
    game TEXT NOT NULL CHECK (length(game) <= 4096),
    request_key TEXT NOT NULL,
    UNIQUE (owner, request_key)
  ) STRICT;
  CREATE TABLE publications (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL REFERENCES versions(id),
    author TEXT NOT NULL,
    published_at INTEGER NOT NULL,
    removed_at INTEGER
  ) STRICT;
  CREATE UNIQUE INDEX only_one_active_publication ON publications(version_id) WHERE removed_at IS NULL;
  CREATE INDEX public_feed ON publications(published_at DESC, id DESC) WHERE removed_at IS NULL;
  CREATE TABLE publication_requests (
    owner TEXT NOT NULL REFERENCES sessions(id),
    request_key TEXT NOT NULL,
    publication_id TEXT NOT NULL REFERENCES publications(id),
    PRIMARY KEY (owner, request_key)
  ) STRICT;
`;

const hash = (secret: string) => createHash('sha256').update(secret).digest('hex');

function decode(text: string) {
  try {
    return playableStored(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/** Черновик v6 (за флагом VYDUM_V6): читается отдельно, в общие списки и старые маршруты не попадает. */
export type V6CopyCredit = { originalAuthor: string; copyAuthor: string };
export type V6Draft = { id: string; publicationId?: string; game: GameV6; parentId: string | null; generated?: GeneratedOutput; aiAttempts?: number; copyCredit?: V6CopyCredit };
export type V6Listing = { id: string; version: 6; title: string; role: GameV6['intent']['role']; action: string; goal: GameV6['goal']['type']; dim: '2d' | '3d'; author: string; publishedAt: number };
export type V6Published = PublishedOf<GameV6> & { allowCopy: boolean; copyCredit?: V6CopyCredit };
/** Тексты v6, которые увидит другой ребёнок: название и подсказки. */
/** Все тексты игры v6, которые увидит ребёнок или читатель ленты: название, подсказки и имена объектов (в том числе пришедшие из плана модели). */
export const safeV6 = (g: GameV6) => [g.presentation.title, ...(g.presentation.hints ?? []), ...Object.values(g.presentation.names ?? {})].every((t) => t === undefined || safeText(t));

function checkedCopyCredit(original: unknown, author: unknown): V6CopyCredit | undefined {
  const originalAuthor = canonicalNickname(original), copyAuthor = canonicalNickname(author);
  if (originalAuthor && copyAuthor && safeText(originalAuthor) && safeText(copyAuthor)) return { originalAuthor, copyAuthor };
}
function asV6Draft(row: VersionRow | undefined): V6Draft | undefined {
  if (!row) return undefined;
  let game: GameV6 | undefined;
  try { game = parseV6(JSON.parse(row.game)); } catch { return undefined; }
  // Проходимость проверяется при записи (saveV6 принимает только проверенные версии), при чтении — строгая схема.
  return game && { id: row.id, game, parentId: row.parent_id };
}

/** Черновик 3D-мира по фразе (STUDIO §6B). Хранится обёрнутым {world3d: …}: у записи нет поля version, поэтому старые
 * разборы (decode, asV6Draft) её не принимают и в прежние списки она не попадает. */
export type World3Draft = { id: string; world: World3; parentId: string | null };
function asWorld3Draft(row: VersionRow | undefined): World3Draft | undefined {
  if (!row) return undefined;
  let data: unknown;
  try { data = JSON.parse(row.game); } catch { return undefined; }
  if (!data || typeof data !== 'object' || !('world3d' in data)) return undefined;
  const checked = validateWorld3((data as { world3d: unknown }).world3d);
  return checked.ok ? { id: row.id, world: checked.world, parentId: row.parent_id } : undefined;
}

function asDraft(row: VersionRow | undefined): AnyDraft | undefined {
  if (!row) return undefined;
  const game = decode(row.game);
  return game && { id: row.id, parentId: row.parent_id, publicationId: row.publication_id ?? null, game };
}

function asPublished(row: PublicRow | undefined): AnyPublished | undefined {
  if (!row || !safeText(row.author)) return undefined;
  const game = decode(row.game);
  return game && { id: row.id, author: row.author, publishedAt: row.published_at, game };
}

export function openStore(file: string) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 4000, enableForeignKeyConstraints: true });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
  function transaction<T>(action: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  transaction(() => {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (version === 0) {
      db.exec(schema);
      db.exec('PRAGMA user_version = 1');
    } else if (version !== 1) {
      throw new Error('Версия SQLite не поддерживается');
    }
  });
  db.exec('CREATE TABLE IF NOT EXISTS mechanics (id TEXT PRIMARY KEY, logic TEXT NOT NULL, proof TEXT NOT NULL, uses INTEGER NOT NULL) STRICT');
  db.exec('CREATE TABLE IF NOT EXISTS remix_permissions (publication_id TEXT PRIMARY KEY REFERENCES publications(id)) STRICT');
  // Bounded rotation of system-generated layouts. No free text or draft data.
  db.exec('CREATE TABLE IF NOT EXISTS route_library (profile TEXT NOT NULL, seed INTEGER NOT NULL, PRIMARY KEY(profile,seed)) STRICT');
  const v6Registry = openV6Registry(db);
  const receipts = openGeneratedReceipts(db);
  // Метаданные отдельны от GameV6 и доказательства. Не храним ссылку
  // на чужой черновик, источник замысла или идентификатор профиля.
  db.exec(`CREATE TABLE IF NOT EXISTS v6_copy_credits (
    version_id TEXT PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
    original_author TEXT NOT NULL, copy_author TEXT NOT NULL
  ) STRICT`);
  const readCopyCredit = db.prepare('SELECT original_author, copy_author FROM v6_copy_credits WHERE version_id = ?');
  const readOwnCopyCredit = db.prepare(`SELECT c.original_author, c.copy_author
    FROM v6_copy_credits c JOIN versions v ON v.id = c.version_id WHERE v.owner = ? AND v.id = ?`);
  const addCopyCredit = db.prepare('INSERT INTO v6_copy_credits VALUES (?, ?, ?)');
  // У старых копий и их правок имени исходного автора уже нет. Проверяем
  // свой корень версии, не добавляя публичную связь с цепочкой черновиков.
  const publicRoot = db.prepare(`WITH RECURSIVE ancestry(id, owner, parent_id, depth) AS (
    SELECT v.id, v.owner, v.parent_id, 0 FROM publications p
      JOIN versions v ON v.id = p.version_id WHERE p.id = ? AND p.removed_at IS NULL
    UNION ALL SELECT v.id, v.owner, v.parent_id, a.depth + 1
      FROM ancestry a JOIN versions v ON v.id = a.parent_id AND v.owner = a.owner WHERE a.depth < 64
  ) SELECT v.id, v.game, v.parent_id FROM ancestry a JOIN versions v ON v.id = a.id WHERE a.parent_id IS NULL`);
  function copyCreditFor(id: string) {
    const row = readCopyCredit.get(id);
    const copyCredit = checkedCopyCredit(row?.original_author, row?.copy_author);
    return copyCredit ? { copyCredit } : {};
  }
  function privateDraft(row: VersionRow | undefined): V6Draft | undefined {
    const draft = asV6Draft(row);
    return draft && { ...draft, ...receipts.lookup(draft.id), ...copyCreditFor(draft.id) };
  }
  const heroes = openHeroReview(db);
  const versionSelect = `SELECT v.id, v.game, v.parent_id, p.id AS publication_id
    FROM versions v LEFT JOIN publications p ON p.version_id = v.id AND p.removed_at IS NULL
    WHERE v.owner = ?`;
  const statements = {
    addSession: db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)'),
    session: db.prepare('SELECT id, nickname FROM sessions WHERE secret_hash = ? AND expires_at > ?'),
    getDraft: db.prepare(versionSelect + ' AND v.id = ?'),
    priorDraft: db.prepare(versionSelect + ' AND v.request_key = ?'),
    drafts: db.prepare(versionSelect + ' AND v.game NOT LIKE \'{"world3d":%\' ORDER BY v.rowid DESC LIMIT 30'),
    journeyDrafts: db.prepare(versionSelect + ' AND v.game LIKE \'{"world3d":%\' ORDER BY v.rowid DESC LIMIT 30'),
    addDraft: db.prepare('INSERT INTO versions VALUES (?, ?, ?, ?, ?) ON CONFLICT(owner, request_key) DO NOTHING'),
    publish: db.prepare('INSERT INTO publications (id, version_id, author, published_at) VALUES (?, ?, ?, ?)'),
    recordPublication: db.prepare('INSERT INTO publication_requests VALUES (?, ?, ?)'),
    publicationReceipt: db.prepare(
      'SELECT p.id, p.removed_at, p.version_id FROM publications p ' +
      'JOIN publication_requests r ON r.publication_id = p.id WHERE r.owner = ? AND r.request_key = ?',
    ),
    activePublication: db.prepare('SELECT id FROM publications WHERE version_id = ? AND removed_at IS NULL'),
    withdraw: db.prepare(
      'UPDATE publications SET removed_at = ? WHERE id = ? AND removed_at IS NULL ' +
      'AND version_id IN (SELECT id FROM versions WHERE owner = ?)',
    ),
    withdrawnByOwner: db.prepare(
      'SELECT 1 FROM publications p JOIN versions v ON v.id = p.version_id ' +
      'WHERE p.id = ? AND p.removed_at IS NOT NULL AND v.owner = ?',
    ),
    publicGame: db.prepare(
      'SELECT p.id, p.version_id, p.author, p.published_at, v.game FROM publications p ' +
      'JOIN versions v ON v.id = p.version_id WHERE p.id = ? AND p.removed_at IS NULL',
    ),
    feed: db.prepare(
      'SELECT p.id, p.version_id, p.author, p.published_at, v.game FROM publications p ' +
      'JOIN versions v ON v.id = p.version_id WHERE p.removed_at IS NULL ORDER BY p.published_at DESC, p.id DESC LIMIT 40',
    ),
  };
  const assertNewPublication = publicationBudget(db);
  let generated: ReturnType<typeof generatedTemplateStore> | undefined;
  let aiWorlds: ReturnType<typeof openAiWorldStore<CompiledWorld>> | undefined;
  let aiWorldBackground: ReturnType<typeof openAiWorldBackgroundStore> | undefined;
  const art = () => aiWorldBackground ??= openAiWorldBackgroundStore(db);
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='ai_world_art_backgrounds'").get()) art();
  const worlds = () => aiWorlds ??= openAiWorldStore(db, { compile: compileAiWorld, step: stepAiWorld, advance: advanceAiWorld }, assertNewPublication, {
    publish:(draft,pub)=>aiWorldBackground?.publish(draft,pub),
    edit:(old,draft)=>aiWorldBackground?.edit(old,draft),
    copy:(pub,draft)=>aiWorldBackground?.copy(pub,draft),
  });
  let quests: ReturnType<typeof openQuestStore> | undefined;
  let questArt: ReturnType<typeof openQuestArtStore> | undefined;
  let paidAiWorldBudget: ReturnType<typeof openPaidAiWorldBudget> | undefined;
  return {
    heroes,
    get generatedTemplates() { return generated ??= generatedTemplateStore(db); },
    get aiWorlds() { return worlds(); },
    get aiWorldBackground() { return art(); },
    get quests() { return quests ??= openQuestStore(db, {
      create:(owner,world,key)=>worlds().create(owner,world,key),
      getDraft:(owner,id)=>worlds().getDraft(owner,id),
    },assertNewPublication,(owner,questId,pubId)=>questArt?.pinNewPublication(owner,questId,pubId)); },
    get questArt() { return questArt ??= openQuestArtStore(db); },
    takePaidAiWorldRequest(limit: number) { return (paidAiWorldBudget ??= openPaidAiWorldBudget(db))(limit); },
    ...openSpaceStore(db, transaction, assertNewPublication),
    ...openJourneyPublications(db, transaction, assertNewPublication),
    ...openSaveSync(db),
    ...openSavePublications(db, transaction, assertNewPublication),
    close: () => db.close(),
    known(plan:Plan){
      const row=db.prepare('SELECT logic FROM mechanics WHERE id=?').get(keyOf(plan));
      if(!row || row.logic!==JSON.stringify(plan.program))return undefined;
      return {...plan,program:programSchema.parse(JSON.parse(String(row.logic)))}
    },
    register(plan:Plan,proof:unknown){
      const id=keyOf(plan);
      const verified=certify(plan);
      if(!verified||JSON.stringify(verified)!==JSON.stringify(proof))throw new Error('Неверное решение');
      const row=db.prepare('INSERT INTO mechanics VALUES (?,?,?,1) ON CONFLICT(id) DO UPDATE SET uses=uses+1,logic=excluded.logic,proof=excluded.proof RETURNING uses,logic').get(id,JSON.stringify(plan.program),JSON.stringify(proof))!;
      return {id,uses:Number(row.uses),program:programSchema.parse(JSON.parse(String(row.logic)))};
    },
    createSession(nickname: string, ttl: number) {
      const secret = randomBytes(32).toString('base64url');
      const session = { id: randomUUID(), nickname };
      statements.addSession.run(session.id, hash(secret), nickname, Date.now() + ttl);
      return { session, secret };
    },
    session(secret: string) {
      return statements.session.get(hash(secret), Date.now()) as Session | undefined;
    },
    draft(owner: string, id: string) {
      return asDraft(statements.getDraft.get(owner, id) as VersionRow | undefined);
    },
    priorDraft(owner: string, requestKey: string) {
      return asDraft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
    },
    /** versions: какие версии вернуть списком. Старый клиент получает только v1. */
    drafts(owner: string, versions: readonly StoredGame['version'][] = [1]) {
      return (statements.drafts.all(owner) as VersionRow[]).map(asDraft)
        .filter(draft => draft !== undefined && versions.includes(draft.game.version));
    },
    journeyCards(owner:string){
      return (statements.journeyDrafts.all(owner) as VersionRow[]).flatMap(row=>{
        const draft=asWorld3Draft(row);
        if (!draft) return [];
        const { title, theme, seed, quest, mechanics, houses } = draft.world;
        const details = {
          build: 'Строительство', explore: 'Свободное исследование',
          escort: 'Воздух · ' + mechanics.breath + ' м',
          find: quest.type === 'find' ? 'Малышей · ' + quest.targets.length : '',
          light: quest.type === 'light' ? 'Маяков · ' + quest.beacons.length : '',
        };
        const houseCount = houses?.length ?? 0;
        const detail = details[quest.type] + (houses || mechanics.interactions.includes('build-house') ? ' / Домов · ' + houseCount : '');
        return [{id:draft.id,title,theme,seed,detail}]
      })
    },
    v6Draft(owner: string, id: string) {
      const draft = privateDraft(statements.getDraft.get(owner, id) as VersionRow | undefined);
      if (!draft) return;
      const publication = statements.activePublication.get(id)?.id;
      if (typeof publication === 'string') draft.publicationId = publication;
      return draft;
    },
    claimGeneratedUpgrade: receipts.claim,
    hasGeneratedUpgrade: receipts.hasUpgrade,
    countGeneratedAttempt: receipts.countAttempt,
    generatedUpgradeResult: receipts.upgradeResult,
    finishGeneratedUpgrade: receipts.finishUpgrade,
    priorV6(owner: string, requestKey: string) {
      return privateDraft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
    },
    /** Доказать игру v6 (реестр или поиск) без записи. undefined — игра не проходима. */
    proveV6: (game: GameV6) => v6Registry.prove(game),
    recipeCount:()=>Number(db.prepare('SELECT count(*) AS n FROM mechanics').get()!.n),
    v6Registry: () => v6Registry.list(),
    /**
     * Сохранить только доказанную версию. Сочетание учитывается в реестре в той же транзакции и только при новой записи
     * (повтор запроса с тем же ключом реестр не накручивает).
     */
    saveV6(owner: string, game: GameV6, parentId: string | null, requestKey: string, generated?: GeneratedOutput,
      sourceCredit?: V6CopyCredit): V6Draft & { proof: Pick<V6Proof, 'check' | 'reused'> & { uses: number } } {
      // Проверка содержания при создании и правке, а не только при публикации: недопустимый текст не попадает даже в черновик.
      if (!safeV6(game)) throw new HttpError(422, 'unsafe_text', 'В игре есть слова, которые нельзя показывать. Попробуй иначе.');
      // Keep later edits of a decorated level inside the same SQLite size limit.
      if (game.presentation.heroArt && JSON.stringify(game).length > 4096) {
        throw new HttpError(422, 'hero_size', 'Для рисунка на этой карте не хватает места. Твоя игра сохранена.');
      }
      const proof = v6Registry.prove(game);
      if (!proof) throw new Error('Версия v6 без решения не сохраняется');
      return transaction(() => {
        const id = randomUUID();
        const result = statements.addDraft.run(id, owner, parentId, JSON.stringify(game), requestKey);
        if (result.changes) {
          const uses = v6Registry.record(game, proof);
          const details = generated ? receipts.record(id, generated) : {};
          const inherited = parentId ? readOwnCopyCredit.get(owner, parentId) : undefined;
          const copyCredit = parentId ? checkedCopyCredit(inherited?.original_author, inherited?.copy_author) :
            game.revision.edit === 'copy' ? checkedCopyCredit(sourceCredit?.originalAuthor, sourceCredit?.copyAuthor) : undefined;
          if (copyCredit) addCopyCredit.run(id, copyCredit.originalAuthor, copyCredit.copyAuthor);
          return { id, game, parentId, ...details, ...(copyCredit ? { copyCredit } : {}),
            proof: { check: proof.check, reused: proof.reused, uses } };
        }
        const prior = privateDraft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
        if (!prior) throw new Error('Запись черновика недоступна');
        return { ...prior, proof: { check: proof.check, reused: true, uses: 0 } };
      });
    },
    /** Сохранить 3D-мир: только проверенный (задание выполнимо, всё достижимо, ловушек нет). Повтор ключа — прежняя запись. */
    layoutCount:()=>Number(db.prepare('SELECT count(*) AS n FROM route_library').get()!.n),
    layouts:(profile:string)=>db.prepare('SELECT seed FROM route_library WHERE profile=? ORDER BY rowid DESC LIMIT 4').all(profile)
       .map(row=>Number(row.seed)).filter(n=>Number.isInteger(n)&&n>=0&&n<=2147483648),
    saveWorld3(owner: string, world: World3, parentId: string | null, requestKey: string, profile?:string, original?: World3): World3Draft {
      if (!verifyWorld3(world).ok) throw new Error('3D-мир без доказанного решения не сохраняется');
      return transaction(() => {
        // Keep the verified source quest and the requested sandbox in one transaction.
        const previous = asWorld3Draft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
        if (previous) return previous;
        const id = randomUUID();
        const parent = original ? randomUUID() : parentId;
        if (original) {
          if (parentId || !verifyWorld3(original).ok) throw new Error('Недопустимая исходная карта');
          statements.addDraft.run(parent, owner, null, JSON.stringify({ world3d: original }), randomUUID());
        }
        if (statements.addDraft.run(id, owner, parent, JSON.stringify({ world3d: world }), requestKey).changes) {
          if(!parentId&&profile&&/^[a-f0-9]{64}$/.test(profile)){
            db.prepare('INSERT OR IGNORE INTO route_library(profile,seed) VALUES (?,?)').run(profile,world.seed);
            db.prepare('DELETE FROM route_library WHERE profile=? AND rowid NOT IN (SELECT rowid FROM route_library WHERE profile=? ORDER BY rowid DESC LIMIT 4)').run(profile,profile);
          }
          return {id,world,parentId:parent}
        }
        const prior = asWorld3Draft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
        if (!prior) throw new Error('Запись черновика недоступна');
        return prior;
      });
    },
    world3Draft(owner: string, id: string) {
      return asWorld3Draft(statements.getDraft.get(owner, id) as VersionRow | undefined);
    },
    originalWorld3(owner: string, base: World3Draft): World3 | undefined {
      let draft: World3Draft | undefined = base;
      const seen = new Set<string>();
      while (draft) {
        if (seen.has(draft.id)) return;
        if (!draft.parentId) return draft.world;
        seen.add(draft.id);
        draft = asWorld3Draft(statements.getDraft.get(owner, draft.parentId) as VersionRow | undefined);
      }
    },
    priorWorld3(owner: string, requestKey: string) {
      return asWorld3Draft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
    },
    /** Публикация v6: только своя доказанная версия с безопасными текстами. allowCopy — можно ли другим взять копию. */
    publishV6(owner: Session, versionId: string, requestKey: string, allowCopy = false): Receipt | undefined {
      return transaction(() => {
        const draft = asV6Draft(statements.getDraft.get(owner.id, versionId) as VersionRow | undefined);
        if (!draft || !safeText(owner.nickname) || !safeV6(draft.game) || !v6Registry.prove(draft.game)) return undefined;
        if (!heroes.mayShow(versionId, draft.game.presentation.heroArt)) {
          throw new HttpError(422, 'hero_review', 'Рисунок пока личный. Отправь его на проверку или выбери готового героя.');
        }
        const prior = statements.publicationReceipt.get(owner.id, requestKey);
        if (prior) {
          return prior.version_id === versionId ? { id: String(prior.id), withdrawn: prior.removed_at !== null } : undefined;
        }
        const existing = statements.activePublication.get(versionId)?.id;
        const id = typeof existing === 'string' ? existing : randomUUID();
        if (!existing) {
          const now = Date.now();
          assertNewPublication(owner.id, now);
          statements.publish.run(id, versionId, owner.nickname, now);
          if (allowCopy) db.prepare('INSERT INTO remix_permissions VALUES (?)').run(id);
        }
        statements.recordPublication.run(owner.id, requestKey, id);
        return { id, withdrawn: false };
      });
    },
    /** Опубликованная v6 (не отозванная) или undefined. */
    publishedV6(id: string): V6Published | undefined {
      const row = statements.publicGame.get(id) as PublicRow | undefined;
      if (!row || !safeText(row.author)) return undefined;
      const game = asV6Draft({ id: row.id, game: row.game, parent_id: null })?.game;
      if (!game || !safeV6(game) || !heroes.mayShow(row.version_id, game.presentation.heroArt)) return undefined;
      // The public snapshot keeps the v6 contract but never points to a private draft.
      // Keep edit (including the copy badge), seed and engine; review the stored version above.
      const { engine, seed, edit } = game.revision;
      const snapshot: GameV6 = { ...game, revision: { parent: null, engine, seed, edit } };
      return { id: row.id, author: row.author, publishedAt: row.published_at, game: snapshot, ...copyCreditFor(row.version_id),
        allowCopy: Boolean(db.prepare('SELECT 1 FROM remix_permissions WHERE publication_id = ?').get(row.id)) };
    },
    originalV6Author(source: V6Published): string | undefined {
      if (source.copyCredit) return source.copyCredit.originalAuthor;
      const root = asV6Draft(publicRoot.get(source.id) as VersionRow | undefined);
      if (root && root.game.revision.edit !== 'copy') return canonicalNickname(source.author) ?? undefined;
    },
    save(owner: string, game: StoredGame, parentId: string | null, requestKey: string): AnyDraft {
      const id = randomUUID();
      const result = statements.addDraft.run(id, owner, parentId, JSON.stringify(game), requestKey);
      if (result.changes) return { id, game, parentId, publicationId: null };
      const prior = asDraft(statements.priorDraft.get(owner, requestKey) as VersionRow | undefined);
      if (!prior) throw new Error('Запись черновика недоступна');
      return prior;
    },
    canRemix(id:string) {
      return Boolean(db.prepare('SELECT 1 FROM remix_permissions r JOIN publications p ON r.publication_id=p.id WHERE p.id=? AND p.removed_at IS NULL').get(id));
    },
    publish(owner: Session, versionId: string, requestKey: string, allowRemix=false): Receipt | undefined {
      return transaction(() => {
        const draft = asDraft(statements.getDraft.get(owner.id, versionId) as VersionRow | undefined);
        if (!draft || !safeText(owner.nickname)) return undefined;
        const prior = statements.publicationReceipt.get(owner.id, requestKey);
        if (prior) {
          return prior.version_id === versionId ?
            { id: String(prior.id), withdrawn: prior.removed_at !== null } : undefined;
        }
        const existing = statements.activePublication.get(versionId)?.id;
        const id = typeof existing === 'string' ? existing : randomUUID();
        if (!existing) {
          const now = Date.now();
          assertNewPublication(owner.id, now);
          statements.publish.run(id, versionId, owner.nickname, now);
          if (allowRemix && draft.game.version === 5) db.prepare('INSERT INTO remix_permissions VALUES (?)').run(id);
        }
        statements.recordPublication.run(owner.id, requestKey, id);
        return { id, withdrawn: false };
      });
    },
    withdraw(owner: string, id: string) {
      return Boolean(statements.withdraw.run(Date.now(), id, owner).changes ||
        statements.withdrawnByOwner.get(id, owner));
    },
    published(id: string) {
      return asPublished(statements.publicGame.get(id) as PublicRow | undefined);
    },
    /** withV6 — добавить в ленту v6 (только при включённом флаге; старые клиенты их не получают). */
    feed(versions: readonly StoredGame['version'][] = [1], withV6 = false): (AnyListing | V6Listing)[] {
      return (statements.feed.all() as PublicRow[]).flatMap((row): (AnyListing | V6Listing)[] => {
        const publication = asPublished(row);
        if (!publication && withV6 && safeText(row.author)) {
          const g = asV6Draft({ id: row.id, game: row.game, parent_id: null })?.game;
          if (!g || !safeV6(g) || !heroes.mayShow(row.version_id, g.presentation.heroArt)) return [];
          const action = g.intent.actions.find((a) => a !== 'fly') ?? g.intent.actions[0];
          return [{ id: row.id, version: 6, title: g.presentation.title, role: g.intent.role, action, goal: g.goal.type, dim: g.world.dim, author: row.author, publishedAt: row.published_at }];
        }
        if (!publication || !versions.includes(publication.game.version)) return [];
        const { id, author, publishedAt, game } = publication;
        if(game.version===5)return [{id,version:5,author,publishedAt,title:game.title}];
        if (game.version === 2) return [{ id, version: 2, author, publishedAt, title: game.title, hero: game.hero, mode: game.mode }];
        if (game.version === 4) return [{ id, version: 4, author, publishedAt, title: game.title, hero: game.hero, mode: game.mode, act: game.act }];
        return [{ id, author, publishedAt, title: game.title, theme: game.theme, goal: game.goal }];
      });
    },
  };
}

export type Store = ReturnType<typeof openStore>;

