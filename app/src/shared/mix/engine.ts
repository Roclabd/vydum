// Детерминированные правила mix: одно и то же для клиента, сервера и проверки.
// Построчный перенос mix20/engine.js и mix20/extra.js. Семантику не менять: опубликованные
// levelId опираются на эти правила. Расхождения ловит test/mix.test.ts сравнением с лабораторией.
import { AREA_MODES, isExtra, type Cell, type ExtraMode, type MixInternal, type MixState, type Mode } from './rules.ts';

export interface World {
  g: Pick<MixInternal, 'mode' | 'law' | 'mods'> & { seed?: number };
  cells: readonly Cell[];
  doors: number[];
  start: MixState;
}

export interface StepResult {
  state: MixState;
  dead: boolean;
  hits: number[];
  events: string[];
}

const EXTRA_TAP: readonly ExtraMode[] = ['knight', 'web', 'lights', 'beam', 'flood', 'stack'];
const ALL = Array.from({ length: 25 }, (_, i) => i);
const DIRS = [-5, 1, 5, -1];
const ORTH = [-5, 1, 5, -1];
const DIAG = [-6, -4, 4, 6];

/** Сосед по смещению d в сетке 5×5 без перехода через край строки. */
function near(p: number, d: number): number {
  const q = p + d;
  return q >= 0 && q < 25 && Math.abs((q % 5) - (p % 5)) <= 1 ? q : -1;
}

/** Сосед по направлению 0↑ 1→ 2↓ 3← (вариант из extra.js: от -1 тоже -1). */
function at(p: number, d: number): number {
  const q = p + DIRS[d];
  return p < 0 || q < 0 || q > 24 || Math.abs((q % 5) - (p % 5)) > 1 ? -1 : q;
}

const lcg = (x: number) => (Math.imul(1664525, x) + 1013904223) >>> 0;

/** Восстановление поля из seed. Нужно для сверки снимков каталога; играем по снимку. */
export function board(g: MixInternal): World {
  if (isExtra(g.mode)) return extraBoard(g);
  let x = g.seed;
  const free = ALL.slice();
  const cells: Cell[] = ALL.map(() => '');
  let targets = 0;
  const put = (t: Cell, p?: number) => {
    x = lcg(x);
    if (p === undefined) p = free[x % free.length];
    free.splice(free.indexOf(p), 1);
    cells[p] = t;
    if (t === 'star' || t === 'armor') targets |= 1 << p;
  };
  const rain = g.mode === 'rain', pair = g.mode === 'duo';
  if (!rain) put('', 20);
  if (pair) put('', 24);
  for (const m of g.mods) {
    put(m);
    if (m === 'key') put('lock');
    if (m === 'growth') put('rock');
    if (m === 'ice' || m === 'portal' || m === 'relay') put(m);
  }
  for (let i = 0; i < (rain ? 6 : 3); i++) put('star');
  if (!rain) for (let i = 0; i < 5; i++) put('wall');
  return { g, cells, doors: doorsOf(cells), start: { a: rain ? -1 : 20, b: pair ? 24 : -1, left: targets, broken: 0, flags: 0 } };
}

export const doorsOf = (cells: readonly Cell[]) => cells.flatMap((c, i) => (c === 'portal' ? [i] : []));

function extraBoard(g: MixInternal): World {
  const m = g.mode as ExtraMode, blank = AREA_MODES.includes(m);
  const cells: Cell[] = ALL.map(() => ''), free = ALL.slice();
  let x = g.seed;
  const s: MixState = { a: blank ? -1 : 20, b: m === 'echo' ? 24 : m === 'crate' ? 12 : -1, left: 0, broken: 0, flags: 0 };
  const put = (item: Cell, index?: number) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const p = index ?? free[x % free.length];
    free.splice(free.indexOf(p), 1);
    cells[p] = item;
    if (item === 'star' || item === 'moon') s.left |= 1 << p;
    return p;
  };
  if (s.a >= 0) put('', s.a);
  if (s.b >= 0) put('', s.b);
  if (m === 'flood') { put('', 12); s.garden = 1 << 12; }
  if (m === 'lights') for (const p of ALL) if (p % 5 === 0 || p % 5 === 4 || p < 5 || p >= 20) put('wall', p);
  if (m === 'beam') for (const p of [6, 8, 16, 18]) put('mirror', p);
  if (m === 'snake') s.tail = [];
  if (m === 'echo') s.last = -1;
  if (m === 'inertia') { s.vx = 0; s.vy = 0; }
  if (m === 'rover') s.face = 0;
  if (m === 'blink' || m === 'wind') s.phase = 0;
  for (const prop of g.mods) put(prop);
  const stars = m === 'stack' ? 3 : blank ? 5 : m === 'gravity' || m === 'crate' ? 2 : 3;
  for (let i = 0; i < stars; i++) put('star');
  const walls: Partial<Record<ExtraMode, number>> = { drill: 12, gravity: 5, web: 2, stack: 2, crate: 1 };
  for (let i = 0; i < (walls[m] ?? (blank ? 0 : 4)); i++) put('wall');
  return { g, cells, doors: [], start: s };
}

