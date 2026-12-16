// TIM-150, M084 (вторая половина): отгон стаи положением пастуха. Овца отходит от героя, когда он рядом; загнать
// её в загон — значит подойти с нужной стороны. Эффект step с toward 'away' дописан в v6.1, прежние данные валидны.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ComposeError, compose, componentsOf, replayWalk, solveWalk, type ComponentId } from '../src/shared/mechanics/index.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { V6Error, validateV6, type GameV6 } from '../src/shared/v6/contract.ts';
import { startState, tick, type SimState } from '../src/shared/v6/sim.ts';

const meadow = (extra: ComponentId[] = []): GameV6 =>
  compose({ map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components: [...extra, 'drive'] });

/** Поставить героя в клетку (x, y) и прогнать такты без пальца: правило отгона срабатывает по чётным тактам. */
function standAt(g: GameV6, x: number, y: number, ticks = 2, from: SimState = startState(g)): SimState {
  let s = structuredClone(from);
  const h = s.objects[s.heroIndex];
  h.x = x;
  h.y = y;
  s.hero = y * g.world.w + x;
  for (let n = 0; n < ticks; n++) s = tick(g, s, { cell: null, down: false }).state;
  return s;
}
const sheep = (s: SimState) => s.objects.filter((o) => o.kind === 'baby').map((o) => [o.x, o.y]);

test('M084 отгон: овца уходит прямо от пастуха, в воду и к другой овце не идёт', () => {
  const g = meadow();
  const start = startState(g);
  assert.deepEqual(sheep(start), [[6, 2], [7, 4]]);
  // Пастух справа от первой овцы — она уходит влево, а не вбок.
  assert.deepEqual(sheep(standAt(g, 7, 2))[0], [5, 2]);
  // Пастух снизу — вверх.
  assert.deepEqual(sheep(standAt(g, 6, 3))[0], [6, 1]);
  // Пастух далеко — никто не двигается.
  assert.deepEqual(sheep(standAt(g, 1, 5, 6)), sheep(start));
  // Овца у ручья с пастухом справа: влево вода, она уходит в сторону и в ручей не заходит.
  const atStream = startState(g);
  const o = atStream.objects.find((p) => p.kind === 'baby')!;
  o.x = 5;
  const after = standAt(g, 6, 2, 2, atStream);
  const moved = sheep(after)[0];
  assert.notDeepEqual(moved, [4, 2]);
  assert.equal(moved[0], 5, 'отходит вдоль берега');
  // Овца упирается во вторую овцу — обходит её, в ту же клетку не встаёт.
  const pair = startState(g);
  const first = pair.objects.find((p) => p.kind === 'baby')!;
  first.x = 6;
  first.y = 4;
  const pushed = sheep(standAt(g, 5, 4, 2, pair));
  assert.notDeepEqual(pushed[0], [7, 4]);
  assert.notDeepEqual(pushed[0], pushed[1]);
});

test('M084 отгон: контракт — шаг от героя только в v6.1, прежние данные со step к герою валидны', () => {
  const g = meadow();
  assert.equal(g.revision.engine, 'v6.1');
  assert.ok(g.rules.some((r) => r.then.some((e) => e.do === 'step' && e.toward === 'away')));
  assert.throws(() => validateV6({ ...g, revision: { ...g.revision, engine: 'v6.0' } }), (e: unknown) => e instanceof V6Error && e.code === 'engine');
  const flock = compose({ map: 'islands', theme: 'flock', goal: { type: 'home' }, components: ['herd'] });
  assert.deepEqual(validateV6(structuredClone(flock)), flock);
  // Незнакомое направление шага схема не пропускает.
  const bad = structuredClone(g) as unknown as { rules: { then: { toward?: string }[] }[] };
  bad.rules[0].then[0].toward = 'random';
  assert.throws(() => validateV6(bad), (e: unknown) => e instanceof V6Error && e.code === 'schema');
  assert.throws(
    () => compose({ map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components: ['herd', 'drive'] }),
    (e: unknown) => e instanceof ComposeError && e.code === 'conflict',
  );
  assert.deepEqual(componentsOf(g), ['drive']);
  assert.ok(g.intent.actions.includes('herd'));
});

test('M084 отгон: решатель загоняет обеих овец, победа повторяется прогоном и сертификатом', () => {
  const g = meadow();
  const c = solveWalk(g);
  assert.ok(c);
  assert.ok(c.rules.includes('flee') && c.rules.includes('home'));
  assert.ok(c.steps.some((s) => s.act === 'drive'));
  assert.equal(replayWalk(g, c).won, true);
  const cert = certifyV6(g);
  assert.ok(cert && replayWins(g, cert));
  // Слепая Дейкстра находит ту же длину: нижняя оценка для отгона не теряет быстрый путь.
  assert.equal(solveWalk(g, { blind: true })?.ticks, c.ticks);
});

test('M084 + M141: лёд даёт короткий путь через ручей, обход сушей остаётся; с таянием игра проходима', () => {
  const g = meadow(['day-night', 'cook', 'freeze']);
  const ice = solveWalk(g);
  const around = solveWalk(g, { ban: ['freeze'] });
  assert.ok(ice && around);
  assert.ok(ice.rules.includes('freeze'));
  assert.ok(ice.ticks < around.ticks, ice.ticks + ' < ' + around.ticks);
  assert.equal(replayWalk(g, ice).won, true);
  assert.equal(replayWalk(g, around).won, true);
  // С таянием на солнце игра остаётся проходимой и не быстрее, чем со льдом, который не тает.
  const m = meadow(['day-night', 'cook', 'freeze', 'melt-in-sun']);
  const melt = solveWalk(m);
  assert.ok(melt && replayWalk(m, melt).won);
  assert.ok(melt.ticks >= ice.ticks);
});
