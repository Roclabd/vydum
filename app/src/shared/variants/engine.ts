// Семейства вариаций variant/1 (OPUS.md §3). Отдельный обработчик: смысл старых levelId mix1 не меняется.
// «Два обещания» — на одной карте два порядка событий дают два разных плана.
// «Правило с условием» — одно проверенное событие включает один фиксированный эффект, один раз.
// Никаких скриптов, цепочек и арифметики: события и эффекты — закрытые перечни, состояние входит в поиск.

export type VCell = '' | 'wall' | 'star' | 'x' | 'y' | 'goal' | 'gate' | 'button';

export type PromiseType = 'x-before-goal' | 'avoid-x' | 'x-then-y' | 'y-then-x' | 'avoid-y';
export type RuleWhen = 'first-star' | 'stars-2' | 'button';
export type RuleThen = 'wind-east' | 'wind-west' | 'gates-open' | 'gates-close' | 'slide';
export type VLaw = { kind: 'promise'; type: PromiseType } | { kind: 'rule'; when: RuleWhen; then: RuleThen };

export interface VState {
  at: number;
  /** Биты оставшихся звёзд по индексу клетки. */
  left: number;
  /** bit0 — был на x, bit1 — был на y, bit2 — правило сработало, bit3 — нажата кнопка. */
  flags: number;
  moves: number;
}

export interface VMap { cells: readonly VCell[]; start: number; limit: number }

export interface VStep {
  state: VState;
  valid: boolean;
  dead: boolean;
  won: boolean;
  /** Причина проигрыша — для объяснения ребёнку. */
  reason: null | 'promise' | 'limit';
  events: string[];
}

const SEEN_X = 1, SEEN_Y = 2, FIRED = 4, BUTTON = 8;
const DIRS = [-5, 1, 5, -1];

export function near(p: number, d: number) {
  const q = p + DIRS[d];
  return q < 0 || q > 24 || Math.abs((q % 5) - (p % 5)) > 1 ? -1 : q;
}

export function initialState(map: VMap): VState {
  let left = 0;
  map.cells.forEach((c, i) => { if (c === 'star') left |= 1 << i; });
  return { at: map.start, left, flags: 0, moves: 0 };
}

const starCount = (map: VMap, left: number) => map.cells.filter((c, i) => c === 'star' && !(left & (1 << i))).length;

function gatesClosed(law: VLaw, flags: number) {
  if (law.kind !== 'rule') return false;
  if (law.then === 'gates-open') return !(flags & FIRED);
  if (law.then === 'gates-close') return Boolean(flags & FIRED);
  return false;
}

function blocked(map: VMap, law: VLaw, flags: number, q: number) {
  return q < 0 || map.cells[q] === 'wall' || (map.cells[q] === 'gate' && gatesClosed(law, flags));
}

/** Клетка посадки: звезда, x/y, кнопка, проверка обещаний. Возвращает проигрыш по обещанию. */
function land(map: VMap, law: VLaw, s: VState, events: string[]): boolean {
  const c = map.cells[s.at];
  if (c === 'star' && s.left & (1 << s.at)) { s.left &= ~(1 << s.at); events.push('star'); }
  if (c === 'button' && !(s.flags & BUTTON)) { s.flags |= BUTTON; events.push('button'); }
  if (law.kind === 'promise') {
    if (c === 'x') {
      if (law.type === 'avoid-x' || (law.type === 'y-then-x' && !(s.flags & SEEN_Y))) return true;
      if (!(s.flags & SEEN_X)) events.push('x');
      s.flags |= SEEN_X;
    }
    if (c === 'y') {
      if (law.type === 'avoid-y' || (law.type === 'x-then-y' && !(s.flags & SEEN_X))) return true;
      if (!(s.flags & SEEN_Y)) events.push('y');
      s.flags |= SEEN_Y;
    }
    if (c === 'goal' && law.type === 'x-before-goal' && !(s.flags & SEEN_X)) return true;
  } else {
    if (c === 'x' && !(s.flags & SEEN_X)) { s.flags |= SEEN_X; events.push('x'); }
    if (c === 'y' && !(s.flags & SEEN_Y)) { s.flags |= SEEN_Y; events.push('y'); }
  }
  return false;
}

function promiseKept(law: VLaw, flags: number) {
  if (law.kind !== 'promise') return true;
  switch (law.type) {
    case 'x-before-goal': return Boolean(flags & SEEN_X);
    case 'avoid-x': return !(flags & SEEN_X);
    case 'avoid-y': return !(flags & SEEN_Y);
    case 'x-then-y':
    case 'y-then-x': return (flags & (SEEN_X | SEEN_Y)) === (SEEN_X | SEEN_Y);
  }
}