/** Допустимые действия. Стрелки — 0..3, касание — индекс клетки 0..24. */
export function actions(w: World, s: MixState, law: number): number[] {
  const m = w.g.mode;
  if (m === 'rain') return ALL.slice();
  if (!isExtra(m) || !EXTRA_TAP.includes(m)) return [0, 1, 2, 3];
  if (m === 'lights') return ALL.filter((p) => w.cells[p] !== 'wall');
  if (m === 'beam') return ALL.filter((p) => p < 5 || p >= 20 || p % 5 === 0 || p % 5 === 4);
  if (m === 'flood') return ALL.filter((p) => (s.garden ?? 0) & (1 << p));
  if (m === 'stack') return law ? [0, 5, 10, 15, 20] : [0, 1, 2, 3, 4];
  const a = s.a, out: number[] = [];
  for (let d = 0; d < 4; d++) {
    let p = a;
    if (m === 'knight' ? !law : law) {
      p = at(at(a, d), d);
      for (const turn of [1, 3]) {
        const q = at(p, (d + turn) % 4);
        if (q >= 0 && w.cells[q] !== 'wall' && !(s.broken & (1 << q))) out.push(q);
      }
    } else while ((p = at(p, d)) >= 0 && w.cells[p] !== 'wall' && !(s.broken & (1 << p))) out.push(p);
  }
  return out;
}

export function step(w: World, s: MixState, action: number, law: number = w.g.law): StepResult {
  if (isExtra(w.g.mode)) return extraStep(w, s, action, law);
  const { cells: c, g, doors } = w;
  const t: MixState = { ...s }, hits = new Set<number>(), events = new Set<string>();
  let dead = false;
  const take = (p: number) => { if (p >= 0) t.left &= ~(1 << p); };
  if (g.mode === 'rain') {
    const wet = (p: number) => {
      if (p < 0 || hits.has(p)) return;
      hits.add(p);
      if (c[p] === 'safe') dead = true;
      if (c[p] === 'armor' && !t.flags) { t.flags = 1; events.add('armor'); }
      else take(p);
      if (c[p] === 'relay') {
        events.add('relay');
        for (const d of ORTH.concat(DIAG)) wet(near(p, d));
      }
    };
    wet(action);
    for (const d of law ? DIAG : ORTH) wet(near(action, d));
  } else {
    const move = (who: 'a' | 'b', d: number) => {
      let n = g.mode === 'slide' ? (law ? 2 : 5) : g.mode === 'walk' && law ? 2 : 1;
      let p = t[who];
      if (g.mode === 'walk' && law) {
        const mid = near(p, d);
        if (mid < 0) return;
        const end = near(mid, d);
        if (end >= 0 && c[end] !== 'wall') p = mid;
        n = 1;
        // Прыжок через клетку; у края или стены приземляемся на соседнюю.
      }
      while (n-- > 0) {
        const q = near(p, d), m = c[q];
        if (q < 0 || m === 'wall' || t.broken & (1 << q) || (m === 'lock' && !(t.flags & 1)) || (m === 'rock' && !(t.flags & 2))) break;
        if (c[t[who]] === 'ice') { events.add('ice'); t.broken |= 1 << t[who]; }
        p = q;
        if (m === 'key') t.flags |= 1;
        if (m === 'growth' && !(t.flags & 2)) { t.flags |= 2; n++; }
        if (m === 'lock') events.add('key');
        if (m === 'rock') events.add('growth');
        if (m === 'portal') { events.add(m); p = doors[0] === p ? doors[1] : doors[0]; n = 0; }
        if (m === 'spring') { events.add(m); n++; }
        if (m === 'magnet') {
          const before = t.left;
          for (const v of ORTH) take(near(p, v));
          if (t.left !== before) events.add(m);
        }
        take(p); hits.add(p); t[who] = p;
      }
    };
    const d = DIRS[action];
    move('a', d);
    if (t.b >= 0) move('b', law && Math.abs(d) === 1 ? -d : d);
  }
  return { state: t, dead, hits: [...hits], events: [...events] };
}

