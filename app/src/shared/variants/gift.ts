// «Подарок из будущего» (OPUS.md §3, третье семейство). Две сцены.
// Победный путь первой сцены записывается (не длиннее GIFT_MAX ходов, с контрольной суммой) и во второй сцене
// становится помощником: он повторяет записанные ходы по одному на каждый ход героя. Всё детерминировано.
// Эффект помощника — закрытый перечень: bridge (стоит на кнопке — мостики опущены), stars (собирает звёзды),
// lantern (тёмные клетки проходимы рядом с ним). Закон: помощник выходит сразу (now) или на ход позже (late).
import { near, type VCell } from './engine.ts';

export const GIFT_MAX = 10;
export type GiftEffect = 'bridge' | 'stars' | 'lantern';
export type GiftLaw = 'now' | 'late';
export const GIFT_LAWS: readonly GiftLaw[] = ['now', 'late'];

export interface GiftScene1 { cells: readonly VCell[]; start: number; limit: number }
export interface GiftScene2 { cells: readonly VCell[]; start: number; helperStart: number; limit: number }
export interface GiftRecord { moves: number[]; sum: string }

export interface GiftState {
  at: number;
  helper: number;
  /** Сколько ходов героя сделано (индекс в записи помощника). */
  moves: number;
  left: number;
}

export interface GiftStep { state: GiftState; valid: boolean; won: boolean; dead: boolean; events: string[] }

// ---------- сцена 1: обычная прогулка за звёздами к цели ----------

const starsMask = (cells: readonly VCell[]) => cells.reduce((m, c, i) => (c === 'star' ? m | (1 << i) : m), 0);

export function scene1Step(map: GiftScene1, s: { at: number; left: number; moves: number }, dir: number) {
  if (s.moves >= map.limit || !Number.isInteger(dir) || dir < 0 || dir > 3) return { state: s, valid: false, won: false };
  if (map.cells[s.at] === 'goal' && !s.left) return { state: s, valid: false, won: true };
  const q = near(s.at, dir);
  if (q < 0 || map.cells[q] === 'wall') return { state: s, valid: false, won: false };
  const left = s.left & ~(1 << q);
  const state = { at: q, left, moves: s.moves + 1 };
  return { state, valid: true, won: map.cells[q] === 'goal' && !left };
}

export function scene1Start(map: GiftScene1) {
  return { at: map.start, left: starsMask(map.cells), moves: 0 };
}

/** Все победные пути сцены 1 не длиннее maxLen (в каноническом порядке направлений). */
export function scene1Wins(map: GiftScene1, maxLen: number, cap = 400): number[][] {
  const out: number[][] = [];
  const walk = (s: ReturnType<typeof scene1Start>, path: number[]) => {
    if (out.length >= cap || path.length >= maxLen) return;
    for (let d = 0; d < 4; d++) {
      const r = scene1Step(map, s, d);
      if (!r.valid) continue;
      if (r.won) { out.push([...path, d]); continue; }
      walk(r.state, [...path, d]);
    }
  };
  walk(scene1Start(map), []);
  return out;
}

// ---------- запись ----------

