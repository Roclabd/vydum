// Общий план игры (TIM-STUDIO-200 §3.2): сцены, роли, ресурсы, порядок целей, условия, эффекты и финал в одном
// формате для всех движков. План — описание, а не исполнимая игра: его строят адаптеры из хранимых записей
// (v1 аркада, v2 mix и занятия, v4 act1, v5 кафе, v6.0/v6.1), ничего в записи не меняя. Идентификаторы источника
// сохраняются: id уровня, шаблона, родителя, сид, закон, id объектов и правил v6. Так правку можно описать как
// разницу двух планов (diffPlans), а подбор шаблона — как сравнение плана с замыслом.
// Детские фразы и подписи модели в план не попадают: только перечни движков и id.
import type { Activity } from './activity.ts';
import { ACT_INFO, ACTS, type ActCell } from './act/rules.ts';
import { openAct, type ActGame } from './act/index.ts';
import { recordSchema } from './core.ts';
import { ENGINES, meaningsOfGame, type EngineId, type MeaningId, type Offered, type WinCheck } from './engines.ts';
import { gameSchema } from './game.ts';
import { openMix, PROPERTIES, type Cell, type MixGame } from './mix/index.ts';
import { parseV6, type GameV6, type V6Effect, type V6Event } from './v6/contract.ts';

export const PLAN_FORMAT = 'plan/1' as const;

/** Откуда план: сохраняемые идентификаторы исходной записи. Пустое — null, а не выдуманное значение. */
export interface PlanSource {
  engine: EngineId;
  version: number | null;
  /** id уровня (mix, act1), отпечаток шаблона (кафе), раскладка аркады; у v6 и занятий своего id нет. */
  id: string | null;
  /** Родительская версия v6 (правка словами). */
  parent: string | null;
  /** Движок внутри формата: v6.0 или v6.1. */
  revision: string | null;
  seed: number | null;
  law: string | null;
  /** Ключ правки, породившей версию (v6). */
  edit: string | null;
}

export interface PlanScene {
  id: string;
  dim: '2d' | '3d';
  w: number;
  h: number;
}

export type RoleKind = 'hero' | 'actor' | 'item' | 'place' | 'obstacle';

/** Роль — вид участника: герой, существо, вещь, место или преграда. ids — исходные id объектов или клеток. */
export interface PlanRole {
  id: string;
  kind: RoleKind;
  /** Имя вида в движке: kind v6, клетка act1/mix, слово-предмет кафе. */
  ref: string;
  scene: string;
  ids: string[];
  /** Сколько на старте; роли, появляющиеся только правилами (become), имеют 0. */
  count: number;
}

/** Ресурс — величина состояния: переменная v6, звёзды, рука, предмет рецепта. of — роли, у которых она есть. */
export interface PlanResource {
  id: string;
  ref: string;
  of: string[];
}

export type GoalType = 'reach' | 'count' | 'race' | 'explore' | 'event' | 'craft' | 'free';

/** Цели по порядку: order 0 выполняется первой. */
export interface PlanGoal {
  id: string;
  order: number;
  type: GoalType;
  scene: string;
  /** Роль-цель (reach, count, explore, race, craft). */
  target?: string;
  atLeast?: number;
  /** Событие движка, которым цель отмечается (act1: tiptoe, gave …; занятия: won). */
  event?: string;
  /** Смысл замысла, который цель выполняет. */
  meaning?: MeaningId;
}

/** Условие срабатывания правила: событие, участники и число дополнительных проверок. */
export interface PlanCondition {
  id: string;
  rule: string;
  on: string;
  roles: string[];
  guards: number;
}

/** Эффект правила: что меняется и у кого. */
export interface PlanEffect {
  id: string;
  rule: string;
  do: string;
  roles: string[];
  resource?: string;
  /** Роль, в которую превращается цель (become). */
  becomes?: string;
}

export interface PlanFinale {
  type: 'win' | 'free';
  check: WinCheck;
  /** События проигрыша (герой упал в воду, сторож заметил). */
  lose: string[];
}

export interface GamePlan {
  format: typeof PLAN_FORMAT;
  source: PlanSource;
  scenes: PlanScene[];
  roles: PlanRole[];
  resources: PlanResource[];
  goals: PlanGoal[];
  conditions: PlanCondition[];
  effects: PlanEffect[];
  finale: PlanFinale;
  offered: Offered;
}

const source = (engine: EngineId, p: Partial<PlanSource> = {}): PlanSource => ({
  engine, version: ENGINES[engine].version, id: null, parent: null, revision: null, seed: null, law: null, edit: null, ...p,
});

