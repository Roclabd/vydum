// Решатель для игр с пешим перемещением (v6.1). Поиск по макрошагам «дойти до объекта и коснуться», «дойти и
// держать, пока что-то не изменится в руках», «дойти до клетки», «переждать до смены дня и ночи» — в порядке
// времени (Дейкстра по тактам), так первая найденная победа — самая быстрая из доступных макрошагам.
// Каждый макрошаг прогоняется общей симуляцией, поэтому сертификат — обычная траектория пальца, её можно
// воспроизвести на сервере и в браузере. ban запрещает правила: так проверяется, что есть второй маршрут
// (например, без льда — в обход).
import type { GameV6 } from '../v6/contract.ts';
import { around, passable, run, startState, stepToward, tick, type SimState, type Trajectory, type TickInput } from '../v6/sim.ts';
import { DAY } from './components.ts';

export type Act = 'tap' | 'hold' | 'go' | 'wait' | 'pause' | 'drive';
/** obj — индекс объекта для отгона (drive): дойти до клетки cell рядом с ним и идти на него, пока он отходит. */
export interface Step { act: Act; cell: number; obj?: number }
export interface WalkCertificate {
  steps: Step[];
  trajectory: Trajectory;
  /** Такт победы. */
  ticks: number;
  /** Какие правила сработали по пути (id без повторов, в порядке первого срабатывания). */
  rules: string[];
}

export interface SolveOptions {
  /** Правила, которые нельзя задействовать (например, «freeze» — найти путь без льда). */
  ban?: readonly string[];
  states?: number;
  from?: SimState;
  /** Без нижней оценки (чистая Дейкстра по тактам) — для проверки, что A* находит ту же длину. */
  blind?: boolean;
}

/** Самое долгое удержание и ожидание в одном макрошаге. */
const HOLD_MAX = 60;
const WALK_MAX = 200;
/** Короткая остановка: подождать, пока стая подтянется. */
const PAUSE = 6;
/** Отгон закончен, если овца столько тактов не сдвинулась (зажата или ушла из-под пастуха). */
const DRIVE_STUCK = 6;

/** Виды, которые ходят за героем (step к герою) и от него (step от героя). */
const movers = (g: GameV6, toward: 'hero' | 'away') =>
  new Set(g.rules.flatMap((r) => (r.then.some((e) => e.do === 'step' && e.toward === toward) ? r.when.kinds : [])));

interface Node { s: SimState; steps: Step[]; traj: { from: number; cell: number | null; down: boolean }[]; rules: string[] }

const phase = (g: GameV6, s: SimState) => (g.rules.some((r) => r.id === 'clock') ? ((s.objects[s.heroIndex].vars.heat ?? 0) < DAY ? 'd' : 'n') : '');

/** Ключ состояния: виды, клетки и переменные объектов (без часов героя), клетка героя и время суток. */
function key(g: GameV6, s: SimState): string {
  return s.objects.map((o, i) => o.kind + o.x + ',' + o.y + ':' + Object.entries(o.vars).filter(([k]) => !(i === s.heroIndex && k === 'heat')).sort().join(',')).join('|') + '@' + s.hero + phase(g, s);
}

/** Прогон одного макрошага. undefined — макрошаг невозможен, запрещённое правило или ошибка игры. */
function step(g: GameV6, node: Node, st: Step, ban: ReadonlySet<string>): Node | undefined {
  let s = node.s;
  const traj = [...node.traj];
  const rules = [...node.rules];
  const feed = (input: TickInput): boolean => {
    const last = traj[traj.length - 1];
    if (!last || last.cell !== input.cell || last.down !== input.down) traj.push({ from: s.tick, cell: input.cell, down: input.down });
    const r = tick(g, s, input);
    for (const f of r.fired) {
      if (ban.has(f.rule)) return false;
      if (!rules.includes(f.rule)) rules.push(f.rule);
    }
    s = r.state;
    return !s.error;
  };
  const solidAt = (cell: number) => s.objects.some((o, i) => i !== s.heroIndex && o.y * g.world.w + o.x === cell && g.world.walk!.solid.includes(o.kind));
  const arrived = () => (solidAt(st.cell) ? around(g, s.hero).includes(st.cell) : s.hero === st.cell);
  if (st.act === 'drive') {
    // Подойти к клетке сзади, затем идти прямо на овцу, пока она отходит и ещё не дома.
    for (let n = 0; s.hero !== st.cell && !s.won; n++) {
      if (n >= WALK_MAX || !passable(g, s, st.cell) || stepToward(g, s, new Set([st.cell])) === undefined) return undefined;
      if (!feed({ cell: st.cell, down: false })) return undefined;
    }
    const kind = s.objects[st.obj!].kind;
    let still = 0;
    for (let n = 0; n < WALK_MAX && !s.won && s.objects[st.obj!].kind === kind && still < DRIVE_STUCK; n++) {
      const o = s.objects[st.obj!];
      const at = o.y * g.world.w + o.x;
      if (!feed({ cell: at, down: false })) return undefined;
      const p = s.objects[st.obj!];
      still = p.y * g.world.w + p.x === at ? still + 1 : 0;
    }
  } else if (st.act === 'pause') {
    for (let n = 0; n < PAUSE && !s.won; n++) if (!feed({ cell: null, down: false })) return undefined;
  } else if (st.act === 'wait') {
    const p = phase(g, s);
    for (let n = 0; n < HOLD_MAX * 3 && phase(g, s) === p && !s.won; n++) if (!feed({ cell: null, down: false })) return undefined;
    if (phase(g, s) === p && !s.won) return undefined;
  } else {
    for (let n = 0; !arrived() && !s.won; n++) {
      if (n >= WALK_MAX) return undefined;
      const goals = solidAt(st.cell) ? new Set(around(g, st.cell).filter((c) => passable(g, s, c))) : new Set([st.cell]);
      if (stepToward(g, s, goals) === undefined) return undefined; // пути нет
      if (!feed({ cell: st.cell, down: false })) return undefined;
    }
    if (!s.won && st.act === 'tap') {
      if (!feed({ cell: st.cell, down: true }) || !feed({ cell: st.cell, down: false })) return undefined;
    } else if (!s.won && st.act === 'hold') {
      const count = s.objects[s.heroIndex].vars.count ?? 0;
      let n = 0;
      for (; n < HOLD_MAX && (s.objects[s.heroIndex].vars.count ?? 0) === count && !s.won; n++) if (!feed({ cell: st.cell, down: true })) return undefined;
      if (n >= HOLD_MAX) return undefined;
      if (!feed({ cell: st.cell, down: false })) return undefined;
    }
  }
  return { s, steps: [...node.steps, st], traj, rules };
}

