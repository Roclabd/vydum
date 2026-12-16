import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z, type ZodType } from 'zod';
import { HttpError } from '../errors.ts';
import { requireSafeText, safeText } from '../moderation.ts';
import { safeWorldTargets } from '../text-policy.ts';
import type { AiWorld, CompiledWorld } from '../../shared/ai-world/engine.ts';
import { AiWorldProviderError, createAiWorldProvider } from './provider.ts';
import { aiWorldSystemPrompt, aiWorldEditSystemPrompt, aiWorldEditContext, aiWorldEditInstructions, buildAiWorld, editAiWorld, normalizeAiWorldProviderPlan, type AiWorldBuildResult } from './plan.ts';
import { aiWorldCollectLightHint, validateAiWorldIntent } from './semantics.ts';
import { buildPairedGate, pairedGatePrompt, pairedGateRequested, pairedGateResponseSchema, pairedGateSupported } from './paired-gate.ts';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';
import { locateCollectMacro } from './collect-macro.ts';
import { aiWorldProviderSchema, matchesExplicitAiWorldHero } from './hero-label.ts';
import { verifyExplicitAutoCollect } from './collect-proof.ts';
import { aiWorldZoneHint } from './zone-hint.ts';
import { missingRemovalPrerequisite } from './missing-removal.ts';
import { normalizeDuplicateAiWorldThings } from './duplicate-things.ts';
import { describeAiWorldForCritic, aiWorldUnderstanding } from './understanding.ts';
import type { reviewAiWorld, CriticCategory } from './critic.ts';
import { aiWorldOrderedTouchHint } from './ordered-touch-hint.ts';
import { verifyExplicitTouchLoss } from './touch-loss.ts';
import { verifyExplicitTouchFinishEdit } from './edit-finish.ts';
import { verifyExplicitReadyCountEdit } from './edit-ready.ts';
import { verifyExplicitOrderedTouch } from './ordered-touch-proof.ts';
import { createAiWorldAttempts } from './attempts.ts';
import { AI_WORLD_REQUEST_ALIASES, type GenerationReceipt, type openAiWorldStore } from './store.ts';
import { AiWorldQueueTimeout, createAiWorldQueue } from './queue.ts';

export type AiWorldObservation = { stage:'accepted'|'provider'|'schema'|'intent'|'moderation'|'timeout'|'cached'|'repair'; detail?:string; elapsedMs:number };
export type AiWorldObserver = (observation:AiWorldObservation)=>void;
export type AiWorldProvider = Pick<ReturnType<typeof createAiWorldProvider>, 'requestAiWorld'>;
export type AiWorldCritic = (input: Omit<Parameters<typeof reviewAiWorld>[0],'provider'>) => ReturnType<typeof reviewAiWorld>;
type WorldStore = ReturnType<typeof openAiWorldStore<CompiledWorld>>;
type User = { id: string; nickname: string };
type Generation = {
  key: string;
  started: number;
  deadline: number;
  disconnected: AbortController;
  waiters: Map<ServerResponse, () => void>;
  promise: Promise<AiWorld | undefined>;
};
type Draft = ReturnType<WorldStore['create']>;
type PersistGeneration = (world: AiWorld, key: string, receipt: GenerationReceipt) => Draft;
type GenerationOperation = {
  hash: string; generation: Generation; waiters: number; key: string; aliases: Set<string>;
  result?: { draft: Draft } | { error: unknown };
};
type RouteContext = {
  req: IncomingMessage; res: ServerResponse; path: string; method: string | undefined; user?: User | undefined;
  read: <T>(req: IncomingMessage, schema: ZodType<T>, cap?: number) => Promise<T>;
  respond: (res: ServerResponse, status: number, body: object) => void;
  requireId: (id: unknown) => string;
  scope: (text: string) => void;
  rate: (key: string, limit: number, period: number) => void;
  clientIp?: string;
  auditBlock?: (rule: 6) => void;
  isQuestScene?: (owner:string,id:string)=>boolean;
};

