// Часть C, «Живость»: лист поз от модели как улучшение поверх одиночного спрайта. Только моки.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decodePng, encodePng, prepareSprite, type Rgba } from '../src/server/png.ts';
import {
  POSES, POSE_PROMPT, checkPoseSheet, createImageService, fileSpriteStore, memorySpriteStore, posesKey, spriteKey,
  type ImageConfig, type SpriteStore,
} from '../src/server/images.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { parseStored } from '../src/shared/stored.ts';

type Px = [number, number, number, number];
const WHITE: Px = [255, 255, 255, 255];
const ORANGE: Px = [240, 140, 40, 255];
const DARK: Px = [60, 40, 30, 255];
const BLUE: Px = [40, 90, 230, 255];

/** Персонаж-заглушка: эллипс с тёмным контуром и «глазом». */
type Figure = { cx: number; cy: number; rx: number; ry: number; color?: Px };
function draw(w: number, h: number, figures: Figure[]): Buffer {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = WHITE;
    for (const f of figures) {
      const d = ((x - f.cx) / f.rx) ** 2 + ((y - f.cy) / f.ry) ** 2;
      if (d < 1) c = d > 0.85 ? DARK : (x - f.cx - f.rx * 0.4) ** 2 + (y - f.cy + f.ry * 0.3) ** 2 < 36 ? DARK : f.color ?? ORANGE;
    }
    data.set(c, (y * w + x) * 4);
  }
  return encodePng({ width: w, height: h, data } as Rgba);
}
const baseSprite = () => prepareSprite(draw(512, 512, [{ cx: 256, cy: 256, rx: 120, ry: 160 }])).png;
/** Лист 2×2 по 512: стоит, шаг (чуть наклонён), радость (выше), сон (лёжа). */
const goodSheet = (over: Partial<Record<number, Partial<Figure>>> = {}) => {
  const cells: Figure[] = [
    { cx: 256, cy: 256, rx: 120, ry: 160 },
    { cx: 768, cy: 256, rx: 130, ry: 155 },
    { cx: 256, cy: 750, rx: 115, ry: 170 },
    { cx: 768, cy: 790, rx: 190, ry: 95 },
  ];
  return draw(1024, 1024, cells.map((f, i) => ({ ...f, ...over[i] })));
};

test('проверка листа поз: согласованный принят, чужой, разрезанный, разномасштабный и неверная раскладка — нет', () => {
  const base = baseSprite();
  const good = checkPoseSheet(base, goodSheet());
  assert.equal(good.ok, true, String(good.reason) + JSON.stringify(good.metrics));
  assert.equal(good.frames.length, POSES.length);
  for (const f of good.frames) assert.deepEqual([f.width, f.height], [256, 256]);
  assert.ok(good.metrics.palette.every((p) => p >= 0.8), JSON.stringify(good.metrics.palette));

  const wide = checkPoseSheet(base, draw(2048, 512, [
    { cx: 256, cy: 256, rx: 120, ry: 160 }, { cx: 768, cy: 256, rx: 130, ry: 155 },
    { cx: 1280, cy: 256, rx: 115, ry: 170 }, { cx: 1792, cy: 300, rx: 190, ry: 95 },
  ]));
  assert.equal(wide.ok, true, 'полоса 4×1 тоже принимается: ' + wide.reason);

  const cases: [string, Buffer, RegExp][] = [
    ['другой персонаж (палитра)', goodSheet({ 1: { color: BLUE } }), /палитра step/],
    ['разрезан границей ячейки', goodSheet({ 0: { cx: 420 } }), /разрезан/],
    ['разный размер', goodSheet({ 1: { rx: 60, ry: 75 } }), /размер|площадь/],
    ['пропорции', goodSheet({ 2: { rx: 40, ry: 200 } }), /пропорции happy/],
    ['пустой кадр', goodSheet({ 3: { rx: 1, ry: 1 } }), /пустой кадр sleep/],
    ['раскладка 3:2', draw(768, 512, [{ cx: 200, cy: 200, rx: 80, ry: 100 }]), /раскладка/],
  ];
  for (const [name, sheet, reason] of cases) {
    const r = checkPoseSheet(base, sheet);
    assert.equal(r.ok, false, name);
    assert.match(String(r.reason), reason, name + ': ' + r.reason);
    assert.equal(r.frames.length, 0);
  }
});

