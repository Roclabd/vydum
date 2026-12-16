// Озвучка фраз живым голосом (ESpeech на локальной видеокарте, tts/server.py).
// Готовые записи лежат в кэше <dir>/<ключ>.mp3 — их заранее кладёт tts/pregen.py и дописывает этот модуль.
// Ключ — как в tts/voice.py: sha256 от нормализованного текста (NFC, пробелы схлопнуты, края обрезаны), 32 hex.
// Сервиса нет или он не ответил — фразы нет; клиент тогда говорит голосом браузера.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const VOICE_MAX = 240;
export const voiceIdPattern = /^[\da-f]{32}$/;

export function voiceText(text: string) {
  return text.normalize('NFC').replace(/\s+/g, ' ').trim();
}

export function voiceKey(text: string) {
  return createHash('sha256').update(voiceText(text), 'utf8').digest('hex').slice(0, 32);
}

export interface Voice {
  /** Ключ готовой записи; при необходимости озвучивает. undefined — озвучить нельзя. */
  ensure(text: string): Promise<string | undefined>;
  /** Озвучить заранее, не дожидаясь (варианты псевдонима, имена героя). */
  warm(texts: readonly string[]): void;
  /** Запись по ключу или undefined. */
  audio(id: string): Promise<Buffer | undefined>;
}

export function createVoice(options: { dir: string; url?: string; timeout?: number; fetch?: typeof fetch }): Voice {
  const { dir, url, timeout = 20_000 } = options;
  const request = options.fetch ?? fetch;
  const inflight = new Map<string, Promise<string | undefined>>();
  let queue: Promise<unknown> = Promise.resolve();
  const file = (id: string) => join(dir, id + '.mp3');
  const exists = (id: string) => stat(file(id)).then(s => s.size > 0, () => false);

  async function synth(id: string, text: string) {
    if (!url) return undefined;
    // По одной фразе: видеокарта и так загружена целиком, параллельные запросы только мешают друг другу.
    const turn = queue.then(async () => {
      if (await exists(id)) return id;
      const response = await request(new URL('/synth', url), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }), signal: AbortSignal.timeout(timeout),
      });
      if (!response.ok || response.headers.get('content-type') !== 'audio/mpeg') return undefined;
      const data = Buffer.from(await response.arrayBuffer());
      if (!data.length) return undefined;
      await mkdir(dir, { recursive: true });
      const tmp = file(id) + '.' + process.pid + '.tmp';
      await writeFile(tmp, data);
      await rename(tmp, file(id));
      return id;
    });
    queue = turn.catch(() => undefined);
    return turn.catch(() => undefined);
  }

  function ensure(raw: string) {
    const text = voiceText(raw);
    if (!text || text.length > VOICE_MAX) return Promise.resolve(undefined);
    const id = voiceKey(text);
    const active = inflight.get(id);
    if (active) return active;
    const job = exists(id).then(ready => ready ? id : synth(id, text)).finally(() => inflight.delete(id));
    inflight.set(id, job);
    return job;
  }

  return {
    ensure,
    warm(texts) { for (const t of texts) void ensure(t); },
    async audio(id) {
      if (!voiceIdPattern.test(id)) return undefined;
      return readFile(file(id)).catch(() => undefined);
    },
  };
}
