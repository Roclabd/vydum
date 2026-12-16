// Движок act1: детерминированные правила взаимодействий. Одно и то же для клиента, сервера и проверки.
// Поле 5×5, ход — стрелка 0↑ 1→ 2↓ 3←. Движение: walk (шаг / прыжок через клетку) и slide (до преграды / до двух клеток).
// Опубликованные levelId опираются на эти правила: менять смысл нельзя, только добавлять новые клетки.
import { ACT_INFO, FLY_TURNS, GROW_TURNS, type Act, type ActCell, type ActEvent, type ActMode, type ActState, type Hold } from './rules.ts';

export interface ActWorld {
  act: Act;
  mode: ActMode;
  cells: readonly ActCell[];
  start: ActState;
  /**
   * Проверка необходимости: взаимодействие выключено (спящие не просыпаются, снежки/доски не берутся, рычаг, гриб,
   * выключатель и течение не работают, сторожа не замечают, семечки не растут, шарик не поднимает).
   */
  off?: boolean;
}

export interface ActStepResult {
  state: ActState;
  /** Проигрыш на этом ходу: разбудил, упал в воду, попал под свет. */
  dead: boolean;
  /** Клетки, по которым прошёл герой, по порядку (для анимации). */
  trail: number[];
  /** Куда долетел снежок (-1, если броска не было). */
  shot: number;
  events: ActEvent[];
}

const N = 25;
const DIRS = [-5, 1, 5, -1];
const bit = (p: number) => 1 << p;

/** Сосед по направлению 0↑ 1→ 2↓ 3← или -1 за краем. */
export function at(p: number, d: number): number {
  if (p < 0) return -1;
  const q = p + DIRS[d];
  return q < 0 || q >= N || Math.abs((q % 5) - (p % 5)) > 1 ? -1 : q;
}

const PICK: Partial<Record<ActCell, Hold>> = { gift: 1, plank: 2, ball: 3, seed: 4, toy1: 5, toy2: 6, toy3: 7 };
/** Коробка «Уборки» и игрушка, которую она ждёт. */
const BOX: Partial<Record<ActCell, Hold>> = { box1: 5, box2: 6, box3: 7 };
const CANVAS: Partial<Record<ActCell, 1 | 2 | 3>> = { canvas1: 1, canvas2: 2, canvas3: 3 };
const PAINT: Partial<Record<ActCell, 1 | 2 | 3>> = { paint1: 1, paint2: 2, paint3: 3 };
const FLOW: Partial<Record<ActCell, number>> = { flowU: 0, flowR: 1, flowD: 2, flowL: 3 };

const routeCache = new WeakMap<readonly ActCell[], { routes: number[][]; period: number }>();
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * Обходы сторожей. Сторож ходит туда-сюда по своему ряду (guardH, сначала вправо) или столбцу (guardV, сначала вниз)
 * между стенами и краями поля. routes[i][k] — клетка сторожа i на ходу k; period — общий круг всех сторожей.
 */
export function guardRoutes(cells: readonly ActCell[]): { routes: number[][]; period: number } {
  const cached = routeCache.get(cells);
  if (cached) return cached;
  const routes: number[][] = [];
  cells.forEach((c, p) => {
    if (c !== 'guardH' && c !== 'guardV') return;
    const [fwd, back] = c === 'guardH' ? [1, 3] : [2, 0];
    let first = p;
    while (at(first, back) >= 0 && cells[at(first, back)] !== 'wall') first = at(first, back);
    const seg = [first];
    for (let q = at(first, fwd); q >= 0 && cells[q] !== 'wall'; q = at(q, fwd)) seg.push(q);
    const cycle = seg.length < 2 ? seg : [...seg, ...seg.slice(1, -1).reverse()];
    const i = seg.indexOf(p);
    routes.push([...cycle.slice(i), ...cycle.slice(0, i)]);
  });
  const period = routes.reduce((l, r) => (l * r.length) / gcd(l, r.length), 1);
  const out = { routes, period };
  routeCache.set(cells, out);
  return out;
}

