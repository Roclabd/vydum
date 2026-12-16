// HTTP-проверки авторства, правок и публикации игр сборщика v6.1.
// Два профиля, тестовая база в памяти, модель не вызывается. Проверяем то, что видит ребёнок и чужой профиль:
// чужую игру нельзя прочитать, изменить, перенести или опубликовать; отклонённая правка не портит прежнюю
// версию; копия независима от оригинала; отозванная публикация недоступна; запросы с чужого сайта и слишком
// большие тела отклоняются.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy } from '../src/server/strategy.ts';

const CAFE = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';

async function serve(t: { after: (f: () => Promise<void>) => void }) {
  const sock = createServer();
  await new Promise<void>((r) => sock.listen(0, '127.0.0.1', r));
  const addr = sock.address();
  assert.ok(addr && typeof addr === 'object');
  await new Promise<void>((r) => sock.close(() => r()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const ownerKey = randomUUID();
  const app = createApp({ origin, store, dist: 'dist', strategy: strategy({ ...defaults, mode: 'economy' }), ownerKey, specModels: [] });
  await new Promise<void>((r) => app.listen(addr.port, '127.0.0.1', r));
  t.after(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    store.close();
    if (before) process.env.VYDUM_V6 = before;
    else delete process.env.VYDUM_V6;
  });
  const call = async (cookie: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(origin + '/api/' + path, {
      method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      headers: { origin, cookie, 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...headers },
    });
    const text = await r.text();
    let json: any;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, cookie: r.headers.get('set-cookie') };
  };
  const profile = async (nickname?: string) => {
    if (!nickname) nickname = (await call('', 'GET', 'nicknames')).body.options[0];
    const login = await call('', 'POST', 'session', { nickname });
    assert.equal(login.status, 201);
    return login.cookie!.split(';')[0];
  };
  return { call, profile, origin, ownerKey, store };
}

