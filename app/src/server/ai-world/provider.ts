const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const defaultModel = 'openai/gpt-oss-120b';
const providerBudgetMs = 10_500; // Leave 1.5 s of the caller's 12 s budget for local proof.
const maxQueued = 2;
const maxResponseBytes = 64 * 1024;
const defaultCooldownSeconds = 15;
const maxCompletionTokens = 3000;
// Do not dispatch a much shorter response just to fit a large scene into one request.
const minFittedCompletionTokens = 1500;
const inputTokenEstimate = (bytes: number) => Math.ceil(bytes / 2);
const quotaWindowMs = 60_000;

type FailureCode = 'disabled' | 'rate_limited' | 'request-budget' | 'upstream' | 'timeout' | 'invalid';

export class AiWorldProviderError extends Error {
  readonly code: FailureCode;
  readonly retryAfterSeconds?: number;
  readonly noFallback: boolean;

  constructor(code: FailureCode, retryAfterSeconds?: number, noFallback = false) {
    super(code);
    this.name = 'AiWorldProviderError';
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
    this.noFallback = noFallback;
  }
}

export interface AiWorldProviderOptions {
  apiKey?: string;
  model?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  tokensPerMinute?: number;
  fitCompletionToMinuteBudget?: boolean;
  now?: () => number;
}

export interface AiWorldRequest {
  text: string;
  system: string;
  schema: object;
  signal: AbortSignal;
  correction?: boolean;
  /** Shared by primary, fallback and correction. A preflight does not spend an attempt. */
  admitAttempt?: (() => boolean) & { available?: () => boolean };
}

export function requireAiWorldAttempt(admit?: () => boolean) {
  if (admit && !admit()) throw new AiWorldProviderError('rate_limited', 1);
}

function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new AiWorldProviderError('timeout'));
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    // Observe both outcomes even if cancellation has already been reported.
    operation.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function releaseBody(response: Response) {
  void response.body?.cancel().catch(() => {});
}

