import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test, type TestContext } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy } from '../src/server/strategy.ts';
import { coverIdea } from '../src/shared/coverage.ts';
import { componentsOf } from '../src/shared/mechanics/compose.ts';
import { mockModel } from '../src/shared/mechanics/mock-model.ts';
import { puzzles, puzzleGame, puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import type { SpecProvider, StrategyId } from '../src/shared/mechanics/strategy.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';

async function server(t: TestContext, mode: StrategyId, model: SpecProvider = mockModel) {
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const addr = socket.address();
  assert.ok(addr && typeof addr !== 'string');
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', strategy: strategy({ ...defaults, mode, provider: 'configured' }),
    ownerKey: randomUUID(), specModels: [model] });
  await new Promise<void>(resolve => app.listen(addr.port, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>(resolve => app.close(() => resolve()));
    store.close();
    if (before === undefined) delete process.env.VYDUM_V6;
    else process.env.VYDUM_V6 = before;
  });
  const session = store.createSession('Ясный Дракон 2', 3600000);
  return async (text: string, route = 'v6/compose', baseId?: string) => {
    const key = randomUUID();
    const res = await fetch(origin + '/api/' + route, {
      method: 'POST', headers: { origin, cookie: 'vydum_local=' + session.secret, 'idempotency-key': key, 'content-type': 'application/json' },
      body: JSON.stringify(route === 'generate' ? { kind: 'invent', text } : baseId ? { text, baseId } : { text, seed: 1 }),
    });
    const body = await res.json();
    if (body.clarify) {
      assert.equal(res.status, 200);
      assert.equal(body.game, undefined);
      assert.equal(store.priorV6(session.session.id, key), undefined);
      assert.equal(store.priorSpace(session.session.id, key), undefined);
    }
    return { status: res.status, body };
  };
}

const missing = [
  'Я сова, читаю письма по ночам',
  'Хочу построить мост через реку и танцевать балет',
  'Я готовлю обед и строю мостик',
  'Я хочу устроить гонку и вести стаю',
  'Хочу разносить посылки и прыгать через ямы',
  'Кот строит мост и фотографирует птиц',
  'Прячу мороженое в сундуке',
  'Хочу считать овечек в стаде',
];
const covered = [
  ['Строю мостики через ручей', 'bridge'],
  ['Котик готовит мороженое', 'cook'],
  ['Я веду детёнышей домой', 'herd'],
  ['Отгоняю овечек в загон', 'drive'],
  ['Я доставляю письма соседям', 'order'],
  ['Складываю мост из льдин через речку', 'carry-stock'],
  ['Облачко поливает сад дождём', 'turn-rain'],
  ['Робот ходит по карточкам-командам', 'turn-robot'],
] as const;

for (const mode of ['economy', 'auto', 'creative'] as const) {
  test(mode + ' пропущенное действие даёт один вопрос, все ответы исполнимы', async t => {
    const post = await server(t, mode);
    const answers = new Set<string>();
    for (const text of missing) {
      const { body } = await post(text);
      assert.ok(body.clarify?.question, text);
      assert.ok([2, 3].includes(body.clarify.options.length));
      for (const option of body.clarify.options) answers.add(option);
    }
    for (const option of answers) {
      const { status, body } = await post(option);
      assert.equal(status, 201, option);
      assert.ok(body.proofTicks > 0);
    }
  });

  test(mode + ' полное покрытие даёт доказанную игру с нужным компонентом', async t => {
    const post = await server(t, mode);
    for (const [text, id] of covered) {
      assert.ok(coverIdea(text).full, text);
      const { status, body } = await post(text);
      assert.equal(status, 201, text);
      assert.ok(componentsOf(body.game).includes(id), text);
      assert.ok(body.proofTicks > 0);
    }
  });

  test(mode + ' кафе, правка льда и основные маршруты защиты', async t => {
    const post = await server(t, mode);
    const a = await post('Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.', 'generate');
    assert.ok(a.body.game.world.walk);
    assert.ok(componentsOf(a.body.game).includes('order'));
    const b = await post('Теперь лёд тает, как только на него попадает солнце', 'v6/compose', a.body.id);
    assert.equal(b.body.parentId, a.body.id);
    assert.deepEqual(b.body.game.world, a.body.game.world);
    assert.ok(componentsOf(b.body.game).includes('melt-in-sun'));
    const drive = await post('Я дракон-пастух, загоняю овечек в загон', 'generate');
    assert.ok(componentsOf(drive.body.game).includes('drive'));
    const ice = await post('Складываю льдины дорожкой через речку, чтобы дойти до острова', 'generate');
    assert.ok(componentsOf(ice.body.game).includes('freeze'));
    const robot = await post('Хочу быть роботом-почтальоном. Иду по следам и ставлю штамп на нужном шаге', 'spaces');
    assert.equal(robot.body.world.theme, 'robot');
    assert.ok(robot.body.world.stamps && robot.body.world.tracks);
    const mail = await post('Хочу доставлять письма на движущиеся острова', 'spaces');
    assert.ok(mail.body.world.drift && mail.body.world.jobs.includes('deliver'));
  });
}

test('главная форма и пространства не теряют второе действие', async t => {
  const post = await server(t, 'auto');
  for (const text of missing.slice(0, 3)) assert.ok((await post(text, 'generate')).body.clarify, text);
  for (const text of ['Почтовый робот строит мост', 'Читаю письма на летающих островах',
    'Робот-почтальон идёт по следам и поливает цветы', 'На летающих островах доставляю почту и прячусь от сторожа']) {
    const { body } = await post(text, 'spaces');
    assert.ok(body.clarify, text);
    for (const option of body.clarify.options) assert.equal((await post(option, 'spaces')).status, 201);
  }
});

