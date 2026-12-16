import { isStarfall, starfallStep } from './starfall.ts';
// Детерминированная симуляция v6 с фиксированным шагом (TICK_MS). Целые числа, порядок обработки — порядок правил
// и объектов в данных. Одинаковая траектория пальца даёт одинаковый итог на сервере, в тестах и в браузере.
import { V6_LIMITS, type GameV6, type Kind, type V6Effect, type V6Event, type V6Condition, type V6Rule, type Var } from './contract.ts';

export interface SimObject { id: string; kind: Kind; x: number; y: number; vars: Partial<Record<Var, number>> }
export interface SimState {
  tick: number;
  /** Клетка героя (y * w + x). */
  hero: number;
  down: boolean;
  /** Индекс героя в objects. */
  heroIndex: number;
  objects: SimObject[];
  won: boolean;
  moves?: number;
  /** Ошибка игры: слишком много событий за такт. После неё такты не идут. */
  error: null | 'overflow' | 'limit';
}

/** Ввод одного такта: над какой клеткой палец (null — палец не на экране) и нажат ли. */
export interface TickInput { cell: number | null; down: boolean }
/** Траектория: отрезки «с такта from держать такой ввод». Отрезки по возрастанию from. */
export type Trajectory = readonly { from: number; cell: number | null; down: boolean }[];

export interface Fired { rule: string; obj: string }
export interface TickResult { state: SimState; fired: Fired[]; became: { obj: string; kind: Kind }[] }

const clamp = (n: number) => Math.max(0, Math.min(V6_LIMITS.value, n));

export function startState(g: GameV6): SimState {
  const objects = g.world.objects.map((o) => ({ id: o.id, kind: o.kind, x: o.x, y: o.y, vars: { ...(o.vars ?? {}) } }));
  const heroIndex = objects.findIndex((o) => o.kind === 'hero');
  const h = objects[heroIndex];
  return { tick: 0, hero: h.y * g.world.w + h.x, down: false, heroIndex, objects, won: false, error: null };
}

export const cloneState = (s: SimState): SimState => ({ ...s, objects: s.objects.map((o) => ({ ...o, vars: { ...o.vars } })) });

/** Объект (не герой) в клетке или -1. */
function objectAt(g: GameV6, s: SimState, cell: number): number {
  const x = cell % g.world.w, y = Math.floor(cell / g.world.w);
  return s.objects.findIndex((o, i) => i !== s.heroIndex && o.x === x && o.y === y);
}

function targets(s: SimState, subject: number, to: V6Effect['to']): number[] {
  const want = (i: number) => !to.kinds || to.kinds.includes(s.objects[i].kind);
  if (to.rel === 'self') return want(subject) ? [subject] : [];
  if (to.rel === 'hero') return want(s.heroIndex) ? [s.heroIndex] : [];
  const o = s.objects[subject];
  const out: number[] = [];
  s.objects.forEach((n, i) => {
    if (i !== s.heroIndex && i !== subject && Math.abs(n.x - o.x) + Math.abs(n.y - o.y) === 1 && want(i)) out.push(i);
  });
  return out;
}

const test = (a: number, op: string, b: number) =>
  op === '<' ? a < b : op === '<=' ? a <= b : op === '==' ? a === b : op === '>=' ? a >= b : a > b;

interface Pending { rule: number; subject: number }

/** Левая часть условия: переменная объекта или расстояние до героя (с диагональю). */
function conditionValue(s: SimState, subject: number, c: V6Condition): number {
  if ('dist' in c) {
    const a = s.objects[subject], h = s.objects[s.heroIndex];
    return Math.max(Math.abs(a.x - h.x), Math.abs(a.y - h.y));
  }
  return s.objects[c.of === 'hero' ? s.heroIndex : subject].vars[c.var] ?? 0;
}

/**
 * Один такт. Корневые события (касание, вход, удержание, таймер) → правила → изменения → производные события
 * (переход порога, смена вида) следующего раунда. Раундов не больше V6_LIMITS.chain + 1.
 */
