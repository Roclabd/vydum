import { z } from 'zod';
import { generateSpace, validSpace } from '../shared/space-gen.ts';
import { spaceSchema, type Space } from '../shared/space.ts';
import { safeText } from './text-policy.ts';

/** Договор для JSON-ответа модели. Любой поставщик использует одну и ту же схему. */
export const spacePlanSchema = z.strictObject({ world: spaceSchema });
type Feedback = 'invalid_json' | 'invalid_world' | 'intent_mismatch';
type SpaceMode = 'economy' | 'creative' | 'auto';
type Answer = { json: string; tokens?: number };
export type SpaceModelRequest = { text: string; seed: number; maxTokens: number; feedback?: Feedback };
export interface SpaceModelProvider {
  name: string;
  /** maxTokens включает весь вызов. Токены учитываются по отчёту поставщика. */
  complete(request: SpaceModelRequest, signal: AbortSignal): Promise<Answer>;
}
type Limits = { attempts: number; tokens: number; timeout: number };
type PlanOptions = { maxAttempts?: number; timeout?: number; signal?: AbortSignal };
type Stats = { calls: number; tokens: number; reported: number; blocked: number; checked: number };
export type SpaceModelResult = {
  world?: Space;
  source: 'model' | 'local';
  stats: Stats;
};
const defaultLimits: Limits = { attempts: 2, tokens: 12000, timeout: 5000 };
const answerLimit = 64 * 1024;
const minTokens = 256;

/** Возвращает управление и при поставщике, который не обработал AbortSignal. */
function complete(provider: SpaceModelProvider, request: SpaceModelRequest, signal: AbortSignal): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => provider.complete(request, signal)).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

function matchesIntent(world: Space, baseline: Space | undefined) {
  return !baseline || (world.theme === baseline.theme && world.hero === baseline.hero && world.move === baseline.move
    && baseline.jobs.every((job) => world.jobs.includes(job))
    && (!baseline.doubleJump||world.doubleJump)
    && (!baseline.items.some(i=>i.kind==='spring')||world.items.some(i=>i.kind==='spring'))
    && (!baseline.night || world.night) && (!baseline.drift || world.drift) && (!baseline.glow || world.glow));
}

export function createSpaceModel(provider: SpaceModelProvider, limits: Partial<Limits> = {}) {
  const limitsSchema = z.strictObject({
    attempts: z.number().int().min(1).max(6),
    tokens: z.number().int().min(minTokens).max(64000),
    timeout: z.number().int().min(1).max(14000),
  });
  const config = limitsSchema.parse({ ...defaultLimits, ...limits });
  return {
    name: provider.name,
    async plan(text: string, seed: number, mode: SpaceMode, options: PlanOptions = {}): Promise<SpaceModelResult> {
      const stats: Stats = { calls: 0, tokens: 0, reported: 0, blocked: 0, checked: 0 };
      if (!text.trim() || text.length > 300 || !safeText(text) || !spaceSchema.shape.seed.safeParse(seed).success) {
        return { source: 'local', stats };
      }
      const local = generateSpace(text, seed, mode);
      const fallback = () => ({ world: local, source: 'local' as const, stats });
      const attempts = Math.min(config.attempts, options.maxAttempts ?? config.attempts);
      if (mode === 'economy' || attempts <= 0 || options.signal?.aborted) return fallback();
      const deadline = AbortSignal.timeout(Math.min(config.timeout, options.timeout ?? config.timeout));
      const signal = options.signal ? AbortSignal.any([deadline, options.signal]) : deadline;

      let feedback: Feedback | undefined;
      let budget = config.tokens;
      for (let attempt = 0; attempt < attempts && !signal.aborted; attempt++) {
        if (budget < minTokens) {
          stats.blocked++;
          break;
        }
        stats.calls++;
        let answer: Answer;
        try {
          answer = await complete(provider, { text, seed, maxTokens: budget, feedback }, signal);
        } catch {
          // При сбое после отправки расход неизвестен. Лимит защищает даже от платного запроса без ответа.
          stats.blocked++;
          break;
        }
        const reported = Number.isSafeInteger(answer?.tokens) && answer.tokens! > 0;
        const used = reported ? answer.tokens! : budget;
        if (reported) stats.tokens += used;
        stats.reported += Number(reported);
        budget -= used;
        if (budget < 0) {
          stats.blocked++;
          break;
        }
        if (typeof answer?.json !== 'string' || Buffer.byteLength(answer.json) > answerLimit) {
          feedback = 'invalid_json';
          continue;
        }
        let value: unknown;
        try {
          value = JSON.parse(answer.json);
        } catch {
          feedback = 'invalid_json';
          continue;
        }
        const plan = spacePlanSchema.safeParse(value);
        if (plan.success) stats.checked++;
        if (!plan.success || plan.data.world.seed !== seed || !validSpace(plan.data.world)) {
          feedback = 'invalid_world';
          continue;
        }
        if (!matchesIntent(plan.data.world, local)) {
          feedback = 'intent_mismatch';
          continue;
        }
        return { world: plan.data.world, source: 'model', stats };
      }
      return fallback();
    },
  };
}
export type SpaceModel = ReturnType<typeof createSpaceModel>;
