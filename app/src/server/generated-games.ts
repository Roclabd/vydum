import { compileGeneratedPlanDetailed, type CompiledGeneratedPlan, generatedPlanFitsIdea, GENERATED_PLAN_FORMAT } from '../shared/v6/generated-plan.ts';
import { proveGeneratedRule } from '../shared/v6/generated-rule-witness.ts';
import { rendererFor } from '../shared/v6/board.ts';
import { safeV6, type Store } from './db.ts';
import type { GeneratedProvider } from './generated-provider.ts';

import { generateWithRepair, type Verification } from './generated-repair.ts';

const CACHE_VERSION = 'vydum-tap-plan-v2';
const MAX_PENDING = 2;

type Verified = CompiledGeneratedPlan;
type Answer = { compiled: Verified; source: 'model' | 'cache'; calls: 0 | 1 | 2; key: string }
  | { reason: 'limit' | 'busy' | 'unavailable' | 'unverified'; calls: 0 | 1 | 2 };

const integers = (value: string | undefined, max: number) => {
  const t = value?.trim() ?? '';
  return /^\d{1,10}$/u.test(t) && Number(t) <= max ? Number(t) : 0;
};

/** All prices in kopeks, not floats. Missing or unknown upper bound means no billable calls. */
export function generatedDailyCap(env: NodeJS.ProcessEnv) {
  const calls = integers(env.VYDUM_GENERATED_DAILY_CALLS, 5_000);
  const budget = integers(env.VYDUM_GENERATED_DAILY_BUDGET_KOPEKS, 10_000_000);
  const maxCost = integers(env.VYDUM_GENERATED_MAX_CALL_KOPEKS, 1_000_000);
  return maxCost > 0 ? Math.min(calls, Math.floor(budget/maxCost)) : 0;
}

const utcDay = () => new Date().toISOString().slice(0,10);
const canonicalIdea = (text:string) => text.normalize('NFC').trim().toLowerCase().replace(/ +/gu, ' ');

export function generatedConditionText(text: string) {
  text = canonicalIdea(text);
  return /(?:^|[^\p{L}])(?:как только|до тех пор|только (?:если|когда|после|после того как)|если|когда|пока не|лишь после|после того как|только тогда)(?=$|[^\p{L}])/iu.test(text)
    || /(?:^|[^\p{L}])после (?:сбора|нажатия|поворота|срабатывания|одного|двух|тр[её]х|[1-9])(?=$|[^\p{L}])/iu.test(text);
}

export function generatedGames(store: Store, provider: GeneratedProvider | undefined, dailyCalls: number, timeoutMs = 8_000, repair = false) {
  const active = new Set<string>();
  const max = Number.isSafeInteger(dailyCalls) && dailyCalls >= 0 ? Math.min(dailyCalls, 5_000) : 0;
  const timeout = Number.isFinite(timeoutMs) ? Math.min(30_000, Math.max(50, Math.trunc(timeoutMs))) : 8_000;

  function verify(raw:unknown,idea:string,strict=false):Verification<Verified> {
    try {
      const first=compileGeneratedPlanDetailed(raw,idea);
      if (first.stage!=='accepted') return {ok:false,stage:first.stage};
      const c=first.compiled;
      if (!generatedPlanFitsIdea(c.plan,idea)) return {ok:false,stage:'intent'};
      if (!safeV6(c.game)) return {ok:false,stage:'moderation'};
      if (rendererFor(c.game)!=='tap') return {ok:false,stage:'renderer'};
      if (strict && !c.details) return {ok:false,stage:'names'};
      if (strict && !proveGeneratedRule(c.game)) return {ok:false,stage:'edit_witness'};
      if (JSON.stringify(c.game).length>4096) return {ok:false,stage:'game_size'};
      return store.proveV6(c.game)?.certificate ? {ok:true,compiled:c} : {ok:false,stage:'storage_proof'};
    } catch { return {ok:false,stage:'verification_error'}; }
  }

  return {
    quota(allowModel: boolean) {
      if (!allowModel || !provider || !max) return { left:0, total:0 };
      try {
        const used = store.generatedTemplates.callsUsed(utcDay());
        return { left:used === undefined ? 0 : Math.max(0,max-used), total:max };
      } catch {
        return { left:0, total:max };
      }
    },
    async propose(idea: string, disconnected: AbortSignal, allowModel = true, maxAttempts?:1|2, onReserved?:()=>void, strict = false): Promise<Answer> {
      // Only exact normalized text is reused. Keep word order, punctuation,
      // signs, numbers and negation. HMAC key is local to this database.
      if (disconnected.aborted || idea.length > 300 || !idea.trim()) return { reason:'unavailable', calls:0 };
      let key: string, cache: Store['generatedTemplates'];
      try {
        cache = store.generatedTemplates;
        key = cache.keyFor((strict ? 'vydum-rules-proof-v1' : CACHE_VERSION) + '\0' + canonicalIdea(idea));
        const known = cache.get(key) ?? (!strict ? cache.get(cache.keyFor('vydum-tap-plan-v1' + '\0' + canonicalIdea(idea))) : undefined);
        if (known) {
          const compiled = verify(known, idea, strict);
          if (compiled.ok) return { compiled:compiled.compiled, source:'cache', calls:0, key };
        }
      } catch {
        // Do not call a paid provider if persistent budget accounting is unavailable.
        return { reason:'unavailable', calls:0 };
      }
      if (!allowModel || !provider) return { reason:'unavailable', calls:0 };
      if (active.has(key) || active.size >= MAX_PENDING) return { reason:'busy', calls:0 };
      active.add(key);
      const signal = AbortSignal.any([disconnected, AbortSignal.timeout(timeout)]);
      try {
        const result = await generateWithRepair({
          idea, format:GENERATED_PLAN_FORMAT + (strict ?
            '\nСделай проверяемый порог: до нужного числа эффекта нет, после он есть. Желательно хотя бы два предмета, чтобы уменьшение порога меняло результат того же хода.' : ''),
          provider, signal, verify:(raw,text)=>verify(raw,text,strict), maxAttempts:maxAttempts ?? (repair ? 2 : 1),
          onAttempt:provider.timing || process.env.VYDUM_GENERATED_TIMING==='on' ?
            report=>console.info(JSON.stringify({phase:'generated-attempt',...report})) : undefined,
          reserve:()=>{
            if (!cache.reserveCall(utcDay(),max)) return false;
            onReserved?.();
            return true;
          },
        });
        if (!('compiled' in result)) return result;
        if (signal.aborted) return { reason:'unavailable', calls:result.calls };
        // Store only the independently verified plan, not the prompt or raw reply.
        if (!cache.put(key,result.compiled.plan)) return { reason:'unavailable', calls:result.calls };
        return { compiled:result.compiled, source:'model', calls:result.calls, key };
      } finally {
        active.delete(key);
      }
    },
  };
}
