import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { openAiWorldStore } from '../src/server/ai-world/store.ts';
import { advance, compile, play, prove, step, type AiWorld, type Direction } from '../src/shared/ai-world/engine.ts';

// Same map and rule as the public rabbit fixture; the only edit is the threshold.
function kitchen(n: number): AiWorld {
  return {
    title: 'Заяц печёт пирог', goal: 'Собери яблоки для пирога', hero: { name: 'Заяц', emoji: '🐇' },
    ground: Array(6).fill('......'), things: ['@.....', '......', '..a...', '......', '.a.a..', 'b.....'],
    kinds: {
      apple: { char: 'a', name: 'яблоко', emoji: '🍎' },
      basket: { char: 'b', name: 'корзина', emoji: '🧺', solid: true },
      pie: { char: 'c', name: 'пирог', emoji: '🥧' },
    },
    rules: [
      { when: 'touch apple', if: [], do: ['apples+1', 'remove it'] },
      { when: 'auto', if: ['apples>=' + n], do: ['turn all basket pie'] },
      { when: 'touch pie', if: [], do: ['win'] },
    ], main: 1,
  };
}
const engine = { compile, step, advance };
function game(world: AiWorld) {
  const g = compile(world);
  assert(!('err' in g));
  return g;
}
function fixture(t: TestContext) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true });
  t.after(() => db.close());
  db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, nickname TEXT, expires_at INTEGER) STRICT');
  const register = db.prepare('INSERT INTO sessions VALUES (?,?,?)');
  register.run('owner', 'Ясная Луна', Date.now() + 60_000);
  register.run('friend', 'Синий Кит', Date.now() + 60_000);
  const store = openAiWorldStore(db, engine);
  function walk(id: string, path: string, owner = 'owner') {
    let d = store.getDraft(owner, id)!;
    for (const dir of path) d = store.move(owner, id, d.turn, dir as Direction);
    return d;
  }
  return { db, store, walk };
}

for (const path of ['DDRRDDLDL', 'DDRRDDLLD']) {
  test('2→3 after a win: no pie from the old timeline; owner, public run and copy agree: ' + path, t => {
    const { store, walk } = fixture(t);
    const base = store.create('owner', kitchen(2), 'make');
    const won = walk(base.id, path);
    assert.equal(won.state.end, 'win');
    assert.equal(won.state.vars.apples, 2);
    const edited = store.edit('owner', base.id, won.turn, kitchen(3), 'change');
    const next = game(edited.world);
    assert.deepEqual(edited.state, play(next, path.slice(0, 6)));
    assert.equal(edited.replayDirection, 'L');
    assert.equal(edited.turn, 0);
    assert.equal(edited.canUndo, false);
    assert.deepEqual(store.getDraft('owner', base.id)?.state, won.state);
    assert.deepEqual(store.edit('owner', base.id, won.turn, kitchen(3), 'change'), edited);
    const replay = walk(edited.id, edited.replayDirection);
    assert.equal(replay.state.vars.apples, 2);
    assert(replay.state.obj.some(([id]) => id === 'basket'));
    const attempt = walk(edited.id, path.slice(7));
    assert.equal(attempt.state.end, '');
    assert.deepEqual(attempt.state, play(next, path));
    const proof = prove(next);
    assert(proof.ok);
    store.reset('owner', edited.id, attempt.turn);
    const victory = walk(edited.id, proof.path);
    assert.equal(victory.state.vars.apples, 3);
    assert.equal(victory.state.end, 'win');
    const publication = store.publish('owner', edited.id, 'Ясная Луна', 'share');
    const publicGame = game(store.getPublic(publication.id)!.world);
    const copy = store.copy('friend', publication.id, 'Синий Кит', 'copy');
    assert.deepEqual(play(publicGame, path), attempt.state);
    const copied = walk(copy.id, path, 'friend');
    assert.deepEqual(copied.state, attempt.state);
    store.reset('friend', copy.id, copied.turn);
    assert.deepEqual(walk(copy.id, proof.path, 'friend').state, victory.state);
    assert.deepEqual(play(publicGame, proof.path), victory.state);
  });
}

