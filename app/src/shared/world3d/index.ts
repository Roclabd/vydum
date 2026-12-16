// Чистая логика двухэтажного мира «Луна под столом» (OPUS.md §4). Без отрисовки и без глобального состояния.
// Координаты [x, y, z]: этаж y ∈ {0, 1}, x и z ∈ {0, 1, 2}; id = y*9 + z*3 + x.
// Действие — id соседней опоры. Камера на ход не влияет. Перенос срабатывает на клетке посадки,
// максимум один за ход, поэтому зациклиться нельзя.
import { moonWorld } from './data/moon.world.ts';

export const LAWS3D = ['lift', 'sink'] as const;
export type Law3D = (typeof LAWS3D)[number];
export type Xyz = readonly [number, number, number];

export interface WorldNode { id: number; xyz: Xyz }
export interface WorldSpec {
  id: string;
  start: number;
  goal: number;
  limit: number;
  nodes: readonly WorldNode[];
  edges: readonly (readonly [number, number])[];
  /** Вертикальный перенос по закону: клетка посадки → клетка другого этажа над/под ней. */
  transfer: Readonly<Record<Law3D, Readonly<Record<string, number>>>>;
  laws: readonly Law3D[];
  /** Необязательные предметы: собираются, но на победу не влияют. */
  items?: readonly number[];
}

export interface World3D {
  spec: WorldSpec;
  law: Law3D;
  start: World3DState;
}

export interface World3DState {
  at: number;
  moves: number;
  /** Биты собранных предметов по индексу в spec.items. */
  items: number;
}

export interface Step3D {
  state: World3DState;
  valid: boolean;
  /** Перенос этого хода, если был. */
  transfer: { from: number; to: number } | null;
  won: boolean;
  events: ('move' | 'ladder' | 'transfer' | 'item' | 'invalid' | 'limit' | 'won')[];
}

export class WorldError extends Error {
  override name = 'WorldError';
}

export const idOf = ([x, y, z]: Xyz) => y * 9 + z * 3 + x;
export const xyzOf = (id: number): Xyz => [id % 3, Math.floor(id / 9), Math.floor((id % 9) / 3)];

const inBounds = ([x, y, z]: Xyz) => [x, z].every((v) => Number.isInteger(v) && v >= 0 && v <= 2) && (y === 0 || y === 1);
const isNodeId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 17;

/** Соседство опор: шаг на одну клетку по x или z на одном этаже, либо лестница — та же x,z, другой этаж. */
export function adjacent(a: number, b: number) {
  const [ax, ay, az] = xyzOf(a);
  const [bx, by, bz] = xyzOf(b);
  const d = Math.abs(ax - bx) + Math.abs(ay - by) + Math.abs(az - bz);
  return d === 1;
}
export const isLadder = (a: number, b: number) => adjacent(a, b) && xyzOf(a)[1] !== xyzOf(b)[1];

function fail(message: string): never {
  throw new WorldError(message);
}

