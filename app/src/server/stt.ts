import type { IncomingMessage } from 'node:http';
import { HttpError } from './errors.ts';

const audioLimit = 2 * 1024 * 1024;
const audioTypes = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4']);
const unavailable = () => new HttpError(503, 'stt_off', 'Голос сейчас недоступен — напиши');

export interface SttOptions {
  sttUrl?: string;
  groqKey?: string;
  groqModel?: string;
  sttFetch?: typeof fetch;
}

// Whisper на тишине возвращает известные концовки титров. Отбрасываем только их целиком, не любую речь о субтитрах.
const invented = /^(?:продолжение следует|спасибо за просмотр|субтитры (?:сделал|делал|создавал|подогнал) dimatorzok|редактор субтитров [а-яё]\. ?[а-яё]+(?:\.? корректор [а-яё]\. ?[а-яё]+)?)$/iu;

async function transcript(response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    throw unavailable();
  }
  const { text } = await response.json();
  if (typeof text !== 'string') throw unavailable();
  const heard = text.trim();
  return invented.test(heard.replace(/^[\s«"]+|[\s.!?…»"]+$/gu, '')) ? '' : heard;
}

export async function transcribe(req: IncomingMessage, options: SttOptions) {
  const { sttUrl: url, groqKey, groqModel, sttFetch: request = fetch } = options;
  if (Number(req.headers['content-length']) > audioLimit) {
    throw new HttpError(413, 'body_limit', 'Запись слишком большая. Скажи фразу короче.');
  }
  const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? '';
  if (!audioTypes.has(type)) {
    throw new HttpError(415, 'audio_type', 'Не получилось отправить запись. Напиши свою идею.');
  }
  if (!url && !groqKey) throw unavailable();
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > audioLimit) throw new HttpError(413, 'body_limit', 'Запись слишком большая. Скажи фразу короче.');
    chunks.push(chunk);
  }
  if (!length) throw new HttpError(400, 'empty_audio', 'Не расслышал. Скажи ещё раз или напиши.');

  const audio = Buffer.concat(chunks, length);
  if (groqKey) {
    const form = new FormData();
    form.set('file', new Blob([audio], { type }), 'voice.' + type.slice('audio/'.length));
    form.set('model', groqModel || 'whisper-large-v3');
    form.set('language', 'ru');
    try {
      const response = await request('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: 'Bearer ' + groqKey }, body: form,
        signal: AbortSignal.timeout(8_000), redirect: 'error',
      });
      const text = await transcript(response);
      console.info('STT provider=groq status=ok');
      return text;
    } catch {
      console.warn('STT provider=groq status=failed');
    }
  }
  if (!url) throw unavailable();
  try {
    const target = new URL('/transcribe', url);
    if (target.protocol !== 'http:' || !['127.0.0.1', '[::1]', 'localhost'].includes(target.hostname)) {
      throw unavailable();
    }
    const response = await request(target, {
      method: 'POST', headers: { 'content-type': type }, body: audio,
      signal: AbortSignal.timeout(10_000), redirect: 'error',
    });
    if ([400, 413, 415].includes(response.status)) {
      await response.body?.cancel();
      throw new HttpError(422, 'invalid_audio', 'Не удалось прочитать запись. Скажи фразу короче или напиши.');
    }
    const text = await transcript(response);
    console.info('STT provider=local status=ok');
    return text;
  } catch (error) {
    console.warn('STT provider=local status=failed');
    if (error instanceof HttpError) throw error;
    throw unavailable();
  }
}
