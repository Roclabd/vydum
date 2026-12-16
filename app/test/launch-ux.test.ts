import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { openStore } from '../src/server/db.ts';
import { createApp, createV6 } from '../src/server/http.ts';
import { clarificationMenu, isSpaceChoice } from '../src/client/v6/clarification.ts';
import { rendererFor, boardMove, startBoard } from '../src/shared/v6/board.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { puzzles, puzzleGame } from '../src/shared/mechanics/puzzles.ts';

test('Меню не превращает запись в строку, подпись в запрос или неизвестный ответ в чужой план', () => {
  const legacy = { key: 'drive-train', title: 'Вести поезд', mechanic: null };
  assert.deepEqual(clarificationMenu({ options: [legacy, legacy, null] })?.answers,
    [{ id: 'drive-train', label: 'Вести поезд' }]);
  assert.equal(clarificationMenu({ choices: [null, {}, { id: 'x', label: '[object Object]' },
    { id: 'space:other', label: 'Неизвестный мир' }], options: [legacy] }), undefined);
  assert.equal(clarificationMenu({ options: ['Придумай что-нибудь'] }), undefined);
});

test('Каждый шаблон createV6 имеет управление; неизвестный тип ввода не выдаётся за игровое поле', () => {
  for (const id of ['cloud-garden', 'cloud-city', 'island-search', 'island-race', 'island-free',
    'river', 'shy', 'detective', 'mail', 'bees', 'claps', 'elephant']) {
    const game = createV6('v6-' + id, 1);
    assert.ok(game && rendererFor(game), id);
  }
  const game = createV6('v6-river', 1)!;
  assert.equal(rendererFor({ ...game, controls: createV6('v6-island-free', 1)!.controls }), undefined);
  for (const id of ['turn-locomotive', 'turn-railway', 'turn-skipstamp', 'turn-icepower', 'turn-sheepwalk'] as const) {
    const game = puzzleGame(puzzles.get(id)!, 1);
    const proof = certifyV6(game);
    assert.ok(rendererFor(game) === 'turn' && proof && replayWins(game, proof), id);
  }
});

test('Обычная генерация: все кнопки открывают игровую версию одним запросом, обе мельницы крутятся', async t => {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const addr = socket.address();
  assert.ok(addr && typeof addr !== 'string');
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', specModels: [] });
  await new Promise<void>(resolve => app.listen(addr.port, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    if (before === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = before;
  });
  let cookie = '', profile = 20;
  const newProfile = () => { cookie = 'vydum_local=' + store.createSession('Ясный Дракон ' + ++profile, 3600000).secret; };
  const send = async (path: string, body?: object, key = randomUUID()) => {
    const r = await fetch(origin + '/api/' + path, { method: body ? 'POST' : 'GET',
      headers: { origin, cookie, 'idempotency-key': key, 'content-type': 'application/json' },
      body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  for (const text of ['Хочу игру про поезда', 'Хочу игру про дождь', 'Игру про коробки',
    'Игру про воду', 'Игру про снег', 'Игру про ночь и свет', 'Игру про остров',
    'Хочу переключать сигналы для поездов', 'Почтовый робот строит мост']) {
    newProfile();
    const space = text.startsWith('Почтовый');
    const ask = await (space ? send('spaces', { text }) : send('generate', { kind: 'invent', text }));
    assert.equal(ask.status, 200, text);
    const menu = clarificationMenu(ask.body.clarify);
    assert.ok(menu && [2, 3].includes(menu.answers.length), text);
    if (text.endsWith('поезда')) assert.deepEqual(menu.answers.map(a => a.id), ['drive-train', 'build-rails']);
    for (const { id, label } of menu.answers) {
      assert.doesNotMatch(label, /object Object/);
      if (space || text.includes('сигналы')) assert.match(label, /Вместо .+ сделаем/);
      else assert.doesNotMatch(label, /Вместо/);
      const key = randomUUID();
      const path = isSpaceChoice(id) ? 'spaces' : 'v6/compose';
      const pick = await send(path, { choiceId: id }, key);
      assert.equal(pick.status, 201, id);
      assert.ok(pick.body.id && !pick.body.clarify && (pick.body.game || pick.body.world));
      if (pick.body.game?.version === 6) assert.ok(rendererFor(pick.body.game));
      if (pick.body.world) assert.equal('space:' + pick.body.world.theme, id);
      assert.equal((await send(path, { choiceId: id }, key)).body.id, pick.body.id);
    }
  }
  newProfile();
  assert.equal((await send('v6/compose', { choiceId: 'made-up' })).status, 422);
  for (const choiceId of ['action:frozen-cafe', 'action:build']) {
    const pick = await send('v6/compose', { choiceId });
    assert.equal(pick.status, 201);
    assert.equal(rendererFor(pick.body.game), 'walk');
  }
  const river = await send('generate', { kind: 'invent', text: 'Пусть вода бежит вверх и крутит мельницы' });
  assert.equal(river.status, 201);
  const reopened = await send('drafts/' + river.body.id + '/v6');
  assert.equal(reopened.status, 200);
  assert.equal(rendererFor(reopened.body.game), 'tap');
  let board = startBoard(reopened.body.game);
  for (const cell of [12, 11, 6, 1, 2, 3]) board = boardMove(board, cell);
  for (let i = 0; i < 60 && !board.state.won; i++) board = boardMove(board, null);
  assert.equal(board.state.won, true);
  assert.equal(board.state.objects.filter(o => o.kind === 'wheel').length, 2);
});
