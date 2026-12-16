export const UPGRADE_POLL_INTERVAL_MS = 2_500;
export const UPGRADE_POLL_LIMIT_MS = 120_000;
const LEGACY_POLL_LIMIT_MS = 90_000;

// Normal reads cannot use up the next polling interval. The rules pilot gets
// one last read at the deadline, so completion at the server's own cutoff is
// not mistaken for failure. Only that read gets an extra interval for transit.
export async function pollUpgrade<T>(
  read: (signal: AbortSignal) => Promise<T>,
  pending: (reply: T) => boolean,
  transient: (error: unknown) => boolean,
  signal: AbortSignal,
  mode: 'rules' | 'legacy' = 'rules',
): Promise<T> {
  const rules = mode === 'rules';
  const limit = rules ? UPGRADE_POLL_LIMIT_MS : LEGACY_POLL_LIMIT_MS;
  const end = performance.now() + limit;
  const lifetime = rules ? signal : AbortSignal.any([signal, AbortSignal.timeout(limit)]);
  while (!lifetime.aborted) {
    const started = performance.now();
    const last = started >= end;
    if (last && !rules) break;
    const budget = last || !rules ? UPGRADE_POLL_INTERVAL_MS :
      Math.min(UPGRADE_POLL_INTERVAL_MS, Math.ceil(end - started));
    const readSignal = AbortSignal.any([lifetime, AbortSignal.timeout(budget)]);
    try {
      const reply = await read(readSignal);
      lifetime.throwIfAborted();
      if (!rules && performance.now() >= end) break;
      if (!pending(reply)) return reply;
    } catch (error) {
      lifetime.throwIfAborted();
      // A transport abort after HTTP headers can surface as a body/JSON error.
      // It must not bypass the final rules read, but real response errors still do.
      if (!(rules && readSignal.aborted) && !transient(error)) throw error;
    }
    if (last) break;
    const next = Math.min(started + UPGRADE_POLL_INTERVAL_MS, end);
    await new Promise<void>(resolve => {
      if (lifetime.aborted) return resolve();
      const finish = () => {
        clearTimeout(timer);
        lifetime.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, Math.max(0, Math.ceil(next - performance.now())));
      lifetime.addEventListener('abort', finish, { once: true });
    });
  }
  signal.throwIfAborted();
  throw new Error('Время ожидания закончилось.');
}
