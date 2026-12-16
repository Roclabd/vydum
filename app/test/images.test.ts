// Часть C: дорисовка героев не из библиотеки. Только моки: живые API не вызываются.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { ACCESSORIES, CREATURES, findSubject } from '../src/shared/creatures.ts';
import { parseIntent } from '../src/shared/mix/intent.ts';
import { inventAny } from '../src/shared/act/intent.ts';
import { HEROES } from '../src/shared/mix/rules.ts';
import { parseStored } from '../src/shared/stored.ts';
import { PngError, decodePng, encodePng, prepareSprite, removeBackground, type Rgba } from '../src/server/png.ts';
import {
  createImageService, fileSpriteStore, imageConfig, memorySpriteStore, spriteKey, spritePrompt, type ImageConfig,
} from '../src/server/images.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { safeText } from '../src/server/moderation.ts';

// ---------- картинки для моков ----------
function canvas(size: number, bg: [number, number, number, number], paint: (x: number, y: number) => [number, number, number, number] | null): Rgba {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = paint(x, y) ?? bg;
    data.set(c, (y * size + x) * 4);
  }
  return { width: size, height: size, data };
}
const disc = (size: number, r: number) => (x: number, y: number): [number, number, number, number] | null =>
  (x - size / 2) ** 2 + (y - size / 2) ** 2 < r * r ? [240, 140, 40, 255] : null;
const whiteSprite = () => encodePng(canvas(512, [255, 255, 255, 255], disc(512, 150)));
const alphaSprite = () => encodePng(canvas(512, [0, 0, 0, 0], disc(512, 150)));
let noiseSeed = 5;
const noise = () => { noiseSeed = (Math.imul(noiseSeed, 1103515245) + 12345) >>> 0; return noiseSeed >>> 24; };
const photo = () => encodePng(canvas(512, [0, 0, 0, 255], () => [noise(), noise(), noise(), 255]));

/** PNG RGB (тип 2) с фильтром Paeth/Average/Up по строкам — проверка разбора фильтров. */
function rgbWithFilters(img: Rgba): Buffer {
  const { width: w, height: h, data } = img;
  const stride = w * 3;
  const rows: number[][] = [];
  for (let y = 0; y < h; y++) rows.push(Array.from({ length: stride }, (_, i) => data[(y * w + Math.floor(i / 3)) * 4 + (i % 3)]));
  const raw: number[] = [];
  for (let y = 0; y < h; y++) {
    const f = [0, 1, 2, 3, 4][y % 5];
    raw.push(f);
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? rows[y][x - 3] : 0, b = y ? rows[y - 1][x] : 0, c = y && x >= 3 ? rows[y - 1][x - 3] : 0;
      let pred = 0;
      if (f === 1) pred = a; else if (f === 2) pred = b; else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      raw.push((rows[y][x] - pred) & 255);
    }
  }
  const rgba = encodePng(img);
  // Берём IHDR/IEND от готового кодировщика, меняем тип цвета и IDAT.
  const ihdr = Buffer.from(rgba.subarray(8, 8 + 25));
  ihdr[8 + 9] = 2;
  const crcFix = (chunk: Buffer) => {
    const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    let c = 0xffffffff;
    for (const b of chunk.subarray(4, chunk.length - 4)) c = table[(c ^ b) & 255] ^ (c >>> 8);
    chunk.writeUInt32BE((c ^ 0xffffffff) >>> 0, chunk.length - 4);
    return chunk;
  };
  const body = deflateSync(Buffer.from(raw));
  const idat = Buffer.alloc(12 + body.length);
  idat.writeUInt32BE(body.length, 0); idat.write('IDAT', 4, 'latin1'); body.copy(idat, 8);
  return Buffer.concat([rgba.subarray(0, 8), crcFix(ihdr), crcFix(idat), rgba.subarray(rgba.length - 12)]);
}