const finale = (engine: EngineId, lose: string[] = [], type: PlanFinale['type'] = 'win'): PlanFinale => ({ type, check: ENGINES[engine].win, lose });

const hero = (scene: string, ref: string, ids: string[] = ['hero']): PlanRole => ({ id: 'hero', kind: 'hero', ref, scene, ids, count: 1 });

/** Роли по клеткам поля 5×5: одна роль на вид клетки, ids — номера клеток. */
function cellRoles(cells: readonly string[], scene: string, kindOf: (c: string) => RoleKind): PlanRole[] {
  const by = new Map<string, string[]>();
  cells.forEach((c, i) => {
    if (c) by.set(c, [...(by.get(c) ?? []), 'c' + i]);
  });
  return [...by].map(([c, ids]) => ({ id: 'cell:' + c, kind: kindOf(c), ref: c, scene, ids, count: ids.length }));
}

// --- v1: аркада. Три секции — три сцены по порядку, цель в последней.
function arcadePlan(value: unknown): GamePlan | undefined {
  const r = gameSchema.safeParse(value);
  if (!r.success) return undefined;
  const g = r.data;
  const scenes = g.sections.map((s) => ({ id: s, dim: '2d' as const, w: 1, h: 1 }));
  const last = scenes[scenes.length - 1].id;
  const route = [...new Set(g.route ?? [])];
  const roles: PlanRole[] = [
    hero(scenes[0].id, g.hero ?? (g.theme === 'cat' ? 'cat' : 'drop')),
    ...route.map((o): PlanRole => ({ id: 'obstacle:' + o, kind: o === 'star' ? 'item' : 'obstacle', ref: o, scene: scenes[0].id, ids: [], count: (g.route ?? []).filter((x) => x === o).length })),
    { id: 'place:' + g.goal, kind: 'place', ref: g.goal, scene: last, ids: [], count: 1 },
  ];
  const goals: PlanGoal[] = [
    ...scenes.slice(0, -1).map((s, i): PlanGoal => ({ id: 'pass:' + s.id, order: i, type: 'reach', scene: s.id })),
    { id: 'goal:' + g.goal, order: scenes.length - 1, type: 'reach', scene: last, target: 'place:' + g.goal, meaning: 'arcade:' + g.goal },
  ];
  return {
    format: PLAN_FORMAT,
    source: source('arcade', { id: g.layout === undefined ? null : String(g.layout), law: g.law }),
    scenes, roles, resources: [], goals,
    conditions: [{ id: 'law:' + g.law, rule: 'law:' + g.law, on: 'land', roles: ['hero'], guards: 0 }],
    effects: [{ id: 'law:' + g.law + '/0', rule: 'law:' + g.law, do: g.law, roles: ['hero'] }],
    finale: finale('arcade'), offered: meaningsOfGame(g)!,
  };
}

// --- v2: mix. Поле 5×5, роли — клетки снимка уровня; цель — победа режима.
const PROPERTY_SET = new Set<string>(PROPERTIES);
const mixKind = (c: string): RoleKind => (c === 'star' ? 'item' : c === 'wall' || c === 'rock' || c === 'lock' ? 'obstacle' : PROPERTY_SET.has(c) ? 'place' : 'place');

function mixPlan(g: MixGame): GamePlan | undefined {
  let cells: readonly Cell[];
  try {
    cells = openMix(g).cells;
  } catch {
    return undefined;
  }
  const offered = meaningsOfGame(g);
  if (!offered) return undefined;
  const scene = 'field';
  const roles = [hero(scene, g.hero), ...cellRoles(cells, scene, mixKind)];
  const stars = roles.find((r) => r.id === 'cell:star');
  return {
    format: PLAN_FORMAT,
    source: source('mix', { id: g.levelId, law: g.law }),
    scenes: [{ id: scene, dim: '2d', w: 5, h: 5 }],
    roles,
    resources: stars ? [{ id: 'res:stars', ref: 'stars', of: ['hero'] }] : [],
    goals: [{ id: 'goal:' + g.mode, order: 0, type: 'event', event: 'won', scene, ...(stars ? { target: stars.id } : {}), ...(offered.actions[0] ? { meaning: offered.actions[0] } : {}) }],
    conditions: [{ id: 'law:' + g.law, rule: 'law:' + g.law, on: 'move', roles: ['hero'], guards: 0 }],
    effects: g.properties.map((p, i) => ({ id: 'law:' + g.law + '/' + i, rule: 'law:' + g.law, do: p, roles: roles.some((r) => r.ref === p) ? ['cell:' + p] : ['hero'] })),
    finale: finale('mix', ['dead']), offered,
  };
}

