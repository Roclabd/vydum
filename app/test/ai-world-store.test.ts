import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { HttpError } from '../src/server/errors.ts';
import { openAiWorldStore } from '../src/server/ai-world/store.ts';

type Direction = 'U' | 'D' | 'L' | 'R';
type State = { hero: number; obj: [string, number][]; vars: Record<string, number>; end: '' | 'win' | 'lose' };
const world = {
  title: 'Волшебный сад', goal: 'Дойди к дереву', hero: { name: 'Пчела', emoji: '🐝' },
  kinds: { gate: { name: 'Дерево', emoji: '🌳', char: 'g' }, gift: { name: 'Подарок', emoji: '🎁', char: 'x' } },
  ground: ['....'], things: ['@.gx'], rules: [{ when: 'touch gate', if: [] as string[], do: ['win'], say: 'Дошёл!' }], main: 0,
};
type World = typeof world;
type Compiled = { world: World; start: State; w: number; h: number };
const compile = (data: unknown): Compiled | { err: string[] } => {
  if (!data || typeof data !== 'object' || !('title' in data)) return { err: ['compile rejected'] };
  return { world: structuredClone(data as World), start: {
    hero: 0, obj: [['gate',2],['gift',3]], vars: { step: 0 }, end: '',
  }, w: 4, h: 1 };
};
function step(g: Compiled, before: State, dir: Direction): State {
  if (before.end) return before;
  const hero = Math.max(0, Math.min(g.w - 1, before.hero + (dir === 'R' ? 1 : dir === 'L' ? -1 : 0)));
  return { hero, obj: before.obj, vars: { step: Math.min(99, (before.vars.step ?? 0) + 1) },
    end: hero === 2 ? (g.world.rules[0].do[0] === 'lose' ? 'lose' : 'win') : '' };
}
const adapter = {
  compile, step,
  advance: (g: Compiled, before: State, dir: Direction) => ({
    state: step(g, before, dir), outcome: 'progress' as const, say: ['Идём!', 'Напиши мне в личку'],
  }),
};
const A = 'owner-a', B = 'owner-b', C = 'owner-c';
const alice = 'Ясная Луна', bob = 'Синий Кит', eve = 'Белая Сова';

function seed(db: DatabaseSync) {
  db.exec('CREATE TABLE sessions(id TEXT PRIMARY KEY, nickname TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;');
  const insert = db.prepare('INSERT INTO sessions VALUES (?,?,?)');
  for (const [id, name] of [[A, alice], [B, bob], [C, eve]]) insert.run(id, name, Date.now()+60000);
}
function memory(t: TestContext, engine = adapter) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: true });
  t.after(() => db.close());
  seed(db);
  return { db, store: openAiWorldStore(db, engine) };
}
const status = (n: number) => (error: unknown) => error instanceof HttpError && error.status === n;
function create(t: TestContext) {
  const env = memory(t);
  return { ...env, a: env.store.create(A, world, 'make') };
}

test('AI world: owner isolation, exact draft shape, idempotent create without response/model metadata', t => {
  const { db, store, a } = create(t);
  const typedWorld: World = a.world;
  assert.equal(typedWorld.title, world.title);
  assert.deepEqual(Object.keys(a).sort(), ['canUndo','id','kind','parentId','state','turn','world']);
  assert.equal(a.kind, 'ai-world');
  assert.equal(a.turn, 0);
  assert.equal(a.canUndo, false);
  assert.equal(a.parentId, null);
  assert.deepEqual(store.prior(A, 'make'), a);
  assert.equal(store.prior(B, 'make'), undefined);
  assert.deepEqual(store.create(A, { ...world, title: 'Повтор' }, 'make'), a);
  assert.equal(store.getDraft(B, a.id), undefined);
  assert.deepEqual(store.listDrafts(B), []);
  assert.deepEqual(store.listDrafts(A).map(d => d.id), [a.id]);
  assert.throws(() => store.create('unknown', world, 'x'), status(401));
  const other = store.create(B, world, 'make');
  assert.notEqual(other.id, a.id);
  assert.equal(db.prepare('SELECT count(*) AS n FROM ai_world_drafts').get()?.n, 2);
});