test('png: разбор фильтров, кодирование, удаление фона, обрезка; негодное отклоняется', () => {
  const img = canvas(64, [255, 255, 255, 255], (x, y) => [x * 4, y * 4, (x + y) * 2, 255]);
  assert.deepEqual(decodePng(encodePng(img)).data, img.data);
  assert.deepEqual(decodePng(rgbWithFilters(img)).data, img.data, 'фильтры 0–4 и RGB');

  const cut = removeBackground(decodePng(whiteSprite()));
  assert.equal(cut.data[3], 0, 'угол прозрачный');
  assert.equal(cut.data[(256 * 512 + 256) * 4 + 3], 255, 'центр непрозрачный');
  for (const bytes of [whiteSprite(), alphaSprite()]) {
    const { png, stats } = prepareSprite(bytes);
    const out = decodePng(png);
    assert.equal(out.width, 256);
    assert.ok(stats.coverage > 0.5 && stats.coverage < 0.85, String(stats.coverage));
    assert.equal(out.data[3], 0);
  }
  assert.equal(prepareSprite(alphaSprite()).stats.hadAlpha, true);
  assert.equal(prepareSprite(whiteSprite()).stats.hadAlpha, false);
  assert.throws(() => prepareSprite(photo()), PngError, 'фото без однотонного фона');
  assert.throws(() => prepareSprite(encodePng(canvas(512, [255, 255, 255, 255], () => null))), PngError, 'пусто');
  assert.throws(() => prepareSprite(Buffer.from('<html>не картинка</html>')), PngError);
  const truncated = whiteSprite().subarray(0, 200);
  assert.throws(() => decodePng(truncated), PngError);
});

// ---------- словарь ----------
test('словарь дорисовки: безопасные слова, без героев библиотеки, только подлежащее становится героем', () => {
  const forms = new Set<string>();
  for (const c of CREATURES) {
    assert.match(c.id, /^[a-z][a-z-]{1,39}$/);
    assert.ok((HEROES as readonly string[]).includes(c.near));
    assert.match(c.prompt, /^an? [a-z ]+$/, c.prompt);
    assert.ok(c.nominative.length && c.nominative.every((f) => c.forms.includes(f)), c.id);
    for (const f of c.forms) {
      assert.ok(safeText(f), f);
      assert.ok(!forms.has(f), 'повтор ' + f);
      forms.add(f);
    }
    for (const f of c.nominative) assert.equal(parseIntent(f).hero, null, 'не пересекается с библиотекой: ' + f);
  }
  for (const a of ACCESSORIES) {
    assert.match(a.prompt, /^[a-z ]+$/);
    for (const f of a.forms) { assert.ok(safeText(f)); assert.ok(!forms.has(f), 'повтор ' + f); forms.add(f); }
  }
  assert.equal(CREATURES.length, 100);

  const giraffe = findSubject('Жираф на скейте несёт торт');
  assert.equal(giraffe?.creature.id, 'giraffe');
  assert.equal(giraffe?.accessory?.id, 'skateboard');
  assert.equal(giraffe?.word, 'жираф');
  assert.equal(findSubject('Несёт рыбку маме'), null, 'рыбку несут, она не герой');
  assert.equal(findSubject('Убегает от собаки'), null, 'родительный падеж — не герой');
  assert.equal(findSubject('Собачка убегает от пчёлки')?.creature.id, 'dog');
  assert.equal(findSubject('китайский фонарик'), null);
  assert.equal(findSubject('Маленький динозаврик ищет маму')?.creature.id, 'dinosaur');

  const r = inventAny('Жираф на скейте несёт торт');
  assert.equal(r.drawn?.creature, 'giraffe');
  assert.equal(r.kind, 'act');
  if (r.kind === 'act') {
    assert.equal(r.fallback, null, 'игра создаётся сразу, без выбора героя');
    assert.equal(r.game.hero, 'unicorn');
    assert.ok(r.because.some((b) => b.part === 'hero' && b.word === 'жираф' && b.effect.includes('дорисуем')));
  }
  assert.equal(inventAny('Кот несёт рыбку маме').drawn, null, 'герой библиотеки — дорисовывать некого');
  assert.equal(inventAny('ночью спит большой медведь, не надо его будить').drawn, null, 'спящий медведь — не герой');
  assert.equal(inventAny('Спит ёжик, не разбуди его').drawn, null);
  const sneaky = inventAny('Динозаврик спит, а жираф крадётся мимо');
  assert.equal(sneaky.drawn?.creature, 'giraffe', 'герой — тот, кто крадётся');
  assert.equal(sneaky.kind === 'act' && sneaky.game.act, 'sleep');
});

