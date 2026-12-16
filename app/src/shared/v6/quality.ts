import { isStarfall, starfallCertificate } from './starfall.ts';
import { planLanterns } from './lanterns.ts';
// Проверка качества игр реального времени v6 (§1.4 STUDIO): поиск выигрышной траектории на детерминированной
// симуляции и доказательство, что правка меняет итог хотя бы одного жеста. Поиск идёт по «макрошагам»: держать палец
// над объектом столько тактов, сколько нужно до ближайшего порога, или просто провести облачко над объектом.
import type { GameV6, Var } from './contract.ts';
import { holds, inputAt, outcome, run, startState, tick, type SimState, type Trajectory } from './sim.ts';
import { planRiver } from './river.ts';
import { planShy } from './shy.ts';
import { planMail } from './mail.ts';
import { planBees } from './bees.ts';
import { planClaps } from './claps.ts';
import { planElephant } from './elephant.ts';
import { leadHome, solveWalk } from '../mechanics/solve.ts';

/** Макрошаг: ticks > 0 — удержание, 0 — пролёт без дождя, -1 — касание (палец опущен на один такт). */
export interface Macro { cell: number; ticks: number }

/** Есть ли в игре правила касания: тогда поиск пробует и касания. */
const tapping = (g: GameV6) => g.rules.some((r) => r.when.on === 'tap');
/**
 * Сертификат победы. trajectory — макрошаги (v6.0). У пеших игр v6.1 макрошаги зависят от пути героя, поэтому
 * хранится сама траектория пальца (segments), а trajectory пуст.
 */
export interface Certificate { trajectory: Macro[]; ticks: number; segments?: Trajectory }

/** Длительности удержания: пороги reach-правил по переменным, которые меняет удержание, делённые на прирост за такт. */
export function holdDurations(g: GameV6): number[] {
  const rates = new Map<Var, number>();
  for (const r of g.rules) {
    if (r.when.on !== 'hold') continue;
    for (const e of r.then) if (e.do === 'add' && e.to.rel === 'self' && e.value > 0) rates.set(e.var, e.value);
  }
  // Утечка за такт (солнце подсушивает): правила по таймеру, уменьшающие ту же переменную.
  const drain = new Map<Var, number>();
  for (const r of g.rules) {
    if (r.when.on !== 'tick') continue;
    for (const e of r.then) if (e.do === 'add' && e.to.rel === 'self' && e.value < 0) drain.set(e.var, (drain.get(e.var) ?? 0) - e.value / r.when.every);
  }
  const out = new Set<number>();
  for (const r of g.rules) {
    if (r.when.on !== 'reach') continue;
    const rate = rates.get(r.when.var);
    if (!rate) continue;
    out.add(Math.ceil(r.when.gte / rate));
    const leak = drain.get(r.when.var) ?? 0;
    if (leak > 0 && leak < rate) out.add(Math.ceil(r.when.gte / (rate - leak)) + 1);
  }
  return [...out].sort((a, b) => a - b);
}

/** Макрошаг из текущего состояния: удержание (ticks > 0) или пролёт над клеткой без дождя (ticks = 0). */
function apply(g: GameV6, s: SimState, m: Macro): SimState {
  const t0 = s.tick;
  if (m.ticks < 0) return run(g, [{ from: t0, cell: m.cell, down: true }, { from: t0 + 1, cell: m.cell, down: false }], t0 + 2, s).state;
  const traj: Trajectory = m.ticks > 0
    ? [{ from: t0, cell: m.cell, down: true }, { from: t0 + m.ticks, cell: m.cell, down: false }]
    : [{ from: t0, cell: m.cell, down: false }];
  return run(g, traj, t0 + m.ticks + 1, s).state;
}