const ideaSchema = z.strictObject({ text: z.string().trim().min(2).max(280) });
const cafeShowcase = /^дракон развозит мороженое по островам(?: и замораживает воду)?$/iu;
function isCafeShowcase(text: string) {
  return cafeShowcase.test(text.normalize('NFC').replace(/\s+/gu,' ').trim().replace(/[.!?…]+$/u,'').trim());
}
const turn = z.number().int().min(0).max(100_000);
const moveSchema = z.strictObject({ turn, direction: z.enum(['U', 'D', 'L', 'R']) });
const turnSchema = z.strictObject({ turn });
const editSchema = ideaSchema.extend({ turn });
const empty = z.strictObject({});
const publicPath = /^\/api\/ai-world-publications\/([a-f0-9-]+)(?:\/(copy))?$/i;
const draftPath = /^\/api\/ai-worlds\/([a-f0-9-]+)(?:\/(move|undo|reset|edit|publish))?$/i;
const version = 'ai-world-plan-v6';
const cacheMax = 48;
const cacheTtlMs = 20 * 60_000;
const budgetMs = 11_750;
const proofReserveMs = 1_200;
const minimumQueueRunMs = 3_500 + proofReserveMs;
const maxGenerations = 8; // One running plus seven waiting.
const ideasPerMinute = 10;
const ideasPerAddress = 40;
const generationHash = (text: string, target?: string, turn?: number) =>
  createHash('sha256').update(JSON.stringify([target ?? null,turn ?? null,text])).digest('hex');

function rateAiWorldIdea(rate: RouteContext['rate'], userId: string, clientIp?: string) {
  try { rate('ai-world-generation:' + userId,ideasPerMinute,60_000); }
  catch (error) {
    if (!(error instanceof HttpError) || error.status !== 429) throw error;
    throw new HttpError(429,'ai_world_rate_limit',`Не больше ${ideasPerMinute} запросов к ИИ в минуту. Твоя идея осталась. Попробуй через минуту.`);
  }
  if (!clientIp) return;
  try { rate('ai-world-generation-ip:' + clientIp,ideasPerAddress,60_000); }
  catch (error) {
    if (!(error instanceof HttpError) || error.status !== 429) throw error;
    throw new HttpError(429,'ai_world_rate_limit','Сейчас слишком много идей с одного адреса. Твоя идея осталась. Попробуй через минуту.');
  }
}

function connected(res: ServerResponse) {
  return !res.destroyed && !res.socket?.destroyed;
}

function gone(): never {
  throw new HttpError(404, 'not_found', 'Игра недоступна.');
}
function unavailable(): never {
  throw new HttpError(503, 'ai_world_unavailable', 'Сейчас не получилось собрать игру. Твоя идея осталась.');
}
function noWorld(): never {
  throw new HttpError(422, 'ai_world_unverified', 'Не получилось проверить игру с этим правилом. Можно уточнить идею или выбрать готовую игру.');
}
function busy(auditBlock?: RouteContext['auditBlock']): never {
  try { auditBlock?.(6); } catch { /* Audit cannot affect gameplay. */ }
  throw new HttpError(429, 'ai_world_busy', 'ИИ сейчас занят. Твоя идея осталась: можно выбрать готовую игру или попробовать чуть позже.');
}
function safeWorld(world: AiWorld) {
  const kinds = Object.values(world.kinds);
  const values = [world.title, world.goal, world.hero.name, ...kinds.map(k => k.name), ...world.rules.map(r => r.say ?? '')];
  return isAiWorldGlyph(world.hero.emoji) && kinds.every(k=>isAiWorldGlyph(k.emoji)) &&
    values.every(value => !value || safeText(value)) && safeText(values.filter(Boolean).join(' ')) && safeWorldTargets(world);
}
function errorForProvider(error: unknown): never {
  if (error instanceof AiWorldProviderError) {
    if (error.code === 'rate_limited') return busy();
    if (error.code === 'request-budget') throw new HttpError(503, 'ai_world_provider_budget', 'Модель не смогла обработать эту идею целиком. Твоя идея осталась.');
    if (error.code === 'timeout') throw new HttpError(504, 'ai_world_timeout', 'Проверка заняла слишком долго. Твоя идея осталась.');
    if (error.code === 'invalid') return noWorld();
  }
  return unavailable();
}

