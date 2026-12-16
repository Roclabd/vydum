import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAiWorldIntent, type AiWorldIntentReason } from '../src/server/ai-world/semantics.ts';
import { buildAiWorld } from '../src/server/ai-world/plan.ts';

const thing = (id: string, name: string, count = 1) => ({ id, name, emoji: '◆', body: 'item', count });
const zone = (id: string, name: string) => ({ id, name, emoji: '▓', size: 3 });
const form = (id: string, name: string) => ({ id, name, emoji: '◇', body: 'item' });
const cond = (check: string, name: string, n = 0, op = '>=') => ({ check, name, n, op });
const effect = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n });
const rule = (event: string, thing = '', actions = [effect('win')], conditions: ReturnType<typeof cond>[] = [], zone = '') =>
  ({ event, thing, zone, if: conditions, then: actions, say: 'Текст реплики не является доказательством.' });
const gather = (id: string, counter = 'items') =>
  rule('touch', id, [effect('add', counter, '', 1), effect('remove_it')]);
const plan = ({ hero = 'ёж', things = [thing('flag', 'флаг')], zones = [] as ReturnType<typeof zone>[],
  forms = [] as ReturnType<typeof form>[], rules = [rule('touch', 'flag')] } = {}) => ({
    title: 'Сказочный лабиринт. Здесь всё как просили.', goal: 'Дойди до флага.',
    hero: { name: hero, emoji: '🐾' }, things, zones, forms, rules, main: 0,
  });

function good(text: string, raw: unknown, min = 1) {
  const result = validateAiWorldIntent(text, raw);
  assert.ok(result.ok, JSON.stringify(result));
  assert.ok(result.checked >= min, JSON.stringify(result));
  return result;
}
function bad(text: string, raw: unknown, reason: AiWorldIntentReason) {
  const result = validateAiWorldIntent(text, raw);
  assert.ok(!result.ok, JSON.stringify(result));
  assert.equal(result.reason, reason);
  // Failure data is bounded and does not repeat names, original user text or model prose.
  assert.deepEqual(Object.keys(result).sort(), ['checked', 'ok', 'reason', 'unresolved']);
}

test('explicit hero is not satisfied by mentioning the animal in prose', () => {
  const idea = 'Я — сова. Хочу найти дорогу домой.';
  good(idea, plan({ hero: 'Полярная сова' }));
  bad(idea, { ...plan({ hero: 'Кот' }), title: 'Сова ищет дорогу', goal: idea }, 'hero');
});

test('a sole named collector is the playable character, not an item or prose', () => {
  const idea = 'Енот собирает две шишки.';
  const p = plan({
    hero: 'Лесной енот', things: [thing('cone', 'шишка', 2), thing('finish', 'флаг')],
    rules: [gather('cone'), rule('touch', 'finish', [effect('win')], [cond('none_left', 'cone')])],
  });
  assert.deepEqual(good(idea, p, 2), { ok: true, checked: 2, unresolved: 0 });
  bad(idea, { ...p, hero: { ...p.hero, name: 'Пиратский кот' }, title: idea, goal: idea,
    things: [...p.things, thing('npc', 'енот')] }, 'hero');
});

test('nominative role aliases preserve a protagonist but a different animal does not', () => {
  for (const [idea, name, wrong] of [
    ['Крольчонок подбирает жёлудь!', 'Кролик', 'Рыжая лисица'],
    ['Заяц подбирает верёвку.', 'Зайчонок', 'Длинноухий кролик'],
    ['Совушка собирает ленточки.', 'Совёнок', 'Ворона'],
    ['Пингвинёнок собирает открытки.', 'Пингвин', 'Медведь'],
  ]) {
    // The test uses an arbitrary world/object to isolate identity validation.
    assert.deepEqual(good(idea, plan({ hero: name })), { ok: true, checked: 1, unresolved: 0 }, idea);
    bad(idea, plan({ hero: wrong }), 'hero');
  }
});

