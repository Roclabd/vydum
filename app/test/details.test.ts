// Часть D: авторские детали из закрытых наборов. Ядро игры и levelId не меняются. Живые API не вызываются.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DETAIL_COLORS, DETAIL_FAVORITES, DETAIL_SOUNDS, DetailsError, applyDetails, detailQuestions, detailsCaption, helperAllowed,
  type DetailGame,
} from '../src/shared/details.ts';
import { HERO_GIVEN_NAMES } from '../src/shared/nickname.ts';
import { HEROES } from '../src/shared/mix/rules.ts';
import { ACTS, ACT_ALLOWED, ACT_LAWS } from '../src/shared/act/rules.ts';
import { createAct } from '../src/shared/act/index.ts';
import { parseStored } from '../src/shared/stored.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { safeText } from '../src/server/moderation.ts';

let seed = 11;
const pick = (k: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % k; };

test('наборы: только безопасные слова, оттенки — цвет в #rrggbb', () => {
  for (const { forms, hex } of Object.values(DETAIL_COLORS)) {
    assert.match(hex, /^#[0-9a-f]{6}$/);
    for (const f of forms) assert.ok(safeText(f), f);
  }
  for (const w of [...Object.values(DETAIL_FAVORITES), ...Object.values(DETAIL_SOUNDS)]) assert.ok(safeText(w), w);
});

test('вопросы: не больше двух, не повторяют ответы, варианты из наборов, помощник только где он есть', () => {
  const games: DetailGame[] = [
    ...HEROES.flatMap((hero) => ACTS.map((act) => ({ version: 4, hero, mode: 'walk', act }))),
    { version: 2, hero: 'cat', mode: 'duo' }, { version: 2, hero: 'cat', mode: 'walk' },
  ];
  for (const game of games) {
    const qs = detailQuestions(game, {}, pick);
    assert.deepEqual(qs.map((q) => q.key), ['color', 'name']);
    assert.ok(qs[1].options.length === 3 && qs[1].options.every((o) => HERO_GIVEN_NAMES.includes(o.value)));
    assert.equal(new Set(qs[0].options.map((o) => o.value)).size, 4);
    const all = detailQuestions(game, {}, pick, 5).map((q) => q.key);
    assert.equal(all.includes('helper'), helperAllowed(game), JSON.stringify(game));
    const helper = detailQuestions(game, { color: 'red', name: 'Бублик', favorite: 'pie', sound: 'purr' }, pick);
    if (helperAllowed(game)) {
      assert.deepEqual(helper.map((q) => q.key), ['helper']);
      assert.ok(helper[0].options.every((o) => o.value !== game.hero && (HEROES as readonly string[]).includes(o.value)));
    } else assert.deepEqual(helper, []);
  }
  assert.deepEqual(helperAllowed({ version: 4, hero: 'cat', mode: 'walk', act: 'follow' }), true);
  assert.deepEqual(helperAllowed({ version: 4, hero: 'cat', mode: 'walk', act: 'sleep' }), false);
  // Род: привидение — «твоё», «оно».
  const ghost = detailQuestions({ version: 4, hero: 'ghost', mode: 'walk', act: 'sleep' }, { color: 'red', name: 'Бублик' }, pick);
  assert.equal(ghost[0].prompt, 'Что оно любит больше всего?');
  assert.equal(detailQuestions({ version: 4, hero: 'ghost', mode: 'walk', act: 'sleep' }, {}, pick)[0].prompt, 'Какого цвета твоё привидение?');
  assert.ok(detailQuestions({ version: 4, hero: 'ghost', mode: 'walk', act: 'sleep' }, {}, pick)[0].options.every((o) => o.label === DETAIL_COLORS[o.value as keyof typeof DETAIL_COLORS].forms[2]));
  // Без игры: «твой герой», без помощника.
  const generic = detailQuestions(null, {}, pick, 5);
  assert.equal(generic[0].prompt, 'Какого цвета твой герой?');
  assert.ok(!generic.some((q) => q.key === 'helper'));
});

test('ответы: из набора, «random», слияние с прежними; чужое — DetailsError', () => {
  const game: DetailGame = { version: 4, hero: 'dragon', mode: 'walk', act: 'carry' };
  const a = applyDetails(game, undefined, { color: 'orange', name: 'Звездочка' }, pick);
  assert.deepEqual(a, { color: 'orange', name: 'Звёздочка' });
  const b = applyDetails(game, a, { favorite: 'random', helper: 'random', sound: 'bell' }, pick);
  assert.equal(b.color, 'orange');
  assert.ok(b.favorite && b.favorite in DETAIL_FAVORITES);
  assert.ok(b.helper && b.helper !== 'dragon');
  assert.equal(b.sound, 'bell');
  const random = applyDetails(game, undefined, { color: 'random', name: 'random' }, pick);
  assert.ok(random.color && random.color in DETAIL_COLORS && random.name && HERO_GIVEN_NAMES.includes(random.name));
  for (const bad of [
    { name: 'Бебра' }, { name: 'Тимофей' }, { color: 'black' }, { color: '#000000' }, { sound: 'scream' }, { nickname: 'Бебра' },
    { helper: 'dragon' }, { helper: 'giraffe' }, {}, null, 'red', [], { color: 1 }, { favorite: 'пирог' },
  ]) {
    assert.throws(() => applyDetails(game, undefined, bad, pick), DetailsError, JSON.stringify(bad));
  }
  assert.throws(() => applyDetails({ version: 4, hero: 'cat', mode: 'walk', act: 'sleep' }, undefined, { helper: 'fox' }, pick), DetailsError);
  assert.equal(detailsCaption(game, { color: 'orange', name: 'Бублик' }), 'твой оранжевый дракон Бублик');
  assert.equal(detailsCaption({ version: 4, hero: 'ghost', mode: 'walk' }, { color: 'blue' }), 'твоё голубое привидение');
  assert.equal(detailsCaption(game, { sound: 'purr' }), null);
  // Дорисованное существо называется своим словом и родом, а не похожим героем библиотеки.
  const bee: DetailGame = { version: 4, hero: 'frog', mode: 'walk', act: 'carry', drawn: { creature: 'bee' } };
  assert.deepEqual(detailQuestions(bee, {}, pick, 3).map((q) => q.prompt),
    ['Какого цвета твоя пчела?', 'Как её зовут?', 'Что она любит больше всего?']);
  assert.equal(detailsCaption(bee, { color: 'yellow', name: 'Ириска' }), 'твоя жёлтая пчела Ириска');
  assert.equal(detailQuestions({ ...bee, drawn: { creature: 'giraffe' } }, {}, pick)[0].prompt, 'Какого цвета твой жираф?');
});

async function fixture(root: string) {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist' });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  return {
    store,
    async stop() { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); },
    async request(path: string, init: { token?: string; body?: object } = {}) {
      const response = await fetch(origin + '/api' + path, {
        method: init.body ? 'POST' : 'GET',
        body: init.body && JSON.stringify(init.body),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
      });
      return { status: response.status, body: await response.json(), cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] };
    },
  };
}