// ---------- сервис на моках ----------
const config: ImageConfig = { base: 'https://images.example.test/v1', key: 'sk-test-secret', model: 'gemini-2.5-flash-image', fallbackModel: 'gpt-image-1' };
type Call = { url: string; body: BodyInit | null | undefined; auth: string | null };

function mockFetch(answers: (call: Call, signal: AbortSignal) => Promise<Response> | Response) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), body: init?.body, auth: new Headers(init?.headers).get('authorization') };
    calls.push(call);
    return answers(call, init!.signal!);
  }) as typeof fetch;
  return { calls, fetcher };
}
const ok = (bytes: Buffer) => new Response(JSON.stringify({ data: [{ b64_json: bytes.toString('base64') }] }), { status: 200 });
const hang = (_: Call, signal: AbortSignal) => new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
const giraffe = { creature: 'giraffe', accessory: 'skateboard' };

test('дорисовка: выключена, успех, кэш, модерация, ручная проверка', async () => {
  const off = createImageService({ config: null, store: memorySpriteStore() });
  const fallback = await off.draw('u1', giraffe);
  assert.deepEqual([fallback.status, fallback.status === 'fallback' && fallback.reason, fallback.status === 'fallback' && fallback.hero],
    ['fallback', 'disabled', 'unicorn']);

  const style = whiteSprite();
  const m = mockFetch(() => ok(whiteSprite()));
  const manual = createImageService({ config, store: memorySpriteStore(), fetcher: m.fetcher, styleReference: style });
  const first = await manual.draw('u1', giraffe);
  assert.equal(first.status, 'pending', 'без модерации картинок — ручная проверка');
  assert.equal(m.calls.length, 1);
  assert.equal(m.calls[0].url, 'https://images.example.test/v1/images/edits', 'основная модель с референсом стиля');
  assert.equal(m.calls[0].auth, 'Bearer sk-test-secret');
  const form = m.calls[0].body as FormData;
  assert.equal(form.get('model'), 'gemini-2.5-flash-image');
  assert.ok(String(form.get('prompt')).includes('a giraffe riding a skateboard'));
  assert.ok(!/[а-яё]/i.test(String(form.get('prompt'))), 'в запросе нет слов ребёнка');
  assert.ok(form.get('image') instanceof Blob);
  assert.equal(manual.png(first.status === 'pending' ? first.key : ''), undefined, 'неодобренный спрайт не отдаётся');
  const again = await manual.draw('u2', giraffe);
  assert.deepEqual(again, { status: 'pending', key: spriteKey('giraffe', 'skateboard', null), cached: true });
  assert.equal(m.calls.length, 1, 'кэш: жираф рисуется один раз для всех');
  assert.ok(!JSON.stringify([first, again]).includes('sk-test'), 'ключ не утекает');

  const trusted = createImageService({ config, store: memorySpriteStore(), fetcher: mockFetch(() => ok(whiteSprite())).fetcher, review: 'trusted' });
  const ready = await trusted.draw('u1', giraffe);
  assert.equal(ready.status, 'ready');
  if (ready.status === 'ready') assert.equal(decodePng(trusted.png(ready.key)!).width, 256);

  const store = memorySpriteStore();
  const rejectedFetch = mockFetch(() => ok(whiteSprite()));
  const strict = createImageService({ config, store, fetcher: rejectedFetch.fetcher, moderateImage: async () => 'reject', review: 'trusted' });
  const rejected = await strict.draw('u1', giraffe);
  assert.equal(rejected.status === 'fallback' && rejected.reason, 'rejected');
  assert.equal((await strict.draw('u1', giraffe)).status, 'fallback');
  assert.equal(rejectedFetch.calls.length, 1, 'отклонённый не перерисовывается по кругу');
  const approved = createImageService({ config, store: memorySpriteStore(), fetcher: mockFetch(() => ok(whiteSprite())).fetcher, moderateImage: async () => 'ok' });
  assert.equal((await approved.draw('u1', giraffe)).status, 'ready', 'модерация «ok» одобряет и при ручном режиме');
  await assert.rejects(approved.draw('u1', { creature: 'бебра' }), TypeError);
  await assert.rejects(approved.draw('u1', { creature: 'giraffe', accessory: 'knife' }), TypeError);
});