test('AI world: validated direction, no stale write, undo/reset advance the turn, transient safe speech', t => {
  const { store, a } = create(t);
  assert.throws(() => store.move(B, a.id, 0, 'R'), status(404));
  assert.throws(() => store.undo(B, a.id, 0), status(404));
  assert.throws(() => store.reset(B, a.id, 0), status(404));
  assert.throws(() => store.move(A, a.id, 0, 'go' as Direction), status(400));
  assert.throws(() => store.move(A, a.id, undefined as unknown as number, 'R'), status(409));
  const first = store.move(A, a.id, 0, 'L');
  assert.equal(first.state.hero, a.state.hero);
  assert.equal(first.turn, 1);
  assert.equal(first.canUndo, true);
  assert.deepEqual(first.say, ['Идём!']);
  assert.equal('say' in store.getDraft(A, a.id)!, false);
  assert.throws(() => store.move(A, a.id, 0, 'R'), status(409));
  const second = store.move(A, a.id, 1, 'R');
  assert.equal(second.state.hero, 1);
  assert.equal(second.turn, 2);
  assert.throws(() => store.undo(A, a.id, 1), status(409));
  const undo = store.undo(A, a.id, 2);
  assert.equal(undo.turn, 3);
  assert.deepEqual(undo.state, first.state);
  assert.equal(undo.canUndo, true);
  const reset = store.reset(A, a.id, 3);
  assert.equal(reset.turn, 4);
  assert.equal(reset.canUndo, false);
  assert.deepEqual(reset.state, a.state);
  assert.throws(() => store.reset(A, a.id, 3), status(409));
});

test('AI world: reload and reopened SQLite retain latest state and undo; second connection stale CAS is rejected', t => {
  const dir = mkdtempSync(join(tmpdir(), 'vydum-ai-store-'));
  const file = join(dir, 'check.sqlite');
  let db1 = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  let db2: DatabaseSync | undefined;
  t.after(() => {
    if (db2?.isOpen) db2.close();
    if (db1.isOpen) db1.close();
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    rmSync(dir, { recursive: true, force: true });
  });
  seed(db1);
  const first = openAiWorldStore(db1, adapter);
  const d = first.create(A, world, 'make');
  const moved = first.move(A, d.id, 0, 'R');
  db1.close();
  db1 = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  db2 = new DatabaseSync(file, { enableForeignKeyConstraints: true });
  const a = openAiWorldStore(db1, adapter);
  const b = openAiWorldStore(db2, adapter);
  const { say: _say, ...latest } = moved;
  assert.deepEqual(a.getDraft(A, d.id), latest);
  assert.equal(b.getDraft(A, d.id)?.turn, 1);
  const restored = a.undo(A, d.id, 1);
  assert.deepEqual(restored.state, d.state);
  assert.equal(restored.turn, 2);
  assert.throws(() => b.move(A, d.id, 1, 'R'), status(409));
  assert.deepEqual(b.getDraft(A, d.id), restored);
});