/** Строгая проверка JSON мира. Возвращает каноническую копию. */
export function validateWorld(value: unknown): WorldSpec {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('Мир должен быть объектом');
  const v = value as Record<string, unknown>;
  const allowed = new Set(['id', 'start', 'goal', 'limit', 'nodes', 'edges', 'transfer', 'laws', 'items', 'examples']);
  for (const key of Object.keys(v)) if (!allowed.has(key)) fail('Лишнее поле ' + key);
  if (typeof v.id !== 'string' || !/^[a-z\d-]{1,40}$/.test(v.id)) fail('Неверный id');
  if (!Array.isArray(v.nodes) || !v.nodes.length || v.nodes.length > 18) fail('Неверные узлы');
  const nodes: WorldNode[] = v.nodes.map((n: unknown) => {
    const node = n as { id?: unknown; xyz?: unknown };
    if (!node || typeof node !== 'object' || Object.keys(node).sort().join() !== 'id,xyz') fail('Неверный узел');
    const xyz = node.xyz;
    if (!Array.isArray(xyz) || xyz.length !== 3 || !inBounds(xyz as unknown as Xyz)) fail('Координаты вне этажей');
    if (!isNodeId(node.id) || idOf(xyz as unknown as Xyz) !== node.id) fail('id не совпадает с координатами');
    return { id: node.id, xyz: [xyz[0], xyz[1], xyz[2]] as Xyz };
  });
  const ids = new Set(nodes.map((n) => n.id));
  if (ids.size !== nodes.length) fail('Повтор узла');
  if (!Array.isArray(v.edges) || v.edges.length > 40) fail('Неверные рёбра');
  const seen = new Set<string>();
  const edges = v.edges.map((e: unknown) => {
    if (!Array.isArray(e) || e.length !== 2 || !e.every((x) => ids.has(x as number))) fail('Ребро к несуществующей опоре');
    const [a, b] = e as [number, number];
    if (!adjacent(a, b)) fail('Ребро не между соседями: ' + a + '–' + b);
    const k = Math.min(a, b) + '-' + Math.max(a, b);
    if (seen.has(k)) fail('Повтор ребра');
    seen.add(k);
    return [a, b] as const;
  });
  if (!isNodeId(v.start) || !ids.has(v.start) || !isNodeId(v.goal) || !ids.has(v.goal) || v.start === v.goal) fail('Неверные старт или цель');
  if (typeof v.limit !== 'number' || !Number.isInteger(v.limit) || v.limit < 1 || v.limit > 24) fail('Неверный лимит');
  if (!Array.isArray(v.laws) || v.laws.join() !== LAWS3D.join()) fail('Законы должны быть lift и sink');
  const t = v.transfer as Record<string, unknown> | undefined;
  if (!t || typeof t !== 'object' || Object.keys(t).sort().join() !== 'lift,sink') fail('Неверные переносы');
  const transfer = {} as Record<Law3D, Record<string, number>>;
  for (const law of LAWS3D) {
    const map = t[law] as Record<string, unknown>;
    if (!map || typeof map !== 'object' || Array.isArray(map)) fail('Неверный перенос ' + law);
    transfer[law] = {};
    for (const [from, to] of Object.entries(map)) {
      const f = Number(from);
      if (!ids.has(f) || !isNodeId(to) || !ids.has(to)) fail('Перенос к несуществующей опоре');
      const [fx, fy, fz] = xyzOf(f);
      const [tx, ty, tz] = xyzOf(to);
      if (fx !== tx || fz !== tz || fy === ty) fail('Перенос должен быть вертикальным');
      if (law === 'lift' && ty <= fy) fail('lift переносит вверх');
      if (law === 'sink' && ty >= fy) fail('sink переносит вниз');
      transfer[law][String(f)] = to;
    }
  }
  const items = v.items === undefined ? undefined : (() => {
    if (!Array.isArray(v.items) || v.items.length > 6 || !v.items.every((x) => ids.has(x as number))) fail('Неверные предметы');
    if (new Set(v.items).size !== v.items.length || v.items.includes(v.start)) fail('Неверные предметы');
    return [...v.items] as number[];
  })();
  const spec: WorldSpec = { id: v.id, start: v.start, goal: v.goal, limit: v.limit, nodes, edges, transfer, laws: [...LAWS3D] };
  if (items?.length) spec.items = items;
  return spec;
}

export function createWorld(spec: unknown, law: Law3D = 'lift'): World3D {
  const s = validateWorld(spec);
  if (!LAWS3D.includes(law)) fail('Неизвестный закон');
  return { spec: s, law, start: { at: s.start, moves: 0, items: 0 } };
}

/** «Сменить правило»: та же карта, другой закон, партия заново. */
export function editWorldLaw(world: World3D): World3D {
  return createWorld(world.spec, world.law === 'lift' ? 'sink' : 'lift');
}