export function tick(g: GameV6, prev: SimState, input: TickInput): TickResult {
  const s = cloneState(prev);
  const fired: Fired[] = [];
  const became: { obj: string; kind: Kind }[] = [];
  if (s.won || s.error) return { state: s, fired, became };
  const was = s.hero, wasDown = s.down;
  let under: number;
  if (g.world.walk) under = walkStep(g, s, input);
  else {
    if (input.cell !== null) {
      s.hero = input.cell;
      const h = s.objects[s.heroIndex];
      h.x = input.cell % g.world.w;
      h.y = Math.floor(input.cell / g.world.w);
    }
    under = objectAt(g, s, s.hero);
  }
  if (g.world.walk && isStarfall(g)) starfallStep(g,prev,s);
  s.down = input.cell !== null && input.down;
  // Вход — всегда про клетку героя; касание и удержание в пешем режиме — про клетку пальца рядом с героем.
  const entered = g.world.walk ? objectAt(g, s, s.hero) : under;
  const has = (ev: { kinds: readonly Kind[] }, i: number) => i >= 0 && ev.kinds.includes(s.objects[i].kind);

  let queue: Pending[] = [];
  g.rules.forEach((r, ri) => {
    const ev = r.when;
    if (ev.on === 'tap' && s.down && !wasDown && has(ev, under)) queue.push({ rule: ri, subject: under });
    else if (ev.on === 'enter' && s.hero !== was && has(ev, entered)) queue.push({ rule: ri, subject: entered });
    else if (ev.on === 'hold' && s.down && has(ev, under)) queue.push({ rule: ri, subject: under });
    else if (ev.on === 'tick' && s.tick % ev.every === 0) s.objects.forEach((_, i) => { if (has(ev, i)) queue.push({ rule: ri, subject: i }); });
  });

  let total = 0;
  for (let round = 0; queue.length && round <= V6_LIMITS.chain; round++) {
    const nextQueue: Pending[] = [];
    for (const p of queue) {
      if (++total > V6_LIMITS.eventsPerTick) { s.error = 'overflow'; return { state: s, fired, became }; }
      const r: V6Rule = g.rules[p.rule];
      const ok = (r.if ?? []).every((c) => test(conditionValue(s, p.subject, c), c.op, c.value));
      if (!ok) continue;
      fired.push({ rule: r.id, obj: s.objects[p.subject].id });
      for (const e of r.then) {
        for (const t of targets(s, p.subject, e.to)) {
          const o = s.objects[t];
          if (e.do === 'step') {
            if (t !== s.heroIndex) (e.toward === 'away' ? fleeObject : stepObject)(g, s, t);
            continue;
          }
          if (e.do === 'become') {
            if (o.kind === e.kind || t === s.heroIndex) continue;
            o.kind = e.kind;
            became.push({ obj: o.id, kind: e.kind });
            g.rules.forEach((l, li) => { if (l.when.on === 'become' && l.when.kinds.includes(e.kind)) nextQueue.push({ rule: li, subject: t }); });
            continue;
          }
          const before = o.vars[e.var] ?? 0;
          const after = e.do === 'turn' ? e.next[before]?.[s.objects[p.subject].x] ?? before
            : clamp(e.do === 'add' ? before + e.value : e.do === 'set' ? e.value : Math.max(before, e.value));
          if (after === before) continue;
          o.vars[e.var] = after;
          g.rules.forEach((l, li) => {
            const ev: V6Event = l.when;
            if (ev.on === 'reach' && ev.var === e.var && before < ev.gte && after >= ev.gte && ev.kinds.includes(o.kind)) nextQueue.push({ rule: li, subject: t });
          });
        }
      }
    }
    queue = nextQueue;
  }
  s.tick++;
  s.won = goalMet(g, s);
  if (g.limit?.by === 'moves' && s.down && !wasDown && has({ kinds: ['stone'] }, under))
    s.moves = (s.moves ?? 0) + 1;
  if (!s.won && g.limit && (g.limit.by === 'moves' ? s.moves ?? 0 : s.tick) >= g.limit.max) s.error = 'limit';
  return { state: s, fired, became };
}