/** Какие макрошаги пробовать: касание объектов из tap-правил, удержание у объектов из hold-правил, флажки, ожидание. */
function candidates(g: GameV6, s: SimState): Step[] {
  const tapKinds = new Set(g.rules.flatMap((r) => (r.when.on === 'tap' ? r.when.kinds : [])));
  const holdKinds = new Set(g.rules.flatMap((r) => (r.when.on === 'hold' ? r.when.kinds : [])));
  // Стая: подойти к тому, кто идёт за героем, и к месту, где он остаётся (правила с шагом и с превращением соседей).
  const followers = movers(g, 'hero');
  const driven = movers(g, 'away');
  const homes = new Set(g.rules.flatMap((r) => (r.then.some((e) => e.do === 'become' && e.to.rel === 'neighbors' && e.to.kinds?.some((k) => followers.has(k))) ? r.when.kinds : [])));
  const out: Step[] = [];
  s.objects.forEach((o, i) => {
    if (i === s.heroIndex) return;
    const cell = o.y * g.world.w + o.x;
    if (tapKinds.has(o.kind)) out.push({ act: 'tap', cell });
    if (holdKinds.has(o.kind)) out.push({ act: 'hold', cell });
    if (g.goal.type === 'reach' && o.kind === g.goal.kind) out.push({ act: 'go', cell });
    // Со стаей важен путь, а не только цель: стая идёт по следу героя и не ходит по воде. Поэтому любой объект
    // карты — промежуточная точка (к твёрдому подходим вплотную). Без этого решатель находил обход вдвое длиннее.
    // Касание и удержание тоже ведут к объекту, повторять их ходьбой незачем — иначе поиск растёт вдвое.
    if ((followers.size && !tapKinds.has(o.kind) && !holdKinds.has(o.kind)) || homes.has(o.kind)) out.push({ act: 'go', cell });
    // Отгон: подойти к овце с любой свободной стороны и идти на неё.
    if (driven.has(o.kind)) for (const c of around(g, cell)) if (c !== s.hero && passable(g, s, c)) out.push({ act: 'drive', cell: c, obj: i });
  });
  if (followers.size) out.push({ act: 'pause', cell: -1 });
  if (g.rules.some((r) => r.id === 'clock') && g.rules.some((r) => r.if?.some((c) => 'of' in c && c.of === 'hero' && c.var === 'heat'))) out.push({ act: 'wait', cell: -1 });
  return out;
}

const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * Нижняя оценка тактов до победы (A*). Должна быть не больше настоящего остатка, иначе пропадёт самый быстрый
 * путь. Оценка «последовательная»: за такт она уменьшается не больше чем на 1.
 * - Дойти до флажка: герой проходит не больше клетки за такт → расстояние по Чебышёву.
 * - Привести стаю: детёныш стоит, пока герой дальше радиуса стаи, затем делает не больше шага за такт и становится
 *   своим рядом с домом. Для каждого детёныша: (расстояние до героя − радиус) + (расстояние до ближайшего дома − 1);
 *   берётся максимум. Пока герой подходит, детёныш не двигается, поэтому слагаемые не перекрываются.
 * Остальные цели — 0 (обычная Дейкстра по времени).
 */
