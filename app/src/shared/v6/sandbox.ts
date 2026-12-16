// Песочница v6 (§1.4 STUDIO): сохранение и восстановление состояния, отмена и выход из тупика без навязанной победы.
// Состояние — только данные (виды, переменные, клетка героя, такт), восстанавливается со строгой проверкой против игры.
import { z } from 'zod';
import { KINDS, V6_LIMITS, VARS, type GameV6 } from './contract.ts';
import { holdDurations } from './quality.ts';
import { goalMet, outcome, run, startState, tick, type SimState, type TickInput, type Trajectory } from './sim.ts';

const snapSchema = z.strictObject({
  tick: z.number().int().min(0).max(V6_LIMITS.ticks),
  hero: z.number().int().min(0),
  objects: z.array(z.strictObject({ kind: z.enum(KINDS), vars: z.partialRecord(z.enum(VARS), z.number().int().min(0).max(V6_LIMITS.value)) })).max(V6_LIMITS.objects),
});
export type Snapshot = z.infer<typeof snapSchema>;

/** Снимок для сохранения: без id и координат (они берутся из игры), без флагов победы и ошибки. */
export const snapshot = (s: SimState): Snapshot => ({ tick: s.tick, hero: s.hero, objects: s.objects.map((o) => ({ kind: o.kind, vars: { ...o.vars } })) });

/** Восстановление снимка: число объектов, герой и клетка должны совпасть с игрой; иначе — undefined (начать заново). */
export function restore(g: GameV6, input: unknown): SimState | undefined {
  const p = snapSchema.safeParse(input);
  if (!p.success) return undefined;
  const base = startState(g);
  const snap = p.data;
  if (snap.objects.length !== base.objects.length || snap.hero >= g.world.w * g.world.h) return undefined;
  if (snap.objects.some((o, i) => (o.kind === 'hero') !== (i === base.heroIndex))) return undefined;
  const objects = base.objects.map((o, i) => ({ ...o, kind: snap.objects[i].kind, vars: { ...snap.objects[i].vars } }));
  const h = objects[base.heroIndex];
  h.x = snap.hero % g.world.w;
  h.y = Math.floor(snap.hero / g.world.w);
  const s: SimState = { ...base, tick: snap.tick, hero: snap.hero, objects };
  return { ...s, won: goalMet(g, s) };
}

/**
 * Тупик: ни один жест (удержание до любого порога или пролёт над любым объектом) больше ничего не меняет.
 * Тогда игре нужно предложить выход — отмену или начать заново, а не ждать.
 */
export function stuck(g: GameV6, s: SimState): boolean {
  if (s.error) return true;
  const now = outcome(s);
  const cells = g.world.objects.filter((o) => o.kind !== 'hero').map((o) => o.y * g.world.w + o.x);
  const taps = g.rules.some((r) => r.when.on === 'tap') ? [-1] : [];
  for (const cell of cells) for (const ticks of [...taps, 0, ...holdDurations(g)]) {
    const traj: Trajectory = ticks < 0 ? [{ from: s.tick, cell, down: true }, { from: s.tick + 1, cell, down: false }] : ticks ? [{ from: s.tick, cell, down: true }, { from: s.tick + ticks, cell, down: false }] : [{ from: s.tick, cell, down: false }];
    const t = run(g, traj, s.tick + Math.abs(ticks) + 1, s).state;
    if (outcome(t) !== now) return false;
  }
  return true;
}

/** Сеанс игры: ввод по тактам, отмена жестов, выход из тупика к последнему живому состоянию. */
export class V6Session {
  readonly game: GameV6;
  /** Состояния на границах жестов (палец опущен → поднят). Первое — начало игры. */
  private marks: SimState[];
  state: SimState;
  private wasDown = false;
  constructor(game: GameV6, from?: SimState) {
    this.game = game;
    this.state = from ?? startState(game);
    this.marks = [this.state];
  }
  input(i: TickInput) {
    if (i.down && !this.wasDown) this.marks.push(this.state); // начало нового жеста — точка отмены
    this.wasDown = i.down;
    const r = tick(this.game, this.state, i);
    this.state = r.state;
    return r;
  }
  /** Отменить последний жест. В начале игры — ничего не делает. */
  undo(): SimState {
    if (this.marks.length > 1) this.state = this.marks.pop()!;
    else this.state = this.marks[0];
    this.wasDown = false;
    return this.state;
  }
  /** Выход из тупика: откат к последней точке, из которой ещё можно что-то изменить (в худшем случае — к началу). */
  rescue(): SimState {
    while (this.marks.length > 1 && stuck(this.game, this.marks[this.marks.length - 1])) this.marks.pop();
    this.state = this.marks.length > 1 ? this.marks.pop()! : this.marks[0];
    this.wasDown = false;
    return this.state;
  }
  get undoable() { return this.marks.length > 1; }
}