/** Траектория пальца из макрошагов (для прогона «как ребёнок»: удержания подряд, между ними палец поднят на такт). */
export function toTrajectory(ms: readonly Macro[]): Trajectory {
  const out: { from: number; cell: number | null; down: boolean }[] = [];
  let t = 0;
  for (const m of ms) {
    if (m.ticks < 0) { out.push({ from: t, cell: m.cell, down: true }, { from: t + 1, cell: m.cell, down: false }); t += 2; }
    else if (m.ticks > 0) { out.push(...holds([{ cell: m.cell, ticks: m.ticks }]).map((x) => ({ ...x, from: x.from + t }))); t += m.ticks + 1; }
    else { out.push({ from: t, cell: m.cell, down: false }); t += 1; }
  }
  return out;
}

/** Прогресс к цели: сколько объектов нужного вида уже есть (для count и reach). */
function progress(g: GameV6, s: SimState): number {
  const goal = g.goal;
  return goal.type === 'count' || goal.type === 'reach' ? s.objects.filter((o) => o.kind === goal.kind).length : 0;
}

/**
 * Поиск по макрошагам «сначала лучшие»: больше объектов цели, затем короче путь. Ключ — виды и переменные
 * объектов и клетка героя. Пролёт без дождя пробуется, только если в игре есть правила входа.
 */
export function findWin(g: GameV6, limits = { depth: 10, states: 20000 }): Certificate | undefined {
  if (g.goal.type === 'free') return undefined;
  const cells = g.world.objects.filter((o) => o.kind !== 'hero').map((o) => o.y * g.world.w + o.x);
  const visits = g.rules.some((r) => r.when.on === 'enter') ? [0] : [];
  const durations = [...(tapping(g) ? [-1] : []), ...visits, ...holdDurations(g)];
  const start = startState(g);
  const open: { s: SimState; path: Macro[]; score: number }[] = [{ s: start, path: [], score: 0 }];
  const seen = new Set([outcome(start) + '@' + start.hero]);
  while (open.length && seen.size < limits.states) {
    const { s, path } = open.shift()!;
    if (path.length >= limits.depth) continue;
    for (const cell of cells) {
      for (const ticks of durations) {
        const t = apply(g, s, { cell, ticks });
        if (t.error) continue;
        const next = [...path, { cell, ticks }];
        if (t.won) return { trajectory: next, ticks: t.tick };
        const key = outcome(t) + '@' + t.hero;
        if (seen.has(key)) continue;
        seen.add(key);
        const score = -progress(g, t) * 1000 + next.length;
        let i = open.length;
        while (i > 0 && open[i - 1].score > score) i--;
        open.splice(i, 0, { s: t, path: next, score });
      }
    }
  }
  return undefined;
}

/** Проверка победы найденной траектории обычным прогоном (как в браузере). */
export function replayWins(g: GameV6, c: Certificate): boolean {
  if (c.segments) return c.segments.length > 0 && run(g, c.segments, c.ticks + 1).state.won;
  if (!c.trajectory.length) return false;
  const traj = toTrajectory(c.trajectory);
  return run(g, traj, traj[traj.length - 1].from + 2).state.won;
}

/**
 * Правка меняет игру, если хотя бы один жест (макрошаг из стартового состояния) даёт разный итог в двух версиях.
 * Возвращает первый такой жест и оба итога — это и есть «доказательство авторства».
 */
