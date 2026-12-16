import { AiWorldProviderError, requireAiWorldAttempt, type AiWorldRequest } from './provider.ts';
import { veniceDailyLimit } from './paid-budget.ts';

const veniceEndpoint = 'https://api.venice.ai/api/v1/chat/completions';
const veniceModel = 'deepseek-v4-flash-0731-fast';
const dayMs = 86_400_000;
// Only first-pass game creation opts into the larger slice. Existing
// callers without a timeout keep the previous default (quests/critic too).
export const veniceCreateTimeoutMs = 5_500;
const defaultTimeoutMs = 4_000;
const outputCap = 3000;
const maxResponseBytes = 64 * 1024;

export interface VeniceAiWorldProviderOptions {
  apiKey?: string;
  endpoint?: string;
  model?: string;
  temperature?: number;
  maxCompletionTokens?: number;
  timeoutMs?: number;
  maxRequestsPerDay?: number;
  /** Optional stricter durable allocator. Called once before any provider request. */
  reserve?: (signal: AbortSignal) => boolean | Promise<boolean>;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

function allowedEndpoint(value?: string) {
  try {
    const url = new URL(value ?? veniceEndpoint);
    return url.href === veniceEndpoint ? veniceEndpoint : undefined;
  } catch { return undefined; }
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number) {
  return value !== undefined && Number.isSafeInteger(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function withSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new AiWorldProviderError('timeout'));
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
    void promise.then(
      value => { signal.removeEventListener('abort', stop); resolve(value); },
      error => { signal.removeEventListener('abort', stop); reject(error); },
    );
  });
}

function discard(response: Response) { void response.body?.cancel().catch(() => {}); }

async function parseVenice(response: Response, signal: AbortSignal): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > maxResponseBytes) {
    discard(response);
    throw new AiWorldProviderError('invalid');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw = '';
  let size = 0;
  try {
    for (;;) {
      const part = await withSignal(reader.read(), signal);
      if (part.done) break;
      size += part.value.byteLength;
      if (size > maxResponseBytes) throw new AiWorldProviderError('invalid');
      raw += decoder.decode(part.value, { stream: true });
    }
    const value = JSON.parse(raw + decoder.decode()) as {
      choices?: { finish_reason?: unknown; message?: { content?: unknown; refusal?: unknown } }[];
    };
    const choice = value?.choices?.[0];
    const content = choice?.message?.content;
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) {
      throw new AiWorldProviderError('invalid',undefined,true);
    }
    if (choice?.finish_reason !== 'stop' || typeof content !== 'string') {
      throw new AiWorldProviderError('invalid');
    }
    const result: unknown = JSON.parse(content);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new AiWorldProviderError('invalid');
    return result;
  } catch (error) {
    if (!signal.aborted && error instanceof AiWorldProviderError) throw error;
    throw new AiWorldProviderError(signal.aborted ? 'timeout' : 'invalid');
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function createVeniceAiWorldProvider(options: VeniceAiWorldProviderOptions = {}) {
  const endpoint = allowedEndpoint(options.endpoint);
  const apiKey = options.apiKey?.trim();
  const model = options.model?.trim() || veniceModel;
  const request = options.fetch ?? globalThis.fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = clampInt(options.timeoutMs, 1, veniceCreateTimeoutMs, defaultTimeoutMs);
  const maxTokens = clampInt(options.maxCompletionTokens, 1, outputCap, outputCap);
  const dailyLimit = veniceDailyLimit(options.maxRequestsPerDay);
  const temperature = typeof options.temperature === 'number' && Number.isFinite(options.temperature)
    ? Math.max(0, Math.min(1, options.temperature)) : 0.2;
  let day = -1;
  let spent = 0;
  let cooldownUntil = 0;
  let active = false;
  const retryAfter = (until: number) => Math.min(300, Math.max(1, Math.ceil((until - now()) / 1000)));

  async function requestAiWorld({ text, system, schema, signal: caller, admitAttempt }: AiWorldRequest): Promise<unknown> {
    if (!endpoint || !apiKey || !dailyLimit) throw new AiWorldProviderError('disabled');
    if (!text.trim() || text.length > 1500 || !system.trim() || system.length > 12_000 ||
        !schema || typeof schema !== 'object' || Array.isArray(schema)) throw new AiWorldProviderError('invalid');
    const signal = AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
    if (signal.aborted) throw new AiWorldProviderError('timeout');
    const time = now();
    if (time < cooldownUntil) throw new AiWorldProviderError('rate_limited', retryAfter(cooldownUntil));
    if (active) throw new AiWorldProviderError('rate_limited', 1);
    const today = Math.floor(time / dayMs);
    if (today > day) { day = today; spent = 0; }
    if (spent >= dailyLimit) throw new AiWorldProviderError('rate_limited', retryAfter((day + 1) * dayMs));
    let body: string;
    try {
      body = JSON.stringify({
        model, temperature, max_completion_tokens: maxTokens,
        reasoning: { enabled: false },
        venice_parameters: { disable_thinking: true, include_venice_system_prompt: false },
        response_format: { type: 'json_schema', json_schema: { name: 'game', strict: true, schema } },
        messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
      });
    } catch { throw new AiWorldProviderError('invalid'); }
    if (Buffer.byteLength(body) > 48 * 1024) throw new AiWorldProviderError('invalid');

    active = true;
    try {
      if (options.reserve) {
        // Check before touching the durable quota. A plain, one-shot gate is final here.
        requireAiWorldAttempt(admitAttempt?.available ?? admitAttempt);
        if (!await withSignal(Promise.resolve(options.reserve(signal)), signal)) {
          throw new AiWorldProviderError('rate_limited', 300);
        }
      }
      if (signal.aborted) throw new AiWorldProviderError('timeout');
      const dispatchDay = Math.floor(now() / dayMs);
      if (dispatchDay > day) { day = dispatchDay; spent = 0; }
      if (!options.reserve || admitAttempt?.available) requireAiWorldAttempt(admitAttempt);
      // Count attempts, not successful replies: a timeout can still be billed upstream.
      spent++;
      const pending = request(endpoint, {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey }, body,
      });
      void pending.then(response => { if (signal.aborted) discard(response); }, () => {});
      const response = await withSignal(pending, signal);
      if (response.status === 429 || response.status === 402) {
        discard(response);
        const retry = response.headers.get('retry-after');
        const time = now();
        const delay = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - time : NaN;
        cooldownUntil = time + (Number.isFinite(delay) ? Math.min(3_600_000, Math.max(1000, delay))
          : response.status === 402 ? 300_000 : 15_000);
        throw new AiWorldProviderError('rate_limited', retryAfter(cooldownUntil));
      }
      if (!response.ok) {
        discard(response);
        throw new AiWorldProviderError('upstream');
      }
      return await parseVenice(response, signal);
    } catch (error) {
      if (signal.aborted) throw new AiWorldProviderError('timeout');
      if (error instanceof AiWorldProviderError) throw error;
      throw new AiWorldProviderError('upstream');
    } finally { active = false; }
  }

  return { requestAiWorld };
}
