import { robotMailRefinement } from '../shared/robot-intent.ts';
import { knownAction } from '../shared/mechanics/known-action.ts';
import { asksCloudTrail, cloudDelay, createCloudTrail } from '../shared/cloud-trail.ts';
import { starterCardGame } from '../shared/v6/starter-card-games.ts';
import { starterCardFromText } from '../shared/v6/starter-card-list.ts';
import { generatedAutoDoorRequested, localGeneratedAutoDoor } from '../shared/v6/generated-plan.ts';
import { generatedCardFor, isGeneratedCard } from '../shared/v6/generated-cards.ts';
import { generatedBackground } from './generated-background.ts';
import { exactOutput, playableReplacement, previewOutput } from './generated-draft.ts';
import { generatedIdeaHasPieces } from '../shared/v6/generated-plan.ts';
import { generatedConditionText, generatedGames } from './generated-games.ts';
import type { GeneratedProvider } from './generated-provider.ts';
import { PublicationRateError } from './publication-budget.ts';
import { antiFraudRule, createAntiFraudAudit } from './anti-fraud-audit.ts';
import { localOwnerKey } from './owner-policy.ts';
import { clientRateIp, hasRealIpHeader } from './client-ip.ts';
import { rendererFor } from '../shared/v6/board.ts';
import { conditionIntent, conditionGame, actionChoices, choiceGame, conditionChoices, replacementTopic, spaceChoices, studioChoices, templateChoices } from './clarification.ts';
import {moveSource} from '../shared/mechanics/edits.ts';
import {activityForIdea} from '../shared/activity.ts';
import {createActivity,editActivity} from './activity.ts';
import { checkedSnapshot, saveSlot, saveWrite } from './sync.ts';
import { activityFor } from '../shared/studio-path.ts';
import { measured } from './meter.ts';
import { profileOf, refineRecipe, compare, decide, providersFor, selectWorld, settingsSchema, localRoute, ENTRIES, type Entry, type Strategy } from './strategy.ts';
import { choose, STRATEGY_DEFAULTS, type SpecProvider } from '../shared/mechanics/strategy.ts';
import { specProviderFor } from './spec-provider.ts';
import {checkEdit,interpret,studioRequest} from './studio.ts';
import {certify} from '../shared/core.ts';
import {generateCore,localPlan} from './core.ts';
import { readFile } from 'node:fs/promises';
import { createHash, randomInt } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { z, type ZodType } from 'zod';
import { applyEdit, editSchema, identifier, ideaSchema } from '../shared/game.ts';
import { canonicalNickname, heroNameOptions, nicknameOptions } from '../shared/nickname.ts';
import { DetailsError, applyDetails, detailQuestions } from '../shared/details.ts';
import { createImageService, memorySpriteStore, posesKey, spriteKey, type ImageService } from './images.ts';
import {
  MixError, createMix, editMixLaw, explainMix, inventMix, nextMixLevel, phraseHash, placeMix, validatePlan,
  type MixGame, type MixPlan,
} from '../shared/mix/index.ts';
import { ActError, createAct, editActLaw, nextActLevel, validateAct, validateActPlan, type ActGame } from '../shared/act/index.ts';
import { actPlanOptions, explainActPlan, inventAny } from '../shared/act/intent.ts';
import { actCore, defaultActMeta, defaultMeta, mixCore, type ActRecord, type MixMeta, type MixRecord, type StoredGame } from '../shared/stored.ts';
import type { Store } from './db.ts';
import { HttpError } from './errors.ts';
import { center, heroRaster, PALETTE } from '../shared/hero-art.ts';
import { localGenerator, needsInterpretation, type Generator } from './generator.ts';
import { playableAct, playableGame, playableMix, requireSafeText } from './moderation.ts';
import { aiWorldRoutes, type AiWorldProvider, type AiWorldObserver, type AiWorldCritic } from './ai-world/routes.ts';
import { questRoutes, type QuestTheme } from './quest/routes.ts';
import { questArtRoutes, type QuestArtOptions } from './quest-art/http.ts';
import { aiWorldBackdropRoutes, type AiWorldBackgroundService } from './ai-world/background.ts';
import { legacyLocalAiCoverage, localAiCoverage } from './ai-world/local-coverage.ts';
import { outOfScope, SCOPE_LABEL } from '../shared/scope.ts';
import { diffPlans, planOf, summarizePlan } from '../shared/plan.ts';
import { pickTemplate, templateById } from '../shared/templates.ts';
import { alternatives, boardFits, faithfulGame, puzzlePlan, requestIdea, spaceFits, walkFits, type RequestIdea } from '../shared/fidelity.ts';
import { puzzles, experimentalScene, preferPuzzle, changePuzzle, puzzleGame, puzzleOf, puzzleChanges } from '../shared/mechanics/puzzles.ts';
import { changeRule, replayRuleChange, ruleOptions, ruleState } from '../shared/v6/rule-edit.ts';
import { planFor } from '../shared/mechanics/phrase.ts';
import { answeredTemplate, buildTemplate, lawOf, TemplateError, type BuiltTemplate, type TemplateNote } from './templates.ts';
import { summarizeCoverage } from '../shared/coverage.ts';
import { CLOUD_VARIANTS, atNight, cloudVariant, featuresOf, isAnotherVariant, cloudCity, cloudGarden, editDifference, riverMills, shyMeadow, rainbowThief, cloudMail, beeGarden, clapRoad, elephantBridge, validateV6, type GameV6 } from '../shared/v6/index.ts';
import { studioIntent } from '../shared/v6/intent.ts';
import { EDITS, applyEdit as applyComponentEdit, compose, componentsOf, editOf } from '../shared/mechanics/index.ts';
import { dialogEdit } from '../shared/v6/dialog.ts';
import { archipelago, checkIsland, editWorld } from '../shared/v6/island.ts';
import { initialActivity, reviseWorld3, dialogEdit3, generateWorld3, nodeSchema, toggleHouse, verifyWorld3, world3dIntent } from '../shared/v6/world3d-gen/index.ts';
import { emptyProgress, progressSchema, spaceSchema } from '../shared/space.ts';
import { asksCloudJump, generateSpace } from '../shared/space-gen.ts';
import type { SpaceModel, SpaceModelResult } from './space-model.ts';
import { VOICE_MAX, voiceIdPattern, type Voice } from './voice.ts';
import { transcribe, type SttOptions } from './stt.ts';

/** v6 за флагом: по умолчанию выключено, старые версии работают как раньше. */
const worldsOn = () => process.env.VYDUM_JOURNEYS==='on';
const v6On = () => process.env.VYDUM_V6 === 'on';
/** Создать игру v6 по механике реестра: облачко, остров, река, зверьки, детектив, почта, сад с пчёлами, дорога из хлопков, мост для слона. */
export function createV6(mechanic: string, seed: number): GameV6 | undefined {
  if (mechanic.startsWith('v6-island-')) {
    const mode = mechanic.slice('v6-island-'.length);
    return mode === 'search' || mode === 'race' || mode === 'free' ? archipelago(mode, seed) : undefined;
  }
  if (mechanic === 'v6-river') return riverMills(seed);
  if (mechanic === 'v6-shy') return shyMeadow(seed);
  if (mechanic === 'v6-detective') return rainbowThief(seed);
  if (mechanic === 'v6-mail') return cloudMail(seed);
  if (mechanic === 'v6-bees') return beeGarden(seed);
  if (mechanic === 'v6-claps') return clapRoad(seed);
  if (mechanic === 'v6-elephant') return elephantBridge(seed);
  return mechanic === 'v6-cloud-garden' ? cloudGarden(seed) : mechanic === 'v6-cloud-city' ? cloudCity(seed) : undefined;
}

function coveredBoard(wish: RequestIdea, seed: number) {
  if (!wish.coverage.full || !['act', 'mix'].includes(wish.coverage.engine ?? '')) return;
  const r = inventAny(wish.text, seed);
  if (r.kind === 'unsupported' || r.unsupported.length) return;
  if (r.kind === 'act') {
    if (boardFits(wish, r.game)) return playableAct(actRecord(r.game, defaultActMeta(r.game, { source: 'local' })));
  } else if (!r.invention.missing.length && boardFits(wish, r.invention.game)) {
    return playableMix(mixRecord(r.invention.game, defaultMeta(r.invention.game, { source: 'local' })));
  }
}

const sessionTtl = 30 * 24 * 60 * 60_000;
const maxBody = 4096;
// Новый вход принимает только ник из генератора (часть E): свободный текст отклоняется, сам ник сервер канонизирует.
const voiceRequest = z.strictObject({ text: z.string().trim().min(1).max(VOICE_MAX) });
const generatedMode = z.enum(['ai','draft','rules']);
const generatedUpgradeRequest = z.strictObject({ text: z.string().trim().min(1).max(280) });
const loginSchema = z.strictObject({ nickname: z.string().max(40) });
const emptySchema = z.strictObject({});
const savePublishRequest = saveWrite.pick({ revision: true });
// v2: фраза, либо уже выбранный план (ответ на «выбери из двух интерпретаций»). План всё равно проходит validatePlan.
const mixIdeaSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('mix'), text: z.string().trim().min(1).max(280), variant: z.number().int().min(0).max(15).optional() }),
  z.strictObject({ kind: z.literal('mix-plan'), plan: z.unknown(), level: z.number().int().min(0).max(3).optional() }),
  // version 4: фраза разбирается по смыслу (взаимодействие act1, пошаговая mix или честный выбор из двух).
  z.strictObject({ kind: z.literal('invent'), text: z.string().trim().min(1).max(280), variant: z.number().int().min(0).max(15).optional(), generationMode:generatedMode.optional() }),
  z.strictObject({ kind: z.literal('act-plan'), plan: z.unknown(), level: z.number().int().min(0).max(3).optional() }),
]);
const requestSchema = z.union([ideaSchema, mixIdeaSchema]);
const world3dRequestSchema = z.union([
  z.strictObject({ text: z.string().min(1).max(300), seed: z.number().int().min(0).max(100_000).optional(), baseId: z.string().max(64).optional(), editOnly: z.literal(true).optional() })
    .refine((request) => !request.editOnly || request.baseId !== undefined),
  z.strictObject({ baseId: z.string().max(64), house: nodeSchema.shape.id }),
]);
const spaceRequestSchema = z.union([
  z.strictObject({ choiceId: z.enum(['space:robot', 'space:rail']) }),
  z.strictObject({baseId:identifier,edit:z.string().trim().min(1).max(180)}),
  z.strictObject({ text: z.string().trim().min(1).max(300), seed: spaceSchema.shape.seed.optional(), baseId: identifier.optional() }),
  z.strictObject({ baseId: identifier, world: spaceSchema, progress: progressSchema }),
  z.strictObject({ copyId: identifier }),
  z.strictObject({ remixId: identifier }),
]);
// TIM-150: игра из общих компонентов (v6.1). Новая — по фразе; правка — своего черновика v6.1 словами.
const composeRequestSchema = z.union([
  z.strictObject({ choiceId: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,80}$/) }),
  z.strictObject({baseId:identifier,sourceCell:z.number().int().min(0).max(255)}),
  z.strictObject({ text: z.string().trim().min(1).max(280), seed: z.number().int().min(0).max(100_000).optional(), generationMode:generatedMode.optional() }),
  z.strictObject({ baseId: z.string().max(64), text: z.string().trim().min(1).max(280), preview: z.literal(true).optional() }),
]);
// «Другой уровень» есть только у v2: тот же режим, свойства и закон, другое проверенное поле.
// «Детали» (часть D) — ответы ребёнка на вопросы ожидания: только оформление, ядро и levelId те же.
const anyEditSchema = z.union([
  editSchema, z.strictObject({ change: z.literal('level') }), z.strictObject({ change: z.literal('details'), details: z.unknown() }),
]);

/** Списки: старый клиент получает только v1, новый явно просит ?v=2. */
function listedVersions(url: URL): StoredGame['version'][] {
  const v = url.searchParams.get('v');
  return v==='5'||v==='6'?[1,2,4,5]:v === '4' ? [1, 2, 4] : v === '2' ? [1, 2] : [1];
}

function actRecord(game: ActGame, meta: MixMeta): ActRecord {
  const record = playableAct({ ...game, ...meta });
  if (!record) throw new HttpError(502, 'invalid_game', 'Не получилось собрать игру. Попробуй ещё раз или поменяй идею.');
  return record;
}

function mixRecord(game: MixGame, meta: MixMeta): MixRecord {
  const record = playableMix({ ...game, ...meta });
  if (!record) throw new HttpError(502, 'invalid_game', 'Не получилось собрать игру. Попробуй ещё раз или поменяй идею.');
  return record;
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};

const routes = {
  draft: /^\/api\/drafts\/([\da-f-]+)(?:\/(publish|questions|sprite|studio|v6|hero|hero-review))?$/,
  sprite: /^\/api\/sprites\/([0-9a-f]{64})\.png$/,
  public: /^\/api\/published\/([\da-f-]+)$/,
  play: /^\/play\/[\da-f-]+$/,
  asset: /^\/assets\/[A-Za-z\d_.-]+\.(?:js|css|png|woff2|svg|webp)$/,
};