/** Клетка проходима в пешем режиме: в ней нет объекта твёрдого вида (объекты могут стоять на льду или мосту). */
export function passable(g: GameV6, s: SimState, cell: number): boolean {
  const x = cell % g.world.w, y = Math.floor(cell / g.world.w);
  return !s.objects.some((o, i) => i !== s.heroIndex && o.x === x && o.y === y && g.world.walk!.solid.includes(o.kind));
}

/**
 * Шаг объекта к герою (эффект step): в соседнюю с героем клетку кратчайшим путём, клетку героя не занимает и не
 * встаёт туда, где уже стоит объект того же вида. Если такой объект для героя не твёрдый, герой проходит сквозь стаю.
 */
function stepObject(g: GameV6, s: SimState, i: number): void {
  const o = s.objects[i];
  const from = o.y * g.world.w + o.x;
  const goals = new Set(around(g, s.hero).filter((c) => passable(g, s, c) && !s.objects.some((p, j) => j !== i && p.kind === o.kind && p.y * g.world.w + p.x === c)));
  if (around(g, s.hero).includes(from) || !goals.size) return;
  // Поиск от клетки объекта: временно ставим «героя» в эту клетку — stepToward ищет путь от s.hero.
  const hero = s.hero;
  s.hero = from;
  // Не в клетку героя и не туда, где уже стоит объект того же вида: стая не сливается в одну клетку.
  const blocked = (c: number) => c === hero || s.objects.some((p, j) => j !== i && p.kind === o.kind && p.y * g.world.w + p.x === c);
  const step = stepTowardAvoid(g, s, goals, blocked);
  s.hero = hero;
  if (step === undefined) return;
  o.x = step % g.world.w;
  o.y = Math.floor(step / g.world.w);
}

/**
 * Шаг объекта от героя (эффект step с toward 'away', отгон стаи): в соседнюю проходимую клетку, где квадрат
 * расстояния до героя больше всего и больше нынешнего. Так от пастуха сзади объект идёт прямо вперёд, а не вбок.
 * При равенстве — первая клетка в постоянном порядке соседей. Не встаёт в клетку героя и к объекту своего вида;
 * зажатый в угол объект стоит.
 */
function fleeObject(g: GameV6, s: SimState, i: number): void {
  const o = s.objects[i];
  const w = g.world.w;
  const h = s.objects[s.heroIndex];
  const far = (c: number) => (c % w - h.x) ** 2 + (Math.floor(c / w) - h.y) ** 2;
  let best = o.y * w + o.x;
  let bestFar = far(best);
  for (const c of around(g, best)) {
    if (c === s.hero || !passable(g, s, c) || s.objects.some((p, j) => j !== i && p.kind === o.kind && p.y * w + p.x === c)) continue;
    const d = far(c);
    if (d > bestFar) { best = c; bestFar = d; }
  }
  o.x = best % w;
  o.y = Math.floor(best / w);
}

/** Соседи клетки по сетке в постоянном порядке: вверх, влево, вправо, вниз. */
export function around(g: GameV6, cell: number): number[] {
  const { w, h } = g.world;
  const x = cell % w, y = Math.floor(cell / w);
  const out: number[] = [];
  if (y > 0) out.push(cell - w);
  if (x > 0) out.push(cell - 1);
  if (x < w - 1) out.push(cell + 1);
  if (y < h - 1) out.push(cell + w);
  return out;
}

/**
 * Первый шаг кратчайшего пути от героя к одной из клеток goals по проходимым клеткам (поиск в ширину, порядок
 * соседей постоянный — путь одинаков везде). undefined — пути нет или герой уже в цели.
 */
export function stepToward(g: GameV6, s: SimState, goals: ReadonlySet<number>): number | undefined {
  return stepTowardAvoid(g, s, goals, () => false);
}

function stepTowardAvoid(g: GameV6, s: SimState, goals: ReadonlySet<number>, avoid: (c: number) => boolean): number | undefined {
  if (goals.has(s.hero)) return undefined;
  const prev = new Map<number, number>([[s.hero, -1]]);
  let frontier = [s.hero];
  while (frontier.length) {
    const next: number[] = [];
    for (const c of frontier) {
      for (const n of around(g, c)) {
        if (prev.has(n) || !passable(g, s, n) || avoid(n)) continue;
        prev.set(n, c);
        if (goals.has(n)) {
          let cur = n;
          while (prev.get(cur) !== s.hero) cur = prev.get(cur)!;
          return cur;
        }
        next.push(n);
      }
    }
    frontier = next;
  }
  return undefined;
}