export function isWon(map: VMap, law: VLaw, s: VState) {
  return map.cells[s.at] === 'goal' && s.left === 0 && promiseKept(law, s.flags);
}

/** Ход 0↑ 1→ 2↓ 3←. Упёрся в стену — ход не принимается и не тратится. */
export function step(map: VMap, law: VLaw, state: VState, dir: number): VStep {
  const same = (extra: Partial<VStep>): VStep => ({ state, valid: false, dead: false, won: false, reason: null, events: [], ...extra });
  if (isWon(map, law, state)) return same({ won: true, events: ['done'] });
  if (state.moves >= map.limit) return same({ dead: true, reason: 'limit', events: ['limit'] });
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return same({ events: ['invalid'] });
  const first = near(state.at, dir);
  if (blocked(map, law, state.flags, first)) return same({ events: ['blocked'] });
  const s: VState = { ...state, moves: state.moves + 1 };
  const events: string[] = [];
  const active = law.kind === 'rule' && Boolean(state.flags & FIRED);
  // Перемещение: шаг, а при сработавшем «скользко» — до упора.
  s.at = first;
  if (land(map, law, s, events)) return { state: s, valid: true, dead: true, won: false, reason: 'promise', events: [...events, 'promise-broken'] };
  if (active && law.kind === 'rule' && law.then === 'slide') {
    for (let q = near(s.at, dir); !blocked(map, law, s.flags, q); q = near(s.at, dir)) {
      s.at = q;
      if (land(map, law, s, events)) return { state: s, valid: true, dead: true, won: false, reason: 'promise', events };
    }
    events.push('slide');
  }
  // Дошёл до цели со всеми звёздами — победа сразу, ветер уже не сдувает.
  if (isWon(map, law, s)) return { state: s, valid: true, dead: false, won: true, reason: null, events: [...events, 'won'] };
  // Ветер после хода: сдвиг на одну клетку, если свободно.
  if (active && law.kind === 'rule' && (law.then === 'wind-east' || law.then === 'wind-west')) {
    const q = near(s.at, law.then === 'wind-east' ? 1 : 3);
    if (!blocked(map, law, s.flags, q)) {
      s.at = q;
      events.push('wind');
      land(map, law, s, events);
    }
  }
  // Условие проверяется после хода; эффект действует со следующего хода. Срабатывает один раз.
  if (law.kind === 'rule' && !(s.flags & FIRED)) {
    const fire = law.when === 'first-star' ? starCount(map, s.left) >= 1 :
      law.when === 'stars-2' ? starCount(map, s.left) >= 2 : Boolean(s.flags & BUTTON);
    if (fire) { s.flags |= FIRED; events.push('rule'); }
  }
  const won = isWon(map, law, s);
  if (won) events.push('won');
  const out = !won && s.moves >= map.limit;
  return { state: s, valid: true, dead: out, won, reason: out ? 'limit' : null, events };
}

export const stateKey = (s: VState) => s.at + ':' + s.left + ':' + s.flags;

/** Кратчайшее решение BFS с ограничением по числу состояний и глубине. */
export function solve(map: VMap, law: VLaw, from: VState = initialState(map), limits = { states: 20_000, depth: map.limit }): number[] | null {
  const depth = Math.min(limits.depth, map.limit - from.moves);
  if (isWon(map, law, from)) return [];
  const queue: [VState, number[]][] = [[from, []]];
  const seen = new Set([stateKey(from)]);
  for (let i = 0; i < queue.length && seen.size <= limits.states; i++) {
    const [s, path] = queue[i];
    if (path.length >= depth) continue;
    for (let d = 0; d < 4; d++) {
      const r = step(map, law, s, d);
      if (!r.valid || (r.dead && !r.won)) continue;
      const next = [...path, d];
      if (r.won) return next;
      const k = stateKey(r.state);
      if (!seen.has(k)) { seen.add(k); queue.push([r.state, next]); }
    }
  }
  return null;
}

export function replay(map: VMap, law: VLaw, path: readonly number[]) {
  let s = initialState(map);
  const trace: { dir: number; at: number; events: string[] }[] = [];
  for (const d of path) {
    const r = step(map, law, s, d);
    trace.push({ dir: d, at: r.state.at, events: r.events });
    s = r.state;
    if (r.dead || r.won || !r.valid) return { win: r.won, dead: r.dead, reason: r.reason, trace, state: s };
  }
  return { win: isWon(map, law, s), dead: false, reason: null, trace, state: s };
}