export function editDifference(a: GameV6, b: GameV6): { gesture: Macro; repeat: number; before: string; after: string; replay?: number } | undefined {
  if (a.world.w !== b.world.w || a.world.h !== b.world.h) return undefined;
  const cells = a.world.objects.filter((o) => o.kind !== 'hero').map((o) => o.y * a.world.w + o.x);
  const durations = [...new Set([...(tapping(a) || tapping(b) ? [-1] : []), 0, ...holdDurations(a), ...holdDurations(b)])].sort((x, y) => x - y);
  // Тот же жест на том же месте, повторённый до трёх раз (три касания — как одно долгое удержание).
  for (let repeat = 1; repeat <= 3; repeat++) {
    for (const cell of cells) for (const ticks of durations) {
      let sa = startState(a), sb = startState(b);
      for (let k = 0; k < repeat; k++) { sa = apply(a, sa, { cell, ticks }); sb = apply(b, sb, { cell, ticks }); }
      const before = outcome(sa), after = outcome(sb);
      if (before !== after) return { gesture: { cell, ticks }, repeat, before, after };
    }
  }
  // Медленные законы (зверёк выглядывает через полторы секунды) одним жестом не видны. Тогда — та же игра целиком:
  // выигрышный путь прежней версии повторяется в новой; replay — сколько жестов в этом пути.
  // Итог — состояние и такт, на котором игра закончилась: «победа без указания на виновника» тоже другой итог.
  // Сначала выигрышный путь прежней версии, затем — новой: новый закон может открыть путь, который прежде не вёл к цели
  // (в саду с пчёлами дикий цветок раньше приходилось выкапывать, теперь его можно окружить посадками).
  const final = (s: SimState) => outcome(s) + '@' + s.tick;
  for (const g of [a, b]) {
    const c = certifyV6(g);
    if (!c?.trajectory.length) continue;
    const traj = toTrajectory(c.trajectory);
    const end = traj[traj.length - 1].from + 2;
    const before = final(run(a, traj, end).state), after = final(run(b, traj, end).state);
    if (before !== after) return { gesture: c.trajectory[0], repeat: 1, before, after, replay: c.trajectory.length };
  }
  return undefined;
}

export interface RuleReplay {
  segments: Trajectory;
  ticks: number;
  before: SimState;
  after: SimState;
}

/** Первое видимое расхождение на одинаковом вводе. Правила сами по себе не считаются результатом. */
export function ruleReplay(a: GameV6, b: GameV6, candidates: readonly (Certificate | undefined)[],
  visibleChange?: (before: SimState, after: SimState) => boolean): RuleReplay | undefined {
  const picture = (s: SimState) => JSON.stringify([s.won, s.error,
    s.objects.map(o => [o.kind, o.x, o.y, Object.entries(o.vars).filter(([v]) => v !== 'heat').sort()])]);
  for (const c of candidates) {
    if (!c) continue;
    const segments = c.segments ?? toTrajectory(c.trajectory);
    if (!segments.length) continue;
    let before = startState(a), after = startState(b);
    const end = c.segments ? c.ticks + 1 : Math.max(c.ticks + 1, segments.at(-1)!.from + 2);
    for (let i = 0; i < end; i++) {
      const input = inputAt(segments, i);
      before = tick(a, before, input).state;
      after = tick(b, after, input).state;
      if (picture(before) !== picture(after) || visibleChange?.(before, after))
        return { segments: segments.filter(s => s.from <= i), ticks: i + 1, before, after };
    }
  }
}

/** Сертификат v6: есть выигрышная траектория (кроме свободной игры), и она подтверждается обычным прогоном. */
export function certifyV6(g: GameV6): Certificate | undefined {
  if (isStarfall(g)) {
    const proof=starfallCertificate(g);
    return proof && replayWins(g,proof) ? proof : undefined;
  }
  // Пешие игры v6.1 (общие компоненты): решатель по времени, проверка — обычный прогон траектории.
  if (g.world.walk) {
    const w = leadHome(g) ?? solveWalk(g);
    if (!w) return undefined;
    const c: Certificate = { trajectory: [], ticks: w.ticks, segments: w.trajectory };
    return replayWins(g, c) ? c : undefined;
  }
  // Планировщик механики (река, зверьки, почта, сад, хлопки, мост) предлагает траекторию; принимается она только после обычного прогона.
  const planned = planLanterns(g) ?? planRiver(g) ?? planShy(g) ?? planMail(g) ?? planBees(g) ?? planClaps(g) ?? planElephant(g);
  if (planned) {
    const c = { trajectory: planned, ticks: 0 };
    const traj = toTrajectory(planned);
    const end = run(g, traj, traj[traj.length - 1].from + 2).state;
    if (end.won) return { ...c, ticks: end.tick };
  }
  const c = findWin(g, g.rules.some(r => r.then.some(e => e.do === 'turn')) ? { depth: 64, states: 2048 } : undefined);
  return c && replayWins(g, c) ? c : undefined;
}
