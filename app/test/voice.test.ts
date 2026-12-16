import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { transcribe } from '../src/server/stt.ts';
// Озвучка живым голосом: маршрут /api/voice, кэш записей, склейка одинаковых запросов, отказ без сервиса.
// Вместо tts/server.py — поддельный сервис на свободном порту; видеокарта не нужна.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer as httpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import type { SttOptions } from '../src/server/stt.ts';
import { createVoice, voiceKey, type Voice } from '../src/server/voice.ts';

type T = { after: (f: () => Promise<void>) => void };
const MP3 = Buffer.from([0xff, 0xfb, 0x90, 0x64, 1, 2, 3, 4]);

async function listen(server: { listen: Function; address: Function }) {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return (server.address() as { port: number }).port;
}

/** Поддельный tts/server.py: считает запросы, отвечает mp3 после небольшой задержки. */
async function fakeTts(t: T, delay = 30) {
  const texts: string[] = [];
  const server = httpServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      texts.push(JSON.parse(body).text);
      setTimeout(() => { res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(MP3); }, delay);
    });
  });
  const port = await listen(server);
  t.after(async () => { await new Promise<void>((r) => server.close(() => r())); });
  return { url: 'http://127.0.0.1:' + port, texts };
}

async function serve(t: T, voice?: Voice, stt: SttOptions = {}) {
  const probe = httpServer();
  const port = await listen(probe);
  await new Promise<void>((r) => probe.close(() => r()));
  const origin = 'http://127.0.0.1:' + port;
  const store = openStore(':memory:');
  const app = createApp({ origin, store, dist: 'dist', specModels: [], voice, ...stt });
  await new Promise<void>((r) => app.listen(port, '127.0.0.1', r));
  t.after(async () => { await new Promise<void>((r) => app.close(() => r())); store.close(); });
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(origin + '/api/' + path, {
      method, body: body instanceof Blob ? body : body === undefined ? undefined : JSON.stringify(body),
      headers: { origin, 'content-type': 'application/json', ...headers },
    });
    const type = r.headers.get('content-type') ?? '';
    const data = type.startsWith('application/json') ? await r.json() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, type, body: data as any, cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
}

async function profile(api: Awaited<ReturnType<typeof serve>>) {
  const options = (await api('GET', 'nicknames')).body.options;
  const session = await api('POST', 'session', { nickname: options[0] });
  assert.equal(session.status, 201);
  assert.ok(session.cookie);
  return { 'content-type': 'audio/webm;codecs=opus', cookie: session.cookie };
}

test('диктовка: сессия, размер, сервис, модерация и лимит на профиль', async (t) => {
  const requests: { path?: string; type?: string; audio: Buffer }[] = [];
  let transcript = 'Я дракон и развожу мороженое';
  const stt = httpServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ path: req.url, type: req.headers['content-type'], audio: Buffer.concat(chunks) });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ text: transcript }));
  });
  const port = await listen(stt);
  t.after(() => new Promise<void>(r => stt.close(() => r())));
  const call = await serve(t, undefined, { sttUrl: 'http://127.0.0.1:' + port });
  const audio = new Blob([Uint8Array.of(1, 2, 3)], { type: 'audio/webm' });
  const headers = { 'content-type': 'audio/webm;codecs=opus' };
  assert.equal((await call('POST', 'listen', audio, headers)).status, 401);

  const signedIn = await profile(call);
  assert.equal((await call('GET', 'session', undefined, signedIn)).body.stt, true);
  assert.equal((await call('POST', 'listen', new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]), signedIn)).status, 413);
  assert.equal((await call('POST', 'listen', audio, { ...signedIn, origin: 'https://other.example' })).status, 403);
  assert.equal(requests.length, 0);

  const valid = await call('POST', 'listen', audio, signedIn);
  assert.equal(valid.status, 200);
  assert.deepEqual(valid.body, { text: transcript });
  assert.deepEqual(requests[0], { path: '/transcribe', type: 'audio/webm', audio: Buffer.from([1, 2, 3]) });
  transcript = '';
  assert.deepEqual((await call('POST', 'listen', audio, signedIn)).body, { text: '' });
  transcript = 'Мой телефон +7 999 123-45-67';
  const blocked = await call('POST', 'listen', audio, signedIn);
  assert.equal(blocked.status, 422);
  assert.ok(!JSON.stringify(blocked.body).includes('123-45-67'));
  for (let i = 0; i < 4; i++) await call('POST', 'listen', audio, signedIn);
  assert.equal((await call('POST', 'listen', audio, signedIn)).status, 429);

  const offline = await serve(t, undefined, { sttUrl: 'http://127.0.0.1:9' });
  const noService = await offline('POST', 'listen', audio, await profile(offline));
  assert.equal(noService.status, 503);
  assert.equal(noService.body.message, 'Голос сейчас недоступен — напиши');
});

