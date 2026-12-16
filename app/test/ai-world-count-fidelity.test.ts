import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAiWorld, editAiWorld } from '../src/server/ai-world/plan.ts';
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts';
import { compile, play, prove } from '../src/shared/ai-world/engine.ts';

const idea = 'Заяц собирает три яблока и печёт пирог';
const action = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n });
const condition = (check: string, name: string, n = 0, op = '==') => ({ check, name, n, op });
const apples = (n: number, op = '>=') => condition('counter', 'fruit', n, op);
const rule = (thing: string, then: ReturnType<typeof action>[], guards: ReturnType<typeof condition>[] = []) =>
  ({ event: thing ? 'touch' : 'after_move', thing, zone: '', if: guards, then, say: '' });
function proposal(n: number, count = 3) {
  return {
    title: 'Пирог', goal: idea, hero: { name: 'Заяц', emoji: '🐇' },
    things: [
      { id: 'a', name: 'Яблоко', emoji: '🍎', body: 'item', count },
      { id: 'b', name: 'Печь', emoji: '🧺', body: 'solid', count: 1 },
    ],
    forms: [{ id: 'pie', name: 'Пирог', emoji: '🥧', body: 'item' }], zones: [],
    rules: [
      rule('a', [action('add', 'fruit', '', 1), action('remove_it')]),
      rule('', [action('turn_all', 'b', 'pie')], n ? [apples(n)] : []),
      rule('pie', [action('win')]),
    ], main: 1,
  };
}
function build(plan: ReturnType<typeof proposal>) {
  const built = buildAiWorld(plan);
  if (!built.ok) assert.fail(built.reason);
  return built;
}
function checked(plan: ReturnType<typeof proposal>, expect: 'pass' | 'number', text = idea) {
  const evidence = build(plan);
  for (const result of [validateAiWorldIntent(text, plan), validateAiWorldIntent(text, plan, evidence)])
    assert.equal(result.ok ? 'pass' : result.reason, expect, JSON.stringify(result));
  return evidence;
}

test('map and prose say three; the actual guarded transformation must not win after zero, one or two', () => {
  for (const n of [0, 1, 2, 3]) {
    const plan = proposal(n);
    const evidence = checked(plan, n === 3 ? 'pass' : 'number');
    const g = compile(evidence.world);
    assert.ok(!('err' in g));
    const win = play(g, evidence.solution);
    assert.equal(win.end, 'win');
    assert.equal(g.start.obj.filter(([id]) => id === 'a').length, 3);
    assert.equal(win.vars.fruit ?? 0, n, evidence.solution);
  }
});

test('direct counter, form chains and multi-point pickups use the effective quantity', () => {
  for (const [n, expected] of [[2, 'number'], [3, 'pass']] as const) {
    const direct = proposal(n);
    direct.forms = [];
    direct.rules.splice(1, 2, rule('b', [action('win')], [apples(n, '==')]));
    checked(direct, expected, 'Собери 3 яблока.');
    const chain = proposal(n);
    chain.forms.push({ id: 'dough', name: 'Тесто', emoji: '🥣', body: 'item' });
    chain.rules[1].then[0].to = 'dough';
    chain.rules.splice(2, 0, rule('', [action('turn_all', 'dough', 'pie')], [condition('some_left', 'dough')]));
    checked(chain, expected);
  }
  const doubled = proposal(3);
  doubled.rules[0].then[0].n = 2;
  checked(doubled, 'number');
  const scaled = proposal(6);
  scaled.rules[0].then[0].n = 2;
  checked(scaled, 'pass');
});

test('a different, longer winning route can bypass a correct shortest solution', () => {
  const p = proposal(3);
  p.things.push({ id: 'lever', name: 'Рычаг', emoji: '🎚️', body: 'item', count: 1 });
  p.rules.push(rule('lever', [action('turn_all', 'b', 'pie')], [apples(1)]));
  p.main = 2;
  const built = build(p);
  const world = { ...built.world, things: ['@aaab.', '......', '......', '......', '......', '....c.'] };
  const g = compile(world);
  assert.ok(!('err' in g));
  const proof = prove(g);
  assert.ok(proof.ok);
  assert.equal(proof.path, 'RRRR');
  assert.equal(play(g, proof.path).vars.fruit, 3);
  const bypass = play(g, 'RDDDDDRRRUUUUU');
  assert.deepEqual([bypass.end, bypass.vars.fruit], ['win', 1]);
  for (const evidence of [undefined, { world, solution: proof.path }]) {
    const outcome = validateAiWorldIntent(idea, p, evidence);
    assert.ok(!outcome.ok && outcome.reason === 'number', JSON.stringify(outcome));
  }
});