test('если не назван только герой, сервер открывает проверенное поле с нужным действием', async t => {
  const post = await server(t, 'auto');
  for (const route of ['generate', 'v6/compose']) {
    for (const [text, action] of [['Хочу спрятаться от сторожа', 'hide'], ['Хочу бросать снежки', 'throw'],
      ['Хочу раскрашивать клетки', 'paint']]) {
      const { status, body } = await post(text, route);
      assert.equal(status, 201, text);
      assert.equal(body.game.act, action);
    }
  }
});

test('окончание фразы названием шаблона не отменяет просьбу в начале', async t => {
  const post = await server(t, 'economy');
  const res = await post('Хочу танцевать и доставить мороженое через лёд');
  assert.ok(res.body.clarify);
});

test('посторонний план модели заменяется проверенным локальным планом', async t => {
  const post = await server(t, 'creative', { ...mockModel, complete: async () => JSON.stringify({ action: 'serve', rules: [] }) });
  assert.ok(componentsOf((await post('Загоняю барашков к загону')).body.game).includes('drive'));
  assert.ok((await post('Хочу играть на скрипке')).body.clarify);
});

test('каждая пошаговая задача проходима, а без ввода победы нет', () => {
  for (const p of puzzles.values()) {
    const game = puzzleGame(p, 1);
    assert.equal(puzzleOf(game), p);
    const proof = certifyV6(game);
    assert.ok(proof && proof.ticks > 0 && replayWins(game, proof), p.title);
    assert.equal(tick(game, startState(game), { down: false, cell: null }).state.won, false);
    assert.ok(p.labels.every(Boolean));
  }
});

test('Правка меняет правила, сохраняя поле и родителя', async t => {
  const submit = await server(t, 'economy');
  for (const [idea, edit, target] of [
    ['Почтальон разносит письма по адресам на островах', 'Менять адрес по хлопку', 'turn-clapmail'],
    ['Космонавт садится на Луну', 'Мало топлива и дозаправка на спутнике', 'turn-refuel'],
    ['Ловлю яблоки в корзину', 'Яблоки медленнее, корзина рывками', 'turn-slowfruit'],
    ['Скачу по упругим грибам', 'Перемещаться порталом', 'turn-portals'],
    ['Дирижирую оркестром', 'Управлять ритмом хлопков', 'turn-applause'],
    ['Рисую дорогу, много чернил', 'Мало чернил, сократить дорогу', 'turn-shortcut'],
    ['Пеку пирог по рецепту', 'Спрятать рецепт после первого показа', 'turn-recipe'],
    ['Робот идёт по следам и ставит штампы', 'Повторять три шага циклом', 'turn-stamploop'],
    ['Робот поливает цветы по датчику влажности', 'Полив по таймеру', 'turn-timer'],
  ]) {
    const base = await submit(idea);
    assert.equal(base.status, 201, idea);
    const changed = await submit(edit, 'v6/compose', base.body.id);
    assert.equal(changed.status, 201, edit);
    const game = changed.body.game;
    assert.equal(game.revision.parent, base.body.id);
    assert.equal(puzzleOf(game)?.id, target);
    assert.deepEqual(game.world, base.body.game.world);
    assert.notDeepEqual(game.rules, base.body.game.rules);
    if (target === 'turn-timer') assert.equal((await submit('Не меняй правила', 'v6/compose', base.body.id)).status, 422);
  }
});

test('Плитка, звёзды и почтовая развилка доступны по флагу, кафе различает адресатов', async t => {
  const previous = process.env.VYDUM_RULES;
  t.after(() => {
    if (previous === undefined) delete process.env.VYDUM_RULES;
    else process.env.VYDUM_RULES = previous;
  });
  const send = await server(t, 'economy');
  const plate = 'Пока робот стоит на синей плитке, мост светится. Когда уйдёт, свет погаснет';
  process.env.VYDUM_RULES = 'off';
  assert.ok((await send(plate)).body.clarify);
  process.env.VYDUM_RULES = 'on';
  for (const [phrase, id] of [
    [plate, 'turn-plate'],
    ['Мост загорается, если робот наступает на голубую кнопку', 'turn-plate'],
    ['Соберу три звезды — откроется проход', 'turn-stars'],
    ['Робот находит следы, выбирает короткий путь или запас льдин, доставляет заказ', 'turn-parcel'],
    ['Кот открыл кафе, два столика, у каждого свой заказ, как их не перепутать?', 'turn-tables'],
  ]) {
    for (const path of ['generate', 'v6/compose']) {
      const result = await send(phrase, path);
      assert.equal(result.status, 201, phrase + ' ' + path);
      assert.equal(puzzleOf(result.body.game)?.id, id, phrase);
    }
  }
});

test('Детали фразы задают действие вместо общего сценария доставки', async t => {
  const post = await server(t, 'economy');
  for (const [idea, id] of [
    ['Корабль везёт ящики в порт, он открывается по часам', 'turn-harbor'],
    ['Переключаю течение, чтобы выпустить рыбок из каменной клетки', 'turn-current'],
    ['Заблудился, надо вернуться домой по меткам на дороге', 'turn-backtrack'],
    ['Пчёлка летает и носит пыльцу с цветка на цветок и потом вырастают новые цветы', 'turn-pollinate'],
    ['В кафе 2 стола, как не перепутать заказы?', 'turn-tables'],
  ]) {
    const {status, body} = await post(idea);
    assert.equal(status, 201, idea);
    assert.equal(puzzleOf(body.game)?.id, id, idea);
  }
});