/**
 * Пешее перемещение (v6.1). Палец над героем или над соседней клеткой с твёрдым объектом — действие (касание,
 * удержание) с этим объектом, герой стоит. Иначе раз в every тактов герой делает шаг к пальцу: в саму клетку, если
 * она проходима, или к ближайшей проходимой клетке рядом с твёрдым объектом. Возвращает субъект касания или −1.
 */
function walkStep(g: GameV6, s: SimState, input: TickInput): number {
  if (input.cell === null) return -1;
  const target = input.cell;
  const near = target === s.hero || around(g, s.hero).includes(target);
  if (near && !passable(g, s, target)) return objectAt(g, s, target);
  if (s.tick % g.world.walk!.every === 0) {
    const goals = passable(g, s, target) ? new Set([target]) : new Set(around(g, target).filter((c) => passable(g, s, c)));
    const step = stepToward(g, s, goals);
    if (step !== undefined) {
      s.hero = step;
      const h = s.objects[s.heroIndex];
      h.x = step % g.world.w;
      h.y = Math.floor(step / g.world.w);
    }
  }
  return s.hero === target ? objectAt(g, s, target) : -1;
}

export function goalMet(g: GameV6, s: SimState): boolean {
  const goal = g.goal;
  if (goal.type === 'count') return s.objects.filter((o) => o.kind === goal.kind).length >= goal.atLeast;
  if (goal.type === 'reach') {
    const i = objectAt(g, s, s.hero);
    return i >= 0 && s.objects[i].kind === goal.kind;
  }
  return false;
}

/** Ввод такта t по траектории. После последнего отрезка — палец не на экране. */
export function inputAt(traj: Trajectory, t: number): TickInput {
  let cur: TickInput = { cell: null, down: false };
  for (const seg of traj) {
    if (seg.from > t) break;
    cur = { cell: seg.cell, down: seg.down };
  }
  return cur;
}

export interface RunResult { state: SimState; fired: Fired[]; became: { obj: string; kind: Kind; tick: number }[] }

/** Прогон траектории на ticks тактов (по умолчанию — до конца траектории и ещё секунда), до победы или ошибки. */
export function run(g: GameV6, traj: Trajectory, ticks?: number, from: SimState = startState(g)): RunResult {
  const end = Math.min(V6_LIMITS.ticks, ticks ?? (traj.length ? traj[traj.length - 1].from + 10 : 10));
  let s = from;
  const fired: Fired[] = [];
  const became: RunResult['became'] = [];
  while (s.tick < end && !s.won && !s.error) {
    const r = tick(g, s, inputAt(traj, s.tick));
    fired.push(...r.fired);
    for (const b of r.became) became.push({ ...b, tick: s.tick });
    s = r.state;
  }
  return { state: s, fired, became };
}

/** Удобная запись траектории: последовательность «держать над клеткой cell ticks тактов», между ними палец поднят на такт. */
export function holds(steps: readonly { cell: number; ticks: number }[]): { from: number; cell: number | null; down: boolean }[] {
  const out: { from: number; cell: number | null; down: boolean }[] = [];
  let t = 0;
  for (const st of steps) {
    out.push({ from: t, cell: st.cell, down: true });
    t += st.ticks;
    out.push({ from: t, cell: st.cell, down: false });
    t += 1;
  }
  return out;
}

/** Снимок состояния для сравнения версий: виды и переменные объектов. */
export const outcome = (s: SimState) => s.objects.map((o) => o.kind + ':' + VAR_KEYS(o.vars)).join('|') + (s.won ? '|won' : s.error ? '|' + s.error : '');
const VAR_KEYS = (v: Partial<Record<Var, number>>) => Object.keys(v).sort().map((k) => k + '=' + v[k as Var]).join(',');