// ---------- сервис на моках ----------
const config: ImageConfig = { base: 'https://images.example.test/v1', key: 'sk-test-secret', model: 'gemini-2.5-flash-image', fallbackModel: 'gpt-image-1' };
type Call = { url: string; prompt: string; image: Blob | null };
const ok = (bytes: Buffer) => new Response(JSON.stringify({ data: [{ b64_json: bytes.toString('base64') }] }), { status: 200 });
const isPoses = (c: Call) => c.prompt.includes('four times');

/** Мок: спрайт — обычная картинка, лист поз — answer(). */
function mock(sheet: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = init?.body;
    const form = body instanceof FormData ? body : null;
    const prompt = form ? String(form.get('prompt')) : String(JSON.parse(String(body)).prompt);
    const call = { url: String(input), prompt, image: (form?.get('image') as Blob | null) ?? null };
    calls.push(call);
    return isPoses(call) ? sheet() : ok(draw(512, 512, [{ cx: 256, cy: 256, rx: 120, ry: 160 }]));
  }) as typeof fetch;
  return { calls, fetcher };
}

async function approvedSprite(store: SpriteStore, creature = 'giraffe') {
  const key = spriteKey(creature, null, null);
  store.put({ key, creature, accessory: null, color: null, status: 'approved', model: 'm', createdAt: 1, png: baseSprite() });
  return key;
}

test('лист поз: принят и закэширован, референс — сам спрайт, в запросе нет слов ребёнка', async () => {
  const store = memorySpriteStore();
  const base = await approvedSprite(store);
  const m = mock(() => ok(goodSheet()));
  const service = createImageService({ config, store, fetcher: m.fetcher, review: 'trusted' });
  const first = await service.drawPoses('u1', base);
  assert.deepEqual(first, { status: 'ready', key: posesKey(base), cached: false });
  assert.equal(m.calls.length, 1);
  assert.equal(m.calls[0].url, 'https://images.example.test/v1/images/edits');
  assert.equal(m.calls[0].prompt, POSE_PROMPT);
  assert.ok(!/[а-яё]/i.test(m.calls[0].prompt));
  assert.deepEqual(Buffer.from(await m.calls[0].image!.arrayBuffer()), store.get(base)!.png, 'референс — одобренный спрайт');
  const strip = decodePng(service.png(posesKey(base))!);
  assert.deepEqual([strip.width, strip.height], [256 * POSES.length, 256]);
  assert.equal(strip.data[3], 0, 'фон прозрачный');
  assert.deepEqual(await service.drawPoses('u2', base), { status: 'ready', key: posesKey(base), cached: true });
  assert.equal(m.calls.length, 1, 'лист рисуется один раз для всех');
  assert.equal(store.get(posesKey(base))?.kind, 'poses');

  // Без модерации картинок и без trusted — ждёт ручной проверки, не отдаётся.
  const manualStore = memorySpriteStore();
  const manualBase = await approvedSprite(manualStore);
  const manual = createImageService({ config, store: manualStore, fetcher: mock(() => ok(goodSheet())).fetcher });
  assert.equal((await manual.drawPoses('u1', manualBase)).status, 'pending');
  assert.equal(manual.png(posesKey(manualBase)), undefined);
});