const reviewRepair: Record<CriticCategory,string> = {
  hero:'hero', object:'critic-objects', number:'number', order:'order', negation:'negation',
  trigger:'trigger', effect:'critic-effect', victory:'critic-win',
};

function strictlyReviewed(opinion: Awaited<ReturnType<AiWorldCritic>> | undefined) {
  if (!opinion || !Array.isArray(opinion.categories)) return;
  if (opinion.verdict === 'match') return opinion.categories.length === 0 ? [] : undefined;
  if (opinion.verdict !== 'mismatch' || opinion.categories.length < 1 ||
      opinion.categories.length > Object.keys(reviewRepair).length ||
      !opinion.categories.every(category=>typeof category==='string' && Object.hasOwn(reviewRepair,category)) ||
      new Set(opinion.categories).size !== opinion.categories.length) return;
  return opinion.categories.map(category=>reviewRepair[category]);
}

async function boundedReview(critic: AiWorldCritic, input: Parameters<AiWorldCritic>[0]) {
  const ms = Math.min(1750,input.deadline-Date.now());
  if (input.signal.aborted || ms < 1) return;
  const signal = AbortSignal.any([input.signal,AbortSignal.timeout(ms)]);
  const available = () => !signal.aborted && (input.admitAttempt.available?.() ?? true);
  const admitAttempt = Object.assign(() => available() && input.admitAttempt(), { available });
  let stop = () => {};
  const ended = new Promise<undefined>(resolve=>{stop=()=>resolve(undefined);});
  signal.addEventListener('abort',stop,{once:true});
  if (signal.aborted) stop();
  try { return await Promise.race([ended,critic({...input,signal,admitAttempt})]); }
  catch { return; }
  finally {signal.removeEventListener('abort',stop);}
}

function authorView(draft: Draft): Draft & {understanding?: string[]} {
  if (draft.copyCredit && !draft.parentId) return draft; // Fresh copy only; a subsequent own edit is a new authored draft.
  try {
    const understanding = aiWorldUnderstanding(draft.world);
    return understanding.length ? {...draft,understanding} : draft;
  } catch { return draft; }
}

