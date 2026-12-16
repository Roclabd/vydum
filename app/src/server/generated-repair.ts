import { randomUUID } from 'node:crypto';
import type { GeneratedPlanRejectStage } from '../shared/v6/generated-plan.ts';
import type { GeneratedProvider } from './generated-provider.ts';

const MAX_BYTES = 12_288;
const REPAIR_GATE_MS = 15_000;
// Не пересылаем провайдеру его предыдущий ответ или диагностику сервера.
const badJson = 'Первый ответ не удалось прочитать. Собери план заново по исходной идее. Верни только один короткий JSON без разметки.';
const badPlan = 'План не прошёл проверку. Собери заново по исходной идее: проверь допустимые объекты, числа, каждое условие и путь к победе. Не упрощай замысел.';

export type VerifyFailureStage =
  GeneratedPlanRejectStage | 'moderation' | 'renderer' | 'edit_witness' |
  'game_size' | 'storage_proof' | 'verification_error';

export type Verification<T> = { readonly ok:true; readonly compiled:T }
  | { readonly ok:false; readonly stage:VerifyFailureStage };

export type AttemptTrace = Readonly<{run:string;attempt:1|2}>;
type AttemptStage = VerifyFailureStage | 'accepted' | 'json' | 'response_size'
  | 'provider_error' | 'deadline' | 'cancelled' | 'clarify';
type RepairDecision = 'not_needed' | 'eligible' | 'skipped_slow' | 'not_eligible';

export type AttemptReport = AttemptTrace & Readonly<{
  stage:AttemptStage; modelMs:number; verifyMs:number; totalMs:number; repair:RepairDecision;
}>;

type Request<T> = {
  idea:string;
  format:string;
  provider:GeneratedProvider;
  signal:AbortSignal;
  reserve:()=>boolean;
  maxAttempts?:1|2;
  verify:(raw:unknown,idea:string)=>Verification<T>;
  onAttempt?:(report:AttemptReport)=>void;
  // Monotonic time source, also allows the threshold to be tested without delays.
  now?:()=>number;
};

type Result<T> = { compiled:T; calls:1|2 }
  | { reason:'limit'|'unavailable'|'unverified'; calls:0|1|2 };

function decode(text:unknown): {value:unknown} | {stage:'json'|'response_size'} {
  if (typeof text!=='string') return {stage:'json'};
  if (Buffer.byteLength(text)>MAX_BYTES) return {stage:'response_size'};
  try { return {value:JSON.parse(text)}; }
  catch { return {stage:'json'}; }
}

const abortStage = (signal:AbortSignal) =>
  signal.reason instanceof DOMException && signal.reason.name==='TimeoutError' ? 'deadline' : 'cancelled';

/** Общий срок остаётся прежним. После медленной первой попытки не
 * запускаем ремонт и не резервируем второй вызов. */
export async function generateWithRepair<T extends object>(
  {idea,format,provider,signal,reserve,verify,maxAttempts=2,onAttempt,now=()=>performance.now()}:Request<T>,
):Promise<Result<T>> {
  let calls:0|1|2=0;
  let prompt=format;
  const run=onAttempt ? randomUUID() : undefined;
  let stop=()=>{};
  const ended=new Promise<void>(resolve=>{stop=resolve;});
  signal.addEventListener('abort',stop,{once:true});
  try {
    for (const attempt of [1,2] as const) {
      if (attempt>maxAttempts) break;
      if (signal.aborted) return {reason:'unavailable',calls};
      if (!reserve()) return {reason:calls?'unverified':'limit',calls};
      if (signal.aborted) return {reason:'unavailable',calls};
      calls=attempt;

      const trace=run ? {run,attempt} : undefined;
      const start=now();
      let providerDone:number|undefined;
      let stage:AttemptStage='provider_error';
      let repair:RepairDecision='not_eligible';
      try {
        const response=await Promise.race([provider.complete(idea,prompt,signal,trace),ended]);
        providerDone=now();
        if (signal.aborted) {
          stage=abortStage(signal);
          return {reason:'unavailable',calls};
        }
        const decoded=decode(response);
        if ('stage' in decoded) {
          stage=decoded.stage;
        } else {
          const raw=decoded.value;
          const clarified=raw && typeof raw==='object' && 'clarify' in raw && raw.clarify===true;
          if (!provider.compactPlans && clarified) {
            stage='clarify';
            return {reason:'unverified',calls};
          }
          const check=verify(raw,idea);
          if (signal.aborted) {
            stage=abortStage(signal);
            return {reason:'unavailable',calls};
          }
          if (check.ok) {
            stage='accepted';
            repair='not_needed';
            return {compiled:check.compiled,calls};
          }
          stage=clarified ? 'clarify' : check.stage;
        }
        if (attempt===1 && maxAttempts===2) {
          if (now()-start>REPAIR_GATE_MS) {
            repair='skipped_slow';
            return {reason:'unverified',calls};
          }
          repair='eligible';
          prompt=format+'\n'+('stage' in decoded ? badJson : badPlan);
        }
      } catch {
        stage=signal.aborted ? abortStage(signal) : providerDone===undefined ? 'provider_error' : 'verification_error';
        return {reason:'unavailable',calls};
      } finally {
        if (trace) {
          // No prompts, provider output, keys, or error messages in this event.
          const end=now(),model=providerDone??end;
          try {
            onAttempt?.({...trace,stage,repair,modelMs:Math.round(model-start),
              verifyMs:Math.round(end-model),totalMs:Math.round(end-start)});
          } catch { /* Diagnostics cannot change the gameplay outcome. */ }
        }
      }
    }
    return {reason:'unverified',calls};
  } catch {
    return {reason:'unavailable',calls};
  } finally {
    signal.removeEventListener('abort',stop);
  }
}