test('лист поз: несогласованный отклонён и не перерисовывается, откат на один спрайт', async () => {
  const store = memorySpriteStore();
  const base = await approvedSprite(store);
  const m = mock(() => ok(goodSheet({ 1: { color: BLUE } })));
  const service = createImageService({ config, store, fetcher: m.fetcher, review: 'trusted' });
  assert.deepEqual(await service.drawPoses('u1', base), { status: 'single', reason: 'inconsistent' });
  assert.deepEqual(await service.drawPoses('u1', base), { status: 'single', reason: 'rejected' });
  assert.equal(m.calls.length, 1, 'за отклонённый лист не платим по кругу');
  assert.equal(service.png(posesKey(base)), undefined);
  assert.equal(service.status(base), 'approved', 'спрайт остаётся');

  const moderated = memorySpriteStore();
  const mb = await approvedSprite(moderated);
  const strict = createImageService({ config, store: moderated, fetcher: mock(() => ok(goodSheet())).fetcher, moderateImage: async () => 'reject' });
  assert.deepEqual(await strict.drawPoses('u1', mb), { status: 'single', reason: 'rejected' });

  // Сбой транспорта: основная и резервная модель, затем один спрайт.
  const failing = memorySpriteStore();
  const fb = await approvedSprite(failing);
  const f = mock(() => new Response('{}', { status: 503 }));
  const flaky = createImageService({ config, store: failing, fetcher: f.fetcher, review: 'trusted' });
  assert.deepEqual(await flaky.drawPoses('u1', fb), { status: 'single', reason: 'failed' });
  assert.equal(f.calls.length, 2);
  assert.equal(failing.get(posesKey(fb)), undefined, 'сбой транспорта не запоминается — можно попробовать позже');

  // Нет одобренного спрайта, выключено, чужой ключ.
  const empty = memorySpriteStore();
  const svc = createImageService({ config, store: empty, fetcher: mock(() => ok(goodSheet())).fetcher, review: 'trusted' });
  assert.deepEqual(await svc.drawPoses('u1', spriteKey('lion', null, null)), { status: 'single', reason: 'no-sprite' });
  empty.put({ ...empty.get(await approvedSprite(empty))!, status: 'pending' });
  assert.deepEqual(await svc.drawPoses('u1', spriteKey('giraffe', null, null)), { status: 'single', reason: 'no-sprite' }, 'неодобренный спрайт');
  const offStore = memorySpriteStore();
  const ob = await approvedSprite(offStore);
  assert.deepEqual(await createImageService({ config: null, store: offStore }).drawPoses('u1', ob), { status: 'single', reason: 'disabled' });
  await assert.rejects(svc.drawPoses('u1', '../x'), TypeError);
});

test('лист поз: лимит вызовов общий с дорисовкой, фон не занимает место героя', async () => {
  const store = memorySpriteStore();
  const base = await approvedSprite(store);
  const m = mock(() => ok(goodSheet()));
  const service = createImageService({ config, store, fetcher: m.fetcher, review: 'trusted', perUser: 1 });
  assert.equal((await service.draw('u1', { creature: 'elephant' })).status, 'ready');
  assert.deepEqual(await service.drawPoses('u1', base), { status: 'single', reason: 'limit' });
  assert.equal((await service.drawPoses('u2', base)).status, 'ready');

  // Пока лист рисуется, дорисовка героя не получает «занято».
  const slowStore = memorySpriteStore();
  const sb = await approvedSprite(slowStore);
  const slow = mock(async () => { await new Promise((r) => setTimeout(r, 40)); return ok(goodSheet()); });
  const busy = createImageService({ config, store: slowStore, fetcher: slow.fetcher, review: 'trusted', maxConcurrent: 1 });
  const [poses, hero] = await Promise.all([busy.drawPoses('u1', sb), busy.draw('u2', { creature: 'zebra' })]);
  assert.deepEqual([poses.status, hero.status], ['ready', 'ready']);
});

