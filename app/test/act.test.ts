import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { certify, guardRoutes, guardsAt, replay, solve, step, won, type ActWorld } from '../src/shared/act/engine.ts';
import { emptyState, generate } from '../src/shared/act/generate.ts';
import { levelsAct1 } from '../src/shared/act/data/levels.act1.ts';
import { proofsAct1 } from '../src/shared/act/data/proofs.act1.ts';
import {
  ACTS, ACT_ALLOWED, ACT_INFO, ACT_LAWS, ActError, actChoices, createAct, editActLaw, nextActLevel, openAct, parseActModelPlan,
  proveAct, validateAct, type Act, type ActCell, type ActGame, type ActMode,
} from '../src/shared/act/index.ts';
import { validateMix } from '../src/shared/mix/index.ts';

const SYM: Record<string, ActCell> = {
  '.': '', '#': 'wall', '*': 'star', Z: 'sleeper', r: 'rug', g: 'gift', F: 'friend', p: 'pup', H: 'home', o: 'ball', L: 'lever',
  D: 'door', G: 'gate', '~': 'water', '=': 'plank', M: 'mushroom', '^': 'gap', R: 'rock', 1: 'paint1', 2: 'paint2', a: 'canvas1', b: 'canvas2',
  '@': 'lamp', s: 'switch', h: '', '>': 'flowR', '<': 'flowL', v: 'flowD', A: 'flowU', S: 'guardH', V: 'guardV', B: 'bush', e: 'seed', P: 'soil',
  x: 'toy1', y: 'toy2', X: 'box1', Y: 'box2', O: 'balloon',
};

/** Мини-поле из пяти строк по пять символов; h — герой. Цели (звёзды, друзья, холсты), малыши и камни берутся из клеток. */
function field(act: Act, mode: ActMode, rows: string[]): ActWorld {
  const flat = rows.join('').replace(/ /g, '');
  assert.equal(flat.length, 25);
  const cells = [...flat].map((ch) => SYM[ch]);
  const s = emptyState(flat.indexOf('h'));
  if (/[SV]/.test(flat)) s.tick = 0;
  cells.forEach((c, i) => {
    if (c === 'star' || c === 'friend' || c === 'soil' || c.startsWith('canvas') || c.startsWith('box')) s.left |= 1 << i;
    if (c === 'pup') s.wait |= 1 << i;
    if (c === 'rock') s.rocks |= 1 << i;
  });
  return { act, mode, cells, start: s };
}
const UP = 0, RIGHT = 1, DOWN = 2, LEFT = 3;

test('каталог act1: 14 взаимодействий × 2 движения × 4 поля; снимок = генератор; эталоны проходят', () => {
  assert.equal(levelsAct1.length, ACTS.length * 2 * 4);
  assert.equal(Object.keys(proofsAct1).length, levelsAct1.length);
  for (const act of ACTS) for (const mode of ACT_ALLOWED[act]) {
    assert.equal(levelsAct1.filter((l) => l.act === act && l.mode === mode).length, 4, act + ' ' + mode);
  }
  for (const snap of levelsAct1) {
    const seed = Number(snap.levelId.split('-').at(-1));
    const w = generate(snap.act, snap.mode, seed)!;
    assert.deepEqual(w.cells, snap.cells, snap.levelId);
    assert.deepEqual(w.start, snap.start, snap.levelId);
    const { paths, limit } = proofsAct1[snap.levelId];
    paths.forEach((path, law) => {
      assert.ok(path.length >= 3 && path.length < limit, snap.levelId);
      const r = replay(w, path, law);
      assert.ok(r.win, snap.levelId + ' law ' + law);
      assert.ok(r.events.includes(ACT_INFO[snap.act][2]), snap.levelId + ' событие ' + ACT_INFO[snap.act][2]);
      assert.ok(!replay(w, path, 1 - law).win, snap.levelId + ' swap ' + law);
    });
  }
});

test('каталог act1: сертификат воспроизводится (кратчайшие решения, взаимодействие нужно для победы)', () => {
  for (const snap of levelsAct1) {
    const proof = certify({ act: snap.act, mode: snap.mode, cells: snap.cells, start: snap.start });
    assert.deepEqual(proof, proofsAct1[snap.levelId], snap.levelId);
  }
});