/** Клетки сторожей на ходу k. */
export const guardsAt = (cells: readonly ActCell[], k: number) => guardRoutes(cells).routes.map((r) => r[k % r.length]);

export const won = (s: ActState) => s.left === 0 && s.wait === 0 && s.fol.length === 0;

export const cloneState = (s: ActState): ActState => (s.sprout ? { ...s, fol: [...s.fol], sprout: [...s.sprout] } : { ...s, fol: [...s.fol] });

/** Можно ли стоять на клетке q без мостика и полёта (вода без мостика — нет). */
const dry = (c: ActCell, s: ActState, q: number) => c !== 'water' || (s.bridge & bit(q)) !== 0;

/** Закрыта ли клетка-дверь при текущем положении рычага. */
const closed = (c: ActCell, door: 0 | 1) => (c === 'door' && door === 0) || (c === 'gate' && door === 1);

/** Освещённые клетки: лучи ламп по четырём сторонам до первой преграды. */
export function litMask(w: ActWorld, s: ActState): number {
  if (s.dark) return 0;
  let m = 0;
  for (let p = 0; p < N; p++) {
    if (w.cells[p] !== 'lamp') continue;
    for (let d = 0; d < 4; d++) {
      for (let q = at(p, d); q >= 0; q = at(q, d)) {
        const c = w.cells[q];
        if (c === 'wall' || c === 'lamp' || c === 'sleeper' || c === 'friend' || BOX[c] || closed(c, s.door) || s.rocks & bit(q)) break;
        m |= bit(q);
      }
    }
  }
  return m;
}

/** Клетка занята существом, стеной, закрытой дверью или камнем (для героя без учёта роста). */
function solid(w: ActWorld, s: ActState, q: number): boolean {
  const c = w.cells[q];
  return c === 'wall' || c === 'sleeper' || c === 'friend' || c === 'lamp' || BOX[c] !== undefined || closed(c, s.door)
    || (s.rocks & bit(q)) !== 0 || (s.wait & bit(q)) !== 0 || s.fol.includes(q);
}

/** Может ли малыш встать на клетку (он маленький, пролезает в щель, но не плавает). */
const pupCan = (w: ActWorld, s: ActState, q: number) =>
  q >= 0 && !solid(w, s, q) && !(w.cells[q] === 'water' && !(s.bridge & bit(q)));

/** Камень можно сдвинуть только на свободный пол или коврик. */
const rockCan = (w: ActWorld, s: ActState, q: number) =>
  q >= 0 && ['', 'rug', 'rock', 'pup'].includes(w.cells[q]) && !solid(w, s, q) && q !== s.a;

/** Первая цель снежка по прямой: несобранная звезда, рычаг или выключатель. -1, если на линии преграда или пусто. */
export function aim(w: ActWorld, s: ActState, d: number): number {
  for (let q = at(s.a, d); q >= 0; q = at(q, d)) {
    const c = w.cells[q];
    if (c === 'star' && s.left & bit(q)) return q;
    if (c === 'lever' || c === 'switch') return q;
    if (solid(w, s, q)) return -1;
  }
  return -1;
}

