import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, play, search, type AiWorld, type WorldRule } from '../src/shared/ai-world/engine.ts';
import { disabledMainStaticallyUnwinnable as staticProof } from '../src/shared/ai-world/static-proof.ts';

const raw = 'touch raw';
const r = (when: string, actions: string[], guards: string[] = []): WorldRule => ({ when, if: guards, do: actions });
const main = r(raw, ['turn it open']);
const viaOpen = r('touch open', ['win']);
const map = (rules: WorldRule[], {
  pieces = '@r.', floor = '...', index = 0, bottom = '...',
} = {}): AiWorld => ({
  title: 'Порог', goal: 'Открой дверь', hero: { name: 'кот', emoji: '🐈' },
  kinds: {
    raw: { char: 'r', name: 'заготовка', emoji: '🧱' },
    open: { char: 'o', name: 'дверь', emoji: '🚪', solid: true },
    other: { char: 'b', name: 'ветка', emoji: '🌿' },
    zone: { char: 'z', name: 'зона', emoji: '🟩' },
  },
  ground: [floor, '...'], things: [pieces, bottom], rules, main: index,
});
function checked(input: AiWorld) {
  const world = compile(input);
  if ('err' in world) throw new Error(world.err.join(' '));
  return world;
}
const alternate = (world: ReturnType<typeof checked>) => search(world, { disabledRule: world.world.main });

test('normal replay still required: a sole winner in main and a main-created object are certificates', () => {
  for (const world of [
    checked(map([r(raw, ['win'])])),
    checked(map([main, viaOpen])),
    checked(map([main, r('auto', ['win'], ['any open'])])),
  ]) {
    const normal = search(world);
    assert.equal(normal.status, 'won');
    if (normal.status === 'won') assert.equal(play(world, normal.path).end, 'win');
    assert.equal(staticProof(world), true);
    assert.equal(alternate(world).status, 'unreachable');
  }
  const unsolvable = checked(map([r('touch open', ['win'])]));
  assert.equal(staticProof(unsolvable), true);
  assert.equal(search(unsolvable).status, 'unreachable');
});

test('second producer, started target, alternate auto win and negative guard defeat the shortcut', () => {
  for (const world of [
    checked(map([main, viaOpen, r('touch other', ['turn it open'])], { bottom: 'b..' })),
    checked(map([main, viaOpen, r('auto', ['turn all raw open'])])),
    checked(map([main, viaOpen], { pieces: '@ro' })),
    checked(map([main, viaOpen, r('auto', ['win'], ['step>=8'])])),
    checked(map([main, viaOpen, r('auto', ['win'], ['no open'])])),
  ]) {
    assert.equal(staticProof(world), false);
    assert.equal(alternate(world).status, 'won');
  }
  const longer = checked(map([main, viaOpen, r('auto', ['win'], ['step>=8'])]));
  assert.equal(search(longer, { maxMoves: 4 }).status, 'won');
  assert.equal(search(longer, { maxMoves: 4, disabledRule: 0 }).status, 'exhausted');
});

test('touch includes blocking terrain, while on and presence distinguish layers', () => {
  const cases = [
    { w: map([main, viaOpen], { floor: '.o.' }), yes: false, alt: 'won' },
    { w: map([main, r('auto', ['win'], ['any open'])], { floor: '.o.' }), yes: true, alt: 'unreachable' },
    { w: map([main, r('raw on zone', ['win'])], { bottom: 'z..' }), yes: true, alt: 'unreachable' },
    { w: map([main, r('open on zone', ['win'])], { floor: '.z.' }), yes: true, alt: 'unreachable' },
    { w: map([main, r('raw on zone', ['win'])], { floor: '.z.' }), yes: false, alt: 'won' },
    { w: map([main, r('enter zone', ['win'])], { bottom: 'z..' }), yes: true, alt: 'unreachable' },
    { w: map([main, r('auto', ['win'], ['hero on zone'])], { floor: '..z' }), yes: false, alt: 'won' },
  ];
  for (const { w, yes, alt } of cases) {
    const g = checked(w);
    assert.equal(staticProof(g), yes, JSON.stringify(w.rules));
    assert.equal(alternate(g).status, alt);
  }
});

test('certificates imply exhaustive negative results on a small crossed corpus; shadowing is not assumed', t => {
  const winners = [viaOpen, r('open on zone', ['win']), r('enter zone', ['win']),
    r('auto', ['win'], ['any open']), r('auto', ['win'], ['no open']),
    r('auto', ['win'], ['hero on zone']), r('auto', ['win'], ['step>=7'])];
  const producers = [
    [], [r('auto', ['turn all other open'])], [r(raw, ['turn it open'])],
    [r(raw, ['turn it other']), r('touch other', ['turn it open'])],
  ];
  let positive = 0;
  let unknown = 0;
  for (const floor of ['...', '..z', '..o']) {
    for (const win of winners) for (const produce of producers) {
      // The first non-main event makes no changes. We do not infer permanent
      // shadowing even in this deliberately conservative false-negative example.
      const g = checked(map([r(raw, ['dummy=0']), main, ...produce, win], { floor, index: 1 }));
      if (staticProof(g)) {
        ++positive;
        assert.equal(alternate(g).status, 'unreachable');
      } else ++unknown;
    }
  }
  assert.equal(positive + unknown, 84);
  t.diagnostic('accepted ' + positive + '; unknown ' + unknown);
  assert.ok(positive > 0 && unknown > 0);
  const hostile = checked(map([main, r(raw, ['dummy=0']), r(raw, ['turn it open']), viaOpen]));
  assert.equal(staticProof(hostile), false);
  assert.equal(alternate(hostile).status, 'unreachable');
});