const cloud = 'https://api.groq.com/openai/v1/audio/transcriptions';
const local = 'http://127.0.0.1:18862';
const sample = new Blob([Uint8Array.of(7, 42, 3)], { type: 'audio/webm' });

test('Groq получает multipart на русском, ответ проходит модерацию без повторной отправки', async t => {
  const requests: Request[] = [];
  let text = '  Дракон  ';
  const call = await serve(t, undefined, {
    groqKey: 'fixture', sttUrl: local,
    sttFetch: async (url, init) => {
      requests.push(new Request(url, init));
      return Response.json({ text });
    },
  });
  const headers = await profile(call);
  const result = await call('POST', 'listen', sample, headers);
  assert.deepEqual(result.body, { text: 'Дракон' });
  assert.equal(requests.length, 1);
  const req = requests[0];
  assert.equal(req.url, cloud);
  assert.equal(req.method, 'POST');
  assert.equal(req.redirect, 'error');
  assert.equal(req.headers.get('authorization'), 'Bearer fixture');
  const form = await req.formData();
  assert.equal(form.get('model'), 'whisper-large-v3');
  assert.equal(form.get('language'), 'ru');
  const file = form.get('file');
  assert.ok(file instanceof File);
  assert.equal(file.name, 'voice.webm');
  assert.equal(file.type, sample.type);
  assert.deepEqual(await file.arrayBuffer(), await sample.arrayBuffer());
  text = 'Мой телефон +7 999 123-45-67';
  assert.equal((await call('POST', 'listen', sample, headers)).status, 422);
  assert.deepEqual(requests.map(r => r.url), [cloud, cloud]);
});

test('Groq без локального сервиса включает микрофон, учитывает модель и возвращает 503 при отказе', async t => {
  const requests: Request[] = [];
  const call = await serve(t, undefined, {
    groqKey: 'fixture', groqModel: 'whisper-large-v3-turbo',
    sttFetch: async (url, init) => {
      requests.push(new Request(url, init));
      return new Response(null, { status: 429 });
    },
  });
  const headers = await profile(call);
  assert.equal((await call('GET', 'session', undefined, headers)).body.stt, true);
  assert.equal((await call('POST', 'listen', sample, headers)).status, 503);
  assert.equal(requests.length, 1);
  assert.equal((await requests[0].formData()).get('model'), 'whisper-large-v3-turbo');
});

test('диктовка: без ключа сразу локально, при ошибке Groq повтор локально с исходным аудио', async t => {
  for (const failure of ['no-key', 'timeout', 'network', '429', '500', 'invalid', 'both']) {
    const requests: Request[] = [];
    const call = await serve(t, undefined, {
      groqKey: failure === 'no-key' ? undefined : 'fixture', sttUrl: local,
      sttFetch: async (url, init) => {
        const req = new Request(url, init);
        requests.push(req);
        if (req.url === cloud) {
          if (failure === 'network') throw new TypeError('network');
          if (failure === 'timeout') throw new DOMException('timeout', 'TimeoutError');
          if (failure === 'invalid') return Response.json({ text: 42 });
          return new Response(null, { status: failure === '429' ? 429 : 500 });
        }
        if (failure === 'both') throw new TypeError('offline');
        return Response.json({ text: 'Дракон' });
      },
    });
    const result = await call('POST', 'listen', sample, await profile(call));
    assert.equal(result.status, failure === 'both' ? 503 : 200, failure);
    if (failure !== 'both') assert.equal(result.body.text, 'Дракон');
    const expected = failure === 'no-key' ? [] : [cloud];
    assert.deepEqual(requests.map(r => r.url), [...expected, local + '/transcribe']);
    const fallback = requests.at(-1)!;
    assert.equal(fallback.headers.has('authorization'), false);
    assert.equal(fallback.headers.get('content-type'), sample.type);
    assert.deepEqual(await fallback.arrayBuffer(), await sample.arrayBuffer());
  }
});