test('lower side rewards, conjunctive guards and a shadowed direct win do not contradict the count', () => {
  const bonus = proposal(3);
  bonus.rules[1].if = [apples(2, '>')];
  bonus.rules.push(rule('', [action('set', 'bonus', '', 1)], [apples(1)]));
  checked(bonus, 'pass');
  const all = proposal(1);
  all.rules[1].if.push(condition('none_left', 'a'));
  checked(all, 'pass');
  const priority = proposal(3);
  priority.forms = [];
  priority.rules.splice(1, 2, rule('b', [action('lose')], [apples(3, '<')]), rule('b', [action('win')]));
  priority.main = 2;
  checked(priority, 'pass');
});

test('unmapped or ambiguous nouns, choices and negative instructions stay separate', () => {
  checked(proposal(1), 'pass', 'Собери три ореха и испеки пирог.');
  checked(proposal(1), 'pass', 'Собери три яблока или загляни в печь.');
  checked(proposal(1), 'pass', 'Собери до трёх яблок и зайди в печь.');
  const p = proposal(1);
  p.things.push({ id: 'decoy', name: 'Зелёное яблоко', emoji: '🍏', body: 'item', count: 1 });
  checked(p, 'pass');
  const denial = validateAiWorldIntent('Не собирай три яблока!', proposal(3));
  assert.ok(!denial.ok && denial.reason === 'negation');
  for (const text of ['Собери не меньше трёх яблок', 'Собери не менее 3 яблок', 'Собери хотя бы три яблока']) {
    checked(proposal(2), 'number', text);
    checked(proposal(3), 'pass', text);
    checked(proposal(4, 4), 'pass', text);
  }
});

test('the last pickup can be the winning action: its guard sees N−1 prior pickups', () => {
  for (const n of [1, 2]) {
    const p = proposal(3);
    p.forms = [];
    p.rules = [rule('a', [action('remove_it'), action('win')], [apples(n)]), p.rules[0]];
    p.main = 0;
    const outcome = validateAiWorldIntent(idea, p, build(p));
    if (n === 1) assert.ok(!outcome.ok && outcome.reason === 'number');
    else assert.ok(outcome.ok);
  }
});

test('a minimum remains a lower bound when it also gates a named transformation', () => {
  const text = 'Собери не меньше трёх яблок. Только после этого сама открывается печь.';
  const p = proposal(4, 4);
  checked(p, 'pass', text);
  p.rules[1].if = [condition('none_left', 'a')];
  checked(p, 'pass', text);
});

test('a real edit may lower the target without removing an apple from the board', () => {
  const first = build(proposal(3)), next = proposal(2);
  const edited = editAiWorld(next, first.world);
  assert.ok(edited.ok);
  assert.deepEqual(edited.world.things, first.world.things);
  for (const text of ['Пусть пирог будет готов после двух яблок', 'Собери два яблока и испеки пирог.'])
    assert.ok(validateAiWorldIntent(text, next, edited).ok);
  assert.ok(!validateAiWorldIntent(idea, next, edited).ok);
});

test('a caption alone cannot certify an exact threshold among spare pieces', () => {
  const p = proposal(4, 4);
  p.rules.push({ ...rule('', [], [apples(3)]), say: 'Пирог готов!' });
  const result = validateAiWorldIntent(idea, p);
  assert.ok(!result.ok && result.reason === 'number');
});

test('clearing every item in a single pickup is not collecting all three', () => {
  const p = proposal(3);
  p.rules[0].then = [action('remove_all', 'a')];
  p.rules[1].if = [condition('none_left', 'a')];
  const result = validateAiWorldIntent(idea, p, build(p));
  assert.ok(!result.ok && result.reason === 'number');
});

