// Контракт генерируемого 3D-мира (STUDIO §6B). Мир — граф готовых деталей (участков) с точками соединения:
// у каждого участка координаты и вид из закрытого списка, у каждой связи — способ прохода. Механики и задания —
// тоже данные из закрытых списков с ограниченными значениями. Исполняемого кода нет; клиент рисует любой такой мир
// одним универсальным кодом, а сервер до запуска доказывает, что задание выполнимо (verify.ts).
import { z } from 'zod';

export const WORLD3D_VERSION = 1 as const;

export const WORLD3D_LIMITS = {
  nodes: 40,
  links: 120,
  /** Половина стороны карты по x и z, метры. */
  span: 60,
  /** Высота и глубина, метры. */
  height: 40,
  /** Подъём без восходящего потока за одну связь, метры. */
  freeClimb: 4,
  breath: 60,
  heat: 20,
} as const;

/** Готовые детали. Дописываются в конец — прежние карты остаются валидными. */
export const PARTS = [
  // подводные пещеры
  'lagoon', 'grotto', 'air-pocket', 'calf-nest',
  // вулканы
  'ash-valley', 'ledge', 'crater', 'vent', 'beacon',
  // общее
  'meadow', 'shore',
  // спина великана: лес, водопад у уха, макушка, щекотное место (будит и усыпляет), потерявшийся малыш
  'forest', 'falls', 'crown', 'tickle', 'cub',
] as const;
export type Part = (typeof PARTS)[number];

/** Способы прохода по связи. tunnel — затопленный ход (плавание), updraft — восходящий поток (подъём любой высоты). */
export const VIAS = ['tunnel', 'crack', 'air', 'updraft', 'path'] as const;
export type Via = (typeof VIAS)[number];

export const MOVES = ['swim', 'fly', 'walk'] as const;
export type Move = (typeof MOVES)[number];

export const INTERACTIONS = ['escort', 'carry-heat', 'light-beacon', 'build-house', 'wake-giant'] as const;

/** Два устойчивых состояния ландшафта: великан спит или проснулся. Связь с `when` открыта только в этом состоянии. */
export const GIANT_STATES = ['asleep', 'awake'] as const;
export type GiantState = (typeof GIANT_STATES)[number];
export type Interaction = (typeof INTERACTIONS)[number];

const n = (max: number) => z.number().int().min(0).max(max);
const coord = z.number().int().min(-WORLD3D_LIMITS.span).max(WORLD3D_LIMITS.span);

export const nodeSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{0,23}$/),
  part: z.enum(PARTS),
  x: coord,
  y: z.number().int().min(-WORLD3D_LIMITS.height).max(WORLD3D_LIMITS.height),
  z: coord,
  /** Участок, где можно построить дом (свободный режим). */
  lot: z.boolean().optional(),
}).strict();
export type Node3 = z.infer<typeof nodeSchema>;

export const linkSchema = z.object({
  a: z.string(),
  b: z.string(),
  via: z.enum(VIAS),
  /** Длина в метрах: округлённое расстояние между участками, сверяется с координатами. */
  length: n(200),
  /** Только в этом состоянии великана (нужна механика wake-giant). Без поля — всегда. */
  when: z.enum(GIANT_STATES).optional(),
}).strict();
export type Link3 = z.infer<typeof linkSchema>;

export const mechanicsSchema = z.object({
  moves: z.array(z.enum(MOVES)).min(1).max(3),
  interactions: z.array(z.enum(INTERACTIONS)).max(4),
  /** Запас воздуха китёнка в метрах хода; пополняется в воздушных карманах и лагуне. Узкие трещины ему не пройти. */
  breath: n(WORLD3D_LIMITS.breath).optional(),
  /** Перенос тепла: ёмкость, потеря 1 за decay метров, сколько нужно маяку. Кратер наполняет, отдушина — до vent. */
  heat: z.object({ capacity: n(WORLD3D_LIMITS.heat), decay: z.number().int().min(1).max(20), need: n(WORLD3D_LIMITS.heat), vent: n(WORLD3D_LIMITS.heat) }).strict().optional(),
}).strict();
export type Mechanics3 = z.infer<typeof mechanicsSchema>;

