import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/client/api.ts';
import { getAiWorld, requestAiWorld } from '../src/client/v6/ai-world-api.ts';
import { aiRequestMs, blocksTemplate, cafeRequest, deliveryExample, ideaDeadlineMs, ideaRoute, provenIdeaFamily, withinDeadline } from '../src/client/v6/idea-route.ts';
import { STARTER_CARDS } from '../src/shared/v6/starter-card-list.ts';

const v3 = { versions: [6], aiWorld: true, quests: true };
const idea = 'Ёжик собирает орехи, а потом открывает ворота';

test('a typed or dictated idea never becomes a picker quest, even if both capabilities are on', () => {
  assert.equal(ideaRoute(idea, v3), 'single');
  assert.equal(ideaRoute(idea, { ...v3, quests: false }), 'single');
  assert.equal(ideaRoute(idea, { ...v3, aiWorld: false }), 'template');
  assert.equal(ideaRoute(idea, { versions: [6], aiWorldLibrary: true }), 'template');
  assert.equal(ideaRoute(idea, { versions: [6] }), 'catalogue');
  for (const card of STARTER_CARDS) {
    assert.equal(ideaRoute(card.text, v3), 'catalogue');
    assert.equal(ideaRoute(card.sample, v3), 'catalogue');
    assert.equal(ideaRoute(card.text + ', но теперь нужно пять ключей', v3), 'single');
  }
});

test('a requested car race is not sent to either generator or the local catalogue', () => {
  for (const flags of [v3, {...v3, aiWorld: false}, {versions: [6]}, {}, undefined]) {
    for (const text of ['хочу гонки с машинками', 'Хочу участвовать в гонках на машинах!',
      'Сделай гонку на автомобилях', 'Автогонки']) {
      assert.equal(ideaRoute(text, flags), 'unsupported-car-race', text);
    }
  }
  for (const text of ['собери машинки', 'кот гонится за клубком', 'не хочу гонки с машинками',
    'Гонки на облаках', 'Дракон обгоняет тень у вулканов', 'Собери три груши и открой ворота',
    'Собери две груши и открой ворота']) {
    assert.equal(ideaRoute(text, v3), 'single', text);
    assert.equal(ideaRoute(text, {}), 'catalogue', text);
  }
});

test('only exact café aliases keep the original recipe, without losing new rules', () => {
  for (const text of [
    'Дракон развозит мороженое по островам',
    '  ДРАКОН   развозит мороженое по островам…  ',
    'Дракон развозит мороженое по островам и замораживает воду!',
    'Дракон развозит мороженое между островами и замораживает воду, когда съедает порцию',
    'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.',
  ]) {
    assert.equal(ideaRoute(text, v3), 'cafe');
    assert.deepEqual(cafeRequest(text), text === deliveryExample ? {choiceId: 'action:frozen-cafe'} : {text});
    assert.equal(ideaRoute(text, { ...v3, aiWorld: false }), 'cafe');
    assert.equal(ideaRoute(text + ' Не замораживай воду!', v3), 'single');
  }
  assert.equal(ideaRoute('Дракон развозит мороженое по островам только после трёх касаний', v3), 'single');
});

test('only generation failures allow a template, never moderation, invalid input or sign-in errors', () => {
  for (const code of ['unsafe_text', 'invalid_input', 'moderation', 'out_of_scope', 'unknown']) {
    assert.equal(blocksTemplate(new ApiError(422, '', code)), true);
  }
  for (const status of [401, 403]) assert.equal(blocksTemplate(new ApiError(status, '')), true);
  for (const status of [0, 429, 502, 503, 504]) assert.equal(blocksTemplate(new ApiError(status, '')), false);
  assert.equal(blocksTemplate(new ApiError(422, '', 'ai_world_unverified')), false);
});

test('cancel releases the form even when a chunk never resolves; template has a separate time reserve', async () => {
  assert.ok(ideaDeadlineMs < 12_000 && ideaDeadlineMs - aiRequestMs >= 2_000);
  const run = new AbortController();
  const stuck = withinDeadline(run.signal, () => new Promise<never>(() => {}));
  run.abort();
  await assert.rejects(stuck, {name: 'AbortError'});
  let called = false;
  await assert.rejects(withinDeadline(run.signal, async () => { called = true; }), {name: 'AbortError'});
  assert.equal(called, false);
  assert.equal(await withinDeadline(new AbortController().signal, async () => 1), 1);
});

test('one AI game requires explicit source and state; historic public items still load without an AI claim', async t => {
  const world = {
    title: 'Ёжик', goal: 'Дойди до ореха', hero: { name: 'Ёжик', emoji: '🦔' },
    kinds: { nut: { name: 'Орех', emoji: '🌰', char: 'n' } }, ground: ['...'], things: ['@.n'],
    rules: [{ when: 'touch nut', if: [], do: ['win'] }], main: 0,
  };
  const draft = { id: 'one', kind: 'ai-world', world,
    parentId: null, turn: 0, canUndo: false, state: {hero: 0, obj: [['nut', 2]], vars: {}, end: ''} };
  let reply: object = draft;
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    if (init.method === 'POST') {
      assert.equal(path, '/api/ai-worlds');
      assert.deepEqual(JSON.parse(String(init.body)), {text: idea});
      assert.ok(new Headers(init.headers).get('Idempotency-Key'));
    }
    return Response.json(reply);
  });
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'template'};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai', state: null};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai', world: {...world, hero: {name: 'Ёжик'}}};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai', state: {...draft.state, vars: []}};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai', world: {...world, ground: ['.']}};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai', state: {...draft.state, obj: [['missing', 2]]}};
  await assert.rejects(requestAiWorld(idea), ApiError);
  reply = {...draft, source: 'ai'};
  assert.equal((await requestAiWorld(idea)).source, 'ai');
  reply = {id: draft.id, kind: draft.kind, world: draft.world, author: 'Друг'};
  assert.equal((await getAiWorld('one', true)).source, undefined);
});


test('distinct known actions get a dedicated family without accepting extra rules', () => {
  assert.equal(provenIdeaFamily('Включи все лампы. Кнопки переключают свет в разных окнах'), 'lights');
  assert.equal(provenIdeaFamily('Доставляю письма на движущиеся острова'), 'island-mail');
  assert.equal(provenIdeaFamily('Хочу доставлять почту по дрейфующим островам'), 'island-mail');
  for(const text of ['Кот ищет лампу', 'Кот гонится за клубком', 'Доставляю письма на движущиеся острова за 5 секунд',
    'Доставляю письма на движущиеся острова, а потом ловлю кота', 'Соберу три груши и открою ворота']) {
    assert.equal(provenIdeaFamily(text),undefined,text);
  }
});
