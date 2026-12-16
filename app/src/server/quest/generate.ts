import { AiWorldProviderError, type AiWorldRequest } from '../ai-world/provider.ts';
import {
  fallbackQuestBlueprint, questBlueprintResponseSchema, questBlueprintSystemPrompt, validateQuestBlueprint,
  type QuestBlueprint, type QuestLocked,
} from './blueprint.ts';

type Cause = 'unavailable' | 'budget' | 'timeout' | 'invalid';
type Choice = {blueprint: QuestBlueprint; source: 'ai' | 'template'; cause?: Cause};
type Input = {
  provider?: {requestAiWorld(input: AiWorldRequest): Promise<unknown>};
  text: string;
  locked?: QuestLocked;
  signal: AbortSignal;
  deadline: number;
  admitAttempt: NonNullable<AiWorldRequest['admitAttempt']>;
};
const transportMs = 2_800;

/** Model proposes a blueprint once. The caller owns persistence and the full operation deadline. */
export async function chooseQuestBlueprint({provider,text,locked,signal,deadline,admitAttempt: shared}: Input): Promise<Choice | undefined> {
  const local = (cause?: Cause): Choice | undefined => signal.aborted ? undefined : {
    blueprint:fallbackQuestBlueprint(text,locked),source:'template',...(cause ? {cause} : {}),
  };
  if (signal.aborted) return;
  if (!provider) return local('unavailable');
  const expires = Math.min(deadline,Date.now()+transportMs);
  if (!Number.isFinite(expires) || expires <= Date.now()) return local('timeout');
  const hero = locked?.hero ? {name:locked.hero.name,emoji:locked.hero.emoji} : undefined;
  const data = JSON.stringify({idea:text, ...(locked ? {locked:{hero,location:locked.location,goal:locked.goal}} : {})});
  if (data.length > 1500) return local('invalid');

  const transport = new AbortController();
  const active = () => !signal.aborted && !transport.signal.aborted && Date.now() < expires;
  let spent = false;
  const available = () => !spent && active() && shared.available?.() !== false;
  const admitAttempt = Object.assign(() => {
    if (!available() || !shared()) return false;
    spent = true;
    return true;
  },{available});
  let stop!: () => void;
  const ended = new Promise<Choice | undefined>(resolve => {
    stop = () => { transport.abort(); resolve(local('timeout')); };
  });
  const timer = setTimeout(stop,Math.max(1,expires-Date.now()));
  signal.addEventListener('abort',stop,{once:true});
  if (signal.aborted) stop();

  async function request(selected: NonNullable<Input['provider']>): Promise<Choice | undefined> {
    if (!active()) return local('timeout');
    if (!available()) return local('budget');
    try {
      const raw = await selected.requestAiWorld({
        text:data,system:questBlueprintSystemPrompt,schema:questBlueprintResponseSchema,signal:transport.signal,admitAttempt,
      });
      if (!active()) return local('timeout');
      if (!spent) return local('budget');
      const blueprint = validateQuestBlueprint(raw,locked,text);
      if (!active()) return local('timeout');
      return blueprint ? {blueprint,source:'ai'} : local('invalid');
    } catch (error) {
      if (!active() || error instanceof AiWorldProviderError && error.code === 'timeout') return local('timeout');
      if (error instanceof AiWorldProviderError && (error.code === 'rate_limited' || error.code === 'request-budget')) return local('budget');
      if (error instanceof AiWorldProviderError && error.code === 'invalid') return local('invalid');
      return local('unavailable');
    }
  }

  try {
    const chosen = await Promise.race([ended,request(provider)]);
    return signal.aborted ? undefined : chosen;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',stop);
    transport.abort();
  }
}