/** Допустимые действия: id соседних опор по рёбрам, по возрастанию. После победы или лимита — пусто. */
export function legal(world: World3D, state: World3DState): number[] {
  if (state.at === world.spec.goal || state.moves >= world.spec.limit) return [];
  return world.spec.edges.filter((e) => e.includes(state.at)).map(([a, b]) => (a === state.at ? b : a)).sort((a, b) => a - b);
}

export function step(world: World3D, state: World3DState, action: number): Step3D {
  const { spec } = world;
  if (state.at === spec.goal) return { state, valid: false, transfer: null, won: true, events: ['invalid'] };
  if (state.moves >= spec.limit) return { state, valid: false, transfer: null, won: false, events: ['limit'] };
  if (!legal(world, state).includes(action)) return { state, valid: false, transfer: null, won: false, events: ['invalid'] };
  const events: Step3D['events'] = [isLadder(state.at, action) ? 'ladder' : 'move'];
  const target = spec.transfer[world.law][String(action)];
  const at = target ?? action;
  if (target !== undefined) events.push('transfer');
  let items = state.items;
  const index = spec.items?.indexOf(at) ?? -1;
  if (index >= 0 && !(items & (1 << index))) {
    items |= 1 << index;
    events.push('item');
  }
  const next = { at, moves: state.moves + 1, items };
  const won = at === spec.goal;
  if (won) events.push('won');
  else if (next.moves >= spec.limit) events.push('limit');
  return { state: next, valid: true, transfer: target === undefined ? null : { from: action, to: target }, won, events };
}

export interface Solve3DLimits { states: number; depth: number }

/** Кратчайший путь к цели в пределах лимита ходов (BFS по опорам; предметы необязательны). */
export function solve(world: World3D, from: World3DState = world.start,
  limits: Solve3DLimits = { states: 400, depth: world.spec.limit }): number[] | null {
  const depth = Math.min(limits.depth, world.spec.limit - from.moves);
  const queue: [World3DState, number[]][] = [[from, []]];
  const seen = new Set([from.at]);
  for (let i = 0; i < queue.length && i < limits.states; i++) {
    const [state, path] = queue[i];
    if (state.at === world.spec.goal) return path;
    if (path.length >= depth) continue;
    for (const action of legal(world, state)) {
      const next = step(world, state, action).state;
      if (!seen.has(next.at)) {
        seen.add(next.at);
        queue.push([next, [...path, action]]);
      }
    }
  }
  return null;
}

export interface Trace3D { from: number; input: number; id: number; valid: boolean }

/** Воспроизведение пути: формат trace совпадает с night/world.json. */
export function replay(world: World3D, path: readonly number[]) {
  let state = world.start;
  const trace: Trace3D[] = [];
  for (const input of path) {
    const r = step(world, state, input);
    trace.push({ from: state.at, input, id: r.state.at, valid: r.valid });
    if (!r.valid) break;
    state = r.state;
  }
  return { win: state.at === world.spec.goal && trace.length <= world.spec.limit, trace, state };
}

/** Подсказка: следующий ход к цели или null. */
export function hint(world: World3D, state: World3DState): number | null {
  const path = solve(world, state);
  return path && path.length ? path[0] : null;
}

/** Мир годится, если у обоих законов есть решение, чужое решение проигрывает и перенос реально срабатывает. */
export function certifyWorld(spec: unknown) {
  const s = validateWorld(spec);
  const paths = LAWS3D.map((law) => solve(createWorld(s, law)));
  if (paths.some((p) => !p)) return null;
  const ok = paths as number[][];
  const crossWins = ok.map((p, i) => replay(createWorld(s, LAWS3D[1 - i]), p).win);
  if (crossWins.some(Boolean)) return null;
  const transferUsed = ok.map((p, i) => replay(createWorld(s, LAWS3D[i]), p).trace.some((t) => t.input !== t.id));
  if (!transferUsed.every(Boolean)) return null;
  const ladder = s.edges.some(([a, b]) => isLadder(a, b));
  return { lift: ok[0], sink: ok[1], ladder };
}

export { moonWorld };
