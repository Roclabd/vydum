import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpError } from './errors.ts';

type Counter = { requests: number; reported: number; tokens: number; blocked: number };
const meter = new AsyncLocalStorage<{ limit: number; stats: Counter }>();

export function measured<T>(limit: number, stats: Counter, task: () => T) {
  return meter.run({ limit, stats }, task);
}
export function allocate() {
  const scope = meter.getStore();
  if (!scope) return;
  const { limit, stats } = scope;
  if (stats.requests >= limit) {
    stats.blocked++;
    throw new HttpError(502, 'model_limit', 'Лимит обращений исчерпан. Попробуем локальный вариант.');
  }
  stats.requests++;
}
export function account(answer: unknown) {
  const stats = meter.getStore()?.stats;
  if (!stats) return;
  const tokens = (answer as { usage?: { total_tokens?: unknown } } | null)?.usage?.total_tokens;
  if (typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens >= 0) {
    stats.tokens += tokens;
    stats.reported++;
  }
}