const missingPage = Buffer.from(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Страница не найдена · Выдум</title>
</head>
<body>
  <main>
    <img src="/assets/vydum-mark-v2.svg" alt="Выдум" width="72" height="72">
    <h1>Такой страницы нет</h1>
    <p>Проверь адрес или вернись на главную.</p>
    <p><a href="/">На главную</a></p>
  </main>
</body>
</html>`);

function wantsMissingPage(pathname: string, headers: IncomingMessage['headers']) {
  if (pathname === '/api' || pathname === '/owner' || pathname === '/assets' ||
      pathname.startsWith('/assets/') || /\.[^/]*\/?$/.test(pathname)) return false;
  if (headers['sec-fetch-mode'] && headers['sec-fetch-mode'] !== 'navigate') return false;
  if (headers['sec-fetch-dest'] && !['document', 'iframe', 'frame'].includes(headers['sec-fetch-dest'])) return false;
  // A wildcard also arrives on scripts and programmatic fetches; require an explicit HTML preference.
  return headers.accept?.split(',').some(entry => {
    const [type, ...params] = entry.toLowerCase().split(';').map(part => part.trim());
    if (type !== 'text/html') return false;
    const quality = params.find(part => /^q\s*=/.test(part));
    return quality === undefined || /^q\s*=\s*(?:1(?:\.0{0,3})?|0?\.[0-9]{1,3})$/.test(quality)
      && Number(quality.split('=')[1]) > 0;
  }) ?? false;
}

function json(res: ServerResponse, status: number, payload: object) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function read<T>(req: IncomingMessage, schema: ZodType<T>, bodyLimit = maxBody): Promise<T> {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new HttpError(415, 'content_type', 'Нужны данные в формате JSON.');
  }
  if (Number(req.headers['content-length']) > bodyLimit) {
    throw new HttpError(413, 'body_limit', 'Слишком большой запрос.');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > bodyLimit) throw new HttpError(413, 'body_limit', 'Слишком большой запрос.');
    chunks.push(chunk);
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'invalid_json', 'Не удалось разобрать запрос.');
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(422, 'invalid_input', 'Проверь заполненные поля и попробуй ещё раз.');
  return result.data;
}

function requireId(id: unknown) {
  const result = identifier.safeParse(id);
  if (!result.success) throw new HttpError(400, 'invalid_id', 'Некорректный идентификатор.');
  return result.data;
}

function missing(): never {
  throw new HttpError(404, 'not_found', 'Игра недоступна.');
}

function rateLimiter(reportLimit:ReturnType<typeof createAntiFraudAudit>) {
  const buckets = new Map<string, { count: number; expires: number }>();
  let cleanup = 0;
  return (key: string, max: number, duration: number) => {
    const now = Date.now();
    if (now >= cleanup) {
      for (const [entry, value] of buckets) if (value.expires <= now) buckets.delete(entry);
      cleanup = now + 60_000;
    }
    let bucket = buckets.get(key);
    if (!bucket || bucket.expires <= now) {
      if (buckets.size >= 10_000) { reportLimit(antiFraudRule(key)); throw new HttpError(429, 'rate_limit', 'Подожди немного и попробуй ещё раз.'); }
      bucket = { count: 0, expires: now + duration };
      buckets.set(key, bucket);
    }
    if (bucket.count >= max) { reportLimit(antiFraudRule(key)); throw new HttpError(429, 'rate_limit', 'Подожди немного и попробуй ещё раз.'); }
    bucket.count++;
  };
}

async function withDeadline<T>(task: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new HttpError(504, 'generator_timeout', 'Генератор не успел ответить. Попробуй ещё раз.'));
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    Promise.resolve().then(() => task(signal)).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', cancel));
  });
}

/** Сочетание компонентов игры v6.1 — для отчёта владельцу вместо фразы ребёнка. */
const templateOf = (g: GameV6) => componentsOf(g).join('+');

/**
 * Общий план новой версии для журнала владельца (TIM-STUDIO-200 §3.2, §3.7): движок, проверка победы, цели и число
 * правил; у правки — разница с планом родителя по id (сцены, роли, цели, правила). Только id, без слов ребёнка.
 */
function planNote(game: GameV6, before?: GameV6) {
  const p = planOf(game);
  if (!p) return undefined;
  const b = before && planOf(before);
  const d = b ? diffPlans(b, p) : undefined;
  const cut = (xs: string[]) => xs.slice(0, 12);
  return { ...summarizePlan(p), ...(d ? { diff: { source: d.source, added: cut(d.added), removed: cut(d.removed), changed: cut(d.changed) } } : {}) };
}

export function createApp(options: SttOptions & {
  store: Store;
  origin: string;
  trustProxy?: boolean;
  dist: string;
  strategy?:Strategy;
  ownerKey?:string;
  generator?: Generator;
  reserve?: Generator;
  spaceModel?: SpaceModel;
  spaceModels?: readonly SpaceModel[];
  /** Модели разбора замысла для сборщика механик (/api/v6/compose). Пусто — только библиотека и резерв. */
  specModels?: readonly SpecProvider[];
  aiWorldEnabled?: boolean;
  aiWorldProvider?: AiWorldProvider;
  aiWorldObserve?: AiWorldObserver;
  aiWorldCritic?: AiWorldCritic;
  aiWorldArt?: AiWorldBackgroundService;
  quests?: {themes:readonly QuestTheme[];provider?:AiWorldProvider;art?:QuestArtOptions};
  generatedEnabled?: boolean;
  generatedDrafts?: boolean;
  generatedProvider?: GeneratedProvider;
  generatedDailyCalls?: number;
  generatedTimeoutMs?: number;
  generationTimeout?: number;
  /** Срок выбора плана v4 моделью (мс), по умолчанию 6000; не больше generationTimeout. */
  planTimeout?: number;
  localFallback?: boolean;
  /** Создание пошаговых игр v2. false (VYDUM_MIX=off) — новые v2 не создаются, уже сохранённые открываются. */
  mix?: boolean;
  /** Дорисовка героев не из библиотеки (часть C). По умолчанию выключена: герой библиотеки и честное сообщение. */
  images?: ImageService;
  /** Озвучка живым голосом (tts/server.py и кэш data/voice). Нет — клиент говорит голосом браузера. */
  voice?: Voice;
}) {
  const { store, dist, generator = localGenerator } = options;
  const generated = (options.generatedEnabled || options.generatedProvider) && generatedGames(store, options.generatedProvider,
    options.generatedDailyCalls ?? 0, options.generatedTimeoutMs, options.generatedDrafts);
  const origin = new URL(options.origin);
  const https = origin.protocol === 'https:';
  if (!https && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname))) {
    throw new Error('Нужен HTTPS либо адрес localhost');
  }
  const cookieName = https ? '__Host-vydum' : 'vydum_local';
  const auditLimit = createAntiFraudAudit();
  const rate = rateLimiter(auditLimit);
  const aiWorld = options.aiWorldEnabled || options.quests ? aiWorldRoutes(() => store.aiWorlds,
    options.aiWorldEnabled?options.aiWorldProvider:undefined, options.aiWorldObserve,
    options.aiWorldEnabled?options.aiWorldCritic:undefined,
    options.aiWorldEnabled?options.aiWorldArt:undefined) : undefined;
  const quests = options.quests ? questRoutes(()=>store.quests,options.quests) : undefined;
  const questCapability = quests ? { quests:true } : {};
  const questArt = options.quests?.art ? questArtRoutes(()=>store.quests,options.quests.art) : undefined;
  const aiWorldAvailable = Boolean(options.aiWorldEnabled && options.aiWorldProvider);
  const aiWorldArt = options.aiWorldEnabled && options.aiWorldArt ? aiWorldBackdropRoutes(store.aiWorldBackground,
    (scope,id,owner)=>scope==='owner'?!!owner&&!!store.aiWorlds.getDraft(owner,id):!!store.aiWorlds.getPublic(id)) : undefined;
  const aiWorldCapability = options.aiWorldEnabled ? { aiWorldLibrary: true, ...(aiWorldAvailable ? { aiWorld: true } : {}), ...(aiWorldArt?{aiWorldArt:true}:{}) } : {};
  function withLocalAiCoverage<T extends object>(text:string,body:T) {
    return aiWorldAvailable ? { ...body, localCoverage: localAiCoverage(text,body) } : body;
  }
  function withLegacyLocalAiCoverage<T extends object>(text:string,body:T,covered=false) {
    if (!aiWorldAvailable) return body;
    // A matching catalogue theme is not evidence that a specific rule survived.
    const localCoverage = legacyLocalAiCoverage(text,body) ?? (covered ? 'covered' : undefined);
    return localCoverage ? {...body,localCoverage} : body;
  }
  const pending = new Set<string>();
  const spacePlans = new Map<string, { fingerprint: string; answer: Promise<SpaceModelResult> }>();
  const images = options.images ?? createImageService({ config: null, store: memorySpriteStore() });

  function cookie(secret: string, maxAge: number) {
    return cookieName + '=' + secret + '; Max-Age=' + maxAge + '; Path=/; HttpOnly; SameSite=Strict' +
      (https ? '; Secure' : '');
  }

  /**
   * v2: сначала локальный разбор замысла (герой, действие, условие, деталь) и релевантный список вариантов.
   * Модель (если настроена) выбирает из этого списка; затем строгий разбор, слова ребёнка важнее модели,
   * запреты из фразы отсекают план, поле проверяется. Не назван герой — выбор без подмены котом.
   */
  const engine=options.strategy;
  const modelPermitted = (settings = engine?.get()) =>
    !!options.generatedProvider && (!settings || settings.mode !== 'economy' &&
      settings.maxCalls > 0 && ['configured','fable'].includes(settings.provider));
  const background = generatedBackground(store,generated,modelPermitted,engine,options.generatedProvider?.mock);
  // aiAttempts is the actual cost of this operation in calls, not the daily balance.
  function withAiQuota<T extends object>(body: T) {
    return v6On() && generated ? { ...body, aiQuota:generated.quota(modelPermitted()) } : body;
  }
  const ownerKey=localOwnerKey(origin, options.ownerKey);
  const configured=[generator,options.reserve].filter((p):p is Generator=>!!p);
  type Stats={calls:number;checked:number;reuse:boolean;requests:number;tokens:number;reported:number;blocked:number};
  type Extra={via?:{entry:Entry;path:string;reason:string};rejected?:number;mock?:boolean;template?:string;coverage?:{engine:string|null;covered:string[];lost:string[];unknown:number;condition:boolean;full:boolean};plan?:ReturnType<typeof planNote>;pick?:TemplateNote};
  /**
   * Единый учёт всех входов (TIM-STUDIO-200 §3): запрошенный режим владельца, фактический путь, причина, вызовы
   * модели и задержка. Фраза ребёнка не хранится. Путь creative без единого обращения к модели записывается как
   * economy: вход собрал игру локально. Заголовок X-Vydum-Strategy — путь, который выбрала стратегия.
   */
  function track(entry:Entry,res:ServerResponse,route?:{mode:string;path:string;reason:string},
    stats:Stats={calls:0,checked:0,reuse:false,requests:0,tokens:0,reported:0,blocked:0},extra:Extra={}){
    if(!engine)return {stats,extra};
    const r=route??localRoute(engine.get(),entry);
    const start=performance.now();
    res.setHeader('X-Vydum-Strategy',r.path);
    res.once('finish',()=>{
      const {kind,model}=ENTRIES[entry];
      const asked=stats.calls>0||stats.requests>0;
      // Вход, который умеет звать модель, но не позвал, собрал игру локально. Вход без модели (3D) в творческом
      // пути проверяет больше кандидатов: путь оставляем, причину уточняем.
      const silent=r.path==='creative'&&!asked&&model!=='none';
      const reason=silent?r.reason+' · модель не вызывалась: игра собрана локально'
        :r.path==='creative'&&model==='none'?r.reason+' · без модели: больше проверенных вариантов':r.reason;
      engine.record({...stats,...extra,entry,mode:r.mode,path:silent?'economy':r.path,reason,
        ok:kind==='create'?res.statusCode===201:res.statusCode<300,ms:Math.round(performance.now()-start)});
    });
    return {stats,extra};
  }
  /**
   * Явный отказ (TIM-STUDIO-200 §3, п. 4 владельца): просьба вне возможностей Выдума — сеть с живыми людьми, личные
   * данные, чужие игры и герои, действия вне игры, жестокость. Ребёнок получает объяснение и что можно вместо этого;
   * владелец — строку журнала с причиной (без слов ребёнка). Модель не вызывается.
   */
  function requireInScope(text:string,entry:Entry){
    const refusal=outOfScope(text);
    if(!refusal)return;
    if(engine)engine.record({calls:0,checked:0,reuse:false,requests:0,tokens:0,reported:0,blocked:0,entry,
      mode:engine.get().mode,path:'economy',reason:'Отказ: '+SCOPE_LABEL[refusal.reason],ok:false,ms:0});
    throw new HttpError(422,'out_of_scope',refusal.say);
  }
  function begin(text:string,res:ServerResponse,known=false,unsupported=false,entry:Entry='generate'){
    const route=engine?decide(engine.get(),text,known,unsupported):undefined;
    const {stats,extra}=track(entry,res,route);
    const providers=route?providersFor(route,configured).map(p=>{
      if(p.mode==='local')return p;
      function count<A extends unknown[],R>(fn:(...args:A)=>R){
        return (...args:A)=>{stats.calls++;return measured(route?.maxCalls??0,stats,()=>fn.apply(p,args))}
      }
      return {...p,generate:count(p.generate),core:p.core&&count(p.core),planMix:p.planMix&&count(p.planMix),planAct:p.planAct&&count(p.planAct)}
    }):configured;
    return {route,providers,stats,extra};
  }
  async function generateMix(text: string, variant: number, signal: AbortSignal, disconnected: AbortSignal,
    owner: string, key: string, res: ServerResponse, choicesOfModel:Generator[]) {
    const invention = inventMix(text, variant);
    const { intent } = invention;
    const choices = () => json(res, 200, {
      mixChoices: invention.options.slice(0, 2), reason: invention.fallback, missing: invention.missing, unsupported: invention.unsupported,
    });
    if (invention.fallback === 'hero') return choices();
    const save = (game: MixGame, source: MixMeta['source']) => {
      const { because, missing } = explainMix(intent, game);
      return json(res, 201, withLegacyLocalAiCoverage(text,store.save(owner, mixRecord(game, defaultMeta(game, {
        source, missing, because, detail: intent.detail ?? undefined, heroPhrase: intent.heroPhrase,
      })), null, key)));
    };
    const providers = choicesOfModel.filter(p=>p.planMix);
    for (const [index, provider] of providers.entries()) {
      const deadline = index === 0 && providers.length > 1 ?
        AbortSignal.any([signal, AbortSignal.timeout(Math.ceil((options.generationTimeout ?? 14_000) * .6))]) : signal;
      try {
        const plan = await withDeadline(active => provider.planMix!(text, active, invention.options), deadline);
        deadline.throwIfAborted();
        const fixed: MixPlan = { ...plan, hero: intent.hero ?? plan.hero };
        if (intent.denied.includes(fixed.mode) || fixed.properties.some(p => intent.deniedProps.includes(p))) {
          throw new HttpError(502, 'invalid_plan', 'Генератор выбрал то, что в идее запрещено.');
        }
        return save(placeMix(fixed, phraseHash(text) + variant), provider.mode);
      } catch (error) {
        if (disconnected.aborted || !(error instanceof HttpError && [502, 504].includes(error.status))) throw error;
        if (index + 1 < providers.length && !signal.aborted) continue;
        if (!options.localFallback) throw error;
      }
    }
    if (invention.fallback) return choices();
    return save(invention.game, providers.length ? 'fallback' : 'local');
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (req.headers.host !== origin.host || !req.url?.startsWith('/') || req.url.startsWith('//')) {
      throw new HttpError(400, 'host', 'Адрес приложения изменился. Открой главную страницу.');
    }
    const url = new URL(req.url, origin);
    if(url.origin!==origin.origin)throw new HttpError(400,'origin','Открой главную страницу.');
    const { pathname } = url;
    const method = req.method;
    if (method !== 'GET' && method !== 'HEAD') {
      if (req.headers.origin !== origin.origin || req.headers['sec-fetch-site'] === 'cross-site') {
        throw new HttpError(403, 'origin', 'Открой игру в её приложении и попробуй ещё раз.');
      }
    }
    const socketIp = req.socket.remoteAddress;
    const directIp = socketIp ?? 'unknown';
    const ownerPage = ['/owner','/owner.css','/owner.js'].includes(pathname);
    const ownerApi = pathname.startsWith('/api/owner/');
    const ownerRoute = ownerPage || ownerApi || pathname === '/api/owner';
    // A proxy connection itself is loopback. Keep the owner routes off that
    // channel even when the header is malformed; its value is never consulted.
    if (ownerRoute && options.trustProxy && hasRealIpHeader(req.rawHeaders)) return missing();
    if(engine&&ownerKey&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(directIp)){
      if(method==='GET'&&ownerPage){
        const filename=pathname==='/owner'?'owner.html':pathname.slice(1);
        const bytes=await readFile(new URL('./panel/'+filename,import.meta.url));
        res.writeHead(200,{'Content-Type':contentTypes[extname(filename)]});
        return res.end(bytes);
      }
      if(ownerApi){
        rate('owner:'+directIp,90,60_000);
        if(req.headers.authorization!=='Bearer '+ownerKey)throw new HttpError(403,'owner','Нужен код владельца');
        if (v6On() && pathname === '/api/owner/heroes') {
          if (method === 'GET') return json(res, 200, { palette: PALETTE, drawings: store.heroes.queue() });
          if (method === 'POST') {
            const review = await read(req, z.strictObject({
              id: identifier, fingerprint: z.string().regex(/^[0-9a-f]{64}$/), decision: z.enum(['approved','rejected']),
            }));
            return json(res, 200, store.heroes.decide(review.id, review.fingerprint, review.decision));
          }
        }
        if(pathname==='/api/owner/compare'&&method==='POST'){
          const q=await read(req,z.strictObject({text:z.string().trim().min(1).max(220),seed:z.number().int().min(0).max(100000),candidates:settingsSchema.shape.candidates}));
          requireSafeText(q.text);
          return json(res,200,compare(q.text,q.seed,{...engine.get(),candidates:q.candidates}));
        }
        if(pathname!=='/api/owner/settings'||!['GET','POST'].includes(method!))return missing();
        if(method==='POST'){
          const s=await read(req,settingsSchema);
          if(!['configured','local'].includes(s.provider)&&!configured.some(p=>p.mode===s.provider))throw new HttpError(422,'provider','Модель не подключена');
          engine.update(s);
        }
        return json(res,200,{settings:engine.get(),providers:configured.map(p=>p.mode),images:images.enabled,recent:engine.recent(),library:{layouts:store.layoutCount(),v5:store.recipeCount(),v6:store.v6Registry().length}});
      }
    }
    if (!pathname.startsWith('/api/')) {
      if (method !== 'GET' && method !== 'HEAD') return missing();
      const file = ['/', '/lab', '/mine', '/feed', '/create'].includes(pathname) || routes.play.test(pathname) ? 'index.html' :
        pathname === '/app.webmanifest' ? 'app.webmanifest' :
          pathname === '/world-cache.js' ? 'world-cache.js' :
          routes.asset.test(pathname) ? pathname.slice(1) : undefined;
      if (!file) {
        res.setHeader('Vary', 'Accept, Sec-Fetch-Mode, Sec-Fetch-Dest');
        if (!wantsMissingPage(pathname, req.headers)) return missing();
        res.writeHead(404, { 'Content-Type': contentTypes['.html'], 'Content-Length': missingPage.length });
        return res.end(method === 'HEAD' ? undefined : missingPage);
      }
      const data = await readFile(join(dist, file)).catch(() => undefined);
      if (!data) return missing();
      res.writeHead(200, {
        'Content-Type': contentTypes[extname(file)],
        'Content-Length': data.length,
        'Cache-Control': file.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      return res.end(method === 'HEAD' ? undefined : data);
    }
    const ip = ownerRoute ? directIp : clientRateIp(socketIp, req.rawHeaders, options.trustProxy);
    // Keep unrelated API reads bounded. An entire classroom also shares one
    // address while moving; those authenticated, separately owner-limited
    // actions need their own bounded bucket, not the catalogue/read allowance.
    const questMove = !!quests && method === 'POST' &&
      /^\/api\/ai-worlds\/[a-f0-9-]{36}\/(?:move|undo|reset)$/iu.test(pathname);
    if(!questMove)rate('read:' + ip, 240, 60_000);
    const secret = req.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    const user = secret && /^[\w-]{43}$/.test(secret) ? store.session(secret) : undefined;
    if(questMove)rate((user?'quest-moves-ip:':'read:') + ip,user?3600:240,60_000);
    if (pathname === '/api/session') {
      const stt = Boolean(options.groqKey || options.sttUrl);
      if (method === 'GET') return json(res, 200, withAiQuota({ nickname: user?.nickname ?? null, ...(user ? { saveProfile: user.id } : {}), ...aiWorldCapability, ...questCapability, stt, ...(worldsOn()?{journeys:true}:{}), generator: generator.mode, versions: options.mix === false ? [1] : [...(process.env.VYDUM_GENCORE==='on'?[1,2,4,5]:[1, 2, 4]), ...(v6On() ? [6] : [])] }));
      if (method === 'POST') {
        if (user) return json(res, 200, withAiQuota({ nickname: user.nickname, saveProfile: user.id, ...aiWorldCapability, ...questCapability, stt, generator: generator.mode }));
        rate('login:' + ip, 60, 60_000);
        const { nickname: asked } = await read(req, loginSchema);
        const nickname = canonicalNickname(asked);
        if (!nickname) throw new HttpError(422, 'nickname_not_generated', 'Выбери псевдоним из предложенных.');
        requireSafeText(nickname);
        const created = store.createSession(nickname, sessionTtl);
        res.setHeader('Set-Cookie', cookie(created.secret, sessionTtl / 1000));
        return json(res, 201, withAiQuota({ nickname, saveProfile: created.session.id, ...aiWorldCapability, ...questCapability, stt, generator: generator.mode }));
      }
    }
    // Подбор псевдонима и имени героя: три варианта, «ещё» — повторный запрос.
    if (pathname === '/api/nicknames' && method === 'GET') {
      rate('nicknames:' + ip, 60, 60_000);
      const names = nicknameOptions();
      options.voice?.warm(names);
      return json(res, 200, { options: names });
    }
    if (pathname === '/api/hero-names' && method === 'GET') {
      rate('hero-names:' + ip, 60, 60_000);
      const names = heroNameOptions();
      options.voice?.warm(names);
      return json(res, 200, { options: names });
    }
    // Озвучка: POST — ключ записи (озвучивает, если её ещё нет), GET — сама запись. Без входа: экран псевдонима.
    if (pathname === '/api/voice' && method === 'POST') {
      rate('voice:' + ip, 120, 60_000);
      const { text } = await read(req, voiceRequest, 2048);
      requireSafeText(text);
      const id = options.voice && await options.voice.ensure(text);
      if (!id) throw new HttpError(503, 'voice_off', 'Озвучка сейчас недоступна.');
      return json(res, 200, { id });
    }
    if (pathname.startsWith('/api/voice/') && method === 'GET') {
      const voiceId = pathname.slice('/api/voice/'.length);
      if (!voiceIdPattern.test(voiceId)) return missing();
      const data = (await options.voice?.audio(voiceId)) ?? missing();
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg', 'Content-Length': data.length,
        'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'",
      });
      return void res.end(data);
    }
    if (pathname === '/api/feed' && method === 'GET') {
      const modern = url.searchParams.get('v') === '6';
      return json(res, 200, { games: store.feed(listedVersions(url), v6On() && modern),
        ...(aiWorld && modern ? { aiGames: store.aiWorlds.listPublic() } : {}),
        ...(quests && modern ? { questGames: store.quests.feed() } : {}) });
    }
    const journeyPublicRoute = /^\/api\/journey-publications\/([\da-f-]+)(\/copy)?$/.exec(pathname);
    if ((worldsOn()||v6On()) && method === 'GET') {
      if (pathname === '/api/journey-publications') return json(res, 200, { publications: store.journeyFeed() });
      if (journeyPublicRoute && !journeyPublicRoute[2]) {
        res.setHeader('Cache-Control', 'no-store');
        return json(res, 200, store.journeyPublished(requireId(journeyPublicRoute[1])) ?? missing());
      }
    }
    const spacePublicId = /^\/api\/spaces\/play\/([\da-f-]+)$/.exec(pathname)?.[1];
    if (pathname === '/api/spaces' && method === 'GET') return json(res, 200, store.listSpaces(user?.id));
    if (spacePublicId && method === 'GET') return json(res, 200, store.spacePublished(requireId(spacePublicId)) ?? missing());
    // Готовый спрайт отдаётся всем (второй игрок, лента); неодобренный или неизвестный — 404.
    const spriteId = routes.sprite.exec(pathname)?.[1];
    if (spriteId && method === 'GET') {
      const png = images.png(spriteId) ?? missing();
      res.writeHead(200, {
        'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'",
      });
      return void res.end(png);
    }
    const publicId = routes.public.exec(pathname)?.[1];
    if (publicId && method === 'GET') {
      const entry=store.published(requireId(publicId))??(v6On()?store.publishedV6(publicId):undefined)??missing();
      if(entry.game.version===6)return json(res,200,entry);
      return json(res,200,entry.game.version===5?{...entry,allowRemix:store.canRemix(entry.id)}:entry);
    }
    const sharedSaveRoute = /^\/api\/shared-saves\/([\da-f-]+)(?:\/(copy|publish))?$/.exec(pathname);
    if (pathname === '/api/save-gallery' && method === 'GET') return json(res, 200, store.savedGallery(user?.id));
    if (sharedSaveRoute && !sharedSaveRoute[2] && method === 'GET') {
      return json(res, 200, store.sharedSave(requireId(sharedSaveRoute[1]), user?.id) ?? missing());
    }
    if (questArt && await questArt({req,res,path:pathname,method,user,respond:json,requireId})) return;
    if (aiWorldArt && aiWorldArt({req,res,path:pathname,method,user,respond:json,requireId})) return;
    if (quests && await quests({req,res,path:pathname,method,user,read,respond:json,requireId,rate,clientIp:ip,scope:text=>requireInScope(text,'compose')})) return;
    if (aiWorld && await aiWorld({ req, res, path: pathname, method, user, read, respond: json, requireId, rate, clientIp: ip, auditBlock: auditLimit, scope: text => requireInScope(text,'compose'), isQuestScene:quests?(owner,id)=>store.quests.isSceneDraft(owner,id):undefined })) return;
    if (!user) throw new HttpError(401, 'session_required', 'Сначала придумай себе псевдоним.');
    if (pathname === '/api/listen' && method === 'POST') {
      rate('listen:' + user.id, 8, 60_000);
      const text = await transcribe(req, options);
      if (text) requireSafeText(text);
      return json(res, 200, { text });
    }
    if (sharedSaveRoute) {
      const id = requireId(sharedSaveRoute[1]);
      const action = sharedSaveRoute[2];
      rate('shared-save:' + user.id, 120, 60_000);
      if (method === 'POST' && action === 'copy') {
        await read(req, emptySchema);
        return json(res, 200, { id: store.copySave(user.id, id) ?? missing() });
      }
      if (method === 'DELETE' && !action) {
        if (!store.withdrawSave(user.id, id)) return missing();
        return json(res, 200, { id });
      }
      const copy = store.ownCopy(user.id, id) ?? missing();
      if (method === 'POST' && action === 'publish') {
        const { revision } = await read(req, savePublishRequest);
        if (revision !== copy.revision) throw new HttpError(409, 'save_conflict', 'Сохранение изменилось. Открой его заново.');
        return json(res, 200, { id: store.publishSave(user.id, { ...copy, sourceKey: id }) ?? missing() });
      }
      if (method === 'PUT' && !action) {
        const { profile, revision, snapshot } = await read(req, saveWrite);
        if (profile !== user.id) throw new HttpError(403, 'save_profile', 'Этот профиль уже закрыт.');
        if (!checkedSnapshot(copy.slot, snapshot)) throw new HttpError(422, 'invalid_save', 'Не удалось прочитать сохранение.');
        const { conflict, ...current } = store.writeCopy(user.id, id, revision, snapshot) ?? missing();
        return json(res, conflict ? 409 : 200, current);
      }
      return missing();
    }

    const stageRoute = /^\/api\/spaces\/([\da-f-]+)\/stage$/.exec(pathname);
    if(stageRoute && method==='POST'){
      rate('activity-stage:'+user.id,60,60_000);
      const {stage}=await read(req,z.strictObject({stage:z.number().int().min(0).max(2)}));
      if(!store.setActivityStage(user.id,requireId(stageRoute[1]),stage))return missing();
      return json(res,200,{stage});
    }
    const spaceDraftRoute = /^\/api\/spaces\/([\da-f-]+)(\/publish)?$/.exec(pathname);
    if (spaceDraftRoute && method === 'GET' && !spaceDraftRoute[2]) {
      return json(res, 200, store.spaceDraft(user.id, requireId(spaceDraftRoute[1])) ?? missing());
    }
    if (spaceDraftRoute?.[2] && method === 'POST') {
      const key = requireId(req.headers['idempotency-key']);
      const publication = store.publishSpace(user, requireId(spaceDraftRoute[1]), key) ?? missing();
      if (publication.withdrawn) throw new HttpError(410, 'withdrawn', 'Эта публикация уже снята.');
      return json(res, 200, { id: publication.id });
    }
    if (spacePublicId && method === 'DELETE') {
      if (!store.withdrawSpace(user.id, requireId(spacePublicId))) return missing();
      return json(res, 200, { removed: true });
    }
    if (pathname === '/api/spaces' && method === 'POST') {
      const request = await read(req, spaceRequestSchema, 64 * 1024);
      if ('text' in request) { requireSafeText(request.text); requireInScope(request.text, 'spaces'); }
      const key = requireId(req.headers['idempotency-key']);
      if ('text' in request && !request.baseId) {
        const refine = robotMailRefinement(request.text);
        if (refine) return json(res, 200, { refine });
      }
      const fingerprint = createHash('sha256').update(JSON.stringify(request)).digest('hex');
      const prior = store.priorSpace(user.id, key);
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new HttpError(422, 'request_key_used', 'Для этого действия нужен новый ключ запроса.');
        return json(res, 200, prior.draft);
      }
      if ('choiceId' in request) {
        rate('spaces-generate:' + user.id, 20, 60_000);
        track('spaces', res);
        const world = request.choiceId === 'space:robot'
          ? { ...createActivity('robot', 1, ''), tracks: true, stamps: true }
          : createActivity('rail', 1, '');
        const result = store.saveSpace(user.id, { world, progress: emptyProgress() }, key, fingerprint);
        if (!result) throw new HttpError(422, 'invalid_space', 'Не удалось создать эту игру.');
        return json(res, 201, result.draft);
      }
      if('edit' in request){
        rate('activity-edit:'+user.id,30,60_000);
        track('spaces-edit',res);
        { requireSafeText(request.edit); requireInScope(request.edit, 'spaces-edit'); }
        const base=store.spaceDraft(user.id,request.baseId)??missing();
        if(base.world.version!==2 && !base.world.cloudTrail) throw new HttpError(422,'invalid_space','Открой мастерскую этого мира.');
        const delay = base.world.version===1 ? cloudDelay(request.edit) : undefined;
        const world=base.world.version===2 ? editActivity(base.world,request.edit) :
          delay===undefined ? undefined : createCloudTrail(base.world.seed,delay);
        if(!world)throw new HttpError(422,'unknown_edit','Такую правку пока не знаю. Выбери пример под полем.');
        if(JSON.stringify(world)===JSON.stringify(base.world))throw new HttpError(422,'unchanged','Так уже есть. Карты остались прежними.');
        const result=store.saveSpace(user.id,{world,progress:emptyProgress(),baseId:base.id},key,fingerprint);
        if(!result)throw new HttpError(422,'invalid_space','Не получилось сохранить правку.');
        return json(res,201,result.draft);
      }
      const planKey = user.id + ':' + key;
      const active = spacePlans.get(planKey);
      if (active && active.fingerprint !== fingerprint) throw new HttpError(422, 'request_key_used', 'Для этого действия нужен новый ключ запроса.');
      if ('text' in request) {
        rate('spaces-generate:' + user.id, 20, 60_000);
        const { route, stats } = begin(request.text, res, false, false, 'spaces');
        const reuse = route?.reuse === true && !request.baseId;
        const seed = request.seed ?? (reuse ? Number.parseInt(fingerprint.slice(0, 8), 16) % (2 ** 31) : randomInt(2 ** 31));
        const activity=activityForIdea(request.text);
        const wish = requestIdea(request.text);
        const cloudJump = asksCloudJump(request.text);
        if (cloudJump && (process.env.VYDUM_RULES !== 'on' || activity)) return json(res, 200, spaceChoices(wish));
        if(activity){
          const world=createActivity(activity,seed,request.text);
          if (!spaceFits(wish, world)) return json(res, 200, spaceChoices(wish));
          const result=store.saveSpace(user.id,{world,progress:emptyProgress(),baseId:request.baseId},key,fingerprint);
          if(!result) throw new HttpError(422,'invalid_space','Не удалось создать версию игры.');
          stats.checked=1;
          return json(res,result.created?201:200,result.draft);
        }
        if(request.baseId) throw new HttpError(422,'invalid_space','Уточни, какую игру изменить.');
        const adapter = options.spaceModel ?? options.spaceModels?.find(model=>
          route?.provider==='configured'||route?.provider===model.name);
        const useModel = !cloudJump && !asksCloudTrail(request.text) && adapter && (!route || (route.path === 'creative' && route.maxCalls > 0
          && (route.provider === 'configured' || route.provider === adapter.name)));
        let world;
        if (active) {
          world = (await active.answer).world;
        } else if (useModel && spacePlans.size < 3) {
          const answer = adapter.plan(request.text, seed, route?.path ?? 'auto', {
            maxAttempts: route && Math.min(route.maxCalls, route.attempts), timeout: route?.timeout,
          });
          spacePlans.set(planKey, { fingerprint, answer });
          try {
            const plan = await answer;
            world = plan.world;
            res.setHeader('X-Vydum-Space-Source',plan.source);
            if(plan.source==='model' && ['gigachat','fable'].includes(adapter.name))res.setHeader('X-Vydum-Model',adapter.name);
            if(route && plan.source==='local' && plan.stats.calls>0){
              Object.assign(route,{path:'fallback',reason:'Ответ модели не принят, мир собран локально'});
              res.setHeader('X-Vydum-Strategy','fallback');
            }
            Object.assign(stats, plan.stats, { requests: plan.stats.calls });
          } finally {
            spacePlans.delete(planKey);
          }
        } else {
          world = generateSpace(request.text, seed, route?.path ?? 'auto');
          stats.checked = world ? 1 : 0;
        }
        if (!world || !spaceFits(wish, world)) return json(res, 200, spaceChoices(wish));
        const result = store.saveSpace(user.id, { world, progress: emptyProgress() }, key, fingerprint);
        if (!result) throw new HttpError(422, 'invalid_space', 'Мир не прошёл проверку.');
        return json(res, result.created ? 201 : 200, result.draft);
      }
      rate('spaces-save:' + user.id, 60, 60_000);
      const result = store.saveSpace(user.id, request, key, fingerprint);
      if (!result) throw new HttpError(422, 'invalid_space', 'Этот мир недоступен или не прошёл проверку.');
      return json(res, result.created ? 201 : 200, result.draft);
    }
    if (pathname.startsWith('/api/private-saves/')) {
      const [name, action, trailing] = pathname.slice('/api/private-saves/'.length).split('/');
      const slot = saveSlot.safeParse(name);
      if (!slot.success || trailing !== undefined) return missing();
      if (method === 'POST' && action === 'publish') {
        const { revision } = await read(req, savePublishRequest);
        const saved = store.readSave(user.id, slot.data);
        if (!saved.revision || saved.revision !== revision) {
          throw new HttpError(409, 'save_conflict', 'Сначала сохрани игру.');
        }
        const id = store.publishSave(user.id, {
          ...saved, slot: slot.data, sourceKey: slot.data, author: user.nickname, sourceId: null,
        }) ?? missing();
        return json(res, 200, { id });
      }
      if (method === 'GET' && !action) {
        if (url.searchParams.get('profile') !== user.id) {
          throw new HttpError(403, 'save_profile', 'Этот профиль уже закрыт.');
        }
        const saved = store.readSave(user.id, slot.data);
        return json(res, 200, {
          ...saved, publicationId: store.activeSavePublication(user.id, slot.data, saved.revision) ?? undefined,
        });
      }
      if (method === 'PUT' && !action) {
        rate('save:' + user.id, 120, 60_000);
        const { profile, revision, snapshot } = await read(req, saveWrite);
        if (profile !== user.id) throw new HttpError(403, 'save_profile', 'Этот профиль уже закрыт.');
        if (!checkedSnapshot(slot.data, snapshot)) throw new HttpError(422, 'invalid_save', 'Не удалось прочитать сохранение.');
        const { conflict, ...current } = store.writeSave(user.id, slot.data, revision, snapshot);
        return json(res, conflict ? 409 : 200, current);
      }
      return missing();
    }
    if(pathname==='/api/remix'&&method==='POST'){
      rate('remix:'+user.id,10,60_000);
      track('remix',res);
      const key=requireId(req.headers['idempotency-key']);
      const {publication}=await read(req,z.strictObject({publication:identifier}));
      // Копия v6: только если автор разрешил; новая версия у себя, без связи с чужим черновиком.
      const v6Source=v6On()?store.publishedV6(publication):undefined;
      if(v6Source){
        if(!v6Source.allowCopy)return missing();
        const prior=store.priorV6(user.id,key);
        if(prior)return json(res,200,prior);
        const copy={...v6Source.game,revision:{...v6Source.game.revision,parent:null,edit:'copy'}};
        const originalAuthor=store.originalV6Author(v6Source);
        const credit=originalAuthor ? {originalAuthor,copyAuthor:user.nickname} : undefined;
        return json(res,201,store.saveV6(user.id,copy,null,key,undefined,credit));
      }
      const source=store.published(publication);
      if(!source||source.game.version!==5||!store.canRemix(publication))return missing();
      return json(res,201,store.save(user.id,{...source.game,origin:'reuse'},null,key));
    }
    if (publicId && method === 'DELETE') {
      if (!store.withdraw(user.id, requireId(publicId))) return missing();
      return json(res, 200, { removed: true });
    }
    // Вопросы ожидания, пока черновика ещё нет: про «твоего героя», без помощника (механика неизвестна).
    if (pathname === '/api/questions' && method === 'GET') {
      rate('questions:' + user.id, 60, 60_000);
      return json(res, 200, { questions: detailQuestions(null) });
    }
    if (pathname === '/api/drafts' && method === 'GET') return json(res, 200, { drafts: store.drafts(user.id, listedVersions(url)),...(worldsOn()&&url.searchParams.get('v')==='5'?{journeys:store.journeyCards(user.id)}:{}) });
    // 3D-мир по фразе (STUDIO §6B): тема → карта, механики, задание; правка своего черновика (baseId) — «оставь …,
    // теперь строить». Сохраняется только проверенный мир; прежняя версия остаётся, новая ссылается на неё.
    // TIM-150: фраза → план из компонентов → сборка v6.1 → доказательство решателем → черновик. Правка своего черновика
    // добавляет компонент: карта и объекты те же, новая версия ссылается на прежнюю (отмена — открыть родителя).
    /**
     * Создание игры сборщиком механик по словам (общее для /api/v6/compose и главной формы /api/generate): шаблоны
     * T001–T200 в economy и auto, затем единый выбор стратегии. note — учёт входа, который вызвал сборку.
     */
    const composeText = async (wish: RequestIdea, seed: number | undefined, key: string,
      note: (route?: { mode: string; path: string; reason: string }, extra?: Extra) => { stats: Stats; extra: Extra }, response: ServerResponse, generationMode?:'ai'|'draft'|'rules'): Promise<{ status: number; body: object; model?: string }> => {
        let model: string | undefined;
        const reply = (status: number, body: object) => ({ status, body:withLocalAiCoverage(wish.text,body), model });
        // Шаблоны T001–T200 (§6) — первыми в economy и auto: принятый шаблон, выполняющий замысел целиком, или ответ на
        // вопрос шаблона собирается без модели и с доказательством. Creative шаблоны не подставляет (замысел — модели).
        const settings = engine?.get();
        const mode = settings?.mode ?? 'economy';
        const { text } = wish;
        const coverage = summarizeCoverage(wish.coverage);
        // Production pilot defaults to no paid generation. Preserve old contract
        // for servers that have not opted into the drafts pilot.
        if (generationMode === undefined && options.generatedEnabled && options.generatedDrafts) generationMode = 'draft';
        const strictRules = generationMode === 'rules';
        const previews = !!options.generatedDrafts || generationMode !== undefined;
        // Не повторяем исходный текст (он может содержать личные данные).
        // Варианты берём из тех же проверенных предложений, что и раньше.
        const ask = () => {
          const answer = alternatives(wish);
          if (wish.puzzles.length > 1) answer.clarify.question = 'Я вижу несколько задач. С какой начнём?';
          else if (wish.puzzles.length) answer.clarify.question = 'Все условия вместе пока не получаются. Какую игру попробуем?';
          else if (wish.idea.moves.length) answer.clarify.question = 'Так двигаться здесь пока не получится. Что попробуем вместо этого?';
          return reply(200, { clarify: actionChoices(wish, answer.clarify) });
        };
        const tryGenerated = async () => {
          if (!generated && !previews) return ask();
          const abandoned = new AbortController();
          const close = () => abandoned.abort();
          response.once('close', close);
          if (response.destroyed) close();
          const allowModel = generationMode !== 'draft' && modelPermitted(settings);
          const detached = generationMode === 'ai' || strictRules;
          const made = note(settings && { mode, path: allowModel && !detached ? 'creative' : 'economy',
            reason:'Проверяемая генерация правил' }, { coverage });
          try {
            const attempts = previews && (!settings || settings.maxCalls >= 2) ? 2 : 1;
            const answer = generated && generationMode !== 'draft'
              ? await measured(attempts, made.stats, () => generated.propose(text, abandoned.signal, allowModel && !detached, attempts, undefined, strictRules))
              : {reason:'unavailable' as const,calls:0 as const};
            made.stats.calls = answer.calls;
            made.stats.requests = Math.max(made.stats.requests, answer.calls);
            if ('compiled' in answer) {
              made.stats.checked = 1;
              made.stats.reuse = answer.source === 'cache';
              const game = answer.compiled.game;
              const proof = store.proveV6(game);
              if (!proof?.certificate || abandoned.signal.aborted || response.destroyed) return ask();
              made.extra.plan = planNote(game);
              if (answer.source === 'model' && !options.generatedProvider?.mock) model = 'fable';
              return reply(201, { ...store.saveV6(user.id, game, null, key,
                exactOutput(game,answer.source,answer.calls,answer.compiled.details?.kept,answer.compiled.details?.changed)),
                proofTicks: proof.certificate.ticks });
            }
            if (previews && !abandoned.signal.aborted && !response.destroyed) {
              const draft = playableReplacement(wish, store);
              if (draft) {
                made.stats.checked = 1;
                const base = store.saveV6(user.id,draft.game,null,key,
                  previewOutput(draft.game,answer.calls,draft.kept,draft.changed));
                const saved = strictRules || detached && allowModel ? background.enqueue(user.id,base,text,strictRules) : base;
                return reply(201, { ...saved,proofTicks:draft.proof.ticks });
              }
            }
            const question = {
              limit:'Лимит новых игр на сегодня исчерпан. Хочешь выбрать другую игру?',
              busy:'Новые игры сейчас собираются. Попробуешь ещё раз или сыграешь в другой вариант?',
              unavailable:'Сейчас не получилось собрать новую игру. Попробуешь ещё раз или выберешь другую?',
              unverified:'Не удалось собрать игру с таким правилом, чтобы её можно было пройти. Уточни, какое действие должно менять результат, или выбери другую игру.',
            }[answer.reason];
            return reply(200,{clarify:actionChoices(wish, {...alternatives(wish).clarify, question})});
          } finally {
            response.off('close', close);
          }
        };
        if (strictRules) return tryGenerated();
        const starter = starterCardGame(text,seed ?? 1);
        const legacyCard = starter ? undefined : generatedCardFor(text);
        const card = starter ? {...starter,compiled:{game:starter.game}} : legacyCard;
        const autoDoor = !card && generatedAutoDoorRequested(text);
        const built = card?.compiled ?? (autoDoor ? localGeneratedAutoDoor(text) : undefined);
        if (built) {
          const proof = rendererFor(built.game) && store.proveV6(built.game);
          if (proof && proof.certificate) {
            const made = note(settings && {mode,path:'economy',reason:'Проверяемое условие без модели'},{coverage});
            made.stats.checked=1;
            return reply(201,{...store.saveV6(user.id,built.game,null,key,exactOutput(built.game,'card',0,card?.kept)),
              proofTicks:proof.certificate.ticks});
          }
        }
        // Never reinterpret an explicit request for automatic opening as
        // a classic locked door requiring an extra action.
        if (autoDoor) return tryGenerated();
        const condition = conditionIntent(text);
        if (condition?.mode === 'choose' && (generated || previews) && (!condition.missing || previews)) return tryGenerated();
        if (condition) {
          const made = note(settings && { mode, path: 'economy', reason: 'Проверяемое условие из библиотеки' }, { coverage });
          if (condition.mode === 'choose') return reply(200,{clarify:conditionChoices(condition)});
          const game = conditionGame(condition.id,seed ?? 1);
          const proof = game && rendererFor(game) === 'turn' && store.proveV6(game);
          made.stats.checked = 1;
          if (!game || !proof || !proof.certificate) return ask();
          made.extra.plan = planNote(game);
          return reply(201,{...store.saveV6(user.id,game,null,key),action:condition.id,proofTicks:proof.certificate.ticks});
        }
        // A selected AI mode must not silently land on an older generic
        // puzzle. Exact starter/auto-door/condition rules were handled above.
        const typedAction = generationMode === 'draft' ? knownAction(text, wish) : undefined;
        if (typedAction === 'turn-islandmail') {
          // The closed delivery/finish interpretation above is the semantic check;
          // the table is the same catalogue game the client validates at open.
          const task = puzzles.get(typedAction);
          const game = task && puzzleGame(task, seed ?? 1);
          const proof = game && rendererFor(game) === 'turn' && store.proveV6(game);
          if (!game || !proof || !proof.certificate) return ask();
          const made = note(settings && { mode, path: 'economy', reason: 'Проверенная доставка писем' }, { coverage });
          made.stats.checked = 1;
          made.extra.plan = planNote(game);
          return reply(201, { ...store.saveV6(user.id, game, null, key), action: typedAction, proofTicks: proof.certificate.ticks });
        }
        if (generationMode === 'draft' && !typedAction || generationMode === 'ai' && generated && !wish.selected && !answeredTemplate(text)) return tryGenerated();
        const stages = puzzlePlan(wish);
        // Known typed actions must resolve to this exact verified turn puzzle, never a 3×3 substitute.
        if (typedAction && (stages.length !== 1 || stages[0].id !== typedAction)) return ask();
        const needsNewRule = generated && !wish.selected && !answeredTemplate(text) &&
          generatedConditionText(text) && (!stages.length || generatedIdeaHasPieces(text)) &&
          !(wish.spec?.rules.length && wish.coverage.full);
        // A catalog hit on a familiar character or prop doesn't implement
        // a dependency. Keep classic scenes outside the pilot's vocabulary.
        if (needsNewRule) return tryGenerated();
        if (process.env.VYDUM_RULES !== 'on' && stages.some(p => experimentalScene(p.id))) {
          // Не предлагаем в уточнении ту же недоступную сцену, в том числе в середине цепочки.
          const enabled = { ...wish, puzzles: wish.puzzles.filter(p => !experimentalScene(p.id)) };
          return reply(200, { clarify: actionChoices(enabled, alternatives(enabled).clarify) });
        }
        const puzzle = stages[0];
        const stageGame = puzzle && puzzleGame(stages, seed ?? 1);
        if (stageGame) {
          const game = stageGame;
          if (!faithfulGame(wish, game) && (generated || previews)) return tryGenerated();
          const made = note(settings && { mode, path: 'economy', reason: 'Пошаговая задача из библиотеки' }, { coverage });
          if (!faithfulGame(wish, game)) return ask();
          const proof = store.proveV6(game);
          made.stats.checked = 1;
          if (!proof?.certificate) return ask();
          made.extra.template = templateOf(game);
          made.extra.plan = planNote(game);
          return reply(201, { ...store.saveV6(user.id, game, null, key), action: puzzle.id, proofTicks: proof.certificate.ticks });
        }
        if (typedAction) return ask();
        const answered = mode === 'creative' ? null : answeredTemplate(text);
        const board = options.mix === false || answered ? undefined : coveredBoard(wish, seed ?? 1);
        if (board) {
          const made = note(settings && { mode, path: 'economy', reason: 'Проверенная игра из каталога' }, { coverage });
          made.stats.checked = 1;
          return reply(201, store.save(user.id, board, null, key));
        }
        const pick = mode === 'creative' || answered ? null : pickTemplate(text, { idea: wish.idea });
        const chosen = answered ?? (pick?.autoAccept && pick.template ? pick.template : null);
        if (chosen && templateById(chosen)?.engine === 'mech') {
          const law = answered ? 0 : lawOf(chosen, text);
          let out: BuiltTemplate;
          try { out = buildTemplate(chosen, seed ?? 1, law); }
          catch (e) { if (e instanceof TemplateError) throw new HttpError(422, 'v6_unproven', 'Игра не прошла проверку. Попробуй ещё раз.'); throw e; }
          if (out.built.engine !== 'mech') throw new HttpError(500, 'template_engine', 'Шаблон собран не тем движком.');
          const game = out.built.game;
          const fits = walkFits(wish, game, templateById(chosen)?.meanings[0], !!answered);
          if (!fits && (generated || previews) && !answered) return tryGenerated();
          const made = note(settings && {
            mode, path: 'economy', reason: answered ? 'Ответ на вопрос шаблона' : 'Шаблон выполняет просьбу целиком',
          }, {coverage});
          if (!fits) return ask();
          const proof = store.proveV6(game);
          made.stats.checked = 1;
          made.extra.template = templateOf(game);
          made.extra.pick = { template: chosen, version: out.version, seed: out.seed, law, how: answered ? 'answer' : 'auto', reasons: [] };
          if (!proof?.certificate) throw new HttpError(500, 'v6_unproven', 'Игра не прошла проверку.');
          made.extra.plan = planNote(game);
          return reply(201, { ...store.saveV6(user.id, game, null, key), templateId: chosen, law, proofTicks: proof.certificate.ticks });
        }
        // Единый выбор владельца: economy — словарь библиотеки, creative — модель (закрытые списки, проверка схемы),
        // auto — модель только для пробелов покрытия. Без модели — резерв по библиотеке с пометкой.
        const selectedModel = settings && !generated ? specProviderFor(settings.provider, options.specModels ?? []) : undefined;
        const decision = await choose(generated ? 'economy' : settings?.mode ?? 'economy', text,
          selectedModel,
          settings ? { maxCalls: Math.min(settings.maxCalls, settings.attempts), timeout: settings.timeout, reserve: true } : STRATEGY_DEFAULTS,
          seed ?? 1, wish.coverage);
        let picked = decision.choice;
        // Модель может вернуть допустимый, но посторонний план. Сначала пробуем точный словарь.
        if (decision.path === 'model' && wish.spec && picked.ok && !walkFits(wish, compose(picked.plan))) {
          const local = planFor(wish.spec, seed ?? 1);
          if (walkFits(wish, compose(local.plan))) {
            picked = { ok: true, spec: wish.spec, ...local };
            decision.path = 'reserve';
            decision.reason = 'План модели теряет действие, собрано по библиотеке';
          }
        }
        if ((generated || previews) && (!picked.ok || picked.dropped.length || !walkFits(wish, compose(picked.plan))))
          return tryGenerated();
        const composed = note(settings && {
          mode: settings.mode, path: { library: 'economy', model: 'creative', reserve: 'fallback' }[decision.path], reason: decision.reason,
        }, { rejected: decision.rejected, mock: decision.mock });
        composed.stats.calls = composed.stats.requests = decision.calls;
        // Покрытие замысла реестром движков — только идентификаторы, без слов ребёнка.
        composed.extra.coverage = coverage;
        if (pick) composed.extra.pick = pick.question
          ? { template: pick.template, how: 'asked', options: pick.question.options, reasons: pick.reasons }
          : { template: pick.template, how: 'skipped', reasons: pick.reasons };
        if (!picked.ok) {
          // Библиотека не справилась, а шаблон выполняет названное действие: один вопрос шаблона вместо общего.
          // Варианты — названия шаблонов: ответ узнаётся по точному названию (answeredTemplate).
          const q = pick?.question;
          const mech = q?.options.filter((id) => templateById(id)?.engine === 'mech') ?? [];
          if (q && mech.length && !wish.spec && !wish.coverage.lost.length && !wish.idea.moves.length &&
              wish.coverage.unknown.every(w => /мороз/.test(w))) {
            const titles = mech.map((id) => templateById(id)!.title);
            const question = titles.length > 1 ? 'Что сделаем: «' + titles.join('» или «') + '»?' : 'Сделаем «' + titles[0] + '»?';
            return reply(200, { clarify: { question, options: titles, templates: mech, choices: templateChoices(wish, mech) } });
          }
          return ask();
        }
        const game = compose(picked.plan);
        if (picked.dropped.length || !walkFits(wish, game)) return ask();
        if (decision.path === 'model' && !decision.mock && selectedModel && ['gigachat', 'fable'].includes(selectedModel.id)) model = selectedModel.id;
        composed.extra.template = templateOf(game);
        const proof = store.proveV6(game);
        composed.stats.checked = 1;
        if (!proof?.certificate) throw new HttpError(500, 'v6_unproven', 'Игра не прошла проверку.');
        composed.extra.plan = planNote(game);
        return reply(201, { ...store.saveV6(user.id, game, null, key), action: picked.spec.action, proofTicks: proof.certificate.ticks });
    };
    const generatedUpgrade = /^\/api\/v6\/upgrade\/([\da-f-]+)$/.exec(pathname);
    if (generatedUpgrade && method === 'GET' && v6On()) {
      const base = store.v6Draft(user.id,requireId(generatedUpgrade[1])) ?? missing();
      const result = background.result(user.id,base) ?? missing();
      return json(res,200,withAiQuota(result));
    }
    if (generatedUpgrade && method === 'POST' && v6On()) {
      const baseId = requireId(generatedUpgrade[1]);
      const base = store.v6Draft(user.id,baseId) ?? missing();
      if (base.generated?.source!=='draft' || !base.generated.canUpgrade) {
        throw new HttpError(409,'not_generated_draft','Улучшать можно пробную версию игры.');
      }
      const key = requireId(req.headers['idempotency-key']);
      const prior = store.priorV6(user.id,key);
      if (prior) {
        if (prior.parentId!==baseId || prior.game.revision.edit!=='generated-upgrade') throw new HttpError(422,'request_key_used','Для этого действия нужен новый ключ запроса.');
        return json(res,200,withAiQuota({...prior,upgrade:{status:'improved'}}));
      }
      const { text } = await read(req, generatedUpgradeRequest,2048);
      requireSafeText(text);
      requireInScope(text,'compose');
      const ongoing = background.result(user.id,base);
      if (ongoing?.status === 'pending') {
        return json(res,200,withAiQuota({...base,upgrade:{id:baseId,status:ongoing.status}}));
      }
      rate('v6-upgrade:' + user.id, 8, 60_000);
      rate('v6-upgrade-ip:' + ip, 24, 60_000);
      if (!store.claimGeneratedUpgrade(user.id,baseId,key)) {
        const previous = store.generatedUpgradeResult(user.id,baseId,key);
        return json(res,200,withAiQuota({...base, aiAttempts:previous ?? 0,
          upgrade:{status:'unchanged',reason:previous === undefined
            ? 'Попытка с этим ключом уже выполняется или была остановлена.'
            : 'Точно собрать новые правила пока не получилось. Пробная версия сохранена.'}}));
      }
      const ended = new AbortController();
      const close = () => ended.abort();
      res.once('close',close);
      if (res.destroyed) close();
      const settings = engine?.get();
      const calls = settings && settings.maxCalls<2 ? 1 : 2;
      const allowModel = modelPermitted(settings);
      const { stats } = track('compose',res,settings && {mode:settings.mode,
        path:allowModel?'creative':'economy',reason:'Улучшение пробной игры'});
      try {
        const card = generatedCardFor(text);
        const local = card?.compiled ?? localGeneratedAutoDoor(text);
        const answer = local ? {compiled:local,source:'card' as const,calls:0 as const} :
          generated ? await measured(calls,stats,()=>generated.propose(text,ended.signal,allowModel,calls)) :
          {reason:'unavailable' as const,calls:0 as const};
        if (ended.signal.aborted || res.destroyed) return;
        stats.calls = answer.calls;
        stats.requests = Math.max(stats.requests,answer.calls);
        const fresh = store.v6Draft(user.id,baseId) ?? missing();
        if (fresh.generated?.source!=='draft') throw new HttpError(409,'not_generated_draft','Пробная версия изменилась.');
        if ('compiled' in answer) {
          const game = answer.compiled.game;
          if (store.proveV6(game)?.certificate) {
            const linked = validateV6({...game,revision:{...game.revision,parent:baseId,edit:'generated-upgrade'}});
            const proof = store.proveV6(linked)?.certificate;
            if (proof) {
              stats.checked=1;
              stats.reuse=answer.source==='cache';
              return json(res,201,withAiQuota({...store.saveV6(user.id,linked,baseId,key,exactOutput(linked,answer.source,answer.calls,
                card?.kept ?? answer.compiled.details?.kept,answer.compiled.details?.changed)),
                proofTicks:proof.ticks,upgrade:{status:'improved'}}));
            }
          }
        }
        store.finishGeneratedUpgrade(user.id,baseId,key,answer.calls);
        return json(res,200,withAiQuota({...fresh,aiAttempts:answer.calls,
          upgrade:{status:'unchanged',reason:'Точно собрать новые правила пока не получилось. Пробная версия сохранена.'}}));
      } finally { res.off('close',close); }
    }
    if (pathname === '/api/v6/compose' && method === 'POST' && v6On()) {
      const request = await read(req, composeRequestSchema);
      if('text' in request){ requireSafeText(request.text); requireInScope(request.text, 'compose'); }
      const key = requireId(req.headers['idempotency-key']);
      const priorV6 = store.priorV6(user.id,key);
      const prior = priorV6 ? background.attach(user.id,priorV6) : store.priorDraft(user.id,key);
      if (prior) { track('replay', res); return json(res, 200, withAiQuota('text' in request ? withLocalAiCoverage(request.text,prior) : prior)); }
      rate('v6-compose:' + user.id, 20, 60_000);
      if ('choiceId' in request) {
        const { stats, extra } = track('compose', res);
        const id = request.choiceId;
        const game = ['v6-cloud-city', 'v6-cloud-garden', 'v6-island-search', 'v6-island-free'].includes(id)
          ? createV6(id, 1) : choiceGame(id);
        if (!game) throw new HttpError(422, 'unknown_choice', 'Выбери вариант из списка.');
        stats.checked = 1;
        if (game.version === 2 || game.version === 4) {
          const checked = game.version === 2 ? playableMix(mixRecord(game, defaultMeta(game, { source: 'local' }))) :
            playableAct(actRecord(game, defaultActMeta(game, { source: 'local' })));
          if (!checked) throw new HttpError(422, 'invalid_plan', 'Выбранную игру не удалось проверить.');
          return json(res, 201, store.save(user.id, checked, null, key));
        }
        const proof = game.world.dim === '3d' ? checkIsland(game).ok : store.proveV6(game)?.certificate;
        if (!rendererFor(game) || !proof) throw new HttpError(422, 'v6_unproven', 'Выбранную игру не удалось проверить.');
        extra.plan = planNote(game);
        return json(res, 201, { ...store.saveV6(user.id, game, null, key), proofTicks: typeof proof === 'object' ? proof.ticks : undefined });
      }
      if ('baseId' in request) {
        const { extra } = track('compose-edit', res);
        const baseId = requireId(request.baseId);
        const base = store.v6Draft(user.id, baseId);
        if (!base) {
          if (!store.draft(user.id, baseId)) return missing();
          return json(res, 422, { error: 'unknown_edit', message: 'Открой редактор этой игры.' });
        }
        if('sourceCell' in request){
          if (base.game.revision.engine !== 'v6.1') throw new HttpError(422, 'not_composed', 'Эту игру так править нельзя.');
          const game=moveSource(base.game,request.sourceCell,base.id);
          if(!game)throw new HttpError(422,'occupied','Выбери пустую клетку на карте.');
          const proof=store.proveV6(game);
          extra.template=templateOf(game);
          if(!proof?.certificate)throw new HttpError(422,'v6_unproven','Отсюда не получается выполнить заказ. Выбери другое место.');
          extra.plan=planNote(game,base.game);
          return json(res,201,{...store.saveV6(user.id,game,base.id,key),proofTicks:proof.certificate.ticks});
        }
        const puzzle = puzzleOf(base.game);
        const edit = base.game.world.walk && editOf(request.text);
        const options = ruleOptions(base.game);
        const change = puzzle && puzzleChanges[puzzle.id];
        if (change) options.unshift(change.label);
        if (componentsOf(base.game).includes('freeze')) options.unshift(EDITS['ice-melts'].title);
        let game: GameV6 | undefined;
        try {
          if (edit) {
            if (componentsOf(base.game).includes(EDITS[edit].add)) return json(res, 200, { nothing: 'Так уже есть, ничего не меняю.' });
            game = applyComponentEdit(base.game, edit, base.id);
          } else {
            game = changePuzzle(base.game, base.id, request.text) ?? changeRule(base.game, base.id, request.text);
          }
        } catch {
          return json(res, 422, { error: 'edit_conflict', message: 'В этой игре так не получится. Можно сказать:', options });
        }
        if (!game) return json(res, 422, { error: 'unknown_edit', message: 'Такую правку пока не понимаю. Можно сказать:', options });
        const proof = store.proveV6(game);
        if (!proof?.certificate) throw new HttpError(422, 'v6_unproven', 'После такой правки игру не пройти.');
        const generic = game.revision.edit?.startsWith('rule-');
        const replay = request.preview || generic
          ? replayRuleChange(base.game, game, store.proveV6(base.game)?.certificate, proof.certificate)
          : undefined;
        if ((request.preview || generic) && !replay) throw new HttpError(422, 'edit_conflict', 'На этой карте ход даёт тот же результат. Попробуй другую правку.');
        if (request.preview && replay) return json(res, 200, {
          game, replay: { segments: replay.segments, ticks: replay.ticks },
          before: ruleState(base.game, replay.before), after: ruleState(game, replay.after),
        });
        extra.template = templateOf(game);
        extra.plan = planNote(game, base.game);
        return json(res, 201, { ...store.saveV6(user.id, game, base.id, key), edit: game.revision.edit, proofTicks: proof.certificate.ticks });
      }
      const out = await composeText(requestIdea(request.text), request.seed, key, (route, extra) => track('compose', res, route, undefined, extra), res, request.generationMode);
      if (out.model) res.setHeader('X-Vydum-Model', out.model);
      return json(res, out.status, withAiQuota(out.body));
    }
    const world3Route = /^\/api\/v6\/world3d\/([\da-f-]+)(\/publish)?$/.exec(pathname);
    if (worldsOn()||v6On()) {
      if (world3Route && !world3Route[2] && method === 'GET') {
        const draft = store.world3Draft(user.id, requireId(world3Route[1])) ?? missing();
        return json(res, 200, { ...draft, ...store.journeyMetadata(user.id, draft.id), report: verifyWorld3(draft.world) });
      }
      if (world3Route?.[2] && method === 'POST') {
        const receipt = store.publishJourney(user, requireId(world3Route[1]), requireId(req.headers['idempotency-key'])) ?? missing();
        if (receipt.withdrawn) throw new HttpError(410, 'withdrawn', 'Эта публикация уже снята.');
        return json(res, 200, { id: receipt.id });
      }
      if (journeyPublicRoute && method === 'DELETE' && !journeyPublicRoute[2]) {
        if (!store.withdrawJourney(user.id, requireId(journeyPublicRoute[1]))) return missing();
        return json(res, 200, { removed: true });
      }
      if (journeyPublicRoute?.[2] && method === 'POST') {
        rate('journey-copy:' + user.id, 20, 60_000);
        const copy = store.copyJourney(user.id, requireId(journeyPublicRoute[1]), requireId(req.headers['idempotency-key'])) ?? missing();
        return json(res, copy.created ? 201 : 200, { ...copy.draft, report: verifyWorld3(copy.draft.world) });
      }
    }
    if (pathname === '/api/v6/world3d' && method === 'POST' && (v6On()||worldsOn())) {
      const request = await read(req, world3dRequestSchema);
      if ('text' in request) { requireSafeText(request.text); requireInScope(request.text, 'world3d'); }
      const key = requireId(req.headers['idempotency-key']);
      const prior = store.priorWorld3(user.id, key);
      if (prior) { track('replay', res); return json(res, 200, { ...prior, ...store.journeyMetadata(user.id, prior.id), report: verifyWorld3(prior.world) }); }
      if ('house' in request) rate('world3d-house:' + user.id, 60, 60_000);
      else rate('world3d:' + user.id, 20, 60_000);
      const base = request.baseId === undefined ? undefined : store.world3Draft(user.id, requireId(request.baseId)) ?? missing();
      if ('house' in request) {
        if (!base) return missing();
        track('world3d-edit', res);
        const world = toggleHouse(base.world, request.house);
        if (!world) throw new HttpError(422, 'invalid_lot', 'Здесь нельзя построить дом.');
        const report = verifyWorld3(world);
        if (!report.ok) throw new HttpError(500, 'world_unproven', 'Мир не прошёл проверку.');
        const saved = store.saveWorld3(user.id, world, base.id, key);
        return json(res, 201, { ...saved, ...store.journeyMetadata(user.id, saved.id), report });
      }
      // Правка своей карты — общий диалог: меняется только названное, география остаётся, прежняя версия цела.
      if (base) {
        const d = dialogEdit3(base.world, request.text, () => store.originalWorld3(user.id, base));
        const fresh = world3dIntent(request.text);
        // Новый мир вместо правки учитывается как создание (ниже), остальное — как правка.
        if (d.kind !== 'unknown' || request.editOnly || fresh.outcome !== 'theme') track('world3d-edit', res);
        if (d.kind === 'nothing') return json(res, 200, { nothing: d.message });
        if (d.kind === 'changed') {
          const report = verifyWorld3(d.world);
          if (!report.ok) throw new HttpError(500, 'world_unproven', 'Мир не прошёл проверку.');
          const to = d.world.revision.edit as 'build' | 'explore' | 'restore';
          const saved = store.saveWorld3(user.id, d.world, base.id, key);
          return json(res, 201, { intent: { outcome: 'revise', to, keep: d.kept }, ...saved, ...store.journeyMetadata(user.id, saved.id), report, changed: d.changed, kept: d.kept });
        }
        // Не правка, а новый мир («а теперь хочу нырять») — собираем заново; иначе — что можно сказать.
        if (fresh.outcome === 'unsupported') return json(res, 200, { intent: fresh });
        if (request.editOnly || fresh.outcome !== 'theme') return json(res, 422, { error: 'unknown_edit', message: 'Такую правку пока не понимаю. Можно сказать:', options: d.options });
      }
      const intent = world3dIntent(request.text);
      const activityOffer = activityFor(request.text);
      if (!base && worldsOn() && activityOffer && intent.outcome !== 'unsupported') {
        return json(res, 200, { activityOffer, volcanic: /вулкан|кратер/iu.test(request.text) });
      }
      if (intent.outcome !== 'theme') return json(res, 200, { intent });
      const {route,stats}=begin(request.text,res,false,false,'world3d');
      const profile=profileOf(intent.theme,request.text);
      const seeds=route?.reuse&&request.seed===undefined?store.layouts(profile):[];
      const seed=request.seed??(route?Math.floor(Math.random()*100001):0);
      const choice=(()=>{
        if(!route)return;
        if(seeds.length){
          try{
            const reused=selectWorld(intent.theme,seeds[seed%seeds.length],request.text,route);
            stats.reuse=true;
            return reused;
          }catch(e){if(!(e instanceof HttpError))throw e}
        }
        return selectWorld(intent.theme,seed,request.text,route)
      })();
      stats.checked=choice?.checked??1;
      const original = choice?.world ?? generateWorld3(intent.theme, request.seed ?? 0).world;
      const activity = initialActivity(request.text);
      const world = activity ? reviseWorld3(original, activity) : original;
      const report = verifyWorld3(world);
      if (!report.ok) throw new HttpError(500, 'world_unproven', 'Мир не прошёл проверку.');
      const saved = store.saveWorld3(user.id, world, null, key, route?.path==='creative'?profile:undefined, activity ? original : undefined);
      return json(res, 201, { intent, ...saved, report });
    }
    if (pathname === '/api/generate' && method === 'POST') {
      const catalogueV6Coverage = <T extends object>(text: string, reply: T) => {
        const verdict = localAiCoverage(text, reply);
        return aiWorldAvailable || verdict === 'covered' ? {...reply,localCoverage:verdict} : reply;
      };
      const request = await read(req, requestSchema);
      if (request.kind !== 'idea' && request.kind !== 'preset' && options.mix === false) {
        throw new HttpError(422, 'mix_disabled', 'Этот вид игр сейчас выключен.');
      }
      if (request.kind === 'idea' || request.kind === 'mix' || request.kind === 'invent') { requireSafeText(request.text); requireInScope(request.text, 'generate'); }
      const key = requireId(req.headers['idempotency-key']);
      const prior = store.priorDraft(user.id, key);
      if (prior) {
        track('replay', res);
        if (!('text' in request)) return json(res,200,prior);
        const covered = aiWorldAvailable && request.kind === 'invent' && v6On() &&
          coveredBoard(requestIdea(request.text), request.variant ?? 0);
        return json(res,200,withLegacyLocalAiCoverage(request.text,prior,!!covered && JSON.stringify(covered) === JSON.stringify(prior.game)));
      }
      if (pending.has(user.id) || pending.size >= 3) {
        throw new HttpError(429, 'generation_busy', 'Генератор уже занят. Попробуй через несколько секунд.');
      }
      rate('generate:' + user.id, 6, 60_000);
      // A shared classroom can start local games without expanding the limit on model-backed requests.
      const localOnly = request.kind === 'preset' || request.kind === 'mix-plan' || request.kind === 'act-plan' ||
        (request.kind === 'invent' && request.generationMode === 'draft' && v6On());
      rate('generate-ip:' + ip, localOnly ? 60 : 24, 60_000);
      const text='text' in request?request.text:'';
      const candidate=request.kind==='invent'&&process.env.VYDUM_GENCORE==='on'?localPlan(text):undefined;
      const special=candidate&&engine&&/два облака|добавь сахар|больше сахар/i.test(text)?refineRecipe(candidate,text):undefined;
      const cached=candidate&&store.known(special?.plan??candidate);
      const parsed=engine&&request.kind==='invent'?inventAny(text,request.variant??0):undefined;
      const {route,providers:activeProviders,stats,extra:made6}=begin(text,res,!!cached,!candidate&&parsed?.kind==='unsupported');
      const timeout=Math.min(options.generationTimeout??14000,route?.timeout??14000);
      if (request.kind === 'mix-plan') {
        let game: MixGame;
        try {
          game = createMix(validatePlan(request.plan), request.level ?? 0);
        } catch (error) {
          if (error instanceof MixError) throw new HttpError(422, 'invalid_plan', 'Такого сочетания нет. Выбери один из вариантов.');
          throw error;
        }
        return json(res, 201, store.save(user.id, mixRecord(game, defaultMeta(game, { source: 'local' })), null, key));
      }
      if (request.kind === 'act-plan') {
        let game: ActGame;
        try {
          game = createAct(validateActPlan(request.plan), request.level ?? 0);
        } catch (error) {
          if (error instanceof ActError) throw new HttpError(422, 'invalid_plan', 'Такого сочетания нет. Выбери один из вариантов.');
          throw error;
        }
        return json(res, 201, store.save(user.id, actRecord(game, defaultActMeta(game, { source: 'local' })), null, key));
      }
      if (request.kind === 'invent' && v6On()) {
        const priorV6 = store.priorV6(user.id, key);
        if (priorV6) return json(res, 200, withAiQuota(catalogueV6Coverage(request.text,background.attach(user.id,priorV6))));
        const intent = studioIntent(request.text);
        const made = intent.outcome === 'exact' ? createV6(intent.mechanic, request.variant ?? 0) : undefined;
        const wish = requestIdea(request.text);
        const mail = made?.intent.actions.includes('deliver');
        const named = wish.idea.actions.some(a => a.id.startsWith('mech:') && a.required);
        // Почтовые существительные не отменяют чтение письма или второе занятие.
        const composeHere = starterCardFromText(wish.text)?.dimension==='2d' || isGeneratedCard(wish.text) || generatedAutoDoorRequested(wish.text) || request.generationMode !== undefined || options.generatedDrafts && !made || !!conditionIntent(wish.text) || !!generated && generatedConditionText(wish.text) || wish.puzzles.some(p => preferPuzzle(p.id, wish.text)) || !made && (named || wish.puzzles.length || wish.selected || answeredTemplate(request.text)) ||
          made && mail && (!faithfulGame(wish, made) || wish.spec?.rules.length || wish.puzzles.length) ||
          made && named && wish.spec && !faithfulGame(wish, made) && made.world.dim !== '3d';
        const board = !made && !composeHere && coveredBoard(wish, request.variant ?? 0);
        if (board) {
          stats.checked = 1;
          made6.coverage = summarizeCoverage(wish.coverage);
          return json(res, 201, withLegacyLocalAiCoverage(request.text,store.save(user.id, board, null, key),true));
        }
        if (composeHere) {
          const out = await composeText(wish, request.variant === undefined ? undefined : request.variant + 1, key, (route, extra) => {
            if (route) made6.via = { entry: 'compose', path: route.path, reason: route.reason };
            Object.assign(made6, extra);
            return { stats, extra: made6 };
          }, res, request.generationMode);
          if (out.model) res.setHeader('X-Vydum-Model', out.model);
          return json(res, out.status, withAiQuota(catalogueV6Coverage(request.text,out.body)));
        }
        if (made) {
          const game = validateV6({ ...made, intent: { ...made.intent, forbidden: intent.forbidden } });
          if (!rendererFor(game)) return json(res, 200, { clarify: actionChoices(wish, alternatives(wish).clarify) });
          if (game.world.dim === '3d') {
            const report = checkIsland(game);
            if (!report.ok) throw new HttpError(500, 'v6_unproven', 'Игра не прошла проверку.');
            made6.plan = planNote(game);
            return json(res, 201, catalogueV6Coverage(request.text,{ ...store.saveV6(user.id, game, null, key), report }));
          }
          const proof = store.proveV6(game);
          stats.reuse=!!proof?.reused;
          if (!proof?.certificate) throw new HttpError(500, 'v6_unproven', 'Игра не прошла проверку.');
          made6.plan = planNote(game);
          return json(res, 201, catalogueV6Coverage(request.text,{ ...store.saveV6(user.id, game, null, key), proofTicks: proof.certificate.ticks }));
        }
        if (intent.outcome === 'clarify') {
          return json(res, 200, catalogueV6Coverage(request.text,{ clarify: studioChoices(wish, intent.question, intent.options), forbidden: intent.forbidden }));
        }
      }
      if (request.kind === 'invent') {
        // Локальный разбор без модели: слово ребёнка выбирает своё взаимодействие, неподдержанное — выбор из двух.
        const r = parsed??inventAny(request.text, request.variant ?? 0);
        if(process.env.VYDUM_GENCORE==='on'){
          const abort=new AbortController();
          const disconnect=()=>abort.abort();
          res.once('close',disconnect);
          pending.add(user.id);
          try{
            const verified=(route?.reuse??true)&&cached&&certify(cached);
            stats.reuse=!!verified;
            const x=cached&&verified?{plan:cached,proof:verified,source:'reuse' as const}:await generateCore(request.text,activeProviders[0],r.kind==='unsupported',abort.signal,route?.attempts,route?Math.min(timeout,6000):6000);
            if(abort.signal.aborted)return;
            if(x){
              if(route&&x.source!=='reuse'&&(special||(x.source==='local'&&route.path==='creative'))){
                const enhanced=special??refineRecipe(x.plan,request.text);
                if(enhanced){x.plan=enhanced.plan;x.proof=enhanced.proof}
              }
              const saved=store.register(x.plan,x.proof);
              return json(res,201,withLegacyLocalAiCoverage(request.text,store.save(user.id,{...x.plan,program:saved.program,version:5,law:0,template:saved.id,origin:route?(special&&!verified?'local':x.source):saved.uses>1?'reuse':x.source},null,key)));
            }
          }finally{res.off('close',disconnect);pending.delete(user.id)}
        }
        // Герой не из библиотеки: дорисовка начинается сразу, параллельно с планом; результат подхватит /sprite.
        const drawn = r.drawn && (route?.images??true) ? { creature: r.drawn.creature, accessory: r.drawn.accessory } : undefined;
        const choose = (reason: string | null) => {
          const options = [...(r.unsupported[0]?.options ?? r.options)];
          // Ranking can collapse several fields to one movement. Keep two real
          // alternatives even when no creature or action was recognised.
          const hero = r.kind === 'mix' ? r.invention.game.hero : r.kind === 'act' ? r.game.hero : 'cat';
          for (const [act,title] of [['sleep','Не разбуди'],['paint','Раскраска'],['follow','Доведи домой']] as const) {
            if (options.length >= 2) break;
            if (!options.some(o => o.family === 'act' && o.plan.act === act)) {
              options.push({family:'act',title,plan:{hero,act,mode:'walk',law:'step'}});
            }
          }
          const topic = replacementTopic(requestIdea(request.text));
          return json(res,200,{inventChoices:options.slice(0,2),reason,because:r.because,unsupported:r.unsupported,
            ...(topic || r.kind === 'unsupported' ? {replacementTopic:topic ?? 'исходной игры со всеми условиями'} : {})});
        };
        if (r.kind === 'unsupported' || r.unsupported.some(u=>!(drawn?.accessory==='skateboard'&&u.word.startsWith('скейт')))) return choose('unsupported');
        if (drawn && images.enabled && (route?.images??true)) void images.draw(user.id, drawn).catch(() => {});
        if (r.kind === 'act') {
          if (r.fallback) return choose(r.fallback);
          const saveAct = (game: ActGame, source: MixMeta['source'], because = r.because) =>
            json(res, 201, withLegacyLocalAiCoverage(request.text,store.save(user.id, actRecord(game, defaultActMeta(game, {
              source, because, detail: r.intent.detail ?? undefined, heroPhrase: r.intent.heroPhrase, drawn,
            })), null, key)));
          // Модель (если настроена) выбирает только из короткого списка; ответ — строгий разбор и план из списка.
          const offered = actPlanOptions(r);
          const providers = activeProviders.filter(p=>p.planAct);
          if (providers.length) {
            const disconnected = new AbortController();
            const onClose = () => disconnected.abort();
            res.once('close', onClose);
            pending.add(user.id);
            try {
              // Бюджет плана v4 (ACTIONS, часть D): короткий выбор из списка, общий срок 6 с, затем локальный план.
              const planMs = Math.min(options.planTimeout ?? 6_000,timeout);
              const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(planMs)]);
              for (const [index, provider] of providers.entries()) {
                const deadline = index === 0 && providers.length > 1 ?
                  AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(planMs * .6))]) : signal;
                try {
                  const plan = await withDeadline(active => provider.planAct!(request.text, active, offered), deadline);
                  deadline.throwIfAborted();
                  if (!offered.some(o => o.act === plan.act && o.mode === plan.mode && o.law === plan.law)) {
                    throw new HttpError(502, 'invalid_plan', 'Генератор выбрал вариант не из списка.');
                  }
                  const fixed = { ...plan, hero: r.game.hero };
                  const game = fixed.act === r.game.act && fixed.mode === r.game.mode
                    ? validateAct({ ...r.game, law: fixed.law }) : createAct(fixed, phraseHash(request.text) + (request.variant ?? 0));
                  return saveAct(game, provider.mode, explainActPlan(request.text, fixed));
                } catch (error) {
                  if (disconnected.signal.aborted || !(error instanceof HttpError && [502, 504].includes(error.status))) throw error;
                  if (index + 1 < providers.length && !signal.aborted) continue;
                  if (!options.localFallback) throw error;
                }
              }
            } finally {
              res.off('close', onClose);
              pending.delete(user.id);
            }
            return saveAct(r.game, 'fallback');
          }
          return saveAct(r.game, 'local');
        }
        const { invention } = r;
        if (invention.fallback) return choose(invention.fallback);
        return json(res, 201, withLegacyLocalAiCoverage(request.text,store.save(user.id, mixRecord(invention.game, defaultMeta(invention.game, {
          source: 'local', missing: invention.missing, because: r.because,
          detail: invention.intent.detail ?? undefined, heroPhrase: invention.intent.heroPhrase, drawn,
        })), null, key)));
      }
      const idea = request;
      const disconnected = new AbortController();
      const onClose = () => disconnected.abort();
      res.once('close', onClose);
      pending.add(user.id);
      try {
        const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(timeout)]);
        if (res.destroyed) disconnected.abort();
        if (idea.kind === 'mix') return await generateMix(idea.text, idea.variant ?? 0, signal, disconnected.signal, user.id, key, res, activeProviders);
        const providers = idea.kind === 'preset' ? [localGenerator] :
          activeProviders;
        for (const [index, provider] of providers.entries()) {
          const deadline = index === 0 && providers.length > 1 ?
            AbortSignal.any([signal, AbortSignal.timeout(Math.ceil((options.generationTimeout ?? 14_000) * .6))]) : signal;
          try {
            const answer = await withDeadline(active => provider.generate(idea, active), deadline);
            deadline.throwIfAborted();
            if (needsInterpretation(answer)) return json(res, 200, { choices: ['wake', 'quiet', 'flower'] });
            const game = playableGame(answer);
            if (!game) throw new HttpError(502, 'invalid_game', 'Не получилось собрать игру. Попробуй ещё раз или поменяй идею.');
            const saved = store.save(user.id, { ...game, source: provider.mode }, null, key);
            return json(res, 201, idea.kind === 'idea' ? withLegacyLocalAiCoverage(idea.text,saved) : saved);
          } catch (error) {
            if (disconnected.signal.aborted || !(error instanceof HttpError && [502, 504].includes(error.status))) throw error;
            if (index + 1 < providers.length && !signal.aborted) continue;
            if (!options.localFallback || provider.mode === 'local') throw error;
            const backup = playableGame(await localGenerator.generate(idea, disconnected.signal));
            if (!backup) throw error;
            const saved = store.save(user.id, { ...backup, source: 'fallback' }, null, key);
            return json(res, 201, idea.kind === 'idea' ? withLegacyLocalAiCoverage(idea.text,saved) : saved);
          }
        }
      } finally {
        res.off('close', onClose);
        pending.delete(user.id);
      }
    }
    const draftRoute = routes.draft.exec(pathname);
    if (!draftRoute) return missing();
    const id = requireId(draftRoute[1]);
    if (draftRoute[2] === 'hero' || draftRoute[2] === 'hero-review') {
      if (!v6On()) return missing();
      const base = store.v6Draft(user.id, id) ?? missing();
      if (!base.game.world.walk || base.game.world.dim !== '2d') return missing();
      if (draftRoute[2] === 'hero-review') {
        const pixels = base.game.presentation.heroArt;
        if (!pixels || (method !== 'GET' && method !== 'POST')) return missing();
        if (method === 'POST') {
          rate('hero-review:' + user.id, 12, 60_000);
          await read(req, z.strictObject({ submit: z.literal(true) }));
          if (!engine || !ownerKey) throw new HttpError(503, 'no_review', 'Проверка сейчас недоступна. Оставь рисунок себе или выбери готового героя.');
        }
        return json(res, 200, store.heroes.request(id, pixels, method === 'POST'));
      }
      if (method !== 'POST') return missing();
      const key = requireId(req.headers['idempotency-key']);
      const { pixels } = await read(req, z.strictObject({ pixels: heroRaster.nullable() }), 1024);
      const prior = store.priorV6(user.id, key);
      if (prior) return json(res, 200, prior);
      rate('hero:' + user.id, 20, 60_000);
      const presentation = { ...base.game.presentation };
      if (pixels === null) delete presentation.heroArt;
      else presentation.heroArt = center(pixels);
      const game = validateV6({ ...base.game, presentation,
        revision: { ...base.game.revision, parent: id, edit: 'hero-art' } });
      return json(res, 201, store.saveV6(user.id, game, id, key));
    }
    if (draftRoute[2] === 'v6') {
      if (!v6On()) return missing();
      const base = store.v6Draft(user.id, id) ?? missing();
      if (method === 'GET') return json(res, 200, background.attach(user.id,base));
      if (method !== 'POST') return missing();
      // Правка словами: новая версия с родителем, прежняя остаётся. Фраза ребёнка не хранится — только ключ правки.
      rate('v6-edit:' + user.id, 30, 60_000);
      const key = requireId(req.headers['idempotency-key']);
      const prior = store.priorV6(user.id, key);
      if (prior) { track('replay', res); return json(res, 200, prior); }
      const { extra: edited } = track('v6-edit', res);
      const body = await read(req, z.union([
        z.strictObject({ text: z.string().trim().min(1).max(160) }),
        z.strictObject({ another: z.literal(true) }),
        z.strictObject({ build: z.literal('bridge'), x: z.number().int().min(0).max(23), y: z.number().int().min(0).max(23) }),
        z.strictObject({ remove: z.literal(true), x: z.number().int().min(0).max(23), y: z.number().int().min(0).max(23) }),
      ]));
      // Изменение мира острова: новая версия, только если всё по-прежнему достижимо.
      if ('build' in body || 'remove' in body) {
        if (base.game.world.dim !== '3d') return missing();
        const r = editWorld(base.game, body, base.id);
        if (!r.ok) return json(res, 422, { error: 'world_broken', message: 'Так остров станет непроходимым.', reasons: r.report.reasons });
        edited.plan = planNote(r.game, base.game);
        return json(res, 201, { ...store.saveV6(user.id, r.game, base.id, key), report: r.report });
      }
      // «Другой вариант»: тот же смысл, минимум два других игровых признака; мир строится заново и проверяется.
      if ('another' in body) {
        // Варианты пока есть только у облачка: у остальных честный отказ, а не перестановка чужого мира.
        if (base.game.intent.role !== 'cloud') throw new HttpError(422, 'no_variant', 'Другого варианта для этой игры пока нет.');
        const used = new Set([base.game.revision.edit]);
        const pick = CLOUD_VARIANTS.map((v) => cloudVariant(base.game, v))
          .find((g) => !used.has(g.revision.edit) && isAnotherVariant(featuresOf(base.game)!, featuresOf(g)!) && store.proveV6(g));
        if (!pick) throw new HttpError(422, 'no_variant', 'Другого варианта для этой игры пока нет.');
        const another = { ...pick, revision: { ...pick.revision, parent: base.id } };
        edited.plan = planNote(another, base.game);
        return json(res, 201, store.saveV6(user.id, another, base.id, key));
      }
      const text = body.text;
      { requireSafeText(text); requireInScope(text, 'v6-edit'); }
      // «Тот же уровень, но ночью» — меняется только вид, уровень и правила те же.
      if (/(?:^|[^\p{L}])ноч/u.test(text.toLowerCase()) && !base.game.presentation.time) {
        const night = atNight(base.game);
        const dark = { ...night, revision: { ...night.revision, parent: base.id, edit: 'night' } };
        edited.plan = planNote(dark, base.game);
        return json(res, 201, store.saveV6(user.id, dark, base.id, key));
      }
      // Диалог: меняется только названное, «оставь …» — проверяемое обещание.
      const d = dialogEdit(base.game, text, base.id);
      if (d.kind === 'unknown') return json(res, 422, { error: 'unknown_edit', message: 'Такую правку пока не понимаю. Можно сказать:', options: d.options });
      if (d.kind === 'nothing') return json(res, 200, { nothing: d.message });
      const next = d.game;
      const difference = editDifference(base.game, next) ?? null;
      const goalChanged = JSON.stringify(next.goal) !== JSON.stringify(base.game.goal);
      if ((!difference && !goalChanged) || !store.proveV6(next)) throw new HttpError(422, 'invalid_edit', 'Правка ничего не меняет в игре.');
      edited.plan = planNote(next, base.game);
      return json(res, 201, { ...store.saveV6(user.id, next, base.id, key), difference, changed: d.changed, kept: d.kept });
    }
    if (draftRoute[2] === 'publish' && method === 'POST' && v6On()) {
      const v6 = store.v6Draft(user.id, id);
      if (v6) {
        const key = requireId(req.headers['idempotency-key']);
        const body = await read(req, z.strictObject({ allowCopy: z.boolean().optional() }));
        const receipt = store.publishV6(user, id, key, body.allowCopy);
        if (!receipt) throw new HttpError(422, 'not_publishable', 'Эту версию пока нельзя показать другим.');
        return json(res, 200, receipt);
      }
    }
    const draft = store.draft(user.id, id) ?? missing();
    if(draftRoute[2]==='studio'&&method==='POST'){
      if(draft.game.version!==5)return missing();
      rate('studio:'+user.id,40,60_000);
      const key=requireId(req.headers['idempotency-key']);
      const q=await read(req,studioRequest);
      if(q.text){ requireSafeText(q.text); requireInScope(q.text, 'studio'); }
      for(const t of q.history??[])requireSafeText(t);
      const checked=checkEdit(draft.game,q.edits);
      if(!checked)throw new HttpError(422,'invalid_edit','Проверь слова и рецепты. Оба варианта игры должны проходиться.');
      // Подсказку правки v5 может дать локальная модель студии, только если стратегия выбрала творческий путь.
      const studioRoute=engine&&q.text?decide(engine.get(),q.text):undefined;
      const studied=track('studio',res,studioRoute&&{mode:studioRoute.mode,path:studioRoute.path,reason:'Правка v5: '+studioRoute.reason});
      if(!q.save){
        if(!q.text)return json(res,200,checked.game);
        const answer=await interpret(checked.game,q,!studioRoute||studioRoute.path==='creative');
        if(String(answer.source).startsWith('ИИ'))studied.stats.calls=1;
        return json(res,200,answer);
      }
      if(q.text)throw new HttpError(422,'invalid_edit','Сначала попробуй правку.');
      const prior=store.priorDraft(user.id,key);
      if(prior)return json(res,200,prior);
      store.register(checked.game,checked.proof);
      return json(res,201,store.save(user.id,checked.game,id,key));
    }
    /** Лист поз подключается, только если он уже одобрен; иначе клиент оживляет одиночный спрайт. */
    const approvedPoses = (spriteId: string) => {
      const poses = posesKey(spriteId);
      return images.status(poses) === 'approved' ? poses : undefined;
    };
    /** Новый черновик с тем же ядром и метаданными, но с ключом готового спрайта (и листа поз, если готов). */
    const withSprite = (spriteId: string, key: string) => {
      const game = draft.game;
      if (game.version === 1 || game.version===5 || !game.drawn) return null;
      const poses = approvedPoses(spriteId);
      const drawnMeta = { ...game.drawn, sprite: spriteId, ...(poses && { poses }) };
      if (game.version === 2) {
        const { version: _v, hero: _h, mode: _m, properties: _p, law: _l, levelId: _id, ...meta } = game;
        return store.save(user.id, mixRecord(mixCore(game), { ...meta, drawn: drawnMeta }), draft.id, key);
      }
      const { version: _v, hero: _h, mode: _m, act: _a, law: _l, levelId: _id, ...meta } = game;
      return store.save(user.id, actRecord(actCore(game), { ...meta, drawn: drawnMeta }), draft.id, key);
    };
    if (draftRoute[2] === 'publish' && method === 'POST') {
      const key = requireId(req.headers['idempotency-key']);
      if(draft.game.version===5){
        const body=await read(req,z.strictObject({allowRemix:z.boolean().optional()}));
        return json(res,200,store.publish(user,id,key,body.allowRemix)??missing());
      }
      await read(req, emptySchema);
      // Публикуется уже с готовым спрайтом и листом поз, если они одобрены к этому моменту.
      const game = draft.game;
      if (game.version !== 1 && game.drawn && (!game.drawn.sprite || !game.drawn.poses)) {
        const spriteId = game.drawn.sprite ?? spriteKey(game.drawn.creature, game.drawn.accessory, null);
        const better = game.drawn.sprite ? Boolean(approvedPoses(spriteId)) : images.status(spriteId) === 'approved';
        if (better && !draft.publicationId) {
          // Reuse the same artwork revision when the client retries a lost reply.
          const revision = ['art',id,spriteId,approvedPoses(spriteId) ?? 'single'].join(':');
          const attached = withSprite(spriteId, revision);
          if (attached) {
            const receipt = store.publish(user,attached.id,key) ?? missing();
            return json(res,200,{...receipt,draftId:attached.id,drawn:attached.game.version===1||attached.game.version===5?undefined:attached.game.drawn});
          }
        }
      }
      return json(res, 200, store.publish(user, id, key) ?? missing());
    }
    if (draftRoute[2] === 'sprite' && method === 'POST') {
      if(engine&&(!engine.get().images||engine.get().mode==='economy'))return json(res,200,{status:'disabled'});
      const key = requireId(req.headers['idempotency-key']);
      await read(req, emptySchema);
      const game = draft.game;
      if (game.version === 1 || game.version===5 || !game.drawn) throw new HttpError(422, 'no_drawn_hero', 'Здесь герой из библиотеки, дорисовывать некого.');
      const prior = store.priorDraft(user.id, key);
      if (prior) return json(res, 200, { status: 'ready', sprite: (prior.game as { drawn?: { sprite?: string } }).drawn?.sprite, draft: prior });
      /** Лист поз — в фоне после старта: подключится при следующем /sprite, правке или публикации. */
      const posesInBackground = (spriteId: string) => {
        if (images.enabled && !approvedPoses(spriteId)) void images.drawPoses(user.id, spriteId).catch(() => {});
      };
      if (game.drawn.sprite) {
        if (!game.drawn.poses && approvedPoses(game.drawn.sprite)) {
          return json(res, 200, { status: 'ready', sprite: game.drawn.sprite, draft: withSprite(game.drawn.sprite, key) });
        }
        posesInBackground(game.drawn.sprite);
        return json(res, 200, { status: 'ready', sprite: game.drawn.sprite, draft });
      }
      rate('sprite:' + user.id, 20, 60_000);
      const disconnected = new AbortController();
      const onClose = () => disconnected.abort();
      res.once('close', onClose);
      try {
        const outcome = await images.draw(user.id, { creature: game.drawn.creature, accessory: game.drawn.accessory }, disconnected.signal);
        if (outcome.status === 'fallback') return json(res, 200, { status: 'fallback', reason: outcome.reason, message: outcome.message, hero: game.hero });
        if (outcome.status === 'pending') return json(res, 200, { status: 'pending', message: 'Рисунок готов и ждёт проверки взрослым. Пока играет похожий герой.' });
        const next = withSprite(outcome.key, key);
        posesInBackground(outcome.key);
        return json(res, 200, { status: 'ready', sprite: outcome.key, draft: next });
      } finally {
        res.off('close', onClose);
      }
    }
    if (!draftRoute[2] && method === 'GET') return json(res, 200, draft);
    if (draftRoute[2] === 'questions' && method === 'GET') {
      rate('questions:' + user.id, 60, 60_000);
      const game = draft.game;
      return json(res, 200, { questions: game.version === 1 ||game.version===5 ? [] : detailQuestions(game, game.details) });
    }
    if (!draftRoute[2] && method === 'POST') {
      const key = requireId(req.headers['idempotency-key']);
      const prior = store.priorDraft(user.id, key);
      if (prior) { track('replay', res); return json(res, 200, prior); }
      rate('edit:' + user.id, 60, 60_000);
      track('draft-edit', res);
      const edit = await read(req, anyEditSchema);
      if(draft.game.version===5){
        if(edit.change!=='law')throw new HttpError(422,'invalid_edit','Выбери другое правило');
        return json(res,200,store.save(user.id,{...draft.game,law:draft.game.law?0:1},draft.id,key))
      }
      if (edit.change === 'idea') { requireSafeText(edit.text); requireInScope(edit.text, 'draft-edit'); }
      if (edit.change === 'details') {
        const game = draft.game;
        if (game.version === 1) throw new HttpError(422, 'invalid_edit', 'В этой игре нет вопросов про героя.');
        let details;
        try {
          details = applyDetails(game, game.details, edit.details);
        } catch (error) {
          if (error instanceof DetailsError) throw new HttpError(422, 'invalid_details', 'Выбери ответ из предложенных.');
          throw error;
        }
        if (details.name) requireSafeText(details.name);
        if (game.version === 2) {
          const { version: _v, hero: _h, mode: _m, properties: _p, law: _l, levelId: _id, ...meta } = game;
          return json(res, 200, store.save(user.id, mixRecord(mixCore(game), { ...meta, details }), draft.id, key));
        }
        const { version: _v, hero: _h, mode: _m, act: _a, law: _l, levelId: _id, ...meta } = game;
        return json(res, 200, store.save(user.id, actRecord(actCore(game), { ...meta, details }), draft.id, key));
      }
      if (draft.game.version === 2) {
        // Изменение создаёт собственный черновик; метаданные и снимок поля переносятся, закон или поле меняется.
        const { version: _v, hero: _h, mode: _m, properties: _p, law: _l, levelId: _id, ...meta } = draft.game;
        const core = mixCore(draft.game);
        const next = edit.change === 'law' ? editMixLaw(core) : edit.change === 'level' ? nextMixLevel(core) : undefined;
        if (!next) throw new HttpError(422, 'invalid_edit', 'Здесь можно сменить правило или выбрать другой уровень.');
        return json(res, 200, store.save(user.id, mixRecord(next, meta), draft.id, key));
      }
      if (draft.game.version === 4) {
        const { version: _v, hero: _h, mode: _m, act: _a, law: _l, levelId: _id, ...meta } = draft.game;
        const core = actCore(draft.game);
        const next = edit.change === 'law' ? editActLaw(core) : edit.change === 'level' ? nextActLevel(core) : undefined;
        if (!next) throw new HttpError(422, 'invalid_edit', 'Здесь можно сменить правило или выбрать другой уровень.');
        return json(res, 200, store.save(user.id, actRecord(next, meta), draft.id, key));
      }
      if (edit.change === 'level') throw new HttpError(422, 'invalid_edit', 'Попробуй «Добавь облаков», «Прыгай вдвое выше» или «Сделай проще».');
      const game = playableGame(applyEdit(draft.game, edit));
      if (!game) throw new HttpError(422, 'invalid_edit', 'Попробуй «Добавь облаков», «Прыгай вдвое выше» или «Сделай проще».');
      return json(res, 200, store.save(user.id, game, draft.id, key));
    }
    return missing();
  }

  const server = createServer({ requestTimeout: 8000, headersTimeout: 5000, maxHeaderSize: 8192 }, (req, res) => {
    void handle(req, res).catch(error => {
      if (!req.complete) req.resume();
      if (res.destroyed || res.headersSent) return;
      if (error instanceof HttpError) {
        if(error instanceof PublicationRateError)auditLimit(7);
        if (error.status === 429) res.setHeader('Retry-After', '60');
        return json(res, error.status, { error: error.code, message: error.message });
      }
      console.error('Сервер не смог обработать запрос.');
      return json(res, 500, { error: 'server_error', message: 'Что-то пошло не так. Попробуй ещё раз.' });
    });
  });
  server.once('close',background.stop);
  return server;
}