export function lowerBound(g: GameV6, s: SimState): number {
  const hero = s.objects[s.heroIndex];
  if (g.goal.type === 'reach') {
    const kind = g.goal.kind;
    const targets = s.objects.filter((o, i) => i !== s.heroIndex && o.kind === kind);
    return targets.length ? Math.min(...targets.map((o) => cheb(o, hero))) : 0;
  }
  if (g.goal.type !== 'count') return 0;
  const goalKind = g.goal.kind;
  // Отгон: каждая овца сама должна дойти до соседней с загоном клетки, не быстрее клетки за такт.
  const drive = g.rules.find((r) => r.then.some((e) => e.do === 'step' && e.toward === 'away'));
  if (drive) {
    const pen = g.rules.find((r) => r.then.some((e) => e.do === 'become' && e.kind === goalKind && e.to.rel === 'neighbors'));
    const pens = pen ? s.objects.filter((o) => pen.when.kinds.includes(o.kind)) : [];
    if (!pens.length) return 0;
    let h = 0;
    for (const o of s.objects) if (drive.when.kinds.includes(o.kind)) h = Math.max(h, Math.min(...pens.map((n) => cheb(o, n))) - 1);
    return Math.max(0, h);
  }
  const follow = g.rules.find((r) => r.then.some((e) => e.do === 'step' && e.toward === 'hero'));
  const home = g.rules.find((r) => r.then.some((e) => e.do === 'become' && e.kind === (g.goal as { kind: string }).kind && e.to.rel === 'neighbors'));
  if (!follow || !home) return 0;
  const range = follow.if?.find((c) => 'dist' in c && (c.op === '<=' || c.op === '<'));
  if (!range || !('dist' in range)) return 0;
  const reach = range.op === '<' ? range.value - 1 : range.value;
  const kinds = new Set(follow.when.kinds);
  const homes = s.objects.filter((o) => home.when.kinds.includes(o.kind));
  if (!homes.length) return 0;
  let h = 0;
  for (const o of s.objects) {
    if (!kinds.has(o.kind)) continue;
    const approach = Math.max(0, cheb(o, hero) - reach);
    const walk = Math.max(0, Math.min(...homes.map((n) => cheb(o, n))) - 1);
    h = Math.max(h, approach + walk);
  }
  return h;
}

/** Самая быстрая победа по макрошагам или undefined. */
export function solveWalk(g: GameV6, opts: SolveOptions = {}): WalkCertificate | undefined {
  if (!g.world.walk || g.goal.type === 'free') return undefined;
  const ban = new Set(opts.ban ?? []);
  const limit = opts.states ?? 20000;
  const start: Node = { s: opts.from ?? startState(g), steps: [], traj: [], rules: [] };
  // Очередь по f = такт + нижняя оценка остатка (A*). При нулевой оценке — прежняя Дейкстра по тактам.
  const f = (n: Node) => n.s.tick + (n.s.won || opts.blind ? 0 : lowerBound(g, n.s));
  const fs = new WeakMap<Node, number>([[start, f(start)]]);
  const open: Node[] = [start];
  const seen = new Set([key(g, start.s)]);
  while (open.length && seen.size < limit) {
    const node = open.shift()!;
    // Победа засчитывается, когда её узел вышел из очереди: тогда раньше по времени ничего не осталось.
    if (node.s.won) return { steps: node.steps, trajectory: node.traj, ticks: node.s.tick, rules: node.rules };
    if (node.steps.length >= 16) continue;
    for (const st of candidates(g, node.s)) {
      const next = step(g, node, st, ban);
      if (!next) continue;
      const k = next.s.won ? 'won' + next.s.tick + '#' + seen.size : key(g, next.s);
      if (seen.has(k)) continue;
      seen.add(k);
      const fn = f(next);
      fs.set(next, fn);
      let i = open.length;
      // При равной оценке раньше — узел с большим тактом: он ближе к концу, плато f обходится быстрее.
      while (i > 0 && (fs.get(open[i - 1])! > fn || (fs.get(open[i - 1]) === fn && open[i - 1].s.tick < next.s.tick))) i--;
      open.splice(i, 0, next);
    }
  }
  return undefined;
}

/** Повтор сертификата обычным прогоном траектории, как в браузере. */
export function replayWalk(g: GameV6, c: WalkCertificate, from: SimState = startState(g)): SimState {
  return run(g, c.trajectory, c.ticks + 1, from).state;
}

// Для сертификата достаточно любого выигрышного пути. Попробуем провести стаю
// через южный проход к дому и отойти, освобождая место последнему детёнышу.
export function leadHome(g: GameV6): WalkCertificate | undefined {
  if (!g.world.walk || g.goal.type !== 'count' || g.goal.kind !== 'friend') return;
  const {w,h,objects} = g.world;
  const home = objects.find(o=>o.kind==='house');
  if (!home) return;
  const target = home.y*w + home.x;
  let node: Node | undefined = {s:startState(g),steps:[],traj:[],rules:[]};
  for (const cell of [h*w-4, target, target-w, -1]) {
    node = step(g,node,{act:cell<0?'pause':'go',cell},new Set());
    if (!node) return;
    if (node.s.won) return {steps:node.steps,trajectory:node.traj,ticks:node.s.tick,rules:node.rules};
  }
}