function extraStep(w: World, s: MixState, a: number, law: number): StepResult {
  const t: MixState = { ...s }, m = w.g.mode as ExtraMode, c = w.cells, hit = new Set<number>(), events = new Set<string>();
  let dead = false;
  const block = (p: number) => p < 0 || (c[p] === 'wall' && !(t.broken & (1 << p))) || (m === 'snake' && t.tail!.includes(p));
  const touch = (p: number): void => {
    if (p < 0 || hit.has(p) || block(p)) return;
    hit.add(p);
    if (c[p] === 'safe') dead = true;
    if (c[p] === 'moon') {
      if (t.left !== 1 << p) return;
      events.add('moon');
    }
    if (m === 'lights') t.left ^= 1 << p;
    else t.left &= ~(1 << p);
    if (c[p] === 'magnet' || c[p] === 'relay') {
      const before = t.left;
      for (let d = 0; d < 4; d++) {
        const q = at(p, d);
        if (c[p] === 'relay') touch(q);
        else if (q >= 0 && c[q] === 'star') t.left &= ~(1 << q);
      }
      if (t.left !== before) events.add(c[p]);
    }
  };
  const move = (d: number, who: 'a' | 'b' = 'a') => {
    const p = t[who], q = at(p, d);
    if (block(q)) return false;
    if (m === 'snake') t.tail = [p, ...t.tail!].slice(0, 3 + c.filter((v, i) => v === 'star' && !(t.left & (1 << i))).length);
    t[who] = q; touch(q); return true;
  };
  const result = (): StepResult => ({ state: t, hits: [...hit], events: [...events], dead });
  if (EXTRA_TAP.includes(m) && !actions(w, s, law).includes(a) && m !== 'stack') return result();
  switch (m) {
    case 'snake': if (move(a) && law) move(a); break;
    case 'echo':
      move(a);
      if (s.last! >= 0) move((s.last! + 2 * law) % 4, 'b');
      t.last = a; break;
    case 'gravity':
      if (a % 2) { move(a); while (move(law ? 0 : 2)) { /* падение до упора */ } } else { if (move(a)) move(a); }
      break;
    case 'crate': {
      const front = at(s.a, a), back = at(s.a, (a + 2) % 4);
      if (block(front)) break;
      if (front === s.b) {
        if (law || !move(a, 'b')) break;
      } else if (law && back === s.b) { t.b = s.a; touch(s.a); }
      t.a = front; if (c[front] === 'safe') dead = true;
      break;
    }
    case 'inertia': {
      const cap = (v: number) => Math.max(-2, Math.min(2, v));
      t.vx = cap(s.vx! + (a === 1 ? 1 : a === 3 ? -1 : 0));
      t.vy = cap(s.vy! + (a === 2 ? 1 : a === 0 ? -1 : 0));
      for (const axis of ['vx', 'vy'] as const) {
        const v = t[axis]!, d = axis === 'vx' ? (v > 0 ? 1 : 3) : v > 0 ? 2 : 0;
        for (let i = 0; i < Math.abs(v); i++) if (!move(d)) { t[axis] = 0; break; }
        if (law && axis === (a % 2 ? 'vy' : 'vx')) t[axis] = 0;
      }
      break;
    }
    case 'rover':
      if (a % 2) t.face = (s.face! + (law ? 4 - a : a)) % 4;
      else move((s.face! + a) % 4);
      break;
    case 'blink':
      if (law !== s.phase) {
        const q = at(at(s.a, a), a);
        if (!block(q)) { t.a = q; touch(q); }
      } else move(a);
      t.phase = 1 - s.phase!; break;
    case 'boomerang': {
      let p = s.a;
      while (!block((p = at(p, a)))) touch(p);
      move((a + (law ? 3 : 1)) % 4); break;
    }
    case 'drill': {
      const p = at(s.a, a);
      if (p >= 0 && block(p)) {
        t.broken |= 1 << p;
        if (law) {
          for (const v of [1, 3]) {
            const q = at(p, (a + v) % 4);
            if (c[q] === 'wall') t.broken |= 1 << q;
          }
          break;
        }
      }
      move(a); break;
    }
    case 'wind':
      move(a); if (s.phase) move(law ? 3 : 1);
      t.phase = 1 - s.phase!; break;
    case 'web':
      t.broken |= 1 << s.a;
      if (!law) {
        const d = a % 5 === s.a % 5 ? (a > s.a ? 2 : 0) : a > s.a ? 1 : 3;
        for (let p = at(s.a, d); p !== a; p = at(p, d)) { touch(p); t.broken |= 1 << p; }
      }
      t.a = a; touch(a); break;
    case 'knight': t.a = a; touch(a); break;
    case 'lights':
      touch(a); for (const d of law ? [1, 2] : [0, 1, 2, 3]) touch(at(a, d)); break;
    case 'beam': {
      let p = a, d = p < 5 ? 2 : p >= 20 ? 0 : p % 5 ? 3 : 1;
      for (let i = 0; i < 25 && p >= 0; i++) {
        touch(p);
        if (c[p] === 'mirror') d = (d + (law ? 3 : 1)) % 4;
        p = at(p, d);
      }
      break;
    }
    case 'flood':
      for (let d = 0; d < 4; d++) {
        let p = a;
        for (let j = 0; j < (d % 2 === law ? 1 : 2); j++) {
          p = at(p, d); if (p < 0) break;
          t.garden = (t.garden ?? 0) | (1 << p); touch(p);
        }
      }
      break;
    case 'stack': {
      let p = law ? a - (a % 5) : a % 5, last = -1;
      while (p >= 0 && c[p] !== 'wall' && !(s.broken & (1 << p))) {
        last = p; p = at(p, law ? 1 : 2);
      }
      if (last >= 0) { touch(last); t.broken |= 1 << last; }
      break;
    }
  }
  return result();
}