test('AI world: explicit edit rebases the last move on the same board, preserving old draft and operation receipt', t => {
  const { store, a } = create(t);
  const before = store.move(A, a.id, 0, 'R');
  const won = store.move(A, a.id, 1, 'R');
  assert.equal(won.state.end, 'win');
  const revised = { ...world, rules: [{ ...world.rules[0], do: ['lose'] }] };
  assert.throws(() => store.edit(B, a.id, 2, revised, 'bad-owner'), status(404));
  assert.throws(() => store.edit(A, a.id, 1, revised, 'old-turn'), status(409));
  assert.throws(() => store.edit(A, a.id, 2, { ...revised, ground: ['...g'] }, 'bad-map'), status(422));
  assert.throws(() => store.edit(A, a.id, 2, { ...revised, kinds: {
    gate: { ...world.kinds.gate, char: 'x' }, gift: { ...world.kinds.gift, char: 'g' },
  } }, 'bad-legend'), status(422));
  const edited = store.edit(A, a.id, 2, revised, 'edit');
  assert.equal(edited.parentId, a.id);
  assert.notEqual(edited.id, a.id);
  assert.equal(edited.turn, 0);
  assert.equal(edited.canUndo, false);
  assert.equal(edited.replayDirection, 'R');
  assert.deepEqual(edited.state, before.state);
  assert.equal(store.getDraft(A, a.id)?.state.end, 'win');
  assert.deepEqual(store.prior(A, 'edit', a.id), edited);
  assert.throws(() => store.prior(A, 'edit'), status(409));
  assert.throws(() => store.prior(A, 'edit', edited.id), status(409));
  assert.deepEqual(store.edit(A, a.id, 0, revised, 'edit'), edited);
  const twice = store.edit(A, edited.id, 0, revised, 'edit-again');
  assert.deepEqual(twice.state, before.state);
  assert.equal(twice.replayDirection, 'R');
  assert.equal(store.move(A, edited.id, 0, edited.replayDirection!).state.end, 'lose');
  assert.equal(store.reset(A, edited.id, 1).state.hero, 0);
});

test('AI world: immutable published snapshot, real author, retry/tombstone, owner-only withdrawal', t => {
  const { store, a } = create(t);
  assert.throws(() => store.publish(A, a.id, bob, 'wrong-name'), status(422));
  assert.throws(() => store.publish(B, a.id, bob, 'wrong-owner'), status(404));
  const p = store.publish(A, a.id, alice, 'publish');
  assert.deepEqual(Object.keys(p).sort(), ['allowCopy','author','id','kind','publishedAt','world']);
  assert.equal(p.author, alice);
  assert.equal(p.allowCopy, true);
  assert.equal(store.getDraft(A, a.id)?.publicationId, p.id);
  assert.deepEqual(store.publish(A, a.id, alice, 'publish'), p);
  assert.deepEqual(store.publish(A, a.id, alice, 'second-key'), p);
  const edit = store.edit(A, a.id, 0, { ...world, goal: 'Успей к дереву' }, 'change');
  assert.throws(() => store.publish(A, edit.id, alice, 'publish'), status(409));
  assert.deepEqual(store.getPublic(p.id), p);
  assert.deepEqual(store.listPublic(), [{
    id: p.id, title: world.title, author: alice, publishedAt: p.publishedAt, kind: 'ai-world',
  }]);
  assert.equal(store.withdraw(B, p.id), false);
  assert.equal(store.withdraw(A, p.id), true);
  assert.equal(store.getPublic(p.id), undefined);
  assert.equal(store.getDraft(A, a.id)?.publicationId, undefined);
  assert.deepEqual(store.listPublic(), []);
  assert.deepEqual(store.publish(A, a.id, alice, 'publish'), p);
  assert.deepEqual(store.listPublic(), []);
  assert.notEqual(store.publish(A, a.id, alice, 'republish').id, p.id);
});

test('AI world: fresh private copies keep canonical original through publication and copy chain', t => {
  const { store, a } = create(t);
  store.move(A, a.id, 0, 'R');
  store.move(A, a.id, 1, 'R');
  const p = store.publish(A, a.id, alice, 'publish');
  assert.throws(() => store.copy(B, p.id, alice, 'fake'), status(422));
  const c1 = store.copy(B, p.id, bob, 'copy');
  assert.equal(c1.parentId, null);
  assert.equal(c1.turn, 0);
  assert.deepEqual(c1.state, a.state);
  assert.equal(store.getDraft(A, c1.id), undefined);
  assert.deepEqual(c1.copyCredit, { originalAuthor: alice, copyAuthor: bob });
  const p1 = store.publish(B, c1.id, bob, 'publish');
  assert.equal(p1.author, bob);
  assert.deepEqual(p1.copyCredit, c1.copyCredit);
  const c2 = store.copy(C, p1.id, eve, 'copy');
  assert.deepEqual(c2.copyCredit, { originalAuthor: alice, copyAuthor: eve });
  assert.equal(store.withdraw(A, p.id), true);
  assert.deepEqual(store.copy(B, p.id, bob, 'copy'), store.getDraft(B, c1.id));
  assert.throws(() => store.copy(B, p.id, bob, 'new-copy'), status(404));
  assert.deepEqual(store.getPublic(p1.id), p1);
  assert.equal(store.move(C, c2.id, 0, 'R').state.hero, 1);
  assert.equal(store.getDraft(B, c1.id)?.state.hero, 0);
});