test('дорисовка: таймаут, 429, 503, 401, мусор — один повтор, затем герой библиотеки', async () => {
  // Таймаут основной → повтор резервной моделью через /images/generations с прозрачным фоном.
  let n = 0;
  const t = mockFetch((call, signal) => (n++ === 0 ? hang(call, signal) : ok(alphaSprite())));
  const timed = createImageService({ config, store: memorySpriteStore(), fetcher: t.fetcher, attemptMs: 40, review: 'trusted' });
  assert.equal((await timed.draw('u1', giraffe)).status, 'ready');
  assert.equal(t.calls.length, 2);
  assert.equal(t.calls[1].url, 'https://images.example.test/v1/images/generations');
  const body = JSON.parse(String(t.calls[1].body));
  assert.equal(body.model, 'gpt-image-1');
  assert.equal(body.background, 'transparent');

  const cases: [string, () => Response | Promise<Response>, number][] = [
    ['429 и 503', (() => { let k = 0; return () => new Response('{}', { status: k++ ? 503 : 429 }); })(), 2],
    ['401 не повторяется', () => new Response('{"error":"bad key sk-test-secret"}', { status: 401 }), 1],
    ['мусор вместо картинки', () => ok(Buffer.from('это не картинка, а текст')), 2],
    ['не JSON', () => new Response('<html>', { status: 200 }), 2],
    ['фото без однотонного фона', () => ok(photo()), 2],
    ['слишком маленькая', () => ok(encodePng(canvas(64, [255, 255, 255, 255], disc(64, 20)))), 2],
  ];
  for (const [name, answer, expected] of cases) {
    const f = mockFetch(() => answer());
    const service = createImageService({ config, store: memorySpriteStore(), fetcher: f.fetcher, review: 'trusted' });
    const outcome = await service.draw('u1', giraffe);
    assert.equal(outcome.status === 'fallback' && outcome.reason, 'failed', name);
    assert.equal(f.calls.length, expected, name);
    assert.ok(outcome.status === 'fallback' && outcome.message.includes('Пока вот такой герой'), name);
    assert.ok(!JSON.stringify(outcome).includes('sk-test'), name);
  }

  // Общий срок: ни одна попытка не дольше totalMs.
  const slow = createImageService({ config, store: memorySpriteStore(), fetcher: mockFetch(hang).fetcher, attemptMs: 1000, totalMs: 60 });
  const started = Date.now();
  assert.equal((await slow.draw('u1', giraffe)).status, 'fallback');
  assert.ok(Date.now() - started < 900);
});