/** Контрольная сумма FNV-1a: привязывает запись к карте и закону, ловит случайную и ручную порчу. */
export function giftSum(variantId: string, moves: readonly number[]): string {
  let h = 0x811c9dc5;
  for (const ch of variantId + ':' + moves.join('')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export class GiftError extends Error {
  override name = 'GiftError';
}

/** Запись только из настоящей победы в сцене 1. */
export function makeRecord(variantId: string, map: GiftScene1, moves: readonly number[]): GiftRecord {
  if (!Array.isArray(moves) || moves.length < 1 || moves.length > GIFT_MAX) throw new GiftError('Неверная длина записи');
  let s = scene1Start(map);
  let won = false;
  for (const d of moves) {
    if (won) throw new GiftError('Лишние ходы после победы');
    const r = scene1Step(map, s, d);
    if (!r.valid) throw new GiftError('Недопустимый ход в записи');
    s = r.state;
    won = r.won;
  }
  if (!won) throw new GiftError('Запись не ведёт к победе');
  return { moves: [...moves], sum: giftSum(variantId, moves) };
}

export function verifyRecord(variantId: string, map: GiftScene1, record: unknown): GiftRecord {
  if (!record || typeof record !== 'object' || Object.keys(record).sort().join() !== 'moves,sum') throw new GiftError('Неверная запись');
  const r = record as GiftRecord;
  if (typeof r.sum !== 'string' || !/^[\da-f]{8}$/.test(r.sum)) throw new GiftError('Неверная сумма');
  if (!Array.isArray(r.moves) || !r.moves.every((d) => Number.isInteger(d) && d >= 0 && d <= 3)) throw new GiftError('Неверные ходы');
  if (giftSum(variantId, r.moves) !== r.sum) throw new GiftError('Сумма не совпадает');
  return makeRecord(variantId, map, r.moves);
}

// ---------- сцена 2: помощник повторяет запись ----------

function helperAt(map: GiftScene2, record: readonly number[], law: GiftLaw, moves: number): number {
  // Положение помощника после moves ходов героя: «late» — на ход позже.
  let p = map.helperStart;
  const steps = Math.max(0, law === 'late' ? moves - 1 : moves);
  for (let i = 0; i < steps && i < record.length; i++) {
    const q = near(p, record[i]);
    if (q >= 0 && map.cells[q] !== 'wall') p = q;
  }
  return p;
}

const lit = (a: number, b: number) => Math.abs((a % 5) - (b % 5)) + Math.abs(Math.floor(a / 5) - Math.floor(b / 5)) <= 1;

function passable(map: GiftScene2, effect: GiftEffect, cell: number, helper: number) {
  if (cell < 0 || map.cells[cell] === 'wall') return false;
  // stars: «заросли» — помощник проходит, герой нет.
  if (map.cells[cell] === 'gate') return effect === 'bridge' ? map.cells[helper] === 'button' : effect === 'lantern' ? lit(cell, helper) : false;
  return true;
}

/** Звёзды, которые помощник собрал за первые n своих шагов (эффект stars). */
function helperStars(map: GiftScene2, record: readonly number[], law: GiftLaw, moves: number) {
  let mask = 0;
  for (let k = 0; k <= moves; k++) {
    const p = helperAt(map, record, law, k);
    if (map.cells[p] === 'star') mask |= 1 << p;
  }
  return mask;
}

export function scene2Start(map: GiftScene2, record: readonly number[], law: GiftLaw, effect: GiftEffect): GiftState {
  const helper = helperAt(map, record, law, 0);
  const left = starsMask(map.cells) & ~(effect === 'stars' ? helperStars(map, record, law, 0) : 0) & ~(1 << map.start);
  return { at: map.start, helper, moves: 0, left };
}

export function scene2Step(map: GiftScene2, record: readonly number[], law: GiftLaw, effect: GiftEffect, s: GiftState, dir: number): GiftStep {
  const no = (events: string[]): GiftStep => ({ state: s, valid: false, won: false, dead: false, events });
  if (map.cells[s.at] === 'goal' && !s.left) return { ...no(['done']), won: true };
  if (s.moves >= map.limit) return { ...no(['limit']), dead: true };
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return no(['invalid']);
  // Сначала помощник делает свой ход, затем герой — по новому положению помощника.
  const moves = s.moves + 1;
  const helper = helperAt(map, record, law, moves);
  const q = near(s.at, dir);
  if (!passable(map, effect, q, helper)) return no(['blocked']);
  const events: string[] = [];
  if (map.cells[q] === 'gate') events.push(effect === 'bridge' ? 'bridge' : 'lantern');
  let left = s.left & ~(1 << q);
  if (effect === 'stars') {
    const before = left;
    left &= ~helperStars(map, record, law, moves);
    if (left !== before) events.push('helper-star');
  }
  if (s.left & (1 << q)) events.push('star');
  const state = { at: q, helper, moves, left };
  const won = map.cells[q] === 'goal' && !left;
  if (won) events.push('won');
  return { state, valid: true, won, dead: !won && moves >= map.limit, events };
}

export function scene2Solve(map: GiftScene2, record: readonly number[], law: GiftLaw, effect: GiftEffect,
  from: GiftState = scene2Start(map, record, law, effect), limits = { states: 20_000, depth: map.limit }): number[] | null {
  if (map.cells[from.at] === 'goal' && !from.left) return [];
  const queue: [GiftState, number[]][] = [[from, []]];
  // Время входит в ключ: положение помощника зависит от числа ходов.
  const seen = new Set([from.at + ':' + from.left + ':' + from.moves]);
  for (let i = 0; i < queue.length && seen.size <= limits.states; i++) {
    const [s, path] = queue[i];
    if (path.length >= Math.min(limits.depth, map.limit)) continue;
    for (let d = 0; d < 4; d++) {
      const r = scene2Step(map, record, law, effect, s, d);
      if (!r.valid) continue;
      const next = [...path, d];
      if (r.won) return next;
      const k = r.state.at + ':' + r.state.left + ':' + r.state.moves;
      if (!seen.has(k)) { seen.add(k); queue.push([r.state, next]); }
    }
  }
  return null;
}