test('AI world: data-only compiler and prose policy fail closed before write or public read', t => {
  const { db, store, a } = create(t);
  assert.throws(() => store.create(A, {} as World, 'invalid'), status(422));
  assert.throws(() => store.create(A, { ...world, title: 'Напиши мне в личку' }, 'unsafe'), status(422));
  assert.throws(() => store.edit(A, a.id, 0, { ...world, goal: '@контакт' }, 'unsafe-edit'), status(422));
  assert.equal(store.listDrafts(A).length, 1);
  const p = store.publish(A, a.id, alice);
  db.prepare('UPDATE ai_world_publications SET world=? WHERE id=?').run(JSON.stringify({
    ...world, hero: { name: 'https://example.com', emoji: '🐱' },
  }), p.id);
  assert.throws(() => store.getPublic(p.id), status(500));
  assert.deepEqual(store.listPublic(), []);
});

test('AI world: no split contact may enter or leave SQLite as a public snapshot', t => {
  const { db,store,a }=create(t);
  const old={...world,title:'Почта игрушек',goal:'точка ру'};
  assert.throws(()=>store.create(A,old,'unsafe-combined'),status(422));
  const publication=store.publish(A,a.id,alice,'public');
  db.prepare('UPDATE ai_world_publications SET world=? WHERE id=?').run(JSON.stringify(old),publication.id);
  assert.throws(()=>store.getPublic(publication.id),status(500));
  assert.deepEqual(store.listPublic(), []);
  assert.throws(()=>store.copy(B,publication.id,bob,'copy-invalid'),status(500));
  assert.equal(store.listDrafts(B).length,0);
});

test('AI world: unexpected engine errors still fail rather than producing a misleading empty feed', t => {
  let failure: Error | undefined;
  const { store } = memory(t, { ...adapter, compile(input) {
    if (failure) throw failure;
    return compile(input);
  } });
  const a = store.create(A, world, 'make');
  store.publish(A, a.id, alice, 'publish');
  assert.equal(store.listPublic().length, 1);
  for (const error of [new Error('temporary engine failure'), new HttpError(500, 'engine_offline', 'engine offline')]) {
    failure = error;
    assert.throws(() => store.listPublic(), value => value === error);
  }
});

test('AI world: compound glyphs survive store round-trip; prose still rejects joiners', t => {
  const { store } = memory(t);
  const input = {
    ...world, hero: { ...world.hero, emoji: '\u{1F9D1}\u200D\u{1F680}' },
    kinds: { ...world.kinds, gift: { ...world.kinds.gift, emoji: '\u{1F44D}\u{1F3FD}' } },
  };
  const draft = store.create(A, input, 'glyph');
  assert.deepEqual(store.getDraft(A, draft.id)?.world, input);
  const published = store.publish(A, draft.id, alice, 'publish-glyph');
  assert.deepEqual(store.getPublic(published.id)?.world, input);
  assert.throws(() => store.create(A, { ...input, title: 'no\u200Djoiner' }, 'prose'), status(422));
  assert.throws(() => store.create(A, { ...input, hero: { ...input.hero, emoji: 'x' } }, 'bad-glyph'), status(422));
});