test('дорисовка: лимиты на пользователя и сервер, одна задача на одинаковый запрос', async () => {
  let clock = 1_000;
  const f = mockFetch(() => ok(whiteSprite()));
  const service = createImageService({ config, store: memorySpriteStore(), fetcher: f.fetcher, review: 'trusted', perUser: 2, perServer: 3, now: () => clock });
  assert.equal((await service.draw('u1', { creature: 'giraffe' })).status, 'ready');
  assert.equal((await service.draw('u1', { creature: 'giraffe' })).status, 'ready', 'попадание в кэш не считается');
  assert.equal((await service.draw('u1', { creature: 'elephant' })).status, 'ready');
  const limited = await service.draw('u1', { creature: 'lion' });
  assert.equal(limited.status === 'fallback' && limited.reason, 'limit');
  assert.equal(limited.status === 'fallback' && limited.hero, 'cat', 'лев → кот из библиотеки');
  assert.equal((await service.draw('u2', { creature: 'lion' })).status, 'ready');
  assert.equal((await service.draw('u3', { creature: 'tiger' })).status === 'fallback', true, 'лимит сервера');
  clock += 60 * 60_000 + 1;
  assert.equal((await service.draw('u3', { creature: 'tiger' })).status, 'ready', 'окно сдвинулось');

  const g = mockFetch(async () => { await new Promise((r) => setTimeout(r, 30)); return ok(whiteSprite()); });
  const shared = createImageService({ config, store: memorySpriteStore(), fetcher: g.fetcher, review: 'trusted', maxConcurrent: 1 });
  const [a, b] = await Promise.all([shared.draw('u1', { creature: 'zebra' }), shared.draw('u2', { creature: 'zebra' })]);
  assert.equal(g.calls.length, 1, 'одинаковый запрос — одна генерация');
  assert.deepEqual([a.status, b.status], ['ready', 'ready']);
  const [c, d] = await Promise.all([shared.draw('u1', { creature: 'panda' }), shared.draw('u2', { creature: 'koala' })]);
  assert.deepEqual([c.status, d.status === 'fallback' && d.reason], ['ready', 'busy']);
});

test('настройки и промпт: выключено по умолчанию, ключ только из окружения', () => {
  assert.equal(imageConfig({}), null);
  assert.equal(imageConfig({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'https://x.test/v1', IMAGE_MODEL: 'm' }), null, 'без IMAGE_PROVIDER выключено');
  assert.equal(imageConfig({ IMAGE_PROVIDER: 'off', OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'https://x.test/v1', IMAGE_MODEL: 'm' }), null);
  assert.equal(imageConfig({ IMAGE_PROVIDER: 'openai-compatible', OPENAI_BASE_URL: 'https://x.test/v1', IMAGE_MODEL: 'm' }), null, 'без ключа');
  assert.throws(() => imageConfig({ IMAGE_PROVIDER: 'openai-compatible', OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'http://x.test/v1', IMAGE_MODEL: 'm' }));
  assert.deepEqual(imageConfig({ IMAGE_PROVIDER: 'openai-compatible', OPENAI_API_KEY: 'k', OPENAI_BASE_URL: 'https://x.test/v1', IMAGE_MODEL: 'm', IMAGE_FALLBACK_MODEL: 'f' }),
    { base: 'https://x.test/v1', key: 'k', model: 'm', fallbackModel: 'f' });
  const prompt = spritePrompt(CREATURES.find((c) => c.id === 'dinosaur')!, null, 'orange');
  assert.ok(prompt.startsWith('Draw a dinosaur, mostly orange. '));
  assert.notEqual(spriteKey('giraffe', null, null), spriteKey('giraffe', 'hat', null));
});

test('файловое хранилище: запись, статус, чтение; чужие имена не читаются', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-sprites-'));
  try {
    const store = fileSpriteStore(dir);
    const key = spriteKey('giraffe', null, null);
    const png = prepareSprite(whiteSprite()).png;
    store.put({ key, creature: 'giraffe', accessory: null, color: null, status: 'pending', model: 'm', createdAt: 1, png });
    assert.equal(store.get(key)?.status, 'pending');
    assert.ok(store.setStatus(key, 'approved'));
    assert.deepEqual(store.get(key)?.png, png);
    assert.equal(store.list().length, 1);
    assert.equal(store.get('../' + key), undefined);
    assert.equal(fileSpriteStore(dir).get(key)?.status, 'approved', 'переживает перезапуск');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------- сервер ----------
async function fixture(root: string, images?: ReturnType<typeof createImageService>) {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist', images });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  return {
    origin,
    async stop() { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); },
    async request(path: string, init: { token?: string; body?: object } = {}) {
      const response = await fetch(origin + '/api' + path, {
        method: init.body ? 'POST' : 'GET',
        body: init.body && JSON.stringify(init.body),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
      });
      const type = response.headers.get('content-type') ?? '';
      return { status: response.status, type, body: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()),
        cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] };
    },
  };
}