export function step(w: ActWorld, s: ActState, action: number, law: number): ActStepResult {
  const t = cloneState(s), c = w.cells, ev = new Set<ActEvent>(), trail: number[] = [];
  let dead = false, shot = -1;
  const result = (): ActStepResult => ({ state: t, dead, trail, shot, events: [...ev] });
  if (!Number.isInteger(action) || action < 0 || action > 3) return result();
  const off = w.off === true;
  const before = s.a;

  /** Ростки растут каждый ход, кроме хода посадки; выросший цветок выполняет цель грядки. */
  const grow = () => {
    if (!t.sprout?.length || dead || (off && w.act === 'plant')) return;
    const next: number[] = [];
    for (const v of t.sprout) {
      const p = v >> 2, left = v & 3;
      if (planted === p) { next.push(v); continue; }
      if (left > 1) next.push(p * 4 + left - 1);
      else { t.left &= ~bit(p); ev.add('bloom'); }
    }
    if (next.length) t.sprout = next; else delete t.sprout;
  };
  let planted = -1;
  let lifted = false;

  /** Полёт на шарике убывает каждый ход, кроме хода взлёта. Кончился над водой — плюх. */
  const land = () => {
    if (!t.air || dead || lifted) return;
    if (t.air > 1) { t.air -= 1; return; }
    delete t.air; ev.add('land');
    if (!dry(c[t.a], t, t.a)) { dead = true; ev.add('splash'); }
  };

  /** Конец хода: ростки растут, сторожа делают шаг. Заметил тот, на чьей клетке герой, кто смотрит на клетку героя или с кем герой разминулся. */
  const finish = (): ActStepResult => {
    grow();
    land();
    const { routes, period } = guardRoutes(c);
    if (!routes.length) return result();
    const k = s.tick ?? 0;
    t.tick = (k + 1) % period;
    if (dead || (off && w.act === 'hide')) return result();
    for (const r of routes) {
      const old = r[k % r.length], now = r[(k + 1) % r.length], ahead = r[(k + 2) % r.length];
      const seen = t.a === now || (r.length > 1 && t.a === ahead) || (t.a === old && before === now);
      if (!seen) continue;
      if (c[t.a] === 'bush') ev.add('hidden');
      else { dead = true; ev.add('caught'); break; }
    }
    return result();
  };

  /** Течение несёт героя по стрелкам, пока он на воде с течением (не больше 25 клеток). Течение заканчивает ход. */
  const drift = () => {
    for (let k = 0; k < N && !dead; k++) {
      const d = FLOW[c[t.a]];
      if (d === undefined || t.air || (off && w.act === 'swim')) return;
      const from = t.a, r = enter(at(from, d), d, [from]);
      if (r === 'block') return;
      ev.add('drift');
      if (r !== 'move') return;
    }
  };

  const toggle = (q: number) => {
    if (c[q] === 'lever' && !(off && w.act === 'lever')) { t.door = t.door ? 0 : 1; ev.add('door'); }
    if (c[q] === 'switch' && !(off && w.act === 'light')) { t.dark = t.dark ? 0 : 1; ev.add('lit'); }
  };

  // Снежок в лапах и цель на линии стрелки: бросок вместо шага.
  if (t.hold === 3) {
    const target = aim(w, t, action);
    if (target >= 0) {
      t.hold = 0; shot = target; ev.add('throw'); ev.add('hit');
      if (c[target] === 'star') { t.left &= ~bit(target); ev.add('star'); } else toggle(target);
      if (!t.dark && litMask(w, t) & bit(t.a)) { dead = true; ev.add('seen'); }
      return finish();
    }
  }

  /** Малыши переходят по следу героя. Если не могут встать на клетку следа — отстают и снова ждут. */
  const follow = (passed: number[]) => {
    if (!t.fol.length) return;
    if (passed.some((q) => !pupCan(w, t, q) && !t.fol.includes(q))) {
      for (const p of t.fol) t.wait |= bit(p);
      t.fol = []; ev.add('lost');
      return;
    }
    t.fol = [...passed, ...t.fol].slice(0, t.fol.length);
    const kept = t.fol.filter((p) => c[p] !== 'home');
    if (kept.length !== t.fol.length) { ev.add('home'); t.fol = kept; }
  };

  /** Герой встал на клетку q: вещи, рычаги, краска, затем проверки света и сна. */
  const arrive = (q: number, passed: number[]) => {
    t.a = q; trail.push(q);
    follow(passed);
    const cell = c[q];
    if (cell === 'soil') {
      // Пока растёт — наступать нельзя. Пустая грядка и семечко в лапах — посадка.
      if (t.sprout?.some((v) => v >> 2 === q)) { dead = true; ev.add('trample'); return; }
      if (t.hold === 4 && t.left & bit(q)) {
        t.hold = 0; planted = q; ev.add('plant');
        t.sprout = [...(t.sprout ?? []), q * 4 + GROW_TURNS].sort((x, y) => x - y);
      }
    }
    if (cell === 'star' && t.left & bit(q)) { t.left &= ~bit(q); ev.add('star'); }
    if (cell === 'balloon' && !(t.used & bit(q)) && !(off && w.act === 'fly')) {
      t.used |= bit(q); t.air = FLY_TURNS; lifted = true; ev.add('lift');
    }
    const pick = PICK[cell];
    if (pick && !(t.used & bit(q)) && t.hold === 0
      && !(off && ((w.act === 'throw' && pick === 3) || (w.act === 'bridge' && pick === 2)))) {
      t.hold = pick; t.used |= bit(q); ev.add('picked');
    }
    toggle(q);
    if (cell === 'mushroom' && !(off && w.act === 'shape')) { t.form = t.form ? 0 : 1; ev.add(t.form ? 'grow' : 'shrink'); }
    const paint = PAINT[cell];
    if (paint) { t.brush = paint; ev.add('brush'); }
    const want = CANVAS[cell];
    if (want && t.brush) {
      if (t.brush === want) t.left &= ~bit(q); else t.left |= bit(q);
      ev.add('paint');
    }
    if (litMask(w, t) & bit(q)) { dead = true; ev.add('seen'); return; }
    if (!(off && w.act === 'sleep')) {
      for (let d = 0; d < 4; d++) {
        const n = at(q, d);
        if (n >= 0 && c[n] === 'sleeper') {
          if (cell === 'rug') ev.add('tiptoe');
          else { dead = true; ev.add('woke'); return; }
        }
      }
    }
  };

  /** Попытка войти в соседнюю клетку q по направлению d. passed — клетки следа для малышей. */
  const enter = (q: number, d: number, passed: number[]): 'block' | 'move' | 'stop' | 'dead' => {
    if (q < 0) return 'block';
    if (t.rocks & bit(q)) {
      const r = at(q, d);
      if (t.form !== 1 || !rockCan(w, t, r)) return 'block';
      t.rocks = (t.rocks & ~bit(q)) | bit(r); ev.add('push');
      arrive(q, passed);
      return dead ? 'dead' : 'stop';
    }
    if (solid(w, t, q) || (c[q] === 'gap' && t.form === 1)) return 'block';
    if (c[q] === 'water' && !(t.bridge & bit(q)) && !t.air) {
      if (t.hold !== 2) { t.a = q; trail.push(q); dead = true; ev.add('splash'); return 'dead'; }
      t.bridge |= bit(q); t.hold = 0; ev.add('bridge');
    }
    arrive(q, passed);
    return dead ? 'dead' : 'move';
  };

  /** Упёрся в клетку q: отдать гостинец, положить игрушку в коробку, позвать малыша, разбудить спящего. */
  const bump = (q: number) => {
    if (q < 0) return;
    const box = BOX[c[q]];
    if (c[q] === 'friend' && t.hold === 1 && t.left & bit(q)) { t.left &= ~bit(q); t.hold = 0; ev.add('gave'); }
    else if (box && t.hold >= 5) {
      // Коробка берёт одну игрушку своего цвета; полная коробка и чужой цвет — игрушка остаётся в лапах.
      if (t.hold === box && t.left & bit(q)) { t.left &= ~bit(q); t.hold = 0; ev.add('sort'); } else ev.add('wrong');
    }
    else if (t.wait & bit(q)) { t.wait &= ~bit(q); t.fol = [q, ...t.fol]; ev.add('follows'); }
    else if (c[q] === 'sleeper' && !(off && w.act === 'sleep')) { dead = true; ev.add('woke'); }
  };

  const d = action;
  if (w.mode === 'walk' && law === 1) {
    // Прыжок через клетку: середина не затрагивается. Если приземлиться нельзя — обычный шаг.
    const mid = at(t.a, d), end = at(mid, d), from = t.a;
    if (mid < 0) return finish();
    if (end >= 0) {
      const probe = cloneState(t);
      const r = enter(end, d, [mid, from]);
      if (r !== 'block') { if (r === 'move') drift(); return finish(); }
      Object.assign(t, probe);
    }
    const r = enter(mid, d, [from]);
    if (r === 'block') bump(mid);
    else if (r === 'move') drift();
    return finish();
  }
  let n = w.mode === 'slide' ? (law ? 2 : N) : 1;
  while (n-- > 0) {
    const from = t.a, q = at(from, d);
    const r = enter(q, d, [from]);
    if (r === 'block') { bump(q); break; }
    if (r !== 'move') break;
    if (FLOW[c[t.a]] !== undefined && !t.air && !(off && w.act === 'swim')) { drift(); break; }
    if (c[t.a] === 'bush') break; // в кустах скольжение заканчивается: герой спрятался
  }
  return finish();
}