test('a plain automatic consequence does not create a second controlling character', () => {
  const idea = 'Ворона подбирает жетон. Лишь после этого сама открывается калитка.';
  const p = plan({
    hero: 'Ворона', things: [thing('token', 'жетон'), thing('gate', 'калитка')],
    forms: [form('open', 'открытая калитка')],
    rules: [gather('token'), rule('after_move', '', [effect('turn_all', 'gate', 'open')], [cond('none_left', 'token')]),
      rule('touch', 'open')],
  });
  assert.deepEqual(good(idea, p, 3), { ok: true, checked: 3, unresolved: 0 });
  bad(idea, { ...p, hero: { ...p.hero, name: 'Белка' } }, 'hero');
});

test('narration, helpers and competing character roles do not imply the player', () => {
  for (const idea of [
    'Игра про сову и орехи.',
    'Помоги сове собрать веточки.',
    'Сова открывает дверь, а ты управляешь ежом.',
    'Заяц подбирает морковь, а игрок прогоняет зайца.',
    'Лиса собирает жёлуди. Игрок управляет роботом.',
    'Сова подбирает ветки? Это предыстория.',
    'Если енот собирает шишки, появится метка.',
    'Кролик или лиса собирает грибы.',
    'Вдруг подбирает верёвку.',
    'Реплика: «Дракон собирает камни».',
    'Кот собирает гайки. Только после этого игрок открывает клетку сам.',
    'Бобр собирает ветки. Ты должен спасти бобра.',
  ]) assert.equal(good(idea, plan({ hero: 'Барсук' }), 0).checked, 0, idea);
  const explicit = 'Лиса собирает жёлуди. Герой — робот.';
  assert.equal(good(explicit, plan({ hero: 'Робот' })).checked, 1);
  bad(explicit, plan({ hero: 'Лиса' }), 'hero');
});

test('an unclear hero label is unproven, not a match or a proven contradiction', () => {
  const idea = 'Дракон собирает камни.';
  for (const hero of ['Искатель сокровищ', 'Сова и дракон', 'Друг драконов', 'Костюм дракону', 'История про Дракон'])
    assert.deepEqual(good(idea, plan({ hero }), 0), { ok: true, checked: 0, unresolved: 1 }, hero);
});

test('named quantity is attached to one object, not another number in the plan', () => {
  const idea = 'Собери четыре жёлудя.';
  const pack = (count: number) => plan({
    things: [thing('food', 'жёлудь', count), thing('flag', 'флаг')],
    rules: [gather('food'), rule('touch', 'flag', [effect('win')], [cond('none_left', 'food')])],
  });
  good(idea, pack(4));
  bad(idea, { ...pack(3), goal: 'Собери 4 жёлудя.' }, 'number');
  const extra = pack(5);
  bad(idea, extra, 'number');
  good(idea, { ...extra, rules: [extra.rules[0], { ...extra.rules[1], if: [cond('counter', 'items', 4)] }] });
  assert.deepEqual(good(idea, { ...pack(4), things: [
    thing('food', 'Лесной орех', 4), thing('flag', 'флаг'),
  ] }, 0), { ok: true, checked: 0, unresolved: 1 });
});

test('negative touch: a warning/loss does not become an optional way to win', () => {
  const idea = 'Не трогай колонну. Собери одну табличку.';
  const p = plan({
    things: [thing('stone', 'колонна'), thing('tag', 'табличка')],
    rules: [rule('touch', 'stone', [effect('lose')]), rule('touch', 'tag')],
  });
  good(idea, p, 2);
  good(idea, { ...p, rules: [rule('touch', 'stone', [effect('subtract', 'points', '', 1)]), p.rules[1]] }, 2);
  bad(idea, { ...p, rules: [gather('stone'), p.rules[1]] }, 'negation');
});

test('location of the affected object is not player location or a caption', () => {
  const idea = 'Лёд тает только на солнце.';
  const p = plan({
    things: [thing('ice', 'лёд'), thing('finish', 'флаг')],
    zones: [zone('sun', 'солнце'), zone('shade', 'тень')],
    forms: [form('water', 'вода')],
    rules: [rule('thing_on_zone', 'ice', [effect('turn_it', '', 'water')], [], 'sun'), rule('touch', 'finish')],
  });
  good(idea, p);
  bad(idea, { ...p, rules: [{ ...p.rules[0], zone: 'shade', say: 'Лёд тает на солнце!' }, p.rules[1]] }, 'zone');
  bad(idea, { ...p, rules: [rule('enter', '', [effect('turn_all', 'ice', 'water')], [], 'sun'), p.rules[1]] }, 'zone');
});