test('сервер: жираф сразу играет похожим героем, спрайт проявляется, публикуется с готовым спрайтом', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-images-'));
  const f = mockFetch(() => ok(whiteSprite()));
  const server = await fixture(dir, createImageService({ config, store: memorySpriteStore(), fetcher: f.fetcher, review: 'trusted' }));
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const token = (await server.request('/session', { body: { nickname: 'Добрый Енот 7' } })).cookie;

  const made = await server.request('/generate', { token, body: { kind: 'invent', text: 'Жираф на скейте несёт торт' } });
  assert.equal(made.status, 201);
  const game = (made.body as { game: Record<string, unknown> }).game;
  assert.deepEqual(game.drawn, { creature: 'giraffe', accessory: 'skateboard' });
  assert.equal(game.heroName, 'Жираф');
  assert.equal(game.hero, 'unicorn');
  assert.ok(parseStored(game));
  const id = (made.body as { id: string }).id;

  const sprite = await server.request('/drafts/' + id + '/sprite', { token, body: {} });
  assert.equal(sprite.status, 200);
  const answer = sprite.body as { status: string; sprite: string; draft: { id: string; game: { drawn: { sprite: string }; levelId: string } } };
  assert.equal(answer.status, 'ready');
  assert.equal(answer.draft.game.drawn.sprite, answer.sprite);
  assert.equal(answer.draft.game.levelId, game.levelId, 'поле то же');
  const spriteCalls = () => f.calls.filter((c) => !String((c.body as FormData | undefined)?.get?.('prompt') ?? '').includes('four times'));
  assert.equal(spriteCalls().length, 1, 'дорисовка началась при создании, /sprite подхватил её (лист поз — отдельный фоновый запрос)');

  const png = await server.request('/sprites/' + answer.sprite + '.png');
  assert.equal(png.status, 200);
  assert.equal(png.type, 'image/png');
  assert.equal(decodePng(png.body as Buffer).width, 256);
  assert.equal((await server.request('/sprites/' + '0'.repeat(64) + '.png')).status, 404);

  const published = await server.request('/drafts/' + answer.draft.id + '/publish', { token, body: {} });
  assert.equal(published.status, 200);
  const opened = await server.request('/published/' + (published.body as { id: string }).id);
  assert.equal((opened.body as { game: { drawn: { sprite: string } } }).game.drawn.sprite, answer.sprite, 'второй игрок видит того же жирафа');

  // Публикация без явного /sprite всё равно забирает готовый спрайт.
  const second = await server.request('/generate', { token, body: { kind: 'invent', text: 'Жираф на скейте прячется от сторожа' } });
  assert.equal(second.status, 201);
  const pub2 = await server.request('/drafts/' + (second.body as { id: string }).id + '/publish', { token, body: {} });
  const opened2 = await server.request('/published/' + (pub2.body as { id: string }).id);
  assert.equal((opened2.body as { game: { drawn: { sprite?: string } } }).game.drawn.sprite, answer.sprite);

  const library = await server.request('/generate', { token, body: { kind: 'invent', text: 'Кот прячется от сторожа' } });
  assert.equal((await server.request('/drafts/' + (library.body as { id: string }).id + '/sprite', { token, body: {} })).status, 422);
});

test('сервер без ключа: игра создаётся, вместо спрайта — честное сообщение', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-images-off-'));
  const server = await fixture(dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const token = (await server.request('/session', { body: { nickname: 'Добрый Енот 7' } })).cookie;
  const made = await server.request('/generate', { token, body: { kind: 'invent', text: 'Динозаврик прыгает по кочкам' } });
  assert.equal(made.status, 201);
  const sprite = await server.request('/drafts/' + (made.body as { id: string }).id + '/sprite', { token, body: {} });
  assert.deepEqual(sprite.body, { status: 'fallback', reason: 'disabled', message: 'Нарисуем позже, пока вот такой герой.', hero: 'dragon' });
});