export const stateKey = (w: World, t: MixState) =>
  isExtra(w.g.mode) ? JSON.stringify(t) : [t.a, t.b, t.left, t.broken, t.flags].join(',');

export interface SolveLimits { states: number; depth: number }
export const defaultLimits = (mode: Mode): SolveLimits => ({ states: 3500, depth: mode === 'rain' ? 4 : 10 });

/** Поиск в ширину по состояниям с ограничением; возвращает кратчайший найденный путь или undefined. */
export function solve(w: World, law: number, from: MixState = w.start, limits: SolveLimits = defaultLimits(w.g.mode)): number[] | undefined {
  if (!from.left) return [];
  const q: [MixState, number[]][] = [[from, []]], seen = new Set<string>();
  for (let i = 0; i < q.length && i < limits.states; i++) {
    const [s, path] = q[i];
    if (path.length >= limits.depth) break;
    for (const a of actions(w, s, law)) {
      const { state: t, dead } = step(w, s, a, law);
      if (dead) continue;
      if (!t.left) return [...path, a];
      const id = stateKey(w, t);
      if (!seen.has(id)) { seen.add(id); q.push([t, [...path, a]]); }
    }
  }
  return undefined;
}

export function replay(w: World, path: readonly number[], law: number = w.g.law) {
  let s = w.start;
  const events = new Set<string>();
  for (const a of path) {
    const r = step(w, s, a, law);
    if (r.dead) break;
    s = r.state; r.events.forEach((m) => events.add(m));
    if (!s.left) break;
  }
  return { win: !s.left, events: [...events] };
}

/** Поле годится, если у обоих законов есть решение длиной ≥3, чужое решение проигрывает и свойства срабатывают. */
export function certify(w: World): { paths: [number[], number[]]; limit: number } | null {
  const paths = [solve(w, 0), solve(w, 1)];
  if (paths.some((p, i) => !p || p.length < 3 || replay(w, p, 1 - i).win)) return null;
  const ok = paths as [number[], number[]];
  const effects = ok.flatMap((p, i) => replay(w, p, i).events);
  if (w.g.mods.some((m) => m !== 'safe' && !effects.includes(m))) return null;
  return { paths: ok, limit: Math.max(...ok.map((p) => p.length)) + 1 };
}