async function cacheDir(t: T) {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-voice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('диктовка: выдуманные на тишине титры не становятся идеей, похожая речь остаётся', async () => {
  const hear = (text: string) => transcribe(Object.assign(Readable.from([Buffer.from('audio')]), {
    headers: { 'content-type': 'audio/webm' },
  }) as unknown as IncomingMessage, { sttUrl: 'http://127.0.0.1:1', sttFetch: async () => Response.json({ text }) });
  for (const text of ['Продолжение следует...', 'Спасибо за просмотр!', 'Субтитры сделал DimaTorzok', 'Редактор субтитров А.Семкин Корректор А.Егорова'])
    assert.equal(await hear(text), '', text);
  for (const text of ['Кот идёт, а продолжение следует за ним', 'Лёд тает на солнце.',
    'Субтитры показывают подсказку, когда герой касается двери', 'Редактор субтитров открывает дверь', 'Спасибо за внимание говорит кот'])
    assert.equal(await hear(text), text);
});

test('ключ записи совпадает с tts/voice.py: NFC, пробелы схлопнуты, края обрезаны', () => {
  // Значение посчитано tts/voice.py: key('Хитрый Воробей 97').
  assert.equal(voiceKey('Хитрый Воробей 97'), '71f0c1feb554c0f4bd0adc8839f044aa');
  assert.equal(voiceKey('  Хитрый\n Воробей   97 '), '71f0c1feb554c0f4bd0adc8839f044aa');
  assert.equal(voiceKey('Ёжик'), voiceKey('Ёжик'));
});

test('без сервиса озвучки — 503, клиент говорит голосом браузера; неизвестная запись — 404', async (t) => {
  const call = await serve(t);
  assert.equal((await call('POST', 'voice', { text: 'Привет!' })).status, 503);
  const dir = await cacheDir(t);
  const offline = await serve(t, createVoice({ dir, url: 'http://127.0.0.1:9', timeout: 2000 }));
  assert.equal((await offline('POST', 'voice', { text: 'Привет!' })).status, 503);
  assert.equal((await call('GET', 'voice/' + '0'.repeat(32))).status, 404);
  assert.equal((await call('GET', 'voice/not-a-key')).status, 404);
});

test('озвучка: одна фраза — один синтез, запись из кэша, одинаковые запросы склеиваются', async (t) => {
  const tts = await fakeTts(t, 80);
  const dir = await cacheDir(t);
  const call = await serve(t, createVoice({ dir, url: tts.url }));
  const [a, b, c] = await Promise.all([
    call('POST', 'voice', { text: 'Лёд держится. Заморозь путь до флажка.' }),
    call('POST', 'voice', { text: '  Лёд держится.  Заморозь путь до флажка. ' }),
    call('POST', 'voice', { text: 'Лёд держится. Заморозь путь до флажка.' }),
  ]);
  for (const r of [a, b, c]) assert.equal(r.status, 200);
  assert.equal(a.body.id, voiceKey('Лёд держится. Заморозь путь до флажка.'));
  assert.equal(b.body.id, a.body.id);
  assert.equal(c.body.id, a.body.id);
  assert.equal(tts.texts.length, 1, 'синтез ровно один раз');
  const again = await call('POST', 'voice', { text: 'Лёд держится. Заморозь путь до флажка.' });
  assert.equal(again.body.id, a.body.id);
  assert.equal(tts.texts.length, 1, 'повтор — из кэша');
  const audio = await call('GET', 'voice/' + a.body.id);
  assert.equal(audio.status, 200);
  assert.equal(audio.type, 'audio/mpeg');
  assert.deepEqual(audio.body, MP3);
  assert.deepEqual(await readdir(dir), [a.body.id + '.mp3'], 'в кэше нет временных файлов');
});

test('озвучка: длина, лишние поля, чужой сайт и частота запросов ограничены', async (t) => {
  const tts = await fakeTts(t, 0);
  const call = await serve(t, createVoice({ dir: await cacheDir(t), url: tts.url }));
  assert.ok((await call('POST', 'voice', { text: 'я'.repeat(241) })).status >= 400);
  assert.ok((await call('POST', 'voice', { text: '   ' })).status >= 400);
  assert.ok((await call('POST', 'voice', { text: 'Привет', voice: 'другой' })).status >= 400);
  assert.equal((await call('POST', 'voice', { text: 'Привет' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal(tts.texts.length, 0, 'отклонённые запросы до синтеза не доходят');
  let limited = false;
  for (let i = 0; i < 130 && !limited; i++) limited = (await call('POST', 'voice', { text: 'Привет' })).status === 429;
  assert.ok(limited, 'после 120 запросов в минуту — 429');
});

test('варианты псевдонима и имени героя озвучиваются заранее, пока ребёнок выбирает', async (t) => {
  const tts = await fakeTts(t, 0);
  const dir = await cacheDir(t);
  const call = await serve(t, createVoice({ dir, url: tts.url }));
  const nicks = await call('GET', 'nicknames');
  const names = await call('GET', 'hero-names');
  const expected: string[] = [...nicks.body.options, ...names.body.options];
  const files = new Set(expected.map(text => voiceKey(text) + '.mp3'));
  // The fake server sees the request before the app atomically renames its cache file.
  // Wait for those final files, so teardown cannot race the background write.
  for (let i = 0; i < 250; i++) {
    if ((await readdir(dir)).filter(name => files.has(name)).length === files.size) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.deepEqual((await readdir(dir)).sort(), [...files].sort());
  assert.deepEqual([...tts.texts].sort(), [...expected].sort());
});