test('mix1 не изменился: снимки и эталоны совпадают с переданными Astra (sha256 без учёта переводов строк)', () => {
  const hash = (f: string) => createHash('sha256')
    .update(readFileSync(new URL('../src/shared/mix/data/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
  assert.equal(hash('catalog.mix1.ts'), 'b93c6036a00f680ef0dd6372f5c02f91a50f85a64cceb2a726461c3257667684');
  assert.equal(hash('levels.mix1.ts'), 'da1b28fa5f0044fe89ac6867f0db96c81649d028b293b656ca69abca2efac95b');
  assert.equal(hash('proofs.mix1.ts'), '970131a034eab2c24d50af8d078ed019ea8492198bb78b2a9bae96d474a66a45');
  assert.equal(validateMix({ version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' }).levelId, 'mix1-rain-relay-safe-4');
  assert.throws(() => validateMix({ version: 4, hero: 'cat', mode: 'walk', act: 'sleep', law: 'step', levelId: 'act1-sleep-walk-234' }));
  assert.throws(() => validateAct({ version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' }));
});

const game = (over: Partial<ActGame> = {}): ActGame => ({ version: 4, hero: 'hamster', mode: 'walk', act: 'sleep', law: 'step', levelId: 'act1-sleep-walk-234', ...over });

test('validateAct: строгие поля, версия, сочетание, поле из каталога', () => {
  assert.deepEqual(validateAct(game()), game());
  assert.throws(() => validateAct({ ...game(), extra: 1 }), ActError);
  assert.throws(() => validateAct({ ...game(), version: 2 }), ActError);
  assert.throws(() => validateAct(game({ law: 'glide' })), ActError);
  assert.throws(() => validateAct(game({ act: 'carry' })), ActError, 'поле другого взаимодействия');
  assert.throws(() => validateAct(game({ mode: 'slide', law: 'glide' })), ActError, 'поле другого движения');
  assert.throws(() => validateAct(game({ levelId: 'act1-sleep-walk-1' })), ActError);
  assert.throws(() => validateAct(game({ levelId: 'mix1-walk-portal-key-4' })), ActError);
  assert.throws(() => validateAct(game({ hero: 'pony' as never })), ActError);
  assert.throws(() => validateAct(game({ act: 'fly' as never })), ActError);
  assert.throws(() => validateAct(null), ActError);
  assert.throws(() => validateAct([]), ActError);
});

test('правка закона, другой уровень, модельный план', () => {
  const g = createAct({ hero: 'cat', mode: 'slide', act: 'bridge', law: 'glide' });
  const e = editActLaw(g);
  assert.equal(e.levelId, g.levelId);
  assert.equal(e.law, 'short');
  assert.equal(editActLaw(e).law, 'glide');
  const seen = new Set<string>();
  let x = g;
  for (let i = 0; i < 4; i++) { seen.add(x.levelId); x = nextActLevel(x); }
  assert.equal(seen.size, 4);
  assert.equal(x.levelId, g.levelId, 'по кругу');
  assert.deepEqual(parseActModelPlan('{"hero":"frog","mode":"walk","act":"bridge","law":"leap"}'), { hero: 'frog', mode: 'walk', act: 'bridge', law: 'leap' });
  assert.throws(() => parseActModelPlan('{"hero":"frog","mode":"walk","act":"bridge","law":"leap","levelId":"x"}'), ActError);
  assert.throws(() => parseActModelPlan('not json'), ActError);
  assert.throws(() => parseActModelPlan('x'.repeat(2000)), ActError);
  assert.equal(actChoices().length, ACTS.length * 2);
});

test('openAct: эталон каждого поля выигрывает по обоим законам, hint ведёт к победе', () => {
  for (const snap of levelsAct1) {
    for (const law of ACT_LAWS[snap.mode]) {
      const g = validateAct({ version: 4, hero: 'fox', mode: snap.mode, act: snap.act, law, levelId: snap.levelId });
      assert.ok(proveAct(g), g.levelId + ' ' + law);
    }
  }
  const s = openAct(createAct({ hero: 'cat', mode: 'walk', act: 'carry', law: 'leap' }, 1));
  let state = s.start;
  for (let i = 0; i < s.limit && !s.won(state); i++) {
    const a = s.hint(state);
    assert.notEqual(a, null);
    const r = s.step(state, a!);
    assert.ok(!r.dead);
    state = r.state;
  }
  assert.ok(s.won(state));
  assert.deepEqual(s.legal(state), [0, 1, 2, 3]);
  assert.equal(s.hint(state), null, 'после победы подсказки нет');
});

test('не разбудить: рядом со спящим только по коврику; прыжок перелетает', () => {
  const w = field('sleep', 'walk', ['.....', '.....', '..Z..', '..r..', '.h.*.']);
  // ↑ на клетку рядом со спящим (не коврик) — проснулся.
  let r = step(w, w.start, UP, 0);
  assert.ok(!r.dead, '16 не рядом');
  r = step(w, r.state, UP, 0);
  assert.ok(r.dead && r.events.includes('woke'));
  // По коврику тихо.
  r = step(w, step(w, w.start, RIGHT, 0).state, UP, 0);
  assert.ok(!r.dead && r.events.includes('tiptoe'));
  // Упереться в спящего — разбудить.
  assert.ok(step(w, r.state, UP, 0).events.includes('woke'));
  // Без проверки сна (off) — не просыпается.
  assert.ok(!step({ ...w, off: true }, step(w, w.start, UP, 0).state, UP, 0).dead);
});

test('нести и отдать: отдать можно только с гостинцем в лапах, одна вещь в лапах', () => {
  const w = field('carry', 'walk', ['.....', '.....', '.....', 'Fgg..', '...h.']);
  let s = w.start;
  s = step(w, s, UP, 0).state; // 13
  s = step(w, s, LEFT, 0).state; // 17
  assert.equal(step(w, w.start, LEFT, 0).state.hold, 0);
  s = step(w, s, LEFT, 0).state; // 16 gift
  assert.equal(s.hold, 1);
  s = step(w, s, LEFT, 0).state; // 15 — друг, упёрся и отдал
  assert.equal(s.hold, 0);
  assert.ok(won(s));
  // Вторую вещь не взять, пока в лапах первая.
  const w2 = field('carry', 'walk', ['.....', '.....', '.....', 'F.gg.', '...h.']);
  let t = step(w2, step(w2, w2.start, UP, 0).state, LEFT, 0).state;
  t = step(w2, t, LEFT, 0).state;
  assert.equal(t.hold, 1);
  assert.equal(t.used, 1 << 18, 'взял ближнюю вещь, вторую оставил');
  t = step(w2, t, LEFT, 0).state;
  assert.equal(t.used, 1 << 18);
  // С пустыми лапами друг не радуется.
  const w3 = field('carry', 'walk', ['.....', '.....', '.....', 'Fh...', '.....']);
  const r = step(w3, w3.start, LEFT, 0);
  assert.ok(!r.events.includes('gave') && r.state.left === w3.start.left);
});

test('позвать за собой: малыш идёт по следу, дома исчезает, отстаёт при прыжке через стену', () => {
  const w = field('follow', 'walk', ['H....', '.....', '.....', 'p....', '.h...']);
  let r = step(w, w.start, UP, 0); // 16, рядом с малышом
  assert.ok(!r.events.includes('follows'));
  r = step(w, r.state, LEFT, 0); // упёрся в малыша — позвал
  assert.ok(r.events.includes('follows'));
  assert.deepEqual(r.state.fol, [15]);
  r = step(w, r.state, UP, 0); // 11, малыш на 16
  assert.deepEqual(r.state.fol, [16]);
  let s = r.state;
  for (const a of [LEFT, UP, UP]) s = step(w, s, a, 0).state; // герой 10 → 5 → 0 (дом проходим), малыш за ним
  assert.equal(s.fol.length, 1);
  s = step(w, s, RIGHT, 0).state; // малыш встаёт на дом (0) и остаётся дома
  assert.ok(won(s), JSON.stringify(s));
  // Прыжок через стену: малыш не может пройти — отстаёт.
  let t;
  const w4 = field('follow', 'walk', ['.....', '.....', '..#..', '..h..', '..p.H']);
  t = step(w4, w4.start, DOWN, 0).state;
  assert.deepEqual(t.fol, [22]);
  const jump = step(w4, t, UP, 1); // 17 → через стену 12 на 7
  assert.equal(jump.state.a, 7);
  assert.ok(jump.events.includes('lost'));
  assert.equal(jump.state.fol.length, 0);
  assert.equal(jump.state.wait, 1 << 22);
});

test('бросить: снежок летит только при цели на линии, перелетает воду, сбивает звезду', () => {
  const w = field('throw', 'walk', ['.....', '..*..', '..~..', '..o..', '..h..']);
  let s = step(w, w.start, UP, 0).state; // взял снежок на 17
  assert.equal(s.hold, 3);
  const miss = step(w, s, RIGHT, 0); // нет цели справа — обычный шаг
  assert.equal(miss.state.a, 18);
  assert.equal(miss.state.hold, 3);
  const hit = step(w, s, UP, 0);
  assert.ok(hit.events.includes('hit') && hit.shot === 7);
  assert.equal(hit.state.a, 17, 'герой стоит');
  assert.equal(hit.state.hold, 0);
  assert.ok(won(hit.state));
  // Без снежка вперёд — вода.
  const wet = step(w, step(w, w.start, RIGHT, 0).state, UP, 0);
  assert.ok(!wet.dead);
  assert.ok(step(w, { ...w.start, a: 17, used: 1 << 17 }, UP, 0).dead, 'без снежка шагнул в воду');
  // Стена на линии закрывает цель.
  const wall = field('throw', 'walk', ['..*..', '..#..', '.....', '..o..', '..h..']);
  const t = step(wall, step(wall, wall.start, UP, 0).state, UP, 0);
  assert.ok(!t.events.includes('throw'));
});

test('рычаг и дверь: закрытая дверь не пускает, рычаг меняет двери и ворота', () => {
  const w = field('lever', 'walk', ['..*..', '##D##', '..G..', '.Lh..', '.....']);
  assert.equal(step(w, w.start, UP, 0).state.a, 12, 'ворота открыты');
  assert.equal(step(w, step(w, w.start, UP, 0).state, UP, 0).state.a, 12, 'дверь закрыта');
  const pulled = step(w, w.start, LEFT, 0);
  assert.ok(pulled.events.includes('door'));
  assert.equal(pulled.state.door, 1);
  const back = step(w, pulled.state, RIGHT, 0).state;
  assert.equal(step(w, back, UP, 0).state.a, 17, 'теперь ворота закрыты');
  assert.equal(solve(w, 0), undefined, 'дверь и ворота в одном проходе — не пройти');
  assert.equal(solve({ ...w, cells: w.cells.map((c) => (c === 'gate' ? '' : c)) }, 0)!.length > 0, true);
});

test('мостик: без доски в воду — проигрыш, с доской — мостик навсегда; прыжок перелетает', () => {
  const w = field('bridge', 'walk', ['..*..', '.....', '~~~~~', '.....', '.=h..']);
  const drown = step(w, step(w, w.start, UP, 0).state, UP, 0);
  assert.ok(drown.dead && drown.events.includes('splash'));
  let s = step(w, w.start, LEFT, 0).state;
  assert.equal(s.hold, 2);
  s = step(w, s, UP, 0).state;
  const b = step(w, s, UP, 0);
  assert.ok(b.events.includes('bridge') && !b.dead);
  assert.equal(b.state.bridge, 1 << 11);
  assert.equal(b.state.hold, 0);
  const leap = step(w, step(w, w.start, UP, 0).state, UP, 1);
  assert.equal(leap.state.a, 7, 'прыжок через воду');
  assert.ok(!leap.dead);
});

test('превратиться: большой не лезет в щель, маленький не толкает камень', () => {
  const w = field('shape', 'walk', ['.....', '##^##', '.....', '.MR..', '.h...']);
  assert.equal(step(w, w.start, RIGHT, 0).state.a, 22);
  assert.equal(step(w, step(w, w.start, RIGHT, 0).state, UP, 0).state.a, 22, 'маленький не толкает камень');
  let s = step(w, w.start, UP, 0); // гриб
  assert.ok(s.events.includes('grow'));
  const push = step(w, s.state, RIGHT, 0);
  assert.ok(push.events.includes('push'));
  assert.equal(push.state.rocks, 1 << 18);
  // Большой в щель не проходит.
  let big = step(w, push.state, UP, 0).state;
  big = step(w, big, UP, 0).state;
  assert.equal(big.a, 12);
  s = step(w, { ...big, a: 12 }, UP, 0);
  assert.equal(s.state.a, 12, 'большой застрял у щели');
  const small = step(w, { ...big, form: 0 }, UP, 0);
  assert.equal(small.state.a, 7);
});

test('покрасить: чужой цвет портит клетку, нужный исправляет', () => {
  const w = field('paint', 'walk', ['.....', '.....', '.....', '1ab..', '.h...']);
  let s = step(w, w.start, UP, 0).state; // 16 = canvas1 без краски
  assert.equal(s.left, w.start.left);
  s = step(w, s, LEFT, 0).state; // краска 1
  assert.equal(s.brush, 1);
  s = step(w, s, RIGHT, 0).state; // 16 ← цвет 1 — верно
  assert.equal(s.left & (1 << 16), 0);
  s = step(w, s, RIGHT, 0).state; // 17 canvas2 цветом 1 — неверно
  assert.ok(s.left & (1 << 17));
  const r = step(w, s, LEFT, 0);
  assert.ok(r.events.includes('paint'));
});

test('свет и тень: в луче — проигрыш, стена даёт тень, выключатель гасит', () => {
  const w = field('light', 'walk', ['@....', '.....', '#....', '.s...', 'h.*..']);
  assert.ok(step(w, w.start, UP, 0).state.a === 15 && !step(w, w.start, UP, 0).dead, '15 в тени стены');
  const toLight = step(w, step(w, w.start, UP, 0).state, UP, 0);
  assert.ok(!toLight.dead, 'клетка 10 — стена, не пройти');
  const off = step(w, step(w, w.start, RIGHT, 0).state, UP, 0);
  assert.ok(off.events.includes('lit'));
  assert.equal(off.state.dark, 1);
  const lit = field('light', 'walk', ['@.h..', '.....', '.....', '.....', '.....']);
  assert.ok(step(lit, lit.start, LEFT, 0).dead);
  assert.ok(step(lit, lit.start, LEFT, 0).events.includes('seen'));
  // Скольжение через луч — тоже проигрыш.
  const sl = field('light', 'slide', ['.@...', '.....', 'h....', '.....', '.....']);
  assert.ok(step(sl, sl.start, RIGHT, 0).dead);
});

test('неверные ходы ничего не меняют', () => {
  const w = generate('carry', 'walk', 2)!;
  for (const a of [-1, 4, 1.5, NaN]) {
    const r = step(w, w.start, a, 0);
    assert.deepEqual(r.state, w.start);
    assert.deepEqual(r.events, []);
  }
});

test('течение: несёт по стрелкам до конца воды, заканчивает ход; прыжок перелетает', () => {
  const w = field('swim', 'walk', ['*....', '.....', '>>>>.', '.....', 'h....']);
  let r = step(w, w.start, UP, 0); // 15
  r = step(w, r.state, UP, 0); // 10 — течение до 13, дальше пол 14: течение кончилось на 13
  assert.ok(r.events.includes('drift'));
  assert.equal(r.state.a, 14, 'вынесло на берег за концом течения');
  assert.deepEqual(r.trail, [10, 11, 12, 13, 14]);
  const off = step({ ...w, off: true }, step(w, w.start, UP, 0).state, UP, 0);
  assert.equal(off.state.a, 10, 'без течения — обычный шаг');
  const leap = step(w, step(w, w.start, UP, 0).state, UP, 1);
  assert.equal(leap.state.a, 5, 'прыжок перелетает реку');
  // Течение в стену: остаётся на последней клетке воды.
  const wall = field('swim', 'slide', ['.....', '.....', '>>>#.', '.....', 'h....']);
  const g = step(wall, wall.start, UP, 1); // до двух клеток: 20 → 15 → 10, течение 10 → 12, дальше стена
  assert.equal(g.state.a, 12);
  // Скольжение по течению заканчивает ход.
  const sl = field('swim', 'slide', ['.....', '.....', '.v...', '.....', '.h...']);
  const r2 = step(sl, sl.start, UP, 0); // 21 → 16 → 11 (flowD) → течение вниз в 16 → дальше 21… течение кончилось
  assert.ok(r2.events.includes('drift'));
  assert.equal(r2.state.a, 16);
});

test('прятки: сторож ходит туда-сюда, видит клетку впереди; куст прячет; ожидание — упереться в стену', () => {
  const w = field('hide', 'walk', ['S....', '.....', 'B*...', '.....', 'h....']);
  // Обход сторожа по верхнему ряду: 0,1,2,3,4,3,2,1.
  assert.deepEqual(guardsAt(w.cells, 0), [0]);
  assert.deepEqual(guardsAt(w.cells, 3), [3]);
  assert.deepEqual(guardsAt(w.cells, 5), [3]);
  assert.equal(guardRoutes(w.cells).period, 8);
  let s = w.start;
  for (const a of [UP, UP]) { const r = step(w, s, a, 0); assert.ok(!r.dead); s = r.state; } // 10 — куст
  assert.equal(s.tick, 2);
  assert.equal(won(step(w, s, RIGHT, 0).state), true, 'звезда рядом');
  // Под носом у сторожа без куста — заметил.
  const open = field('hide', 'walk', ['S....', '.....', '.*...', '.....', 'h....']);
  let t = open.start;
  for (const a of [UP, UP]) t = step(open, t, a, 0).state; // 10, сторож на 2
  const caught = step(open, t, UP, 0); // 5, сторож на 3 — далеко
  assert.ok(!caught.dead);
  const z = field('hide', 'walk', ['.S...', 'h....', '.....', '.....', '.....']); // сторож на 1 идёт вправо
  const near = step(z, z.start, RIGHT, 0); // герой на 6, сторож на 2: не видит
  assert.ok(!near.dead);
  const behind = field('hide', 'walk', ['..S..', '..h..', '.....', '.....', '.....']);
  assert.ok(!step(behind, behind.start, UP, 0).dead, 'шагнул за спину ушедшему сторожу — не видит');
  const into = field('hide', 'walk', ['..S..', '...h.', '.....', '.....', '.....']);
  const r = step(into, into.start, UP, 0); // герой шагнул на 3, сторож пришёл на 3 — заметил
  assert.ok(r.dead && r.events.includes('caught'));
  const cross = field('hide', 'walk', ['..Sh.', '.....', '.....', '.....', '.....']);
  const x = step(cross, cross.start, LEFT, 0); // герой 3 → 2, сторож 2 → 3: разминулись лицом к лицу — заметил
  assert.ok(x.dead && x.events.includes('caught'));
  const bush = field('hide', 'walk', ['..S..', '..h..', '.....', '.....', '.....'].map((x, i) => (i === 0 ? '..SB.' : x)));
  const ahead = step(bush, { ...bush.start, a: 2 }, RIGHT, 0); // сторож 2→3, герой в кусте 3
  assert.ok(ahead.events.includes('hidden') && !ahead.dead);
  const wait = step(w, w.start, LEFT, 0); // упёрся в край — ход прошёл
  assert.equal(wait.state.a, w.start.a);
  assert.equal(wait.state.tick, 1);
  assert.ok(!step({ ...into, off: true }, into.start, UP, 0).dead, 'без сторожей не замечают');
});

test('огород: посадка семечка, рост через три хода, растоптал росток — проигрыш, без роста не выиграть', () => {
  const w = field('plant', 'walk', ['.....', '.....', '.....', '.eP..', 'h....']);
  // Без семечка грядка — обычная клетка.
  let r = step(w, w.start, RIGHT, 0); // 21
  assert.equal(r.state.sprout, undefined);
  r = step(w, r.state, UP, 0); // 16 — семечко
  assert.equal(r.state.hold, 4);
  assert.ok(r.events.includes('picked'));
  r = step(w, r.state, RIGHT, 0); // 17 — посадка
  assert.ok(r.events.includes('plant'));
  assert.equal(r.state.hold, 0);
  assert.deepEqual(r.state.sprout, [17 * 4 + 3], 'ход посадки не считается');
  const planted = r.state;
  r = step(w, planted, RIGHT, 0); // 18
  assert.deepEqual(r.state.sprout, [17 * 4 + 2]);
  // Назад на грядку, пока растёт, — растоптал.
  const back = step(w, r.state, LEFT, 0);
  assert.ok(back.dead);
  assert.deepEqual(back.events.includes('trample'), true);
  // Ждём, упираясь в край: ход тоже считается.
  r = step(w, r.state, DOWN, 0); // 23
  assert.deepEqual(r.state.sprout, [17 * 4 + 1]);
  r = step(w, r.state, DOWN, 0); // край — на месте, но ход прошёл
  assert.equal(r.state.a, 23);
  assert.ok(r.events.includes('bloom'));
  assert.equal(r.state.sprout, undefined);
  assert.ok(won(r.state));
  // Выросший цветок можно обойти и наступить — он уже не росток.
  const over = step(w, step(w, r.state, UP, 0).state, LEFT, 0);
  assert.ok(!over.dead);
  // Выключенный рост: цветок не вырастает никогда.
  const off = { ...w, off: true };
  let o = planted;
  for (let i = 0; i < 6; i++) o = step(off, o, i % 2 ? UP : DOWN, 0).state;
  assert.ok(!won(o));
  assert.equal(solve(off, 0), undefined);
  // Прыжок перелетает растущую грядку, не топча её.
  const jump = field('plant', 'walk', ['.....', '.....', '.....', '.....', 'eP.h.']);
  let j = step(jump, jump.start, LEFT, 1); // 23 → 21? прыжок через 22 на 21
  assert.equal(j.state.a, 21);
  j = step(jump, j.state, LEFT, 0); // 20 — семечко
  j = step(jump, j.state, RIGHT, 0); // 21 — посадка
  assert.ok(j.events.includes('plant'));
  j = step(jump, j.state, UP, 0); // 16
  const hop = step(jump, j.state, DOWN, 1); // через 21? нет: прыжок вниз с 16 — за край, обычный шаг на 21 — растоптал
  assert.ok(hop.dead && hop.events.includes('trample'));
  const ok = step(jump, step(jump, j.state, LEFT, 0).state, RIGHT, 1); // 15 → прыжок через 16 на 17
  assert.ok(!ok.dead);
});

test('уборка: игрушка в коробку своего цвета, чужая коробка не берёт, лишняя игрушка занимает лапы', () => {
  const w = field('sort', 'walk', ['.....', '.....', 'X...Y', 'x...y', 'h....']);
  // Чужой цвет: игрушка 1 у коробки 2 остаётся в лапах.
  let r = step(w, w.start, UP, 0); // 15 — игрушка 1
  assert.equal(r.state.hold, 5);
  assert.ok(r.events.includes('picked'));
  const held = r.state;
  // По пути через игрушку 2 с занятыми лапами она не берётся.
  let q = held;
  for (const a of [DOWN, RIGHT, RIGHT, RIGHT, RIGHT, UP]) q = step(w, q, a, 0).state; // 19 — игрушка 2
  assert.equal(q.hold, 5);
  assert.equal(q.used & (1 << 19), 0, 'игрушка 2 осталась на месте');
  const wrong = step(w, q, UP, 0); // упор в коробку 2
  assert.ok(wrong.events.includes('wrong'));
  assert.equal(wrong.state.hold, 5);
  assert.equal(wrong.state.left, w.start.left);
  assert.equal(wrong.state.a, 19, 'коробка — препятствие');
  // Своя коробка берёт игрушку.
  r = step(w, held, UP, 0);
  assert.ok(r.events.includes('sort'));
  assert.equal(r.state.hold, 0);
  assert.equal(r.state.left, 1 << 14);
  // Полная коробка больше не берёт.
  assert.ok(step(w, { ...r.state, hold: 5 }, UP, 0).events.includes('wrong'));
  const path = solve(w, 0)!;
  assert.ok(path && replay(w, path, 0).events.includes('sort'));
  // Лишняя игрушка того же цвета, взятая после того как коробка полна, оставляет без решения.
  const trap = field('sort', 'walk', ['.....', '.....', 'X...Y', 'x.x.y', 'h....']);
  let t = step(trap, trap.start, UP, 0).state;
  t = step(trap, t, UP, 0).state; // положил
  t = step(trap, t, RIGHT, 0).state; // 16
  t = step(trap, t, RIGHT, 0).state; // 17 — лишняя игрушка 1
  assert.equal(t.hold, 5);
  assert.equal(solve(trap, 0, t), undefined);
  // Скольжение останавливается у коробки, как у стены.
  const sl = field('sort', 'slide', ['.....', '.....', '.....', 'xh..X', '.....']);
  const s1 = step(sl, sl.start, LEFT, 0).state;
  assert.equal(s1.a, 15);
  const s2 = step(sl, s1, RIGHT, 0);
  assert.equal(s2.state.a, 18);
  assert.ok(s2.events.includes('sort'));
  assert.ok(won(s2.state));
});

test('шарик: три хода полёта над водой, ход взлёта не считается, кончился над водой — плюх', () => {
  const w = field('fly', 'walk', ['.....', '~~~~~', '~~~~~', '.....', 'hO...']);
  // Без шарика в воду — проигрыш.
  const wet = step(w, step(w, w.start, UP, 0).state, UP, 0);
  assert.ok(wet.dead && wet.events.includes('splash'));
  let r = step(w, w.start, RIGHT, 0); // 21 — шарик
  assert.ok(r.events.includes('lift'));
  assert.equal(r.state.air, 3, 'ход взлёта не считается');
  assert.ok(r.state.used & (1 << 21));
  r = step(w, r.state, UP, 0); // 16
  assert.equal(r.state.air, 2);
  r = step(w, r.state, UP, 0); // 11 — вода, летим
  assert.ok(!r.dead);
  assert.equal(r.state.air, 1);
  const fall = step(w, r.state, RIGHT, 0); // 12 — полёт кончился над водой
  assert.ok(fall.dead && fall.events.includes('land') && fall.events.includes('splash'));
  const safe = step(w, r.state, UP, 0); // 6 — тоже вода
  assert.ok(safe.dead);
  // Через две клетки воды успевает: взлёт на 21, затем 16, 11, 6, 1 — на третьем ходу полёта ещё над водой.
  const ok = field('fly', 'walk', ['.....', '~~~~~', '.....', '.....', 'h....']);
  let o = step(ok, ok.start, UP, 0).state; // 15
  assert.equal(o.air, undefined);
  const deep = field('fly', 'walk', ['*....', '~~~~~', '~~~~~', '.....', 'O....']);
  let d = step(deep, { ...deep.start, a: 15 }, DOWN, 0).state; // 20 — шарик
  assert.equal(d.air, 3);
  d = step(deep, d, UP, 0).state; // 15
  d = step(deep, d, UP, 0).state; // 10 — вода, air 1
  assert.equal(d.air, 1);
  const land = step(deep, d, UP, 0); // 5 — вода, полёт кончился
  assert.ok(land.dead);
  // Прыжок: перелетает две клетки за ход.
  const j1 = step(deep, step(deep, { ...deep.start, a: 15 }, DOWN, 0).state, UP, 1); // 20 → 10 (через 15), air 2
  assert.equal(j1.state.a, 10);
  const j2 = step(deep, j1.state, UP, 1); // 10 → 0 через 5: звезда, air 1
  assert.ok(!j2.dead && j2.events.includes('star'));
  assert.ok(won(j2.state));
  // Шарик берётся один раз, без шарика (выключено) не взлетает.
  assert.equal(step({ ...deep, off: true }, { ...deep.start, a: 15 }, DOWN, 0).state.air, undefined);
  assert.equal(solve({ ...deep, off: true }, 1), undefined);
  // Скольжение над водой не останавливается на воде; течение под шариком не несёт.
  const sl = field('fly', 'slide', ['.....', '.....', 'O~~~.', '.....', '.....']);
  const s1 = step(sl, { ...sl.start, a: 15 }, UP, 0).state; // 15 → 10 (шарик), дальше 5, 0 — до края
  assert.equal(s1.a, 0);
  assert.equal(s1.air, 3, 'взял на ходу');
  const s2 = step(sl, { ...s1, a: 10 }, RIGHT, 0);
  assert.equal(s2.state.a, 14);
  assert.ok(!s2.dead);
  void o;
});