const pairIdea = 'Собери две звезды и три монеты, затем дойди до флага.';
function pair(coins = 3, requireCoins = true) {
  const p = proposal(3);
  p.title = 'Горный путь';
  p.goal = pairIdea;
  p.things = [
    { id: 'star', name: 'Звезда', emoji: '⭐', body: 'item', count: 2 },
    { id: 'coin', name: 'Монета', emoji: '🪙', body: 'item', count: coins },
    { id: 'flag', name: 'Флаг', emoji: '🚩', body: 'item', count: 1 },
  ];
  p.forms = [];
  p.rules = [rule('star', [action('remove_it')]), rule('coin', [action('remove_it')]),
    rule('flag', [action('win')], (requireCoins ? ['star', 'coin'] : ['star']).map(id => condition('none_left', id)))];
  p.main = 0;
  return p;
}

test('one collect verb governs both counts on create and edit; their collection order is free', () => {
  const correct = pair(), built = build(correct), bypass = pair(3, false);
  const edited = editAiWorld(bypass, built.world);
  assert.ok(edited.ok);
  const game = compile(edited.world);
  assert.ok(!('err' in game));
  const win = play(game, edited.solution);
  assert.equal(win.end, 'win');
  assert.equal(win.obj.filter(([kind]) => kind === 'coin').length, 3);
  for (const text of [pairIdea, pairIdea.replace('и три', 'и собери три'), 'Собери 3 монеты и 2 звезды!',
    'Подбери 2 звезды и 3 монеты', 'Возьми две звезды и три монеты потом коснись флага.']) {
    const accepted = validateAiWorldIntent(text, correct, built);
    assert.deepEqual(accepted, { ok: true, checked: 2, unresolved: 0 }, text);
    for (const evidence of [build(bypass), edited]) {
      const bad = validateAiWorldIntent(text, bypass, evidence);
      assert.ok(!bad.ok && bad.reason === 'number', JSON.stringify(bad));
    }
    checked(pair(2), 'number', text);
  }
});

test('do not infer a second mandatory pickup from a list, a new subject, a choice, or an optional task', () => {
  const p = pair(1, false), evidence = build(p);
  for (const text of [
    'Две звезды и три монеты.',
    'Собери две звезды и три монеты исчезнут сами.',
    'Собери две звезды и три монеты затем исчезнут.',
    'Собери две звезды или три монеты.',
    'Собери две звезды и три монеты по желанию.',
    'Собери две звезды и три монеты, если хочешь.',
    'Собери две звезды и три монеты. Монеты необязательны.',
    'Собери две звезды и три монеты за бонус.',
  ]) assert.ok(validateAiWorldIntent(text, p, evidence).ok, text);
});

test('a missing kind is impossible only with too few pieces and no way to supply them', () => {
  const absent = pair(3, false);
  absent.things.splice(1, 1);
  absent.rules.splice(1, 1);
  for (const text of [pairIdea, pairIdea.replace('и три', 'и собери три'), 'Собери 3 монеты и 2 звезды.'])
    checked(absent, 'number', text);

  const stones = pair();
  stones.things[1].name = 'Камень';
  const unknown = { ok: true, checked: 1, unresolved: 1 };
  assert.deepEqual(validateAiWorldIntent(pairIdea.replace('монеты', 'камня'), stones, build(stones)), unknown);

  // A spring can produce a new coin after every pickup, on a smaller board.
  const spring = pair(1);
  spring.things[1] = { id: 'spring', name: 'Родник', emoji: '🌊', body: 'item', count: 1 };
  spring.forms = [{ id: 'coin', name: 'Монета', emoji: '🪙', body: 'item' }];
  spring.main = 1;
  spring.rules = [spring.rules[0], rule('spring', [action('turn_it', '', 'coin')]),
    rule('coin', [action('add', 'purse', '', 1), action('turn_it', '', 'spring')]),
    rule('flag', [action('win')], [condition('none_left', 'star'), condition('counter', 'purse', 3, '>=')])];
  const built = build(spring), game = compile(built.world);
  assert.ok(!('err' in game));
  assert.equal(play(game, built.solution).vars.purse, 3);
  assert.deepEqual(validateAiWorldIntent(pairIdea, spring, built), unknown);

  const mixed = pair(1);
  mixed.things.push({ id: 'box', name: 'Коробка', emoji: '📦', body: 'item', count: 2 });
  mixed.rules.push(rule('box', [action('turn_it', '', 'coin')]));
  mixed.rules[2].if.push(condition('none_left', 'box'));
  const earned = build(mixed);
  for (const text of [pairIdea, pairIdea.replace('и три', 'и собери три'), 'Собери 3 монеты и 2 звезды.'])
    assert.deepEqual(validateAiWorldIntent(text, mixed, earned), unknown);
});