export function aiWorldRoutes(store: () => WorldStore, provider?: AiWorldProvider, observe?:AiWorldObserver, critic?:AiWorldCritic,
  art?:{attach:(id:string,world:AiWorld)=>void}) {
  function report(stage:AiWorldObservation['stage'], started:number, detail?:string) {
    // The local diagnostic channel records only fixed stages/reasons and timings.
    try { observe?.({ stage, elapsedMs: Math.max(0,Date.now()-started),
      ...(/^[a-z0-9-]{1,32}$/.test(detail ?? '') ? {detail} : {}) }); } catch { /* Diagnostics cannot affect gameplay. */ }
  }
  const cache = new Map<string,{ value: AiWorld; expires: number }>();
  const pending = new Map<string,Generation>();
  const ownerOperations = new Map<string,GenerationOperation>();
  const queue = createAiWorldQueue<AiWorld | undefined>(maxGenerations,minimumQueueRunMs);

  function hasWaiters(generation: Generation) {
    // The socket may already be destroyed while the response 'close' is queued.
    for (const [res, leave] of generation.waiters) if (!connected(res)) leave();
    return generation.waiters.size > 0;
  }

  async function generate(text: string, base: AiWorld | undefined, generation: Generation): Promise<AiWorld | undefined> {
    if (!hasWaiters(generation)) return;
    const paired = !base && pairedGateRequested(text);
    if (paired && (process.env.VYDUM_AI_WORLD_PAIR_GATE !== 'on' || !pairedGateSupported(text))) return noWorld();
    if (base?.rules.some(rule => rule.if.some(condition => condition.startsWith('pair ')))) return noWorld();
    if (!provider) return unavailable();
    const {started,deadline} = generation;
    const anchors = !base ? locateCollectMacro(text) : undefined;
    const providerDeadline = deadline - proofReserveMs;
    const signal = AbortSignal.any([generation.disconnected.signal, AbortSignal.timeout(Math.max(0,providerDeadline-Date.now()))]);
    const attempts = createAiWorldAttempts({ deadline: providerDeadline, signal });
    let reviewSends = 0;
    const reviewAvailable = () => hasWaiters(generation) && !generation.disconnected.signal.aborted &&
      reviewSends < 2 && deadline - Date.now() >= 350;
    const admitReview = Object.assign(() => {
      if (!reviewAvailable()) return false;
      reviewSends++;
      return true;
    }, { available: reviewAvailable });
    const admitAttempt = Object.assign(
      () => hasWaiters(generation) && attempts.admitAttempt(),
      { available: () => hasWaiters(generation) && attempts.admitAttempt.available() },
    );
    return (async () => {
      const anchoredHelp = anchors
        ? '\nВо фразе подтверждён поддерживаемый класс: собрать указанный вид предметов, затем автоматически изменить другой вид. ' +
          'Это реализуется touch + remove_it, затем after_move с none_left и turn_all с видимым результатом to — {name,emoji,body}. ' +
          'Назови героя словами ребёнка (не техническим id). Сигнал неподдерживаемой идеи не нужен только из-за этого класса.'
        : '';
      const zoneHelp = base ? '' : aiWorldZoneHint(text);
      const orderHelp = base ? '' : aiWorldOrderedTouchHint(text);
      const groundedHelp = anchoredHelp + zoneHelp + orderHelp + (base ? '' : aiWorldCollectLightHint(text));
      const groundedUnsupported = zoneHelp ? 'zone' : orderHelp ? true : anchors ? 'auto-collect' : false;
      const system = paired ? pairedGatePrompt : base ? aiWorldEditSystemPrompt + '\n' + aiWorldEditInstructions +
        '\nКанонический текущий мир: ' + JSON.stringify(aiWorldEditContext(base)) : aiWorldSystemPrompt + groundedHelp;
      const schema = paired ? pairedGateResponseSchema : aiWorldProviderSchema(text,Boolean(base));
      let repair = '';
      for (let pass = 0; pass < 2; pass++) {
        if (!hasWaiters(generation)) return;
        let reply: unknown;
        try {
          reply = await provider.requestAiWorld({
            text, system: system + (repair ? '\n' + repair : ''), schema, signal,
            admitAttempt, correction: pass > 0,
          });
        } catch (error) {
          if (!hasWaiters(generation)) return;
          report('provider',started,error instanceof AiWorldProviderError ? error.code : 'upstream');
          return errorForProvider(error);
        }
        if (!hasWaiters(generation)) return;
        if (Date.now() >= deadline) {
          report('timeout',started);
          throw new HttpError(504, 'ai_world_timeout', 'Проверка заняла слишком долго. Твоя идея осталась.');
        }
        const providerPlan = paired ? reply : normalizeAiWorldProviderPlan(reply);
        const duplicate = (base || paired) ? {raw: providerPlan, reason: undefined, path: undefined} : normalizeDuplicateAiWorldThings(providerPlan);
        const raw = duplicate.raw;
        const result: AiWorldBuildResult = duplicate.reason ? {ok:false,reason:duplicate.reason}
          : paired ? buildPairedGate(raw,text,Math.min(deadline,Date.now()+780))
          : base ? editAiWorld(raw, base, { deadline }) : buildAiWorld(raw, { deadline });
        if (result.ok && !safeWorld(result.world)) { report('moderation',started); return noWorld(); }
        const intent = result.ok ? paired ? {ok:true as const} :
          validateAiWorldIntent(text, raw, {world:result.world,solution:result.solution,deadline}) : undefined;
        const literalHeroMismatch = result.ok && !base && !matchesExplicitAiWorldHero(text,result.world.hero.name);
        const explicitFailure = literalHeroMismatch ? 'hero' : !paired && result.ok && intent?.ok ?
          (anchors ? verifyExplicitAutoCollect(anchors,result) : undefined) ??
          verifyExplicitTouchLoss(text,result,deadline) ??
            (base ? verifyExplicitTouchFinishEdit(text,base,result,deadline) ??
              verifyExplicitReadyCountEdit(text,base,result,deadline) : verifyExplicitOrderedTouch(text,result)) : undefined;
        let reviewFailures: string[] = [];
        if (result.ok && intent?.ok && !explicitFailure && critic) {
          const opinion = await boundedReview(critic,{
            idea:text,recap:describeAiWorldForCritic(result.world,result.solution),
            signal:generation.disconnected.signal,deadline,admitAttempt:admitReview,
          });
          if (!hasWaiters(generation)) return;
          const checked = strictlyReviewed(opinion);
          if (!checked) {
            report('intent',started,'critic-uncertain');
            return noWorld();
          }
          reviewFailures = checked;
          if (reviewFailures.length) report('intent',started,'critic-mismatch');
        }
        if (result.ok && intent?.ok && !explicitFailure && !reviewFailures.length) {
          if (Date.now() >= deadline) {
            report('timeout',started);
            throw new HttpError(504, 'ai_world_timeout', 'Проверка заняла слишком долго. Твоя идея осталась.');
          }
          if (cache.size >= cacheMax) cache.delete(cache.keys().next().value!);
          cache.set(generation.key,{ value: structuredClone(result.world), expires: Date.now() + cacheTtlMs });
          report('accepted',started);
          return result.world;
        }
        const reason = !result.ok ? (result.reason === 'unsolvable' ? missingRemovalPrerequisite(raw) ?? result.reason : result.reason)
          : intent && !intent.ok ? intent.reason : explicitFailure ?? reviewFailures[0] ?? 'schema';
        const stage = result.ok ? 'intent' : 'schema';
        report(stage,started,reason);
        const hint = pass === 0 ? attempts.repairHint(reason,reply,{groundedUnsupported,path:duplicate.path,related:reviewFailures.slice(1)}) : undefined;
        if (!hint) return noWorld();
        repair = hint;
        report('repair',started,reason);
      }
      return noWorld();
    })();
  }

  async function generationForRequest(res: ServerResponse, owner: string, key: string, hash: string, text: string,
    admit: () => void, persist: PersistGeneration, auditBlock?: RouteContext['auditBlock'], base?: AiWorld) {
    if (!connected(res)) return;
    if (!provider) return unavailable();
    const previous = ownerOperations.get(owner);
    if (previous) hasWaiters(previous.generation);
    let active = ownerOperations.get(owner);
    if (active) {
      if (active.hash !== hash) {
        if (active.aliases.has(key)) throw new HttpError(409, 'ai_world_conflict', 'Запрос уже использован для другой версии.');
        return busy(auditBlock);
      }
      if (active.waiters >= AI_WORLD_REQUEST_ALIASES ||
          !active.aliases.has(key) && active.aliases.size >= AI_WORLD_REQUEST_ALIASES) return busy(auditBlock);
      active.aliases.add(key);
    }
    if (!active) {
      const cacheInput = [version,text.normalize('NFC').replace(/\s+/gu,' ').trim(),base ?? null];
      if (!base && pairedGateRequested(text)) cacheInput.push(process.env.VYDUM_AI_WORLD_PAIR_GATE === 'on' ? 'paired-gate-v1' : 'paired-gate-off');
      const cacheKey = createHash('sha256').update(JSON.stringify(cacheInput)).digest('hex');
      const started = Date.now();
      const saved = cache.get(cacheKey);
      if (saved && saved.expires > started) {
        admit();
        report('cached',started);
        return { status: 201, draft: persist(structuredClone(saved.value),key,{hash,aliases:[]}) };
      }
      cache.delete(cacheKey);
      let generation = pending.get(cacheKey);
      if (generation && !hasWaiters(generation)) generation = undefined;
      if (!generation && !queue.hasRoom()) return busy(auditBlock);
      admit();
      if (!generation) {
        let result!: Generation['promise'];
        const shared: Generation = {
          key: cacheKey, started, deadline:started+budgetMs, disconnected: new AbortController(), waiters: new Map(),
          get promise() { return result; },
        };
        const scheduled = queue.enqueue(shared.deadline,shared.disconnected,() => generate(text,base,shared));
        if (!scheduled) return busy(auditBlock);
        result = scheduled.catch(error => {
          if (!(error instanceof AiWorldQueueTimeout)) throw error;
          report('timeout',started,error.phase);
          throw new HttpError(504,'ai_world_timeout',error.phase === 'waiting'
            ? 'ИИ не успел начать. Твоя идея осталась: выбери готовую игру или попробуй ещё раз.'
            : 'Проверка заняла слишком долго. Твоя идея осталась.');
        }).finally(() => {
          if (pending.get(cacheKey) === shared) pending.delete(cacheKey);
        });
        pending.set(cacheKey,shared);
        generation = shared;
      }
      active = { hash, generation, waiters: 0, key, aliases:new Set([key]) };
      ownerOperations.set(owner,active);
    }
    const operation = active;
    const generation = operation.generation;
    ++operation.waiters;
    let cancel!: () => void;
    const closed = new Promise<undefined>(resolve => { cancel = () => resolve(undefined); });
    const leave = () => {
      res.off('close',leave);
      if (!generation.waiters.delete(res)) return;
      cancel();
      if (--operation.waiters === 0 && ownerOperations.get(owner) === operation) ownerOperations.delete(owner);
      if (!generation.waiters.size && pending.get(generation.key) === generation) {
        pending.delete(generation.key);
        generation.disconnected.abort();
      }
    };
    generation.waiters.set(res,leave);
    res.once('close',leave);
    try {
      const world = await Promise.race([generation.promise,closed]);
      if (!world || !connected(res)) return;
      if (operation.result) {
        if ('error' in operation.result) throw operation.result.error;
        return { status: 200, draft: operation.result.draft };
      }
      try {
        const draft = persist(structuredClone(world),operation.key,{hash,aliases:[...operation.aliases]});
        operation.result = {draft};
        return { status: 201, draft };
      } catch (error) {
        operation.result = {error};
        throw error;
      }
    } finally { leave(); }
  }

  return async ({req,res,path,method,user,read,respond,requireId,scope,rate,clientIp,auditBlock,isQuestScene}: RouteContext): Promise<boolean> => {
    if (!(path === '/api/ai-worlds' || path.startsWith('/api/ai-worlds/') || path === '/api/ai-world-publications' || path.startsWith('/api/ai-world-publications/'))) return false;
    const worlds = store();
    const send = (status: number, body: object) => respond(res,status,body);
    const pub = publicPath.exec(path);
    if (method === 'GET' && path === '/api/ai-world-publications') {
      send(200,{ games: worlds.listPublic() }); return true;
    }
    if (method === 'GET' && pub && !pub[2]) {
      send(200,worlds.getPublic(requireId(pub[1])) ?? gone()); return true;
    }
    if (!user) throw new HttpError(401, 'session_required', 'Сначала придумай себе псевдоним.');
    const userId = user.id;
    const idempotency = () => requireId(req.headers['idempotency-key']);
    const admit = () => rateAiWorldIdea(rate,userId,clientIp);
    if (path === '/api/ai-worlds') {
      if (method === 'GET') { send(200,{ drafts: worlds.listDrafts(userId).filter(d=>!isQuestScene?.(userId,d.id)) }); return true; }
      if (method === 'POST') {
        const { text } = await read(req,ideaSchema,2048);
        requireSafeText(text); scope(text);
        if (isCafeShowcase(text)) {
          throw new HttpError(409,'ai_world_local_cafe','Эта идея открывает «Кафе дракона» без ИИ.');
        }
        const key = idempotency(), hash = generationHash(text);
        const previous = worlds.prior(userId,key,undefined,hash);
        if (previous) { send(200,{...authorView(previous),source:'ai'}); return true; }
        const result = await generationForRequest(res,userId,key,hash,text,admit,
          (world,primary,receipt) => worlds.create(userId,world,primary,receipt),auditBlock);
        if (result && connected(res)) {
          send(result.status,{...authorView(result.draft),source:'ai'});
          if(result.status===201)try{art?.attach(result.draft.id,result.draft.world);}catch{/* Game already opened. */}
        }
        return true;
      }
    }
    if (pub) {
      const id = requireId(pub[1]);
      if (method === 'POST' && pub[2] === 'copy') {
        rate('ai-world-copy:' + userId,15,60_000);
        await read(req,empty,1024);
        send(201,worlds.copy(userId,id,user.nickname,idempotency())); return true;
      }
      if (method === 'DELETE' && !pub[2]) {
        rate('ai-world-withdraw:' + userId,15,60_000);
        if (!worlds.withdraw(userId,id)) return gone();
        send(200,{ removed: true }); return true;
      }
    }
    const route = draftPath.exec(path);
    if (route) {
      const id = requireId(route[1]);
      if (!route[2] && method === 'GET') { send(200,authorView(worlds.getDraft(userId,id) ?? gone())); return true; }
      if (method === 'POST') {
        if (route[2] === 'move') {
          rate('ai-world-action:' + userId,150,60_000);
          const input = await read(req,moveSchema,1024);
          send(200,worlds.move(userId,id,input.turn,input.direction)); return true;
        }
        if (route[2] === 'undo' || route[2] === 'reset') {
          rate('ai-world-action:' + userId,150,60_000);
          const input = await read(req,turnSchema,1024);
          send(200,worlds[route[2]](userId,id,input.turn)); return true;
        }
        if (route[2] === 'edit') {
          if(isQuestScene?.(userId,id)) throw new HttpError(409,'quest_edit_full','Открой приключение и измени квест целиком.');
          const input = await read(req,editSchema,2048);
          requireSafeText(input.text); scope(input.text);
          const key = idempotency(), hash = generationHash(input.text,id,input.turn);
          const base = worlds.getDraft(userId,id) ?? gone();
          const previous = worlds.prior(userId,key,id,hash);
          if (previous) { send(200,authorView(previous)); return true; }
          if (base.turn !== input.turn) throw new HttpError(409, 'ai_world_conflict', 'Игра изменилась. Открой её заново.');
          const result = await generationForRequest(res,userId,key,hash,input.text,admit,
            (world,primary,receipt) => worlds.edit(userId,id,input.turn,world,primary,receipt),auditBlock,base.world);
          if (result && connected(res)) send(result.status,authorView(result.draft));
          return true;
        }
        if (route[2] === 'publish') {
          if(isQuestScene?.(userId,id)) {
            throw new HttpError(409,'quest_publish_full','Выиграй в трёх сценах и опубликуй приключение целиком.');
          }
          await read(req,empty,1024);
          send(201,worlds.publish(userId,id,user.nickname,idempotency())); return true;
        }
      }
    }
    return gone();
  };
}