// --- v4: act1. Сначала обязательное событие взаимодействия, затем звёзды (если они есть на поле).
/** Проигрыш act1 по клеткам поля (engine.ts: dead): вода, спящий, лампа, сторож, грядка. «lost» — не проигрыш. */
const ACT_LOSE: readonly (readonly [ActCell, string])[] = [
  ['water', 'splash'], ['sleeper', 'woke'], ['lamp', 'seen'], ['guardH', 'caught'], ['guardV', 'caught'], ['soil', 'trample'],
];
const ACT_ITEMS = new Set<string>(['star', 'gift', 'ball', 'plank', 'seed', 'toy1', 'toy2', 'toy3', 'balloon', 'paint1', 'paint2', 'paint3', 'mushroom']);
const ACT_ACTORS = new Set<string>(['sleeper', 'friend', 'pup', 'guardH', 'guardV']);
const ACT_OBSTACLES = new Set<string>(['wall', 'water', 'door', 'gate', 'gap', 'rock', 'lamp']);
const actKind = (c: string): RoleKind => (ACT_ITEMS.has(c) ? 'item' : ACT_ACTORS.has(c) ? 'actor' : ACT_OBSTACLES.has(c) ? 'obstacle' : 'place');

function actPlan(g: ActGame): GamePlan | undefined {
  let cells: readonly ActCell[];
  try {
    cells = openAct(g).cells;
  } catch {
    return undefined;
  }
  const offered = meaningsOfGame(g);
  if (!offered || !(ACTS as readonly string[]).includes(g.act)) return undefined;
  const scene = 'field';
  const roles = [hero(scene, g.hero), ...cellRoles(cells, scene, actKind)];
  const event = ACT_INFO[g.act][2];
  const stars = roles.find((r) => r.id === 'cell:star');
  const goals: PlanGoal[] = [{ id: 'goal:' + g.act, order: 0, type: 'event', event, scene, meaning: 'act:' + g.act }];
  if (stars) goals.push({ id: 'goal:stars', order: 1, type: 'count', scene, target: stars.id, atLeast: stars.count });
  return {
    format: PLAN_FORMAT,
    source: source('act', { id: g.levelId, law: g.law }),
    scenes: [{ id: scene, dim: '2d', w: 5, h: 5 }],
    roles,
    resources: [{ id: 'res:hold', ref: 'hold', of: ['hero'] }, ...(stars ? [{ id: 'res:stars', ref: 'stars', of: ['hero'] }] : [])],
    goals,
    conditions: [{ id: 'law:' + g.law, rule: 'law:' + g.law, on: 'move', roles: ['hero'], guards: 0 }],
    effects: [{ id: 'law:' + g.law + '/0', rule: 'law:' + g.law, do: event, roles: ['hero'] }],
    finale: finale('act', [...new Set(ACT_LOSE.filter(([c]) => cells.includes(c)).map(([, e]) => e))]), offered,
  };
}

// --- v5: кафе. Предметы — ресурсы, формулы рецепта — правила, цель — приготовить count раз предмет goal.
function corePlan(value: unknown): GamePlan | undefined {
  const r = recordSchema.safeParse(value);
  if (!r.success) return undefined;
  const g = r.data;
  const scene = 'cafe';
  const token = (t: number) => 'item:' + t;
  const used = new Set<number>([g.program.goal, ...g.program.rules.flatMap((f) => [...f.take, f.give])]);
  const roles: PlanRole[] = [
    hero(scene, 'cook'),
    ...[...used].sort((a, b) => a - b).map((t): PlanRole => ({ id: token(t), kind: 'item', ref: 'item' + t, scene, ids: [], count: 0 })),
  ];
  return {
    format: PLAN_FORMAT,
    source: source('core', { id: g.template, law: String(g.law) }),
    scenes: [{ id: scene, dim: '2d', w: 1, h: 1 }],
    roles,
    resources: [{ id: 'res:hand', ref: 'hand', of: ['hero'] }, { id: 'res:orders', ref: 'orders', of: [token(g.program.goal)] }],
    goals: [{ id: 'goal:craft', order: 0, type: 'craft', scene, target: token(g.program.goal), atLeast: g.program.count, meaning: 'core:cook' }],
    conditions: g.program.rules.map((f, i) => ({ id: 'recipe' + i + '/when', rule: 'recipe' + i, on: 'cook', roles: f.take.map(token), guards: 0 })),
    effects: g.program.rules.map((f, i) => ({ id: 'recipe' + i + '/0', rule: 'recipe' + i, do: 'give', roles: [token(f.give)] })),
    finale: finale('core'), offered: meaningsOfGame(g)!,
  };
}