test('лист поз: файловое хранилище переживает перезапуск', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-poses-'));
  try {
    const store = fileSpriteStore(dir);
    const base = await approvedSprite(store);
    const service = createImageService({ config, store, fetcher: mock(() => ok(goodSheet())).fetcher, review: 'trusted' });
    assert.equal((await service.drawPoses('u1', base)).status, 'ready');
    const again = fileSpriteStore(dir).get(posesKey(base));
    assert.equal(again?.kind, 'poses');
    assert.equal(decodePng(again!.png).width, 1024);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('сервер: лист поз в фоне после спрайта, подключается в /sprite и публикации; без листа — один спрайт', async t => {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const dir = await mkdtemp(join(tmpdir(), 'vydum-poses-http-'));
  let sheet = () => ok(goodSheet());
  const m = mock(() => sheet());
  const store = openStore(join(dir, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist', images: createImageService({ config, store: memorySpriteStore(), fetcher: m.fetcher, review: 'trusted' }) });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); await rm(dir, { recursive: true, force: true }); });
  const request = async (path: string, init: { token?: string; body?: object; key?:string } = {}) => {
    const response = await fetch(origin + '/api' + path, {
      method: init.body ? 'POST' : 'GET', body: init.body && JSON.stringify(init.body),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': init.key ?? randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
    });
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, body: type.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer()),
      cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] };
  };
  const token = (await request('/session', { body: { nickname: 'Добрый Енот 7' } })).cookie;
  type Drawn = { sprite?: string; poses?: string };
  type Answer = { status: string; sprite: string; draft: { id: string; game: { drawn: Drawn; levelId: string } } };

  const made = await request('/generate', { token, body: { kind: 'invent', text: 'Жираф несёт торт' } });
  assert.equal(made.status, 201);
  const id = (made.body as { id: string }).id;
  const first = (await request('/drafts/' + id + '/sprite', { token, body: {} })).body as Answer;
  assert.equal(first.status, 'ready');
  assert.equal(first.draft.game.drawn.poses, undefined, 'лист ещё рисуется — игра уже идёт с одним спрайтом');
  // Фоновая задача завершается быстро на моке; ждём её появления.
  const posesId = posesKey(first.sprite);
  for (let i = 0; i < 50 && (await request('/sprites/' + posesId + '.png')).status !== 200; i++) await new Promise((r) => setTimeout(r, 10));
  const strip = await request('/sprites/' + posesId + '.png');
  assert.equal(strip.status, 200);
  assert.equal(decodePng(strip.body as Buffer).width, 1024);

  const second = (await request('/drafts/' + first.draft.id + '/sprite', { token, body: {} })).body as Answer;
  assert.deepEqual(second.draft.game.drawn, { creature: 'giraffe', accessory: null, sprite: first.sprite, poses: posesId });
  assert.equal(second.draft.game.levelId, first.draft.game.levelId);
  assert.ok(parseStored(second.draft.game));

  // Публикация черновика без листа сама подключает готовый лист.
  const key = randomUUID();
  const published = await request('/drafts/' + first.draft.id + '/publish', { token, body: {}, key });
  const retry = await request('/drafts/' + first.draft.id + '/publish', { token, body: {}, key });
  assert.equal(retry.status,200);
  assert.deepEqual(retry.body,published.body);
  const attachedId=(published.body as {draftId:string}).draftId;
  assert.ok(attachedId && attachedId!==first.draft.id);
  const attached=await request('/drafts/'+attachedId,{token});
  assert.equal((attached.body as {publicationId:string}).publicationId,(published.body as {id:string}).id);
  const opened = await request('/published/' + (published.body as { id: string }).id);
  assert.equal((opened.body as { game: { drawn: Drawn } }).game.drawn.poses, posesId, 'второй игрок видит те же позы');
  assert.equal(m.calls.filter(isPoses).length, 1);

  // Несогласованный лист: игра и публикация — с одним спрайтом.
  sheet = () => ok(goodSheet({ 2: { color: BLUE } }));
  const other = await request('/generate', { token, body: { kind: 'invent', text: 'Слон несёт торт' } });
  const answer = (await request('/drafts/' + (other.body as { id: string }).id + '/sprite', { token, body: {} })).body as Answer;
  assert.equal(answer.status, 'ready');
  await new Promise((r) => setTimeout(r, 100));
  const pub = await request('/drafts/' + answer.draft.id + '/publish', { token, body: {} });
  const seen = (await request('/published/' + (pub.body as { id: string }).id)).body as { game: { drawn: Drawn } };
  assert.equal(seen.game.drawn.sprite, answer.sprite);
  assert.equal(seen.game.drawn.poses, undefined);

  // Лист поз без спрайта не проходит схему.
  assert.equal(parseStored({ ...second.draft.game, drawn: { creature: 'giraffe', accessory: null, poses: posesId } }), undefined);
});
