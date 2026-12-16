import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spaceMovement, groundHeight } from '../src/client/space-view-physics.ts';
import { openStore } from '../src/server/db.ts';
import { createCloudTrail } from '../src/shared/cloud-trail.ts';
import { requestIdea, spaceFits } from '../src/shared/fidelity.ts';
import { command, historyOf } from '../src/shared/space-edit.ts';
import { spaceGame } from '../src/shared/space-game.ts';
import { generateSpace, validSpace, wantsSpace } from '../src/shared/space-gen.ts';
import { emptyProgress, type Progress, type Space } from '../src/shared/space.ts';
import { STARTER_CARDS } from '../src/shared/v6/starter-card-list.ts';

const card = STARTER_CARDS.find(c => c.id === 'cloud-trail')!;

// The browser calls movement before game.tick. We drive the same integrator,
// not teleport the hero, for every frame of the counterfactual and its repair.
function run(original: Space, progress: Progress = emptyProgress(), fps = 60) {
  const world = structuredClone(original);
  const hero = { ...world.start, yaw: 0, y: 5 };
  const game = spaceGame(world, hero, progress);
  const cues: string[] = [];
  const move = spaceMovement(world, hero, progress, event => cues.push(event));
  const recoveries: number[] = [];
  function frame(forward: boolean, jump: boolean) {
    const y = hero.y;
    move(1 / fps, { x: 0, z: forward ? -1 : 0, jump, boost: false });
    game.tick(1 / fps);
    if (y < 0 && hero.y >= 5) recoveries.push(hero.z);
  }
  function leap(forward = true, double = false) {
    for (let i = 0; i < Math.round((double ? 1.5 : .9) * fps); i++) {
      frame(forward, i === 0 || double && i === Math.round(.4 * fps));
    }
  }
  function cross(hesitate: boolean) {
    leap(); leap(); leap();
    // With no forward input during this jump we need the cloud again.
    if (hesitate) leap(false);
    leap(true, true);
    leap(); leap();
  }
  return { world, hero, progress, game, cues, frame, leap, cross, recoveries };
}

test('Тропа: название и пример открывают именно маршрут муравья, не любые игры про облака', () => {
  for (const text of [card.title, card.sample]) {
    assert.ok(wantsSpace(text));
    const world = generateSpace(text, 32, 'creative');
    assert.ok(world?.cloudTrail && validSpace(world));
    assert.deepEqual(world, createCloudTrail(32));
    assert.ok(spaceFits(requestIdea(text), world));
    assert.ok(!spaceFits(requestIdea(text + ' И ещё собрать сахар'), world));
    assert.ok(!generateSpace(text + ' И ещё собрать сахар', 32, 'economy')?.cloudTrail);
    assert.equal(world.hero, 'ant');
    assert.equal(world.move, 'run');
    assert.equal(world.doubleJump, true);
  }
  const bad = createCloudTrail(8);
  bad.lands[4].x = 40;
  assert.equal(validSpace(bad), false);
});

test('Тропа: облако ждёт прыжка, опора пропадает на 1000 мс, после правки на первом кадре', () => {
  for (const delay of [1000, 0] as const) {
    const r = run(createCloudTrail(12, delay));
    r.leap();
    for (let i = 0; i < 80; i++) r.frame(false, false);
    const tile = r.world.lands[1];
    const x = tile.x, z = tile.z;
    assert.equal(groundHeight(r.world, x, z), tile.height);
    r.frame(false, true);
    if (delay === 1000) {
      for (let i = 1; i < 59; i++) r.frame(false, false);
      assert.equal(groundHeight(r.world, x, z), tile.height);
      r.frame(false, false);
    }
    assert.equal(groundHeight(r.world, x, z), undefined);
  }
});

test('Тропа: одно управление до и после правки; спасение без остановки на 30, 60 и 120 Гц', () => {
  const history = historyOf(createCloudTrail(91));
  const first = history.world;
  history.apply(command(card.change));
  assert.equal(history.world.cloudTrail?.delayMs, 0);
  for (const fps of [30, 60, 120]) {
    const old = run(first, emptyProgress(), fps);
    old.cross(true);
    assert.ok(old.game.won);
    assert.deepEqual(old.recoveries, []);
    const changed = run(history.world, emptyProgress(), fps);
    changed.cross(true);
    assert.equal(changed.game.won, false);
    assert.equal(changed.recoveries.length, 1);
    // At 30 Hz a second simulation substep may have resumed running.
    assert.ok(Math.abs(changed.recoveries[0] - first.lands[2].z) < .04);
    const fixed = run(history.world, emptyProgress(), fps);
    fixed.cross(false);
    assert.ok(fixed.game.won);
    assert.ok(fixed.cues.includes('extra'));
    assert.equal(fixed.progress.score, 1);
    assert.deepEqual(fixed.recoveries, []);
    assert.deepEqual(first, createCloudTrail(91));
    assert.deepEqual(history.world, createCloudTrail(91, 0));
  }
  history.undo();
  assert.equal(history.world.cloudTrail?.delayMs, 1000);
  history.redo();
  history.apply(command('Пусть облачные плитки исчезают через одну секунду'));
  assert.deepEqual(history.world, first);
});

test('Тропа: SQLite сохраняет правило, не исчезнувшие площадки; копия друга независима', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const a = db.createSession('Ясный Дракон 2', 60_000).session;
  const b = db.createSession('Смелый Кит 5', 60_000).session;
  const world = createCloudTrail(5);
  const starter = db.saveSpace(a.id, {world, progress: emptyProgress()}, randomUUID(), 'initial')!;
  const history = historyOf(world);
  history.apply(command(card.change));
  const author = run(history.world);
  author.cross(false);
  assert.ok(author.game.won);
  const version = db.saveSpace(a.id, {baseId: starter.draft.id, world: history.world, progress: author.progress}, randomUUID(), 'changed')!;
  const pub = db.publishSpace(a, version.draft.id, randomUUID())!;
  const friend = db.spacePublished(pub.id)!;
  assert.equal(friend.world.version, 1);
  assert.deepEqual(friend.world, createCloudTrail(5, 0));
  const play = run(friend.world, friend.progress);
  assert.equal(play.game.won, false);
  play.cross(false);
  assert.ok(play.game.won);
  const copy = db.saveSpace(b.id, {remixId: pub.id}, randomUUID(), 'remix')!;
  assert.ok(db.withdrawSpace(a.id, pub.id));
  const found = db.spaceDraft(b.id, copy.draft.id)!;
  assert.equal(found.world.version, 1);
  assert.deepEqual(found.world, history.world);
  const again = run(found.world, found.progress);
  assert.equal(again.game.won, false);
  again.cross(false);
  assert.ok(again.game.won);
});