test('сервер: вопросы, ответы в черновике, ядро и levelId не меняются, публикация хранит детали', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-details-'));
  const server = await fixture(dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const token = (await server.request('/session', { body: { nickname: 'Лунная Сова 42' } })).cookie;
  assert.ok(token);
  assert.equal((await server.request('/questions')).status, 401, 'без сессии вопросов нет');

  const generic = await server.request('/questions', { token });
  assert.equal(generic.status, 200);
  assert.deepEqual(generic.body.questions.map((q: { key: string }) => q.key), ['color', 'name']);

  const made = await server.request('/generate', { token, body: { kind: 'invent', text: 'Котёнок несёт рыбку маме' } });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.version, 4);
  const path = '/drafts/' + made.body.id;
  const qs = await server.request(path + '/questions', { token });
  assert.equal(qs.status, 200);
  assert.equal(qs.body.questions[0].key, 'color');

  const answered = await server.request(path, { token, body: { change: 'details', details: { color: 'orange', name: 'Бублик' } } });
  assert.equal(answered.status, 200);
  const { details: d1, ...core1 } = answered.body.game;
  const { details: _none, ...core0 } = made.body.game;
  assert.deepEqual(core1, core0, 'ядро, levelId и прочие метаданные те же');
  assert.deepEqual(d1, { color: 'orange', name: 'Бублик' });
  assert.notEqual(answered.body.id, made.body.id, 'новый черновик');

  // Второй вопрос во время игры — слияние, прежние ответы сохраняются.
  const path2 = '/drafts/' + answered.body.id;
  const qs2 = await server.request(path2 + '/questions', { token });
  assert.ok(!qs2.body.questions.some((q: { key: string }) => q.key === 'color' || q.key === 'name'));
  const second = await server.request(path2, { token, body: { change: 'details', details: { favorite: 'random' } } });
  assert.equal(second.status, 200);
  assert.equal(second.body.game.details.color, 'orange');
  assert.ok(second.body.game.details.favorite in DETAIL_FAVORITES);
  assert.equal(second.body.game.levelId, made.body.game.levelId);

  for (const details of [{ name: 'Бебра' }, { color: 'black' }, { nickname: 'Бебра' }, {}, 'red', { helper: second.body.game.hero }]) {
    const bad = await server.request(path2, { token, body: { change: 'details', details } });
    assert.ok([400, 422].includes(bad.status), JSON.stringify(details) + ' ' + bad.status);
    assert.ok(!JSON.stringify(bad.body).includes('Бебра'), 'ответ не эхом в ошибке');
  }
  assert.ok([400, 422].includes((await server.request(path2, { token, body: { change: 'details', details: { color: 'red' }, levelId: 'x' } })).status));

  // Смена правила после ответов сохраняет детали.
  const law = await server.request('/drafts/' + second.body.id, { token, body: { change: 'law' } });
  assert.equal(law.status, 200);
  assert.deepEqual(law.body.game.details, second.body.game.details);

  const published = await server.request('/drafts/' + law.body.id + '/publish', { token, body: {} });
  assert.equal(published.status, 200);
  const opened = await server.request('/published/' + published.body.id);
  assert.deepEqual(opened.body.game.details, second.body.game.details, 'второй игрок видит те же детали');
  assert.ok(parseStored(opened.body.game));
});

