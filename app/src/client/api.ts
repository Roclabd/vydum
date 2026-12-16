export class ApiError extends Error {
  readonly status: number;

  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const keys = new Map<string, string>();

export async function api<T>(path: string, request?: { method?: 'GET' | 'POST' | 'DELETE'; body?: object; signal?:AbortSignal }): Promise<T> {
  const method = request?.method ?? (request ? 'POST' : 'GET');
  const body = request?.body && JSON.stringify(request.body);
  const operation = request && method !== 'GET' && method + ' ' + path + ' ' + (body ?? '');
  const headers: Record<string, string> = {};
  if (operation) {
    if (keys.size > 16) {
      const oldest = keys.keys().next().value;
      if (oldest) keys.delete(oldest);
    }
    const key = keys.get(operation) ?? crypto.randomUUID();
    keys.set(operation, key);
    headers['Idempotency-Key'] = key;
  }
  if (body) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    const longGeneration = method === 'POST' && (path.startsWith('/v6/upgrade/') ||
      (path === '/v6/compose' || path === '/generate') &&
      request?.body && 'generationMode' in request.body && request.body.generationMode === 'ai');
    const deadline=AbortSignal.timeout(longGeneration ? 38_000 : path.endsWith('/sprite') ? 21_000 : 18_000);
    const signal=request?.signal?AbortSignal.any([deadline,request.signal]):deadline;
    response = await fetch('/api' + path, { method, body, headers, signal });
  } catch {
    throw new ApiError(0, 'Связь прервалась. Попробуй ещё раз.');
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data!=='object') throw new ApiError(response.status,'Не удалось прочитать ответ. Попробуй ещё раз.');
  // A response can lose its body after the server saves the draft. Retry the
  // same operation with the same key until we can actually read the response.
  if (operation && keys.get(operation) === headers['Idempotency-Key']) keys.delete(operation);
  if (!response.ok) throw new ApiError(response.status, data.message ?? 'Не получилось. Попробуй ещё раз.', typeof data.error === 'string' ? data.error : undefined);
  return data;
}