test('3→2 preserves the exact seventh move, including a second edit and an independent parent reset', t => {
  const { db, store, walk } = fixture(t);
  const base = store.create('owner', kitchen(3), 'make');
  const seventh = walk(base.id, 'DDRRDDR');
  assert(seventh.state.obj.some(([id]) => id === 'basket'));
  const child = store.edit('owner', base.id, seventh.turn, kitchen(2), 'change');
  assert.equal(child.replayDirection, 'R');
  assert.deepEqual(child.state, play(game(base.world), 'DDRRDD'));
  store.reset('owner', base.id, seventh.turn);
  const reopened = openAiWorldStore(db, engine);
  const pending = reopened.edit('owner', child.id, 0, kitchen(3), 'again');
  assert.equal(pending.replayDirection, 'R');
  assert.deepEqual(pending.state, child.state);
  const earlier = reopened.edit('owner', child.id, 0, kitchen(1), 'earlier');
  assert.equal(earlier.replayDirection, 'R');
  assert.deepEqual(earlier.state, play(game(base.world), 'DDR'));
  assert.deepEqual(walk(earlier.id, 'R').state, play(game(earlier.world), 'DDRR'));
  const replay = walk(child.id, child.replayDirection);
  assert(replay.state.obj.some(([id]) => id === 'pie'));
  const undo = store.undo('owner', child.id, replay.turn);
  assert.deepEqual(undo.state, child.state);
  assert.equal(undo.canUndo, false);
  const won = walk(child.id, 'RLLDL');
  assert.equal(won.state.end, 'win');
  const stricter = reopened.edit('owner', child.id, won.turn, kitchen(3), 'stricter');
  assert.equal(stricter.replayDirection, 'R');
  assert.deepEqual(stricter.state, child.state);
  assert.deepEqual(walk(stricter.id, stricter.replayDirection).state, seventh.state);
  store.reset('owner', child.id, won.turn);
  const fresh = walk(child.id, 'DD');
  const fromReset = store.edit('owner', child.id, fresh.turn, kitchen(3), 'from-reset');
  assert.equal(fromReset.replayDirection, 'D');
  assert.deepEqual(fromReset.state, play(game(base.world), 'D'));
});

test('the first difference can be a counter only, before any glyph changes', t => {
  const { store, walk } = fixture(t);
  const base = store.create('owner', kitchen(3), 'make');
  const seventh = walk(base.id, 'DDRRDDR');
  const revised = kitchen(3);
  revised.rules[0].do[0] = 'apples+2';
  const edited = store.edit('owner', base.id, seventh.turn, revised, 'change');
  assert.deepEqual(edited.state, play(game(revised), 'DDR'));
  assert.equal(edited.replayDirection, 'R');
  assert.deepEqual(walk(edited.id, 'R').state, play(game(revised), 'DDRR'));
});

test('a trimmed history cannot prove a common prefix: start fresh without a replay promise', t => {
  const { store, walk } = fixture(t);
  const base = store.create('owner', kitchen(3), 'make');
  const full = walk(base.id, 'U'.repeat(128));
  const last = store.edit('owner', base.id, full.turn, kitchen(2), 'full');
  assert.equal(last.replayDirection, 'U');
  assert.equal(last.state.vars.step, 99);
  const clipped = walk(base.id, 'U');
  const edited = store.edit('owner', base.id, clipped.turn, kitchen(2), 'change');
  assert.equal(edited.replayDirection, undefined);
  assert.deepEqual(edited.state, game(edited.world).start);
  assert.equal(edited.canUndo, false);
});

test('a legacy checkpoint without its inherited directions cannot mint a replay or a stale effect', t => {
  const { db, store, walk } = fixture(t);
  const base = store.create('owner', kitchen(3), 'make');
  const seventh = walk(base.id, 'DDRRDDL');
  const child = store.edit('owner', base.id, seventh.turn, kitchen(2), 'child');
  // Simulate reopening an older database that stored checkpoints but no prefixes.
  db.exec('DROP TABLE ai_world_edit_prefixes');
  const reopened = openAiWorldStore(db, engine);
  const edited = reopened.edit('owner', child.id, 0, kitchen(3), 'legacy');
  assert.equal(edited.replayDirection, undefined);
  assert.deepEqual(edited.state, game(edited.world).start);
  assert.deepEqual(reopened.getDraft('owner', child.id), child);
});
