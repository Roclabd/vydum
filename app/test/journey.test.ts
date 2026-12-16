import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choices, complete, starting } from '../src/shared/journey.ts';
import { generateWorld3 } from '../src/shared/v6/world3d-gen/index.ts';
for (const theme of ['giant', 'dive', 'volcano'] as const) {
  test(theme + ' — реальными действиями игрока выполняются 35 решений сервера', () => {
    for (let seed = 0; seed < 35; seed++) {
      const { world, report } = generateWorld3(theme, seed);
      let s = starting(world);
      for (const move of report.plan) {
        const o = choices(world, s).find(
          ({ step }) => step.to === move.to && step.act === move.act && step.via === move.via
        );
        assert.ok(o, theme + ' #' + seed + ' ' + JSON.stringify(move));
        s = o.next;
      }
      assert.ok(complete(world, s));
      assert.equal(s.distance, report.length);
      assert.deepEqual(choices(world, s), []);
    }
  });
}
import { wishes, vary } from '../src/shared/variation.ts';
test('Уточнения меняют механику, сохраняют географию и выполнимость', () => {
  for (const theme of ['volcano', 'giant', 'dive'] as const) {
    const base = generateWorld3(theme, 7);
    const v = wishes(
      theme,
      theme === 'giant'
        ? 'найти двух малышей'
        : theme === 'volcano'
          ? 'зажечь четыре маяка'
          : 'больше воздуха'
    );
    const g = vary(base, v)!;
    assert.ok(g.report.ok);
    assert.deepEqual(g.world.links, base.world.links);
    assert.deepEqual(
      g.world.nodes.map((n) => [n.x, n.y, n.z]),
      base.world.nodes.map((n) => [n.x, n.y, n.z])
    );
    const q = g.world.quest;
    if (q.type === 'light') assert.equal(q.beacons.length, 4);
    if (q.type === 'find') assert.equal(q.targets.length, 2);
    if (q.type === 'escort') assert.equal(g.world.mechanics.breath, 40);
    let s = starting(g.world);
    for (const move of g.report.plan) {
      s = choices(g.world, s).find(
        ({ step }) => step.to === move.to && step.act === move.act && step.via === move.via
      )!.next;
    }
    assert.ok(complete(g.world, s));
  }
});