// --- v2 занятия: уровни — сцены по порядку, на каждом своя победа.
function activityPlan(a: Activity): GamePlan | undefined {
  if (!Array.isArray(a.levels) || !a.levels.length || !Number.isInteger(a.seed)) return undefined;
  const scenes = a.levels.map((_, i) => ({ id: 'level' + i, dim: '2d' as const, w: 1, h: 1 }));
  return {
    format: PLAN_FORMAT,
    source: source('activity', { seed: a.seed }),
    scenes,
    roles: [hero(scenes[0].id, a.hero)],
    resources: [],
    goals: scenes.map((s, i) => ({ id: 'goal:' + s.id, order: i, type: 'event', event: 'won', scene: s.id, ...(i === 0 ? { meaning: 'family:' + a.theme } : {}) })),
    conditions: [], effects: [],
    finale: finale('activity', ['lost']),
    offered: { engine: 'activity', actions: ['family:' + a.theme], moves: [], absorbed: [], rules: [] },
  };
}

// --- v6: объекты по видам — роли (ids — id объектов), переменные — ресурсы, правила — условия и эффекты.
const V6_HERO = 'hero';
const v6Role = (kind: string) => (kind === 'hero' ? V6_HERO : 'kind:' + kind);
const V6_ITEMS = new Set(['star', 'berry', 'beam', 'note', 'long', 'stone', 'flag', 'stock']);
const V6_ACTORS = new Set(['baby', 'shadow', 'critter', 'friend', 'suspect', 'alibi', 'culprit', 'client', 'served', 'elephant', 'boat']);
const V6_OBSTACLES = new Set(['rock', 'wall', 'lake', 'water', 'ice', 'span', 'ditch']);
const v6Kind = (k: string): RoleKind => (k === 'hero' ? 'hero' : V6_ITEMS.has(k) ? 'item' : V6_ACTORS.has(k) ? 'actor' : V6_OBSTACLES.has(k) ? 'obstacle' : 'place');

function eventKinds(e: V6Event): string[] {
  return 'kinds' in e ? e.kinds : [];
}

function effectRoles(e: V6Effect, subject: string[]): string[] {
  if (e.to.kinds) return e.to.kinds.map(v6Role);
  return e.to.rel === 'hero' ? [V6_HERO] : subject;
}

function v6Plan(g: GameV6): GamePlan | undefined {
  const offered = meaningsOfGame(g);
  if (!offered) return undefined;
  const scene = 'world';
  const byKind = new Map<string, string[]>();
  for (const o of g.world.objects) byKind.set(o.kind, [...(byKind.get(o.kind) ?? []), o.id]);
  // Виды, которые появляются только превращением, — тоже роли (с нулём на старте): на них ссылаются цель и эффекты.
  const later = new Set<string>();
  for (const r of g.rules) {
    for (const k of eventKinds(r.when)) later.add(k);
    for (const e of r.then) {
      if (e.do === 'become') later.add(e.kind);
      for (const k of e.to.kinds ?? []) later.add(k);
    }
  }
  if (g.goal.type !== 'free') later.add(g.goal.kind);
  const kinds = [...byKind.keys(), ...[...later].filter((k) => !byKind.has(k))];
  const roles: PlanRole[] = kinds.map((k) => ({ id: v6Role(k), kind: v6Kind(k), ref: k, scene, ids: byKind.get(k) ?? [], count: byKind.get(k)?.length ?? 0 }));
  const vars = new Map<string, Set<string>>();
  const holds = (v: string, role: string) => vars.set(v, (vars.get(v) ?? new Set()).add(role));
  for (const o of g.world.objects) for (const v of Object.keys(o.vars ?? {})) holds(v, v6Role(o.kind));
  const conditions: PlanCondition[] = [];
  const effects: PlanEffect[] = [];
  for (const r of g.rules) {
    const subject = eventKinds(r.when).map(v6Role);
    conditions.push({ id: r.id + '/when', rule: r.id, on: r.when.on, roles: subject, guards: r.if?.length ?? 0 });
    if (r.when.on === 'reach') for (const s of subject) holds(r.when.var, s);
    r.then.forEach((e, i) => {
      const to = effectRoles(e, subject);
      const fx: PlanEffect = { id: r.id + '/' + i, rule: r.id, do: e.do, roles: to };
      if ('var' in e) {
        fx.resource = 'var:' + e.var;
        for (const t of to) holds(e.var, t);
      }
      if (e.do === 'become') fx.becomes = v6Role(e.kind);
      effects.push(fx);
    });
  }
  const goal = g.goal;
  const main = offered.actions[0];
  const goals: PlanGoal[] = [
    goal.type === 'free'
      ? { id: 'goal:free', order: 0, type: 'free', scene }
      : {
          id: 'goal:' + goal.type, order: 0, type: goal.type, scene, target: v6Role(goal.kind),
          ...(goal.type === 'count' ? { atLeast: goal.atLeast } : {}),
          ...(main ? { meaning: main } : {}),
        },
  ];
  return {
    format: PLAN_FORMAT,
    source: source(offered.engine, { parent: g.revision.parent, revision: g.revision.engine, seed: g.revision.seed, edit: g.revision.edit }),
    scenes: [{ id: scene, dim: g.world.dim, w: g.world.w, h: g.world.h }],
    roles,
    resources: [...vars].map(([v, of]) => ({ id: 'var:' + v, ref: v, of: [...of] })),
    goals, conditions, effects,
    finale: finale(offered.engine, goal.type === 'race' ? ['rival'] : [], goal.type === 'free' ? 'free' : 'win'),
    offered,
  };
}