test('order requires mechanics, not merely the order of the JSON rules', () => {
  const idea = 'Сначала возьми серьгу, затем нажми на рычаг.';
  const p = plan({
    things: [thing('jewel', 'серьга'), thing('lever', 'рычаг'), thing('fake', 'монета')],
    rules: [gather('jewel'), rule('touch', 'lever', [effect('win')], [cond('counter', 'items', 1)])],
  });
  good(idea, p);
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [] }] }, 'order');
  bad(idea, { ...p, rules: [...p.rules, gather('fake')] }, 'order');
});

test('the cupboard opens automatically only after three distinct buttons', () => {
  const idea = 'Шкаф сам откроется, только после того как соберу три пуговицы.';
  const p = plan({
    things: [thing('cab', 'шкаф'), thing('button', 'пуговица', 3)],
    forms: [form('open', 'открытый шкаф')],
    rules: [gather('button'), rule('after_move', '', [effect('turn_all', 'cab', 'open')], [cond('counter', 'items', 3)]), rule('touch', 'open')],
  });
  good(idea, p, 3);
  good(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [cond('none_left', 'button')] }, p.rules[2]] }, 3);
  bad(idea, { ...p, rules: [p.rules[0], rule('touch', 'cab', [effect('turn_it', '', 'open')], [cond('counter', 'items', 3)]), p.rules[2]] }, 'trigger');
  bad(idea, { ...p, things: [...p.things, thing('lever', 'рычаг')], rules: [
    p.rules[0], { ...p.rules[1], event: 'touch', thing: 'lever' }, p.rules[2],
  ] }, 'trigger');
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [cond('counter', 'items', 2)] }, p.rules[2]] }, 'condition');
  bad(idea, { ...p, rules: [{ ...p.rules[0], then: [effect('add', 'items', '', 1)] }, p.rules[1], p.rules[2]] }, 'condition');
  bad(idea, { ...p, rules: [rule('touch', 'button', [effect('remove_all', 'button')]),
    { ...p.rules[1], if: [cond('none_left', 'button')] }, p.rules[2],
  ] }, 'condition');
  good('Пока я не соберу три пуговицы, шкаф не откроется.', p, 2);
});

test('an explicit contact trigger may name a different item from the affected hatch', () => {
  const idea = 'Люк открывается только по касанию плиты.';
  const p = plan({
    things: [thing('hatch', 'люк'), thing('plate', 'плита')],
    forms: [form('open', 'открытый люк')],
    rules: [rule('touch', 'plate', [effect('turn_all', 'hatch', 'open')]), rule('touch', 'open')],
  });
  good(idea, p);
  good('Люк сам открывается, когда коснусь плиты.', p);
  good('Я сама открою люк, это моя задача.', p, 0);
  bad(idea, { ...p, rules: [{ ...p.rules[0], event: 'after_move', thing: '' }, p.rules[1]] }, 'trigger');
  bad(idea, { ...p, rules: [{ ...p.rules[0], thing: 'hatch' }, p.rules[1]] }, 'trigger');
});

test('number of turns must refer to the real step counter, not a random number', () => {
  const idea = 'Сигнал загорается после пяти ходов.';
  const p = plan({
    things: [thing('signal', 'сигнал'), thing('exit', 'флаг')],
    forms: [form('on', 'горит')],
    rules: [rule('after_move', '', [effect('turn_all', 'signal', 'on')], [cond('counter', 'step', 5)]), rule('touch', 'exit')],
  });
  good(idea, p);
  bad(idea, { ...p, rules: [{ ...p.rules[0], if: [cond('counter', 'step', 4)] }, p.rules[1]] }, 'condition');
  bad(idea, { ...p, rules: [{ ...p.rules[0], if: [cond('counter', 'random', 5)] }, p.rules[1]] }, 'condition');
});