export const questSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('escort'), from: z.string(), to: z.string() }).strict(),
  z.object({ type: z.literal('light'), beacons: z.array(z.string()).min(1).max(6) }).strict(),
  z.object({ type: z.literal('build') }).strict(),
  z.object({ type: z.literal('explore') }).strict(),
  /** Найти всех малышей на карте (участки cub). */
  z.object({ type: z.literal('find'), targets: z.array(z.string()).min(1).max(6) }).strict(),
]);
export type Quest3 = z.infer<typeof questSchema>;

export const THEMES = ['dive', 'volcano', 'giant'] as const;
export type Theme3 = (typeof THEMES)[number];

export const world3dSchema = z.object({
  version: z.literal(WORLD3D_VERSION),
  theme: z.enum(THEMES),
  seed: z.number().int().min(0).max(2 ** 31),
  title: z.string().min(1).max(60),
  start: z.string(),
  nodes: z.array(nodeSchema).min(2).max(WORLD3D_LIMITS.nodes),
  links: z.array(linkSchema).min(1).max(WORLD3D_LIMITS.links),
  mechanics: mechanicsSchema,
  quest: questSchema,
  houses: z.array(nodeSchema.shape.id).max(WORLD3D_LIMITS.nodes).optional(),
  revision: z.object({ parent: z.string().nullable(), edit: z.enum(['new', 'build', 'explore', 'restore', 'house']) }).strict(),
}).strict();
export type World3 = z.infer<typeof world3dSchema>;

export const dist3 = (a: Node3, b: Node3) => Math.round(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));

/** Структурная проверка: схема, ссылки, длины по координатам, уникальность, ссылки задания. Без поиска решения. */
export function validateWorld3(input: unknown): { ok: true; world: World3 } | { ok: false; reasons: string[] } {
  const parsed = world3dSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reasons: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  const w = parsed.data;
  const reasons: string[] = [];
  const byId = new Map<string, Node3>();
  for (const node of w.nodes) {
    if (byId.has(node.id)) reasons.push(`повтор участка ${node.id}`);
    byId.set(node.id, node);
  }
  const pairs = new Set<string>();
  for (const l of w.links) {
    const a = byId.get(l.a), b = byId.get(l.b);
    if (!a || !b || l.a === l.b) { reasons.push(`связь ${l.a}–${l.b} ведёт в никуда`); continue; }
    if (dist3(a, b) !== l.length) reasons.push(`длина ${l.a}–${l.b} не совпадает с картой`);
    const key = [l.a, l.b].sort().join('|');
    if (pairs.has(key)) reasons.push(`двойная связь ${key}`);
    pairs.add(key);
  }
  const need = (id: string, what: string) => { if (!byId.has(id)) reasons.push(`${what} ${id} нет на карте`); };
  need(w.start, 'старта');
  const q = w.quest, m = w.mechanics;
  if (q.type === 'escort') {
    need(q.from, 'гнезда'); need(q.to, 'выхода к свету');
    if (!m.interactions.includes('escort') || m.breath === undefined) reasons.push('сопровождение без механики escort и запаса воздуха');
  }
  if (q.type === 'light') {
    for (const id of q.beacons) { need(id, 'маяка'); if (byId.get(id)?.part !== 'beacon') reasons.push(`${id} не маяк`); }
    if (!m.interactions.includes('carry-heat') || !m.interactions.includes('light-beacon') || !m.heat) reasons.push('маяки без переноса тепла');
  }
  if (q.type === 'find') {
    for (const id of q.targets) { need(id, 'малыша'); if (byId.get(id)?.part !== 'cub') reasons.push(`${id} не малыш`); }
    if (new Set(q.targets).size !== q.targets.length) reasons.push('малыш назван дважды');
  }
  if (w.links.some((l) => l.when)) {
    if (!m.interactions.includes('wake-giant')) reasons.push('состояния великана без механики wake-giant');
    if (!w.nodes.some((x) => x.part === 'tickle')) reasons.push('состояния великана без щекотного места');
  }
  if (q.type === 'build' && !m.interactions.includes('build-house')) reasons.push('стройка без build-house');
  if (q.type === 'build' && !w.nodes.some((x) => x.lot)) reasons.push('стройка без участков');
  const houses = w.houses ?? [];
  if (houses.length && !m.interactions.includes('build-house')) reasons.push('дома без build-house');
  if (new Set(houses).size !== houses.length) reasons.push('два дома на одном участке');
  for (const id of houses) if (!byId.get(id)?.lot) reasons.push(`для дома ${id} нет участка`);
  return reasons.length ? { ok: false, reasons } : { ok: true, world: w };
}