test('разбор записи: без деталей — как раньше; детали не из набора или не к месту отклоняются', () => {
  const mode = ACT_ALLOWED.carry[0];
  const carry = createAct({ hero: 'cat', mode, act: 'carry', law: ACT_LAWS[mode][0] }, 0);
  const sleepMode = ACT_ALLOWED.sleep[0];
  const sleep = createAct({ hero: 'cat', mode: sleepMode, act: 'sleep', law: ACT_LAWS[sleepMode][0] }, 0);
  const meta = { title: 'Кот', heroName: 'Кот' };
  assert.ok(parseStored({ ...carry, ...meta }), 'старая запись без деталей');
  const ok = parseStored({ ...carry, ...meta, details: { color: 'pink', name: 'Пончик', helper: 'fox' } });
  assert.ok(ok && 'details' in ok && ok.details?.helper === 'fox');
  for (const details of [{ color: 'black' }, { name: 'Бебра' }, { helper: 'cat' }, { color: 'red', extra: 1 }]) {
    assert.equal(parseStored({ ...carry, ...meta, details }), undefined, JSON.stringify(details));
  }
  assert.equal(parseStored({ ...sleep, ...meta, details: { helper: 'fox' } }), undefined, 'у «не разбудить» помощника нет');
  assert.ok(parseStored({ ...sleep, ...meta, details: { color: 'red' } }));
});