export const actActions = () => [0, 1, 2, 3];

export const stateKey = (s: ActState) =>
  s.a + ',' + s.left + ',' + s.hold + ',' + s.used + ',' + s.bridge + ',' + s.door + s.dark + s.form + ',' + s.rocks
  + ',' + s.fol.join('.') + ',' + s.wait + ',' + s.brush + ',' + (s.tick ?? 0) + (s.sprout ? ',' + s.sprout.join('.') : '') + (s.air ? ',f' + s.air : '');

export interface SolveLimits { states: number; depth: number }
export const DEFAULT_LIMITS: SolveLimits = { states: 60000, depth: 40 };

/** Поиск в ширину: кратчайшее решение или undefined в пределах лимитов. */
export function solve(w: ActWorld, law: number, from: ActState = w.start, limits: SolveLimits = DEFAULT_LIMITS): number[] | undefined {
  if (won(from)) return [];
  const q: [ActState, number[]][] = [[from, []]], seen = new Set<string>([stateKey(from)]);
  for (let i = 0; i < q.length && seen.size < limits.states; i++) {
    const [s, path] = q[i];
    if (path.length >= limits.depth) break;
    for (const a of actActions()) {
      const { state: t, dead } = step(w, s, a, law);
      if (dead) continue;
      if (won(t)) return [...path, a];
      const id = stateKey(t);
      if (!seen.has(id)) { seen.add(id); q.push([t, [...path, a]]); }
    }
  }
  return undefined;
}

