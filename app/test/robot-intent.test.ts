import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { activityForIdea } from '../src/shared/activity.ts';
import { requestIdea, spaceFits } from '../src/shared/fidelity.ts';
import { requestsRobotMailAi, requestsRobotProgram, robotMailRefinement, robotProgramCard } from '../src/shared/robot-intent.ts';
import { createActivity } from '../src/server/activity.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';

const ambiguous = 'Робот развозит письма жильцам по улице.';
const complete = 'Робот разносит письма по трём разным адресам.';
const program = 'Программирую шаги почтового робота.';
const unsupported = /^Такую доставку писем пока не умеем собирать/;
const documented = [...readFileSync(new URL('../docs/ROBOT-MECHANICS.md', import.meta.url), 'utf8')
  .matchAll(/^## (M\d{3}) .*\n\n«([^»]+)» или «([^»]+)»/gm)].flatMap(([, , a, b]) => [a,b]);

test('доставка и имя героя не включают конструктор команд', () => {
  for (const text of [
    ambiguous,
    'Робот привозит письма по маршруту и собирает открытки.',
    'Робот несёт три письма соседям.',
    'Не хочу программировать робота, хочу разнести письма.',
    'Робот доставляет конверты по домам. Назови игру «Программирую робота».',
  ]) {
    assert.equal(activityForIdea(text), undefined, text);
    assert.match(robotMailRefinement(text) ?? '', unsupported, text);
    assert.equal(spaceFits(requestIdea(text), createActivity('robot', 3, text)), false);
  }
  for (const text of [complete, 'Робот доставляет письма в 3 дома.', ambiguous + ' 4',
    'Робот с печатью везёт письма жильцам.', 'Робот по карточкам развозит письма по трём домам.']) {
    assert.match(robotMailRefinement(text) ?? '', unsupported, text);
    assert.equal(spaceFits(requestIdea(text), createActivity('robot', 3, text)), false);
  }
  assert.equal(robotMailRefinement('Кот разносит письма соседям.'), undefined);
  assert.equal(robotMailRefinement('Робот собирает звёзды и находит письмо.'), undefined);
});

test('программирование и явная карточка робота остаются доступны', () => {
  assert.equal(documented.length,12);
  for (const text of [...documented, program, robotProgramCard, 'Сыграть «Почтовый робот»',
    'Составляю цепочку команд для робота.', 'Робот ходит по карточкам-командам.',
    'Хочу быть роботом-почтальоном. Иду по следам и ставлю штамп на нужном шаге']) {
    assert.equal(requestsRobotProgram(text), true, text);
    assert.equal(activityForIdea(text), 'robot', text);
    assert.equal(robotMailRefinement(text), undefined, text);
  }
});

test('spaces отвечает без записи игры; команды и готовая карточка сохраняются', async t => {
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve));
  const addr = probe.address();
  assert.ok(addr && typeof addr !== 'string');
  await new Promise<void>(resolve => probe.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const store = openStore(':memory:');
  const app = createApp({ origin, store, dist: 'dist' });
  await new Promise<void>(resolve => app.listen(addr.port, '127.0.0.1', resolve));
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); });
  const user = store.createSession('Ясный Дракон 2', 3600000);
  for (const [body, verify] of [
    [{ text: ambiguous }, unsupported],
    [{ text: ambiguous + ' 4' }, unsupported],
    [{ text: complete }, unsupported],
    [{ text: 'Робот по карточкам развозит письма по трём домам.' }, unsupported],
    ...documented.map(text => [{ text }, false] as const),
    [{ text: 'Хочу быть роботом-почтальоном. Иду по следам и ставлю штамп на нужном шаге' }, false],
    [{ text: robotProgramCard }, false],
    [{ choiceId: 'space:robot' }, false],
  ] as const) {
    const key = randomUUID();
    const res = await fetch(origin + '/api/spaces', { method: 'POST',
      headers: { origin, cookie: 'vydum_local=' + user.secret, 'idempotency-key': key,
        'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (verify) {
      assert.equal(res.status, 200, JSON.stringify(data));
      assert.deepEqual(Object.keys(data), ['refine']);
      assert.match(data.refine, verify);
      assert.doesNotMatch(data.refine, /добавь|скольким|число/u);
      assert.equal(store.priorSpace(user.session.id, key), undefined);
    } else {
      assert.equal(res.status, 201, JSON.stringify(data));
      assert.equal(data.world.theme, 'robot');
      assert.equal(data.world.version, 2);
      assert.equal(data.world.levels[0].kind, 'route');
      assert.equal(data.world.levels.length, 3);
      assert.ok(store.priorSpace(user.session.id, key));
    }
  }
  for(const [body,expected] of [
    [{text:ambiguous,choiceId:'space:robot'},'invalid_input'],
    [{text:'Робот развозит письма и собирает попы'},'unsafe_text'],
  ] as const) {
    const key=randomUUID();
    const res=await fetch(origin+'/api/spaces',{method:'POST',
      headers:{origin,cookie:'vydum_local='+user.secret,'idempotency-key':key,'content-type':'application/json'},
      body:JSON.stringify(body)});
    assert.equal(res.status,422);
    assert.equal((await res.json()).error,expected);
    assert.equal(store.priorSpace(user.session.id,key),undefined);
  }
});


test('ordinary robotic mail can reach the live planner only when a delivery has a concrete single destination', () => {
  for (const text of [
    'Я робот. Доставь письмо в ящик. Победа, когда письмо доставлено в ящик.',
    'Я робот. Доставь письмо на жёлтую площадку. Как только письмо доставлено, дверь открывается.',
    'Робот доставляет конверт в почтовый ящик.',
  ]) assert.equal(requestsRobotMailAi(text), true, text);
  for (const text of [
    'Робот доставляет письмо.',
    'Робот не доставляет письмо в почтовый ящик.',
    'Робот доставляет письмо по карточкам в ящик.',
    'Робот доставляет письмо в ящик или на площадку.',
    'Робот посмотрел, что письмо доставлено в ящик.',
    'Робот доставляет письма в ящик и по трём домам.',
    'Робот развозит письма жильцам по улице.',
    'Робот развозит письма по двору. Назови игру «Доставь письмо в ящик».',
    'Лиса доставляет письмо в ящик.',
  ]) assert.equal(requestsRobotMailAi(text), false, text);
});