/**
 * Адаптер: общий план любой хранимой игры. Запись не меняется, её id сохраняются в source и в ids ролей.
 * Неизвестная версия или битые данные — undefined, без исключения.
 */
export function planOf(game: unknown): GamePlan | undefined {
  if (!game || typeof game !== 'object' || Array.isArray(game)) return undefined;
  const g = game as Record<string, unknown>;
  switch (g.version) {
    case 1:
      return arcadePlan(game);
    case 2:
      return 'theme' in g && 'levels' in g ? activityPlan(game as Activity) : 'mode' in g ? safe(() => mixPlan(game as MixGame)) : undefined;
    case 4:
      return safe(() => actPlan(game as ActGame));
    case 5:
      return corePlan(game);
    case 6: {
      const v = parseV6(game);
      return v ? v6Plan(v) : undefined;
    }
    default:
      return undefined;
  }
}

function safe<T>(f: () => T): T | undefined {
  try {
    return f();
  } catch {
    return undefined;
  }
}

/**
 * Проверка плана: уникальные id, ссылки на существующие сцены, роли, ресурсы и правила, порядок целей без пропусков,
 * способ проверки победы — тот, что объявил движок в реестре. Пустой список — план согласован.
 */
export function checkPlan(p: GamePlan): string[] {
  const out: string[] = [];
  if (p.format !== PLAN_FORMAT) out.push('формат ' + String(p.format));
  const caps = ENGINES[p.source.engine];
  if (!caps) return [...out, 'движок ' + p.source.engine];
  if (p.offered.engine !== p.source.engine) out.push('смыслы движка ' + p.offered.engine + ' у плана ' + p.source.engine);
  if (p.finale.check !== caps.win) out.push('проверка победы ' + p.finale.check + ' вместо ' + caps.win);
  const uniq = (what: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) out.push(what + ': повтор ' + id);
      seen.add(id);
    }
    return seen;
  };
  const scenes = uniq('сцены', p.scenes.map((s) => s.id));
  const roles = uniq('роли', p.roles.map((r) => r.id));
  const resources = uniq('ресурсы', p.resources.map((r) => r.id));
  uniq('цели', p.goals.map((g) => g.id));
  uniq('условия', p.conditions.map((c) => c.id));
  uniq('эффекты', p.effects.map((e) => e.id));
  if (!p.scenes.length) out.push('нет сцен');
  if (p.roles.filter((r) => r.kind === 'hero').length !== 1) out.push('героев не один');
  for (const s of p.scenes) {
    if (s.w < caps.world.w[0] || s.w > caps.world.w[1] || s.h < caps.world.h[0] || s.h > caps.world.h[1]) out.push('сцена ' + s.id + ': размер вне реестра');
  }
  for (const r of p.roles) {
    if (!scenes.has(r.scene)) out.push('роль ' + r.id + ': нет сцены ' + r.scene);
    if (r.count < 0 || (r.ids.length && r.ids.length !== r.count)) out.push('роль ' + r.id + ': число');
  }
  for (const r of p.resources) for (const o of r.of) if (!roles.has(o)) out.push('ресурс ' + r.id + ': нет роли ' + o);
  const orders = p.goals.map((g) => g.order).sort((a, b) => a - b);
  if (orders.some((o, i) => o !== i)) out.push('порядок целей с пропуском');
  for (const g of p.goals) {
    if (!scenes.has(g.scene)) out.push('цель ' + g.id + ': нет сцены ' + g.scene);
    if (g.target !== undefined && !roles.has(g.target)) out.push('цель ' + g.id + ': нет роли ' + g.target);
    if ((g.type === 'count' || g.type === 'craft' || g.type === 'explore' || g.type === 'race') && g.target === undefined) out.push('цель ' + g.id + ': без роли-цели');
    if (g.event !== undefined && !caps.events.includes(g.event) && g.event !== 'won') out.push('цель ' + g.id + ': событие ' + g.event + ' вне реестра');
    if (g.meaning !== undefined && !caps.meanings.includes(g.meaning) && !p.offered.actions.includes(g.meaning)) out.push('цель ' + g.id + ': смысл ' + g.meaning + ' вне движка');
  }
  if (p.finale.type === 'free' && p.goals.some((g) => g.type !== 'free')) out.push('свободная игра с целью');
  const rules = new Set([...p.conditions.map((c) => c.rule), ...p.effects.map((e) => e.rule)]);
  for (const c of p.conditions) for (const r of c.roles) if (!roles.has(r)) out.push('условие ' + c.id + ': нет роли ' + r);
  for (const e of p.effects) {
    for (const r of e.roles) if (!roles.has(r)) out.push('эффект ' + e.id + ': нет роли ' + r);
    if (e.resource !== undefined && !resources.has(e.resource)) out.push('эффект ' + e.id + ': нет ресурса ' + e.resource);
    if (e.becomes !== undefined && !roles.has(e.becomes)) out.push('эффект ' + e.id + ': нет роли ' + e.becomes);
    if (!p.conditions.some((c) => c.rule === e.rule)) out.push('эффект ' + e.id + ': правило без условия');
  }
  for (const r of rules) if (!p.effects.some((e) => e.rule === r)) out.push('правило ' + r + ' без эффекта');
  return out;
}

