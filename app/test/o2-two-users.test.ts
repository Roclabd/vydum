// O2 (жюри, P0): снимки и повтор на пути A–C протокола 06-ACCEPTANCE через настоящие маршруты главной формы.
// Два независимых пользователя, перезапуск сервера на той же базе, перенос кафе вместе с правилом, правка
// после публикации, копия, отзыв, проверка содержания при создании, правке и публикации.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { HttpError } from '../src/server/errors.ts';
import { createApp } from '../src/server/http.ts';
import { moveSource } from '../src/shared/mechanics/edits.ts';
import type { GameV6 } from '../src/shared/v6/index.ts';

const A = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
const B = 'Теперь лёд тает, как только на него попадает солнце';

type Body = Record<string, any>;

async function freePort() {
  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  return address.port;
}

/** Сервер на файле SQLite, который можно перезапустить на той же базе (как после обновления стенда). */
async function stand(t: { after: (f: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'vydum-o2-'));
  const file = join(root, 'test.sqlite');
  const port = await freePort();
  const origin = 'http://127.0.0.1:' + port;
  let store = openStore(file);
  let app: ReturnType<typeof createApp>;
  const start = async () => {
    app = createApp({ store, origin, dist: 'dist' });
    await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(port, '127.0.0.1', resolve); });
  };
  const stop = async () => {
    const closed = new Promise<void>((resolve) => app.close(() => resolve()));
    app.closeAllConnections();
    await closed; store.close();
  };
  await start();
  t.after(async () => { await stop(); await rm(root, { recursive: true, force: true }); });
  const request = async (path: string, init: { token?: string; key?: string; body?: object; method?: string } = {}) => {
    const response = await fetch(origin + '/api' + path, {
      method: init.method ?? (init.body ? 'POST' : 'GET'), body: init.body && JSON.stringify(init.body),
      headers: { 'Content-Type': 'application/json', Connection: 'close', 'Idempotency-Key': init.key ?? randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
    });
    return { status: response.status, body: await response.json() as Body };
  };
  const login = async (nickname: string) => {
    const response = await fetch(origin + '/api/session', {
      method: 'POST', body: JSON.stringify({ nickname }),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin },
    });
    assert.equal(response.status, 201);
    return (response.headers.get('set-cookie') ?? '').split(';')[0];
  };
  /** Перезапуск процесса: новое приложение и новое подключение к тому же файлу базы. */
  const restart = async () => { await stop(); store = openStore(file); await start(); };
  return { request, login, restart, file, get store() { return store; } };
}

const ruleIds = (g: GameV6) => g.rules.map((r) => r.id).sort();
const sourceAt = (g: GameV6) => { const s = g.world.objects.find((o) => o.kind === 'source')!; return s.y * g.world.w + s.x; };
const mapOf = (g: GameV6) => g.world.objects.map((o) => o.id + ':' + o.kind + '@' + o.x + ',' + o.y).join('|');

