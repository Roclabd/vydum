import {keyOf,reviewed} from './core-policy.ts';
import {parseCore} from '../shared/core.ts';
import { gameSchema, type Game } from '../shared/game.ts';
import { replay, winningInputs } from '../shared/arcade.ts';
import { parseActRecord, parseMixRecord, proveActRecord, proveMix, type ActRecord, type MixRecord, type StoredGame } from '../shared/stored.ts';
import { HttpError } from './errors.ts';

import {safeText} from './text-policy.ts';
export {safeText} from './text-policy.ts';

export function playableGame(input: unknown): Game | undefined {
  const result = gameSchema.safeParse(input);
  if (!result.success) return undefined;
  const game = result.data;
  if (![game.title, game.heroName, game.task, game.win, game.lose].every(safeText)) return undefined;
  if (replay(game, winningInputs(game)).status !== 'won') return undefined;
  return game;
}

/** Игра v2: строгая схема, разрешённое сочетание, известный снимок поля, проверенный выигрыш и безопасные тексты. */
export function playableMix(input: unknown): MixRecord | undefined {
  let record: MixRecord;
  try {
    record = parseMixRecord(input);
  } catch {
    return undefined;
  }
  const words = [record.title, record.heroName, record.detail ?? '', ...(record.because ?? []).flatMap(b => [b.word, b.effect])];
  if (!words.every(safeText)||!safeText(words.join(" "))) return undefined;
  return proveMix(record) ? record : undefined;
}

/** Игра version 4: строгая схема act1, известный снимок, эталон выигрывает, тексты безопасны. */
export function playableAct(input: unknown): ActRecord | undefined {
  let record: ActRecord;
  try {
    record = parseActRecord(input);
  } catch {
    return undefined;
  }
  const words = [record.title, record.heroName, record.detail ?? '', ...(record.because ?? []).flatMap(b => [b.word, b.effect])];
  if (!words.every(safeText)||!safeText(words.join(" "))) return undefined;
  return proveActRecord(record) ? record : undefined;
}

/** Версионированная проверка: v1 по прежним правилам, v2 по правилам mix, v4 по правилам act1. */
export function playableStored(input: unknown): StoredGame | undefined {
  const version = input && typeof input === 'object' ? (input as { version?: unknown }).version : undefined;
  if(version===5){const g=parseCore(input);return g&&keyOf(g)===g.template&&reviewed(g)?g:undefined}
  return version === 2 ? playableMix(input) : version === 1 ? playableGame(input) : version === 4 ? playableAct(input) : undefined;
}

export function requireSafeText(value: string) {
  if (!safeText(value)) throw new HttpError(422, 'unsafe_text', 'Попробуй описать игру без контактов, ссылок и неподходящих слов.');
}
