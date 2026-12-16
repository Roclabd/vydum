import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionGame, conditionIntent } from '../src/server/clarification.ts';
import { puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import { changeRule, replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';
import { zoneIntent, zoneProbe, zoneProjection, zoneRole, zoneRuleOptions, zoneRuleTarget,
  zoneTasks, type ZoneTaskId } from '../src/shared/v6/zone.ts';

function scene(id: ZoneTaskId) {
  const name = id.slice(5) as keyof typeof zoneTasks;
  const task = zoneTasks[name];
  const game = conditionGame(id,1)!;
  const compiled = puzzleOf(game)!;
  assert.equal(compiled.id,id);
  assert.equal(game.presentation.hero,zoneRole(id));
  assert.equal(game.intent.role,zoneRole(id));
  return { task, compiled, game };
}

function play(id: ZoneTaskId, buttons: number[]) {
  const {game, compiled} = scene(id);
  let live = startState(game);
  for (const cell of buttons) {
    live = tick(game, live, { cell, down: true }).state;
    live = tick(game, live, { cell, down: false }).state;
  }
  const i = live.objects[live.heroIndex].vars.count ?? 0;
  return { game, live, projection: zoneProjection(id, compiled.states[i]), view: compiled.labels[i] };
}

test('open zone examples and paraphrases preserve their condition; unsupported combinations do not create a match', () => {
  const cases: ReadonlyArray<[string, ZoneTaskId]> = [
    ['Добавь дождь, от дождя погаснет фонарик', 'turn-zone-rain-lamp'],
    ['Когда на фонарик падает дождь, он гаснет', 'turn-zone-rain-lamp'],
    ['Дождь гасит лампу', 'turn-zone-rain-lamp'],
    ['Фонарик должен погаснуть, если на него попадёт дождь', 'turn-zone-rain-lamp'],
    ['Фонарик гаснет от двух капель дождя', 'turn-zone-rain-lamp2'],
    ['Кот раскрашивает плитки, но только те, что в тени', 'turn-zone-shade-paint'],
    ['Только в тени кот раскрашивает плитки', 'turn-zone-shade-paint'],
    ['Раскрашивать плитки только на солнце', 'turn-zone-sun-paint'],
    ['Облако поливает цветы, но не надо лить на пчёл', 'turn-zone-rain-flowers'],
    ['Облачко поливает цветы, но не лей на пчёл', 'turn-zone-rain-flowers'],
    ['Поливай только синий цветок, пчёл не мочи', 'turn-zone-rain-blue'],
  ];
  for (const [phrase, id] of cases) assert.deepEqual(zoneIntent(phrase), { kind:'match', id }, phrase);
  for (const phrase of [
    'Фонарик выключает дождь',
    'Дождь гасит фонарик, когда кот поёт',
    'Дождь гасит фонарик и открывает ворота',
    'Кот раскрашивает плитки только в тени и ловит бабочек',
    'Если я раскрашиваю клетку, она становится теневой',
    'Сова красит клетки только в тени',
    'Облако поливает цветы, но не надо лить на цветы и пчёл',
    'Облако поливает цветы и пчёл',
    'Кот поливает цветы, но не надо лить на пчёл',
  ]) assert.deepEqual(zoneIntent(phrase), { kind:'clarify' }, phrase);
  assert.equal(zoneIntent('Фонарь светит в комнате'), undefined);
});

test('зоны: разрешение и запрет различаются, номер капли не зависит от порядка частей', () => {
  for (const [phrase, id] of [
    ['Котёнок красит плиточки лишь на солнце,но в тени нельзя!', 'turn-zone-sun-paint'],
    ['Кошка раскрашивает плитки в тени, на солнце нельзя', 'turn-zone-shade-paint'],
    ['Раскрась клетки только в тени а на солнце нельзя', 'turn-zone-shade-paint'],
    ['Покрась клеточки только на солнце, а в тени нельзя', 'turn-zone-sun-paint'],
    ['Лампочка погаснет, когда на неё попадёт вторая капля дождя.', 'turn-zone-rain-lamp2'],
    ['Если на светильник попадёт первая капля дождя, он выключится', 'turn-zone-rain-lamp'],
    ['Как только на лампу упадёт вторая капля дождя, она погаснет', 'turn-zone-rain-lamp2'],
  ] as const) {
    assert.deepEqual(conditionIntent(phrase), {mode:'play', id}, phrase);
    assert.equal(zoneRuleTarget(id, phrase), undefined, phrase);
    for (const suffix of [' и заработай монету', ' за 3 хода', ' только по касанию'])
      assert.notEqual(conditionIntent(phrase + suffix)?.mode, 'play', phrase + suffix);
  }
});

test('зоны: противоречия и неподдержанные условия не считаем ни точной игрой, ни правкой', () => {
  for (const phrase of [
    'Кот закрашивает клетки только в тени, а в тени нельзя',
    'Кот закрашивает клетки только в тени, а на солнце можно',
    'Кот закрашивает три клетки только в тени, а на солнце нельзя',
    'Сова закрашивает клетки только в тени, а на солнце нельзя',
    'Кот закрашивает тень на клетках, а на солнце нельзя',
    'Кот не закрашивает клетки только в тени, а на солнце нельзя',
    'Фонарь потухнет, как только на неё упадёт первая капля дождя',
    'Как только на фонарь упадёт первая капля дождя, она погаснет',
    'Фонарь не потухнет, как только на него упадёт первая капля дождя',
    'Когда на фонарик упадёт третья капля дождя, он погаснет',
    'Второй фонарь погаснет, как только на него упадёт первая капля дождя',
    'Когда на две лампы упадёт первая капля дождя, они погаснут',
    'Фонарь погаснет, как только на него упадёт первая и вторая капля дождя',
    'Как только потухнет фонарь, на него упадёт вторая капля дождя',
  ]) {
    assert.notEqual(conditionIntent(phrase)?.mode, 'play', phrase);
    assert.notEqual(zoneIntent(phrase)?.kind, 'match', phrase);
  }
});

test('each task has a genuine winning trajectory and an edit probe on the identical board', () => {
  for (const key of Object.keys(zoneTasks) as (keyof typeof zoneTasks)[]) {
    const id = `turn-${key}` as const;
    const { task, game, compiled } = scene(id);
    assert.ok(id.length <= 24, id);
    assert.ok(task.buttons.length <= 8 && compiled.states.length <= 256, id);
    const proof = certifyV6(game);
    assert.ok(proof && replayWins(game, proof), id);
    const to = zoneRuleTarget(id, zoneRuleOptions(id)[0]);
    assert.ok(to, id);
    assert.equal(zoneRuleTarget(id, zoneRuleOptions(id)[0] + ' и поймай рыбку'), undefined);
    const before = scene(id), after = scene(to);
    assert.deepEqual(before.task.buttons,after.task.buttons,id);
    assert.deepEqual(before.game.world,after.game.world,id);
    assert.deepEqual(before.game.intent,after.game.intent,id);
    assert.deepEqual(before.game.goal,after.game.goal,id);
    const probe = zoneProbe(id,to)!;
    const lhs = play(id,probe.buttons), rhs = play(to,probe.buttons);
    assert.equal(lhs.projection,probe.before,id);
    assert.equal(rhs.projection,probe.after,id);
    assert.equal(lhs.live.won,false,id);
    assert.equal(rhs.live.won,false,id);
    assert.notEqual(lhs.view,rhs.view,id);
    const edited = changeRule(game,'65065620-032c-492e-adf7-3abcf137362a',zoneRuleOptions(id)[0])!;
    assert.equal(puzzleOf(edited)?.id,to);
    const replay = replayRuleChange(game,edited)!;
    assert.equal(ruleState(game,replay.before),lhs.view);
    assert.equal(ruleState(edited,replay.after),rhs.view);
  }
});

test('rain only affects the selected zone; the lamp stays off and edition changes its threshold', () => {
  const base = 'turn-zone-rain-lamp', after = 'turn-zone-rain-lamp2';
  assert.match(play(base,[2]).view!,/Клумба: полита/);
  assert.equal(play(base,[2]).projection,true);
  assert.equal(play(base,[1,2,0]).projection,false);
  assert.equal(play(base,[1,2,3]).live.won,true);
  assert.equal(play(after,[1,2,3]).live.won,false);
  assert.equal(play(after,[1,2,2,3]).live.won,true);
});

test('only the selected shade tile is paintable; sunlight is a separate edited rule', () => {
  const base = 'turn-zone-shade-paint', after = 'turn-zone-sun-paint';
  assert.equal(zoneRole(base),'cat');
  assert.equal(play(base,[2]).projection,1);
  assert.equal(play(base,[1,2]).projection,0);
  assert.match(play(base,[1,2]).view!,/Краска не нанесена/);
  assert.equal(play(after,[2]).projection,0);
  assert.equal(play(after,[1,2]).projection,2);
  assert.equal(play(base,[2,1,1,2,3]).live.won,true);
  assert.equal(play(after,[1,2,1,1,2,3]).live.won,true);
});

test('flowers can be watered, but rain targeted at bees never waters them', () => {
  const base = 'turn-zone-rain-flowers', after = 'turn-zone-rain-blue';
  const bees = play(base,[1,2]);
  assert.match(bees.view!,/Пчёлы: сухие/);
  assert.match(bees.view!,/дождь не начался/);
  assert.equal(bees.projection,0);
  assert.equal(play(after,[1,2]).projection,0);
  assert.equal(play(base,[2,1,1,2,3]).live.won,true);
  assert.equal(play(after,[2,3]).live.won,true);
});
