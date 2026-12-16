// TIM-150, M063: заказ с окнами времени. Гость принимает порцию только в своё время суток; решение ребёнка —
// порядок маршрута. Тот же кафе-набор компонентов, меняется только заказ; карта «гавань», окна задаёт план.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CYCLE, ComposeError, DAY, WINDOW_DAY, WINDOW_NIGHT, compose, componentsOf, replayWalk, solveWalk, type ComponentId, type Plan,
} from '../src/shared/mechanics/index.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { startState, tick, type SimState } from '../src/shared/v6/sim.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';

const harbor = (windows: ('day' | 'night')[], extra: ComponentId[] = []): GameV6 =>
  compose({ map: 'harbor', theme: 'harbor', goal: { type: 'serve' }, components: ['day-night', 'cook', 'order-window', ...extra], windows } satisfies Plan);
const clients = (g: GameV6) => g.world.objects.filter((o) => o.kind === 'client');
const cell = (g: GameV6, o: { x: number; y: number }) => o.y * g.world.w + o.x;

/** Герой с порцией в руках стоит рядом с гостем; время суток задано часами героя. Касание — один такт вниз и вверх. */
function tapAt(g: GameV6, clientIndex: number, heat: number): SimState {
  const s = startState(g);
  const c = clients(g)[clientIndex];
  const h = s.objects[s.heroIndex];
  h.vars.heat = heat;
  h.vars.count = 1;
  h.x = c.x - 1;
  h.y = c.y;
  s.hero = h.y * g.world.w + h.x;
  let st = tick(g, s, { cell: cell(g, c), down: true }).state;
  st = tick(g, st, { cell: cell(g, c), down: false }).state;
  return st;
}

test('M063: окна клиентов задаёт план, компонент заменяет обычный заказ и требует смены дня и ночи', () => {
  const g = harbor(['night', 'day']);
  assert.deepEqual(clients(g).map((o) => o.vars?.wet), [WINDOW_NIGHT, WINDOW_DAY]);
  assert.deepEqual(componentsOf(g), ['day-night', 'cook', 'order-window']);
  assert.ok(g.intent.actions.includes('deliver'));
  assert.equal(g.revision.engine, 'v6.1');
  // Обычный заказ без окон не получает переменной окна — прежние игры не меняются.
  const plain = compose({ map: 'harbor', theme: 'harbor', goal: { type: 'serve' }, components: ['day-night', 'cook', 'order'] });
  assert.ok(clients(plain).every((o) => o.vars?.wet === undefined));
  assert.throws(() => harbor(['day', 'day'], ['order']), (e: unknown) => e instanceof ComposeError && e.code === 'conflict');
  assert.throws(
    () => compose({ map: 'harbor', theme: 'harbor', goal: { type: 'serve' }, components: ['cook', 'order-window'] }),
    (e: unknown) => e instanceof ComposeError && e.code === 'requires',
  );
});

test('M063: в чужое время гость порцию не берёт, в своё — берёт', () => {
  const g = harbor(['night', 'day']);
  const held = (s: SimState) => s.objects[s.heroIndex].vars.count ?? 0;
  const kindOf = (s: SimState, i: number) => s.objects.find((o) => o.id === clients(g)[i].id)!.kind;
  // Ночной гость днём — порция остаётся в руках; ночью — отдана, гость доволен.
  assert.equal(held(tapAt(g, 0, 0)), 1);
  assert.equal(kindOf(tapAt(g, 0, 0), 0), 'client');
  assert.equal(held(tapAt(g, 0, DAY)), 0);
  assert.equal(kindOf(tapAt(g, 0, DAY), 0), 'served');
  // Дневной гость — наоборот.
  assert.equal(held(tapAt(g, 1, DAY)), 1);
  assert.equal(kindOf(tapAt(g, 1, 0), 1), 'served');
});

test('M063: решатель выбирает порядок маршрута по окнам, победа повторяется прогоном и сертификатом', () => {
  for (const windows of [['night', 'day'], ['day', 'night']] as const) {
    const g = harbor([...windows]);
    const c = solveWalk(g);
    assert.ok(c, 'нет решения для ' + windows.join('/'));
    assert.ok(c.rules.includes('give-day') && c.rules.includes('give-night'));
    // Ночного гостя можно обслужить только ночью — победа не раньше заката и в первую же ночь.
    assert.ok(c.ticks >= DAY && c.ticks < CYCLE, String(c.ticks));
    assert.equal(replayWalk(g, c).won, true);
    const cert = certifyV6(g);
    assert.ok(cert && replayWins(g, cert));
  }
  // Без ночного правила ночного гостя не обслужить вовсе; два дневных — обслуживаются до заката.
  assert.equal(solveWalk(harbor(['night', 'day']), { ban: ['give-night'] }), undefined);
  const days = solveWalk(harbor(['day', 'day']));
  assert.ok(days && days.ticks < DAY);
});

test('M063: кто опоздал к дневному гостю, ждёт утра — порядок маршрута стоит времени', () => {
  const g = harbor(['day', 'night']);
  // Закат, обе порции в руках, дневной гость ещё не обслужен.
  const from = startState(g);
  from.objects[from.heroIndex].vars.heat = DAY;
  from.objects[from.heroIndex].vars.count = 2;
  const c = solveWalk(g, { from });
  assert.ok(c);
  assert.ok(c.rules.includes('dawn'), 'дневной гость обслужен только после рассвета');
  assert.ok(c.rules.indexOf('give-night') < c.rules.indexOf('give-day'), 'ночного — сразу, дневного — утром');
  assert.ok(c.ticks >= CYCLE - DAY);
  assert.equal(replayWalk(g, c, from).won, true);
});

test('M063 + M141: окна и лёд на солнце — днём переправа только в тени, обход сушей остаётся', () => {
  const g = harbor(['night', 'day'], ['freeze', 'melt-in-sun']);
  assert.deepEqual(componentsOf(g), ['day-night', 'cook', 'freeze', 'melt-in-sun', 'order-window']);
  const c = solveWalk(g);
  assert.ok(c);
  assert.equal(replayWalk(g, c).won, true);
  // Решатель переходит ручей по льду в тени: днём лёд на солнце сразу тает, касание солнечной воды бесполезно.
  const shaded = new Set(g.world.objects.filter((o) => o.kind === 'water' && (o.vars?.light ?? 0) === 0).map((o) => cell(g, o)));
  const freezes = c.steps.filter((s) => s.act === 'tap' && g.world.objects.some((o) => o.kind === 'water' && cell(g, o) === s.cell));
  assert.ok(freezes.length >= 1 && freezes.every((f) => shaded.has(f.cell)), JSON.stringify(freezes));
  // Второй маршрут — без льда, в обход по суше.
  const around = solveWalk(g, { ban: ['freeze'] });
  assert.ok(around && replayWalk(g, around).won);
});