test('O2: два пользователя — снимок публикации, перенос кафе с правилом, правка после публикации, копия, отзыв, перезапуск', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const s = await stand(t);
  const author = await s.login('Добрый Енот 3');
  const reader = await s.login('Тихий Ёжик 7');
  const drafts = async () => (await s.request('/drafts?v=6', { token: author })).body.drafts.length as number;

  // A. Создание из главной формы и повтор той же отправки: одна запись.
  const createKey = randomUUID();
  const made = await s.request('/v6/compose', { token: author, key: createKey, body: { text: A } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const v1 = made.body.game as GameV6;
  assert.ok(made.body.proofTicks > 0, 'есть доказанное решение');
  const again = await s.request('/v6/compose', { token: author, key: createKey, body: { text: A } });
  assert.equal(again.body.id, made.body.id, 'повтор той же отправки — та же версия');
  const before = await drafts();

  // Перенос кафе: допустимая клетка — новая версия с тем же правилом; занятая и непроходимая — отказ без записи.
  const empty = [...Array(v1.world.w * v1.world.h).keys()].filter((c) => !v1.world.objects.some((o) => o.y * v1.world.w + o.x === c));
  const fit = empty.map((c) => ({ c, g: moveSource(v1, c, made.body.id) }))
    .map(({ c, g }) => ({ c, ok: Boolean(g && s.store.proveV6(g)?.certificate) }));
  const good = fit.find((f) => f.ok)?.c;
  const bad = fit.find((f) => !f.ok)?.c;
  assert.ok(good !== undefined, 'есть допустимая клетка для кафе');
  const occupied = v1.world.objects.find((o) => o.kind !== 'source')!;
  const busy = await s.request('/v6/compose', { token: author, body: { baseId: made.body.id, sourceCell: occupied.y * v1.world.w + occupied.x } });
  assert.equal(busy.status, 422);
  assert.equal(busy.body.error, 'occupied');
  // На фиксированном поле есть клетка, откуда заказ не выполнить: сервер обязан отказать, прежняя версия остаётся.
  assert.ok(bad !== undefined, 'есть клетка, ломающая проходимость');
  const broken = await s.request('/v6/compose', { token: author, body: { baseId: made.body.id, sourceCell: bad } });
  assert.equal(broken.status, 422, 'перенос, ломающий проходимость, отклонён');
  assert.equal(broken.body.error, 'v6_unproven');
  assert.equal(await drafts(), before, 'отказы не создают версий');
  const moved = await s.request('/v6/compose', { token: author, body: { baseId: made.body.id, sourceCell: good } });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  const v2 = moved.body.game as GameV6;
  assert.equal(sourceAt(v2), good, 'кафе на новом месте');
  assert.deepEqual(ruleIds(v2), ruleIds(v1), 'правило то же');
  assert.equal(moved.body.parentId, made.body.id);

  // B. Правка правила на перенесённой версии: кафе остаётся там же; непонятная правка — отказ, исходная доступна.
  const unknown = await s.request('/v6/compose', { token: author, body: { baseId: moved.body.id, text: 'Пусть всё будет фиолетовое' } });
  assert.equal(unknown.status, 422);
  const melted = await s.request('/v6/compose', { token: author, body: { baseId: moved.body.id, text: B } });
  assert.equal(melted.status, 201, JSON.stringify(melted.body));
  const v3 = melted.body.game as GameV6;
  assert.notDeepEqual(ruleIds(v3), ruleIds(v2), 'правило поменялось');
  assert.equal(mapOf(v3), mapOf(v2), 'карта и положение кафе сохранены вместе с правилом');
  for (const id of [made.body.id, moved.body.id]) {
    assert.equal((await s.request('/drafts/' + id + '/v6', { token: author })).status, 200, 'соседние версии не стёрты');
  }

  // Публикация проверенного снимка: повтор тем же ключом и новым ключом не создаёт вторую публикацию.
  const pubKey = randomUUID();
  const pub = await s.request('/drafts/' + melted.body.id + '/publish', { token: author, key: pubKey, body: { allowCopy: true } });
  assert.equal(pub.status, 200);
  assert.equal((await s.request('/drafts/' + melted.body.id + '/publish', { token: author, key: pubKey, body: { allowCopy: true } })).body.id, pub.body.id);
  assert.equal((await s.request('/drafts/' + melted.body.id + '/publish', { token: author, body: { allowCopy: true } })).body.id, pub.body.id);
  assert.equal((await s.request('/drafts/' + melted.body.id + '/publish', { token: reader, body: {} })).status, 404, 'чужой черновик не публикуется');

  // Перезапуск сервера на той же базе: Б открывает игру из ленты без данных А.
  await s.restart();
  const listed = (await s.request('/feed?v=6', { token: reader })).body.games.filter((g: Body) => g.id === pub.body.id);
  assert.equal(listed.length, 1, 'в ленте ровно одна запись');
  assert.equal(listed[0].author, 'Добрый Енот 3');
  const opened = await s.request('/published/' + pub.body.id, { token: reader });
  assert.equal(opened.status, 200);
  const shown = opened.body.game as GameV6;
  assert.ok(v3.revision.parent, 'автор сохраняет ссылку на родительский черновик');
  const publicSnapshot = { ...v3, revision: { ...v3.revision, parent: null } };
  assert.deepEqual(shown, publicSnapshot, 'Б получает правило, карту и начальное состояние без приватного родителя');
  assert.equal(sourceAt(shown), good, 'перенос кафе виден другому пользователю');
  for (const leak of ['userId', 'ownerId', 'owner', 'parentId', 'requestKey', 'session']) {
    assert.ok(!(leak in opened.body), 'нет служебного поля ' + leak);
  }
  assert.equal((await s.request('/drafts/' + melted.body.id + '/v6', { token: reader })).status, 404, 'черновик А Б не открывает');
  assert.equal((await s.request('/v6/compose', { token: reader, body: { baseId: melted.body.id, text: B } })).status, 404, 'и не правит');
  // Повтор хода: эквивалентное состояние — снимок открывается одинаково и доказывается тем же решением.
  const replay = (await s.request('/published/' + pub.body.id, { token: reader })).body.game as GameV6;
  assert.deepEqual(replay, shown);
  assert.equal(s.store.proveV6(replay)?.certificate?.ticks, s.store.proveV6(v3)?.certificate?.ticks);

  // А меняет оригинал после публикации — у Б прежний снимок.
  const back = await s.request('/v6/compose', { token: author, body: { baseId: melted.body.id, sourceCell: empty.find((c) => c !== good && fit.find((f) => f.c === c)?.ok) ?? good } });
  assert.ok([201, 422].includes(back.status));
  assert.deepEqual((await s.request('/published/' + pub.body.id, { token: reader })).body.game, publicSnapshot, 'публикация не следует за черновиком');

  // C. Копия Б живёт отдельно: правка копии не трогает оригинал, повтор копии не плодит записи.
  const copyKey = randomUUID();
  const copy = await s.request('/remix', { token: reader, key: copyKey, body: { publication: pub.body.id } });
  assert.equal(copy.status, 201);
  assert.equal(copy.body.parentId, null);
  assert.equal((await s.request('/remix', { token: reader, key: copyKey, body: { publication: pub.body.id } })).body.id, copy.body.id);
  const other = fit.find((f) => f.ok && f.c !== good)?.c;
  assert.ok(other !== undefined);
  const changed = await s.request('/v6/compose', { token: reader, body: { baseId: copy.body.id, sourceCell: other } });
  assert.equal(changed.status, 201);
  assert.equal(sourceAt(changed.body.game), other);
  assert.deepEqual((await s.request('/drafts/' + melted.body.id + '/v6', { token: author })).body.game, v3, 'оригинал А цел');

  // Отзыв: новый запрос по ссылке не открывает оригинал, копия Б остаётся.
  assert.equal((await s.request('/published/' + pub.body.id, { token: reader, method: 'DELETE' })).status, 404, 'отозвать может только автор');
  assert.equal((await s.request('/published/' + pub.body.id, { token: author, method: 'DELETE' })).status, 200);
  await s.restart();
  assert.equal((await s.request('/published/' + pub.body.id, { token: reader })).status, 404);
  assert.ok(!(await s.request('/feed?v=6')).body.games.some((g: Body) => g.id === pub.body.id));
  assert.equal((await s.request('/remix', { token: reader, body: { publication: pub.body.id } })).status, 404);
  assert.equal((await s.request('/drafts/' + copy.body.id + '/v6', { token: reader })).status, 200, 'копия Б жива');
  // Повтор старой квитанции не возвращает отозванную публикацию к жизни.
  const stale = await s.request('/drafts/' + melted.body.id + '/publish', { token: author, key: pubKey, body: { allowCopy: true } });
  assert.equal(stale.body.withdrawn, true);
  assert.equal((await s.request('/published/' + pub.body.id, { token: reader })).status, 404);
});

test('O2/07: проверка содержания при создании, правке и публикации; Б не видит недопустимого', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const s = await stand(t);
  const author = await s.login('Добрый Енот 3');
  const made = await s.request('/v6/compose', { token: author, body: { text: A } });
  assert.equal(made.status, 201);

  // Синтетический контакт, внешняя ссылка, запрещённое слово и неверный формат — при создании и при правке.
  const bad = ['Я дракон, позвони мне 8 900 123 45 67', 'Я дракон, заходи на www.example.com', 'Я дракон и ты дебил'];
  for (const text of bad) {
    assert.equal((await s.request('/v6/compose', { token: author, body: { text } })).status, 422, 'создание: ' + text.slice(-12));
    assert.equal((await s.request('/v6/compose', { token: author, body: { baseId: made.body.id, text } })).status, 422, 'правка: ' + text.slice(-12));
  }
  for (const body of [{ text: A, extra: 1 }, { text: 'я'.repeat(281) }, { text: 42 }]) {
    const r = await s.request('/v6/compose', { token: author, body });
    assert.ok(r.status === 400 || r.status === 422, 'неверный формат отклонён: ' + r.status);
  }

  // Поля плана (в том числе пришедшие от модели) проверяются при записи черновика, а не только при публикации.
  const game = made.body.game as GameV6;
  const tainted: GameV6 = { ...game, presentation: { ...game.presentation, names: { ...game.presentation.names, source: 'кафе 89001234567' } } };
  assert.throws(() => s.store.saveV6('any-owner', tainted, null, randomUUID()), (e: unknown) => e instanceof HttpError && e.status === 422);

  // Запись в обход сервера (старая база, ручная правка) не публикуется и не попадает в ленту.
  const db = new DatabaseSync(s.file);
  try {
    db.prepare('UPDATE versions SET game = ? WHERE id = ?').run(JSON.stringify(tainted), made.body.id);
  } finally { db.close(); }
  assert.equal((await s.request('/drafts/' + made.body.id + '/publish', { token: author, body: {} })).status, 422);
  assert.ok(!(await s.request('/feed?v=6')).body.games.some((g: Body) => g.author === 'Добрый Енот 3'));
});
