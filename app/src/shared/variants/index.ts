// Публичный интерфейс variant/1. Формат игры — version 3, отдельно от v1 (аркада) и v2 (mix1).
// До совместной проверки с клиентом не подключён к публикации: только общая логика, данные и тесты.
import { HEROES, type Hero } from '../mix/rules.ts';
import { variantsV1 } from './data/variants.v1.ts';
import { initialState, isWon, near, replay, solve, step, type VCell, type VLaw, type VMap, type VState, type VStep } from './engine.ts';
import { IDEAS, type IdeaId } from './ideas.ts';

export * from './engine.ts';
export { IDEAS, IDEA_IDS, type IdeaId } from './ideas.ts';

export interface VariantSnapshot {
  variantId: string;
  idea: IdeaId;
  cells: readonly VCell[];
  start: number;
  limit: number;
  /** Проверенные решения для закона 0 и 1. */
  paths: readonly [readonly number[], readonly number[]];
}

export interface VariantGame {
  version: 3;
  hero: Hero;
  variantId: string;
  law: string;
}

export class VariantError extends Error {
  override name = 'VariantError';
}

export const lawId = (law: VLaw) => law.kind === 'promise' ? law.type : law.when + ':' + law.then;
const index = new Map(variantsV1.map((v) => [v.variantId, v]));
const lawsOf = (idea: IdeaId) => IDEAS[idea].laws as readonly [VLaw, VLaw];

/** Карта годится: у обоих законов есть решение длиной ≥5, решение одного закона проигрывает при другом, эффект реально срабатывает. */
export function certify(candidate: { variantId: string; idea: IdeaId; cells: VCell[]; start: number; limit: number }): VariantSnapshot | null {
  const laws = lawsOf(candidate.idea);
  const map: VMap = { cells: candidate.cells, start: candidate.start, limit: candidate.limit };
  const paths = laws.map((law) => solve(map, law, initialState(map), { states: 20_000, depth: 14 }));
  if (paths.some((p) => !p || p.length < 5)) return null;
  const [a, b] = paths as [number[], number[]];
  if (a.join() === b.join()) return null;
  for (const [i, path] of [a, b].entries()) {
    if (replay(map, laws[1 - i], path).win) return null;
    const trace = replay(map, laws[i], path).trace;
    const law = laws[i];
    if (law.kind === 'rule') {
      if (!trace.some((t) => t.events.includes('rule'))) return null;
      const effect = law.then === 'slide' ? 'slide' : law.then.startsWith('wind') ? 'wind' : null;
      if (effect && !trace.some((t) => t.events.includes(effect))) return null;
      if (!effect && !trace.some((t) => candidate.cells[t.at] === 'gate')) return null;
    } else if (law.type === 'x-before-goal' || law.type === 'x-then-y') {
      if (!trace.some((t) => t.events.includes('x'))) return null;
    }
  }
  // Обещание или правило действительно меняет план: без него короче или иначе (иначе закон ничего не решает).
  return { variantId: candidate.variantId, idea: candidate.idea, cells: [...candidate.cells], start: candidate.start, limit: Math.max(a.length, b.length) + 2, paths: [a, b] };
}

export function validateVariant(value: unknown): VariantGame {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join() !== 'hero,law,variantId,version') {
    throw new VariantError('Неверные поля');
  }
  const v = value as Record<string, unknown>;
  if (v.version !== 3) throw new VariantError('Неизвестная версия');
  if (typeof v.hero !== 'string' || !(HEROES as readonly string[]).includes(v.hero)) throw new VariantError('Неизвестный герой');
  const snap = typeof v.variantId === 'string' ? index.get(v.variantId) : undefined;
  if (!snap) throw new VariantError('Неизвестная карта');
  if (typeof v.law !== 'string' || !lawsOf(snap.idea).some((l) => lawId(l) === v.law)) throw new VariantError('Недопустимый закон');
  return { version: 3, hero: v.hero as Hero, variantId: snap.variantId, law: v.law };
}

export function createVariant(idea: IdeaId, hero: Hero = 'cat', law: 0 | 1 = 0): VariantGame {
  const snap = variantsV1.find((v) => v.idea === idea);
  if (!snap) throw new VariantError('Нет карты');
  return validateVariant({ version: 3, hero, variantId: snap.variantId, law: lawId(lawsOf(idea)[law]) });
}

/** «Сменить правило»: та же карта, другой закон. */
export function editVariantLaw(game: VariantGame): VariantGame {
  const g = validateVariant(game);
  const snap = index.get(g.variantId)!;
  const [a, b] = lawsOf(snap.idea).map(lawId);
  return validateVariant({ ...g, law: g.law === a ? b : a });
}

export interface VariantSession {
  game: VariantGame;
  idea: IdeaId;
  family: 'promises' | 'rules';
  title: string;
  names: (typeof IDEAS)[IdeaId]['names'];
  lawText: string;
  cells: readonly VCell[];
  start: VState;
  limit: number;
  solution: readonly number[];
  step(state: VState, dir: number): VStep;
  /** Следующий ход к победе (0↑ 1→ 2↓ 3←) или null. */
  hint(state: VState): number | null;
  legal(state: VState): number[];
  won(state: VState): boolean;
}

export function openVariant(game: VariantGame): VariantSession {
  const g = validateVariant(game);
  const snap = index.get(g.variantId)!;
  const laws = lawsOf(snap.idea);
  const i = laws.findIndex((l) => lawId(l) === g.law);
  const law = laws[i];
  const map: VMap = { cells: snap.cells, start: snap.start, limit: snap.limit };
  const idea = IDEAS[snap.idea];
  return {
    game: g, idea: snap.idea, family: idea.family, title: idea.title, names: idea.names, lawText: idea.lawText[i],
    cells: snap.cells, start: initialState(map), limit: snap.limit, solution: snap.paths[i],
    step: (state, dir) => step(map, law, state, dir),
    hint: (state) => solve(map, law, state)?.[0] ?? null,
    legal: (state) => [0, 1, 2, 3].filter((d) => step(map, law, state, d).valid),
    won: (state) => isWon(map, law, state),
  };
}

export const variantIds = () => [...index.keys()];
export { near };