async function parseOutput(response: Response, signal: AbortSignal, usage: (tokens: number) => void): Promise<unknown> {
  if (!response.body) throw new AiWorldProviderError('invalid');
  const contentLength = response.headers.get('content-length');
  if (contentLength !== null && Number(contentLength) > maxResponseBytes) {
    releaseBody(response);
    throw new AiWorldProviderError('invalid');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw = '';
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      used += value.byteLength;
      if (used > maxResponseBytes) throw new AiWorldProviderError('invalid');
      raw += decoder.decode(value, { stream: true });
    }
    const envelope = JSON.parse(raw + decoder.decode()) as {
      choices?: { finish_reason?: unknown; message?: { content?: unknown; refusal?: unknown } }[];
      usage?: { total_tokens?: unknown };
    };
    const tokens = envelope?.usage?.total_tokens;
    if (typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens > 0) usage(tokens);
    const choice = envelope?.choices?.[0];
    const content = choice?.message?.content;
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) {
      throw new AiWorldProviderError('invalid',undefined,true);
    }
    if (choice?.finish_reason !== 'stop' || typeof content !== 'string') {
      throw new AiWorldProviderError('invalid');
    }
    const value: unknown = JSON.parse(content);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AiWorldProviderError('invalid');
    return value;
  } catch (error) {
    if (!signal.aborted && error instanceof AiWorldProviderError) throw error;
    throw new AiWorldProviderError(signal.aborted ? 'timeout' : 'invalid');
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

type Waiter = {
  grant: () => void;
  reject: (error: AiWorldProviderError) => void;
};

export function createAiWorldProvider(options: AiWorldProviderOptions = {}) {
  const request = options.fetch ?? globalThis.fetch;
  const key = options.apiKey?.trim();
  const model = options.model?.trim() || defaultModel;
  const timeoutMs = options.timeoutMs === undefined || !Number.isFinite(options.timeoutMs)
    ? providerBudgetMs : Math.max(1, Math.min(providerBudgetMs, Math.trunc(options.timeoutMs)));
  const queue: Waiter[] = [];
  const now = options.now ?? Date.now;
  const tokensPerMinute = options.tokensPerMinute === undefined ? undefined
    : Number.isSafeInteger(options.tokensPerMinute) && options.tokensPerMinute >= 0 ? options.tokensPerMinute : 0;
  const reservations: { at: number; tokens: number }[] = [];

  function reserve(bytes: number, completionTokens: number) {
    if (tokensPerMinute === undefined) return undefined;
    // Intentionally charge the entire JSON payload (including schema/format overhead).
    // We do not have the provider tokenizer here; valid usage can adjust the estimate in either direction.
    const estimate = inputTokenEstimate(bytes) + completionTokens;
    const at = now();
    while (reservations[0] && at - reservations[0].at >= quotaWindowMs) reservations.shift();
    let used = reservations.reduce((sum, item) => sum + item.tokens, 0);
    if (used + estimate > tokensPerMinute) {
      let retry = quotaWindowMs;
      for (const item of reservations) {
        used -= item.tokens;
        if (used + estimate <= tokensPerMinute) {
          retry = item.at + quotaWindowMs - at;
          break;
        }
      }
      throw new AiWorldProviderError('rate_limited', Math.max(1, Math.min(60, Math.ceil(retry / 1000))));
    }
    return { at, tokens: estimate };
  }
  let active = false;
  let cooldownUntil = 0;
  const retrySeconds = () => Math.min(300, Math.max(1, Math.ceil((cooldownUntil - now()) / 1000)));
  const limited = () => new AiWorldProviderError('rate_limited', retrySeconds());

  function enterCooldown(value: string | null) {
    const time = now();
    const requestedMs = value && /^\d+$/.test(value) ? Number(value) * 1000
      : value ? Date.parse(value) - time : NaN;
    // Keep service back-pressure, without accepting an unbounded or zero retry delay.
    const ms = Number.isFinite(requestedMs)
      ? Math.min(3_600_000, Math.max(1_000, requestedMs)) : defaultCooldownSeconds * 1000;
    cooldownUntil = Math.max(cooldownUntil, time + ms);
    for (const waiter of queue.splice(0)) waiter.reject(limited());
  }

  function slot(signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new AiWorldProviderError('timeout'));
    if (now() < cooldownUntil) return Promise.reject(limited());
    if (!active) {
      active = true;
      return Promise.resolve();
    }
    if (queue.length >= maxQueued) return Promise.reject(new AiWorldProviderError('rate_limited', 1));
    return new Promise((resolve, reject) => {
      const abort = () => {
        const index = queue.indexOf(waiter);
        if (index >= 0) queue.splice(index, 1);
        waiter.reject(new AiWorldProviderError('timeout'));
      };
      const waiter: Waiter = {
        grant() { signal.removeEventListener('abort', abort); resolve(); },
        reject(error) { signal.removeEventListener('abort', abort); reject(error); },
      };
      queue.push(waiter);
      signal.addEventListener('abort', abort, { once: true });
    });
  }

  function releaseSlot() {
    const next = queue.shift();
    if (next) next.grant();
    else active = false;
  }

  async function requestAiWorld({ text, system, schema, signal: parent, admitAttempt }: AiWorldRequest): Promise<unknown> {
    if (!key) throw new AiWorldProviderError('disabled');
    const signal = AbortSignal.any([parent, AbortSignal.timeout(timeoutMs)]);
    if (!text.trim() || text.length > 1500 || !system.trim() || system.length > 12_000 ||
        !schema || typeof schema !== 'object' || Array.isArray(schema)) throw new AiWorldProviderError('invalid');
    const payload = {
      model, max_completion_tokens: maxCompletionTokens, temperature: 0.2, reasoning_effort: 'low',
      response_format: { type: 'json_schema', json_schema: { name: 'game', strict: true, schema } },
      messages: [{ role: 'system', content: system }, { role: 'user', content: text }],
    };
    let body: string;
    try { body = JSON.stringify(payload); }
    catch { throw new AiWorldProviderError('invalid'); }
    let bytes = Buffer.byteLength(body);
    if (bytes > 48 * 1024) throw new AiWorldProviderError('invalid');
    if (options.fitCompletionToMinuteBudget && tokensPerMinute !== undefined) {
      // Fit the output ceiling only against an empty window, never against a
      // temporarily depleted window. Keep the entire prompt and strict schema.
      const fit = Math.min(maxCompletionTokens, tokensPerMinute - inputTokenEstimate(bytes));
      if (fit < minFittedCompletionTokens) throw new AiWorldProviderError('request-budget');
      if (fit < maxCompletionTokens) {
        payload.max_completion_tokens = fit;
        // Only this four-digit ASCII number changes; keep the exact final byte count.
        try { body = JSON.stringify(payload); }
        catch { throw new AiWorldProviderError('invalid'); }
        bytes = Buffer.byteLength(body);
        if (inputTokenEstimate(bytes) + fit > tokensPerMinute) throw new AiWorldProviderError('request-budget');
      }
    }
    requireAiWorldAttempt(admitAttempt?.available);
    await slot(signal);
    try {
      if (signal.aborted) throw new AiWorldProviderError('timeout');
      const reservation = reserve(bytes, payload.max_completion_tokens);
      requireAiWorldAttempt(admitAttempt);
      if (reservation) reservations.push(reservation);
      const pending = request(endpoint, {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body,
      });
      // If an injected transport ignores abort but eventually responds, discard its body.
      void pending.then(response => { if (signal.aborted) releaseBody(response); }, () => {});
      const response = await abortable(pending, signal);
      if (response.status === 429) {
        releaseBody(response);
        enterCooldown(response.headers.get('retry-after'));
        throw limited();
      }
      if (!response.ok) {
        releaseBody(response);
        throw new AiWorldProviderError('upstream');
      }
      return await parseOutput(response, signal, tokens => {
        if (reservation) reservation.tokens = tokens;
      });
    } catch (error) {
      if (signal.aborted) throw new AiWorldProviderError('timeout');
      if (error instanceof AiWorldProviderError) throw error;
      throw new AiWorldProviderError('upstream');
    } finally { releaseSlot(); }
  }

  // This layer never caches model output. Only a higher layer can approve a built world.
  return { requestAiWorld };
}