test('a sole counted pickup in the immediately preceding sentence gates the automatic result', () => {
  const idea = 'Барсук собирает три гайки. Только после этого сама открывается калитка в сад.';
  const p = plan({
    hero: 'Барсук', things: [thing('nut', 'гайка', 3), thing('gate', 'калитка')],
    forms: [form('open', 'открытая калитка')],
    rules: [gather('nut'), rule('after_move', '', [effect('turn_all', 'gate', 'open')], [cond('counter', 'items', 3)]),
      rule('touch', 'open')],
  });
  assert.deepEqual(good(idea, p, 4), { ok: true, checked: 4, unresolved: 0 });
  good(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [cond('none_left', 'nut')] }, p.rules[2]] }, 4);
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [cond('counter', 'items', 2)] }, p.rules[2]] }, 'condition');
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [] }, p.rules[2]] }, 'condition');
  bad(idea, { ...p, rules: [...p.rules, { ...p.rules[1], if: [] }] }, 'condition');
  bad(idea, { ...p, rules: [p.rules[0], rule('touch', 'gate', [effect('turn_it', '', 'open')], p.rules[1].if),
    p.rules[2]] }, 'trigger');
});

test('only-after-this binds a named touch across a semicolon, not any writer of its counter', () => {
  const idea = 'Дотронься до гонга; лишь после этого сигнальная лампа сама загорается.';
  const p = plan({
    things: [thing('gong', 'гонг'), thing('lamp', 'сигнальная лампа'), thing('button', 'кнопка')],
    forms: [form('lit', 'горит')],
    rules: [gather('gong'), rule('after_move', '', [effect('turn_all', 'lamp', 'lit')], [cond('counter', 'items', 1)]),
      rule('touch', 'lit')],
  });
  assert.deepEqual(good(idea, p, 2), { ok: true, checked: 2, unresolved: 0 });
  bad(idea, { ...p, rules: [...p.rules, gather('button')] }, 'condition');
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [cond('counter', 'step', 1)] }, p.rules[2]] }, 'condition');
});

test('the first consequent clause must change the named result, not describe it in a goal', () => {
  const idea = 'Собери две бусины, только после этого открой сундук.';
  const p = plan({
    things: [thing('bead', 'бусина', 2), thing('chest', 'сундук')],
    forms: [form('open', 'открытый сундук')],
    rules: [gather('bead'), rule('touch', 'chest', [effect('turn_it', '', 'open')], [cond('none_left', 'bead')]),
      rule('touch', 'open')],
  });
  assert.deepEqual(good(idea, p, 2), { ok: true, checked: 2, unresolved: 0 });
  bad(idea, { ...p, goal: idea, rules: [p.rules[0], { ...p.rules[1], then: [effect('win')], say: 'Сундук открыт!' }] }, 'condition');
  bad(idea, { ...p, rules: [p.rules[0], { ...p.rules[1], if: [] }, p.rules[2]] }, 'condition');
});

test('unrelated, ambiguous or nonemphatic antecedents do not become a guessed game rule', () => {
  const p = plan({
    things: [thing('nut', 'гайка', 3), thing('gate', 'калитка'), thing('lever', 'рычаг')],
    forms: [form('open', 'открытая калитка')],
    rules: [gather('nut'), rule('after_move', '', [effect('turn_all', 'gate', 'open')]), rule('touch', 'open')],
  });
  for (const idea of [
    'Собери три гайки. Совсем стемнело. Только после этого открывается калитка.',
    'Собери три гайки и осмотрись. Только после этого открывается калитка.',
    'Собери три гайки, нажми рычаг. Только после этого открывается калитка.',
    'Собери три гайки?! Только после этого открывается калитка.',
    'Собери три гайки. Только после этого осмотрись, а калитка открывается.',
    'Собери три гайки. Только после этого открывается калитка или рычаг.',
    'Собери три гайки. После этого открывается калитка.',
  ]) assert.deepEqual(good(idea, p), { ok: true, checked: 1, unresolved: 1 }, idea);
});