test('чужой профиль не читает, не правит, не переносит и не публикует чужую игру', async (t) => {
  const { call, profile } = await serve(t);
  const alice = await profile(), bob = await profile();
  const made = await call(alice, 'POST', 'v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  const id = made.body.id;
  assert.equal((await call(alice, 'GET', 'drafts/' + id + '/v6')).status, 200);
  assert.equal((await call(bob, 'GET', 'drafts/' + id + '/v6')).status, 404);
  assert.equal((await call(bob, 'POST', 'v6/compose', { baseId: id, text: 'пусть лёд тает на солнце' })).status, 404);
  assert.equal((await call(bob, 'POST', 'v6/compose', { baseId: id, sourceCell: 0 })).status, 404);
  const pub = await call(bob, 'POST', 'drafts/' + id + '/publish', { allowCopy: true });
  assert.ok([403, 404].includes(pub.status), 'публикация чужой игры: ' + pub.status);
  // Список черновиков второго профиля не содержит чужую игру.
  const list = await call(bob, 'GET', 'drafts');
  assert.ok(!JSON.stringify(list.body).includes(id));
});

test('отклонённая правка не меняет прежнюю версию, удачная — создаёт новую с родителем', async (t) => {
  const { call, profile } = await serve(t);
  const alice = await profile();
  const made = await call(alice, 'POST', 'v6/compose', { text: CAFE });
  const id = made.body.id;
  const before = await call(alice, 'GET', 'drafts/' + id + '/v6');
  const rejected = await call(alice, 'POST', 'v6/compose', { baseId: id, text: 'пусть все летают на ракетах в космос' });
  assert.ok(rejected.status === 422 || (rejected.status === 200 && 'nothing' in rejected.body), 'непонятная правка: ' + rejected.status);
  const occupied = await call(alice, 'POST', 'v6/compose', { baseId: id, sourceCell: 255 });
  assert.ok(occupied.status >= 400 && occupied.status < 500, 'перенос за карту: ' + occupied.status);
  const after = await call(alice, 'GET', 'drafts/' + id + '/v6');
  assert.deepEqual(after.body.game, before.body.game);
  const edited = await call(alice, 'POST', 'v6/compose', { baseId: id, text: 'пусть лёд тает на солнце' });
  assert.equal(edited.status, 201);
  assert.notEqual(edited.body.id, id);
  assert.equal(edited.body.parentId, id);
  // Прежняя версия цела и после удачной правки.
  assert.deepEqual((await call(alice, 'GET', 'drafts/' + id + '/v6')).body.game, before.body.game);
});

test('копия независима, отзыв публикации закрывает доступ, копия остаётся у второго автора', async (t) => {
  const { call, profile } = await serve(t);
  const alice = await profile(), bob = await profile();
  const id = (await call(alice, 'POST', 'v6/compose', { text: CAFE })).body.id;
  const pub = await call(alice, 'POST', 'drafts/' + id + '/publish', { allowCopy: true });
  assert.equal(pub.status, 200);
  const publicId = pub.body.publicId ?? pub.body.id ?? pub.body.publication;
  assert.ok(typeof publicId === 'string', 'нет идентификатора публикации: ' + JSON.stringify(pub.body));
  assert.equal((await call(bob, 'GET', 'published/' + publicId)).status, 200);
  const copy = await call(bob, 'POST', 'remix', { publication: publicId });
  assert.equal(copy.status, 201);
  const copyId = copy.body.id;
  assert.notEqual(copyId, id);
  const copyBefore = (await call(bob, 'GET', 'drafts/' + copyId + '/v6')).body.game;
  // Автор правит оригинал — копия не меняется; копию правит второй автор — оригинал не меняется.
  assert.equal((await call(alice, 'POST', 'v6/compose', { baseId: id, text: 'пусть лёд тает на солнце' })).status, 201);
  assert.deepEqual((await call(bob, 'GET', 'drafts/' + copyId + '/v6')).body.game, copyBefore);
  const original = (await call(alice, 'GET', 'drafts/' + id + '/v6')).body.game;
  assert.equal((await call(bob, 'POST', 'v6/compose', { baseId: copyId, text: 'пусть лёд тает на солнце' })).status, 201);
  assert.deepEqual((await call(alice, 'GET', 'drafts/' + id + '/v6')).body.game, original);
  // Отзыв: второй профиль отозвать чужую публикацию не может, автор — может; после отзыва ссылка недоступна.
  const foreign = await call(bob, 'DELETE', 'published/' + publicId);
  assert.ok(foreign.status >= 400, 'чужой отзыв: ' + foreign.status);
  assert.equal((await call(bob, 'GET', 'published/' + publicId)).status, 200);
  const withdraw = await call(alice, 'DELETE', 'published/' + publicId);
  assert.ok(withdraw.status < 300, 'отзыв автором: ' + withdraw.status);
  assert.equal((await call(bob, 'GET', 'published/' + publicId)).status, 404);
  assert.equal((await call(bob, 'GET', 'drafts/' + copyId + '/v6')).status, 200);
});

test('v6: только два серверных псевдонима в копии, её правке и публикации', async (t) => {
  const { call, profile, store } = await serve(t);
  const originalAuthor = 'Тихий Ёжик 7', copyAuthor = 'Добрый Енот 3', thirdAuthor = 'Смелая Сова 9';
  const alice = await profile(originalAuthor), bob = await profile(copyAuthor), eve = await profile(thirdAuthor);
  const makePublic = async (owner: string, version: string) => {
    const r = await call(owner, 'POST', 'drafts/' + version + '/publish', { allowCopy: true });
    assert.equal(r.status, 200);
    return r.body.id as string;
  };
  const getDraft = (owner: string, id: string) => call(owner, 'GET', 'drafts/' + id + '/v6');
  const getPublic = (id: string) => call('', 'GET', 'published/' + id);
  const edit = (owner: string, baseId: string) => call(owner, 'POST', 'v6/compose', { baseId, text: 'пусть лёд тает на солнце' });
  const made = await call(alice, 'POST', 'v6/compose', { text: CAFE });
  assert.equal(made.status, 201);
  const published = await makePublic(alice, made.body.id);
  const source = await getPublic(published);
  assert.equal(source.body.author, originalAuthor);
  assert.equal(source.body.copyCredit, undefined);
  assert.equal((await call(bob, 'POST', 'remix', { publication: published, copyCredit: {originalAuthor:thirdAuthor,copyAuthor} })).status, 422);

  const key = randomUUID();
  const copy = await call(bob, 'POST', 'remix', { publication: published }, { 'idempotency-key': key });
  const credit = { originalAuthor, copyAuthor };
  assert.equal(copy.status, 201);
  assert.deepEqual(copy.body.copyCredit, credit);
  assert.equal(copy.body.author, undefined);
  assert.equal(copy.body.game.copyCredit, undefined);
  assert.equal(copy.body.parentId, null);
  assert.equal(copy.body.game.revision.parent, null);
  assert.ok(!JSON.stringify(copy.body).includes(made.body.id));
  assert.ok(!JSON.stringify(copy.body).includes(published));
  const retry = await call(bob, 'POST', 'remix', { publication: published }, { 'idempotency-key': key });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, copy.body.id);
  assert.deepEqual(retry.body.copyCredit, credit);
  assert.deepEqual((await getDraft(bob, copy.body.id)).body.copyCredit, credit);
  assert.equal((await getDraft(alice, copy.body.id)).status, 404);
  assert.equal((await getDraft(bob, made.body.id)).status, 404);

  const edited = await edit(bob, copy.body.id);
  assert.equal(edited.status, 201);
  assert.deepEqual(edited.body.copyCredit, credit);
  assert.deepEqual((await getDraft(bob, edited.body.id)).body.copyCredit, credit);
  const sharedCopyId = await makePublic(bob, edited.body.id);
  const sharedCopy = await getPublic(sharedCopyId);
  assert.equal(sharedCopy.body.author, copyAuthor);
  assert.equal(sharedCopy.body.parentId, undefined);
  assert.equal(sharedCopy.body.game.revision.parent, null);
  assert.deepEqual(sharedCopy.body.copyCredit, credit);
  const snapshot = JSON.stringify(sharedCopy.body);
  const aliceSession = (await call(alice, 'GET', 'session')).body.saveProfile;
  const bobSession = (await call(bob, 'GET', 'session')).body.saveProfile;
  for (const hidden of [made.body.id, copy.body.id, edited.body.id, published, aliceSession, bobSession, CAFE]) {
    assert.equal(typeof hidden, 'string');
    assert.ok(!snapshot.includes(hidden));
  }
  assert.equal((await call(alice, 'DELETE', 'published/' + published)).status, 200);
  assert.equal((await getPublic(published)).status, 404);
  assert.deepEqual((await getDraft(bob, copy.body.id)).body.copyCredit, credit);
  assert.deepEqual((await getPublic(sharedCopyId)).body.copyCredit, credit);
  const second = await call(eve, 'POST', 'remix', { publication: sharedCopyId });
  assert.equal(second.status, 201);
  assert.deepEqual((await getDraft(eve, second.body.id)).body.copyCredit, { originalAuthor, copyAuthor:thirdAuthor });

  // Старая копия не знает исходного псевдонима. Не выдумываем его после
  // правки старой копии или ещё одного копирования.
  const old = store.saveV6(bobSession, {...copy.body.game, revision:{...copy.body.game.revision, edit:'copy', parent:null}}, null, randomUUID());
  assert.equal((await getDraft(bob, old.id)).body.copyCredit, undefined);
  const oldEdit = await edit(bob, old.id);
  assert.equal(oldEdit.status, 201);
  assert.equal(oldEdit.body.copyCredit, undefined);
  const oldPublic = await makePublic(bob, oldEdit.body.id);
  assert.equal((await getPublic(oldPublic)).body.copyCredit, undefined);
  const oldRemix = await call(eve, 'POST', 'remix', { publication: oldPublic });
  assert.equal(oldRemix.status, 201);
  assert.equal(oldRemix.body.copyCredit, undefined);
});