export interface PlanDiff {
  /** Сохранённые id источника, которые изменились (у правки v6 — сид, родитель, ключ правки). */
  source: (keyof PlanSource)[];
  added: string[];
  removed: string[];
  changed: string[];
}

/**
 * Разница двух планов по id: какие сцены, роли, ресурсы, цели и правила появились, исчезли или изменились.
 * Для отчёта владельцу о правке: «добавлено правило melt, цель count:flower стала atLeast 4».
 */
export function diffPlans(a: GamePlan, b: GamePlan): PlanDiff {
  const keyed = (p: GamePlan) =>
    new Map<string, string>([
      ...p.scenes.map((x) => ['scene:' + x.id, JSON.stringify(x)] as const),
      ...p.roles.map((x) => ['role:' + x.id, JSON.stringify(x)] as const),
      ...p.resources.map((x) => ['resource:' + x.id, JSON.stringify(x)] as const),
      ...p.goals.map((x) => ['goal:' + x.id, JSON.stringify(x)] as const),
      ...[...new Set([...p.conditions.map((c) => c.rule), ...p.effects.map((e) => e.rule)])].map((r) => [
        'rule:' + r,
        JSON.stringify([p.conditions.filter((c) => c.rule === r), p.effects.filter((e) => e.rule === r)]),
      ] as const),
      ['finale', JSON.stringify(p.finale)] as const,
    ]);
  const ka = keyed(a);
  const kb = keyed(b);
  return {
    source: (Object.keys(a.source) as (keyof PlanSource)[]).filter((k) => a.source[k] !== b.source[k]),
    added: [...kb.keys()].filter((k) => !ka.has(k)),
    removed: [...ka.keys()].filter((k) => !kb.has(k)),
    changed: [...ka.keys()].filter((k) => kb.has(k) && ka.get(k) !== kb.get(k)),
  };
}

/** Краткая сводка для журнала владельца: только id и числа, без слов ребёнка. */
export function summarizePlan(p: GamePlan) {
  return {
    engine: p.source.engine,
    scenes: p.scenes.length,
    roles: p.roles.length,
    goals: p.goals.map((g) => g.id),
    rules: new Set(p.effects.map((e) => e.rule)).size,
    finale: p.finale.type,
    check: p.finale.check,
  };
}