test('unclear phrasing is not proof; a theme alone does not assert an actor or a trigger', () => {
  const raw = plan();
  assert.deepEqual(good('Хочу игру про акулу и необычную пещеру.', raw, 0), { ok: true, checked: 0, unresolved: 0 });
  assert.deepEqual(good('Сначала сделай кое-что, потом пригодится флаг.', raw, 0), { ok: true, checked: 0, unresolved: 1 });
  const dusk = plan({ things: [thing('fruit', 'груша', 3), thing('door', 'дверь')],
    rules: [gather('fruit'), rule('touch', 'door', [effect('remove_it')])] });
  assert.equal(good('После заката собери три груши и открой дверь.', dusk).unresolved, 1);
  bad('Тест', null, 'schema');
  bad('Тест', { ...raw, rules: [null] }, 'schema');
});

test('a bound plain collectible is not a push box, but explicit mixed movement abstains', () => {
  const idea = 'Собери две бусины.';
  const pack = (body: string) => plan({
    things: [{ ...thing('bead', 'бусина', 2), body }, thing('flag', 'флаг')],
    rules: [gather('bead'), rule('touch', 'flag', [effect('win')], [cond('none_left', 'bead')])],
  });
  bad(idea, pack('push'), 'item-motion');
  good(idea, pack('item'));
  good('Двигай ящики в сторону. Собери две бусины.', pack('push'));
  good('Не собирай бусины.', plan({ things: [{ ...thing('bead', 'бусина', 2), body: 'push' }] }));
  assert.ok(validateAiWorldIntent('Ищи цветные шарики.', pack('push')).ok);
});

test('on a real built board the separate finish cannot bypass the required visible zone effect', () => {
  const idea = 'Я — волк. Толкни куб на синюю плитку, и тогда реле само загорится. Коснись флажка, чтобы выиграть.';
  const pack = (gated: boolean) => ({
    ...plan({hero:'волк',things:[
      {...thing('block','куб'),emoji:'🧊',body:'push'},
      {...thing('relay','реле'),emoji:'🔌',body:'solid'},
      {...thing('flag','флажок'),emoji:'🚩'},
    ],zones:[{...zone('tile','синяя плитка'),emoji:'🟦'}],
    forms:[{...form('lit','реле горит'),emoji:'💡'}],
    rules:[
      rule('thing_on_zone','block',[effect('turn_all','relay','lit')],[],'tile'),
      rule('touch','flag',[effect('win')],gated?[cond('some_left','lit',0,'==')]:[]),
    ]}), main: gated ? 0 : 1,
  });
  const falsePlan=pack(false), truePlan=pack(true);
  const a=buildAiWorld(falsePlan), b=buildAiWorld(truePlan);
  assert.ok(a.ok && b.ok, JSON.stringify({a,b}));
  const reject=validateAiWorldIntent(idea,falsePlan,{world:a.world,solution:a.solution,deadline:Date.now()+1000});
  assert.ok(!reject.ok, JSON.stringify(reject));
  assert.equal(reject.reason,'effect-optional');
  const accept=validateAiWorldIntent(idea,truePlan,{world:b.world,solution:b.solution,deadline:Date.now()+1000});
  assert.ok(accept.ok, JSON.stringify(accept));
});

test('automatically lit scenery is not optional when the idea explicitly then links it to victory', () => {
  const idea = 'Собери две пуговицы, и лампа сама загорится. После этого дотронься до флажка, чтобы выиграть.';
  const pack = (gated: boolean) => ({
    ...plan({things:[
      {...thing('button','пуговица',2),emoji:'🔘'},
      {...thing('lamp','лампа'),emoji:'🔦',body:'solid'},
      {...thing('flag','флажок'),emoji:'🚩'},
    ],forms:[{...form('lit','лампа горит'),emoji:'💡'}],
    rules:[
      gather('button'),rule('after_move','',[effect('turn_all','lamp','lit')],[cond('none_left','button',0,'==')]),
      rule('touch','flag',[effect('win')],gated?[cond('some_left','lit',0,'==')]:[]),
    ]}),main:gated?1:2,
  });
  for (const required of [true,false]) {
    const raw=pack(required), built=buildAiWorld(raw);
    assert.ok(built.ok,JSON.stringify(built));
    const actual=validateAiWorldIntent(idea,raw,{world:built.world,solution:built.solution,deadline:Date.now()+1000});
    assert.equal(actual.ok,required,JSON.stringify(actual));
    if(!actual.ok) assert.equal(actual.reason,'effect-optional');
  }
});
