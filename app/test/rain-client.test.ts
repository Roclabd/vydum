import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCloudEdit, BLOOM_TICKS, CLOUD_WATER, cloudEditOf, cloudGarden, cloudVariant, LAKE_TICKS } from '../src/shared/v6/cloud.ts';
import { rainLayout, rainSession } from '../src/client/v6/session.ts';
import { rainEditStorage } from '../src/client/v6/storage.ts';

function hold(session: ReturnType<typeof rainSession>, cell: number, ticks: number) {
  session.send({ cell, down: true });
  for (let step = 0; step < ticks; step++) session.step();
  session.send({ cell: null, down: false });
}

test('rain input reaches the simulator, grows four flowers and can start over', () => {
  const game = cloudGarden();
  const garden = rainSession(game);
  assert.equal(garden.frame.hero, 0);
  garden.step();
  assert.equal(garden.state.tick, 0);
  for (let cell = 0; cell < 4; cell++) hold(garden, cell, BLOOM_TICKS);
  assert.equal(garden.frame.water, CLOUD_WATER - 4 * BLOOM_TICKS);
  assert.equal(garden.state.won, true);
  assert.equal(garden.frame.down, false);
  assert.equal(garden.frame.plots.filter(plot => plot.kind === 'flower').length, 4);
  const restart = rainSession(game);
  assert.equal(restart.frame.water, CLOUD_WATER);
  assert.equal(restart.frame.plots.every(plot => plot.kind === 'soil'), true);
  assert.equal(restart.state.won, false);
});

test('replaying a hold in the edited garden waters the neighbors where a lake forms', () => {
  const game = cloudGarden();
  const garden = rainSession(game);
  hold(garden, 2, LAKE_TICKS);
  assert.equal(garden.frame.plots[2].kind, 'lake');
  assert.equal(garden.frame.plots[1].kind, 'soil');
  assert.equal(garden.frame.plots[3].kind, 'soil');

  const edit = cloudEditOf('Пусть озёра помогают');
  assert.equal(edit, 'lakes-help');
  const updated = applyCloudEdit(game, edit, null);
  const altered = rainSession(updated, garden.attempt());
  while (altered.replaying) altered.step();
  assert.equal(altered.frame.plots[2].kind, 'lake');
  assert.equal(altered.frame.plots[1].kind, 'flower');
  assert.equal(altered.frame.plots[3].kind, 'flower');
  assert.equal(altered.frame.water, garden.frame.water);
  assert.equal(applyCloudEdit(updated, edit, null), updated);
  hold(altered, 0, BLOOM_TICKS);
  assert.equal(altered.frame.plots[0].kind, 'flower');
});

test('tap variant keeps fast taps separate, and clearing input releases a hold', () => {
  const game = cloudGarden();
  const tap = rainSession(cloudVariant(game, 'grid-tap'));
  assert.equal(rainLayout(cloudVariant(game, 'grid-tap')).rows, 2);
  for (let i = 0; i < 3; i++) {
    tap.send({ cell: 4, down: true });
    tap.send({ cell: null, down: false });
  }
  for (let i = 0; i < 5; i++) tap.step();
  assert.equal(tap.frame.plots[4].kind, 'lake');
  const holdMode = rainSession(game);
  holdMode.send({ cell: 0, down: true });
  holdMode.step();
  holdMode.clearInput();
  holdMode.step();
  assert.equal(holdMode.frame.plots[0].wet, 1);
  assert.equal(holdMode.frame.down, false);
});

test('only the supported garden edit is restored across openings and reset clears it', () => {
  const saved = new Map<string, string>();
  const browser = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
    removeItem: (key: string) => { saved.delete(key); },
  };
  const game = cloudGarden(12);
  const first = rainEditStorage(() => browser);
  assert.equal(first.restore(game), game);
  assert.equal(first.save(), true);
  assert.deepEqual([...saved.values()], ['lakes-help']);
  const next = rainEditStorage(() => browser);
  const restored = next.restore(game);
  assert.equal(restored.revision.seed, 12);
  assert.equal(restored.revision.edit, 'lakes-help');
  assert.deepEqual(restored.world, game.world);
  const garden = rainSession(restored);
  assert.equal(garden.frame.plots[2].kind, 'soil');
  hold(garden, 2, LAKE_TICKS);
  assert.equal(garden.frame.plots[1].kind, 'flower');
  assert.equal(next.reset(), true);
  assert.equal(first.restore(game), game);
  browser.setItem('vydum.rain-garden.v1', 'unsupported');
  assert.equal(first.restore(game), game);
});

test('unavailable browser storage leaves the original game playable', () => {
  const storage = rainEditStorage(() => { throw new Error('blocked'); });
  const game = cloudGarden();
  assert.equal(storage.restore(game), game);
  assert.equal(storage.save(), false);
  assert.equal(storage.reset(), false);
});