export function replay(w: ActWorld, path: readonly number[], law: number) {
  let s = w.start;
  const events = new Set<ActEvent>();
  let dead = false;
  for (const a of path) {
    const r = step(w, s, a, law);
    r.events.forEach((e) => events.add(e));
    if (r.dead) { dead = true; break; }
    s = r.state;
    if (won(s)) break;
  }
  return { win: !dead && won(s), dead, events: [...events], state: s };
}

/** Взаимодействия, где выключение должно менять игру (у остальных цель сама требует взаимодействия). */
const ABLATE: readonly Act[] = ['sleep', 'throw', 'lever', 'bridge', 'shape', 'light', 'swim', 'hide', 'plant', 'fly'];

/**
 * Поле годится, если:
 * - у обоих законов есть решение длиной ≥3, и решение одного закона проигрывает при другом;
 * - на обоих победных путях срабатывает главное событие взаимодействия;
 * - без взаимодействия кратчайшее решение другое или его нет (взаимодействие нужно для победы).
 */
export function certify(w: ActWorld, limits: SolveLimits = DEFAULT_LIMITS): { paths: [number[], number[]]; limit: number } | null {
  const paths = [solve(w, 0, w.start, limits), solve(w, 1, w.start, limits)];
  if (paths.some((p, i) => !p || p.length < 3 || replay(w, p, 1 - i).win)) return null;
  const ok = paths as [number[], number[]];
  const key = ACT_INFO[w.act][2];
  if (!ok.every((p, i) => replay(w, p, i).events.includes(key))) return null;
  if (ABLATE.includes(w.act)) {
    const off = { ...w, off: true };
    for (let law = 0; law < 2; law++) {
      const p = solve(off, law, off.start, limits);
      if (p && p.length === ok[law].length) return null;
    }
  }
  return { paths: ok, limit: Math.max(...ok.map((p) => p.length)) + 1 };
}