test('чужой сайт, лишние поля и слишком большое тело отклоняются', async (t) => {
  const { call, profile } = await serve(t);
  const alice = await profile();
  assert.equal((await call(alice, 'POST', 'v6/compose', { text: CAFE }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await call(alice, 'POST', 'v6/compose', { text: CAFE }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.ok((await call(alice, 'POST', 'v6/compose', { text: CAFE, code: 'alert(1)' })).status >= 400);
  assert.equal((await call(alice, 'POST', 'v6/compose', JSON.stringify({ text: 'а'.repeat(5000) }))).status, 413);
  // Без входа ничего не создаётся.
  assert.ok((await call('', 'POST', 'v6/compose', { text: CAFE })).status >= 400);
});

test('панель владельца: без ключа и с чужим ключом — отказ, ребёнок не меняет режим запросом к API', async (t) => {
  const { call, profile, ownerKey } = await serve(t);
  const alice = await profile();
  assert.equal((await call(alice, 'GET', 'owner/settings')).status, 403);
  assert.equal((await call(alice, 'GET', 'owner/settings', undefined, { authorization: 'Bearer ' + randomUUID() })).status, 403);
  assert.equal((await call(alice, 'POST', 'owner/settings', { mode: 'creative' })).status, 403);
  const ok = await call('', 'GET', 'owner/settings', undefined, { authorization: 'Bearer ' + ownerKey });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.mode ?? ok.body.settings?.mode, 'economy');
});

test('пространства: чужая основа и мир, присланный клиентом в обход проверки, не сохраняются', async (t) => {
  const { call, profile } = await serve(t);
  const alice = await profile(), bob = await profile();
  const made = await call(alice, 'POST', 'spaces', { text: 'Хочу открыть кафе на летающих островах и доставлять мороженое другим драконам' });
  assert.ok([200, 201].includes(made.status), 'создание пространства: ' + made.status + ' ' + JSON.stringify(made.body).slice(0, 200));
  const { id, world, progress } = made.body;
  // Сохранение поверх чужой основы — отказ, своё — новая версия с родителем.
  assert.equal((await call(bob, 'POST', 'spaces', { baseId: id, world, progress })).status, 422);
  const own = await call(alice, 'POST', 'spaces', { baseId: id, world, progress });
  assert.equal(own.status, 201);
  assert.equal(own.body.parentId, id);
  // Повтор с тем же ключом не создаёт дубль.
  const key = randomUUID();
  const first = await call(alice, 'POST', 'spaces', { baseId: id, world, progress }, { 'idempotency-key': key });
  const again = await call(alice, 'POST', 'spaces', { baseId: id, world, progress }, { 'idempotency-key': key });
  assert.equal(again.status, 200);
  assert.equal(again.body.id, first.body.id);
  // Мир «версии 2» с произвольным содержимым уровней клиент прислать не может: такие миры строит только сервер.
  const forged = { version: 2, theme: 'robot', seed: 1, hero: 'builder', levels: [{ label: 'любой текст' }, {}, {}] };
  assert.ok((await call(alice, 'POST', 'spaces', { baseId: id, world: forged, progress })).status >= 400);
  // Предметы, которых нет в мире, нельзя отметить выполненными.
  assert.ok((await call(alice, 'POST', 'spaces', { baseId: id, world, progress: { ...progress, done: [250] } })).status >= 400);
  // Чужой черновик не попадает в список второго профиля.
  assert.ok(!JSON.stringify((await call(bob, 'GET', 'spaces')).body).includes(id));
});
