// Интерфейс «Подарка из будущего» (variant/1, семейство gift). Изолирован до клиентской отрисовки.
import { HEROES, type Hero } from '../mix/rules.ts';
import { giftV1 } from './data/gift.v1.ts';
import type { VCell } from './engine.ts';
import {
  GIFT_LAWS, GIFT_MAX, GiftError, makeRecord, scene1Start, scene1Step, scene1Wins, scene2Solve, scene2Start, scene2Step, verifyRecord,
  type GiftEffect, type GiftLaw, type GiftRecord, type GiftScene1, type GiftScene2, type GiftState, type GiftStep,
} from './gift.ts';

export * from './gift.ts';

export const GIFT_IDEAS = {
  bridge: {
    title: 'Тропинка для друга', effect: 'bridge',
    text: 'Твой путь к Луне повторит робот-помощник. Пока он стоит на кнопке 🔘, мостики 🌉 опущены.',
    lawText: ['Помощник выходит вместе с тобой', 'Помощник выходит на ход позже'],
  },
  stars: {
    title: 'Звёзды на двоих', effect: 'stars',
    text: 'Помощник идёт твоим прошлым путём сквозь заросли 🌿 и подбирает звёзды, на которые наступит.',
    lawText: ['Помощник выходит вместе с тобой', 'Помощник выходит на ход позже'],
  },
  lantern: {
    title: 'Фонарик из прошлого', effect: 'lantern',
    text: 'Помощник несёт фонарик: тёмные клетки 🌑 проходимы, только когда он рядом.',
    lawText: ['Помощник выходит вместе с тобой', 'Помощник выходит на ход позже'],
  },
} as const satisfies Record<string, { title: string; effect: GiftEffect; text: string; lawText: readonly [string, string] }>;
export type GiftIdea = keyof typeof GIFT_IDEAS;
export const GIFT_IDEA_IDS = Object.keys(GIFT_IDEAS) as GiftIdea[];

export interface GiftSnapshot {
  variantId: string;
  idea: GiftIdea;
  scene1: GiftScene1;
  scene2: GiftScene2;
  /** Эталонная запись (кратчайшая победа сцены 1) и победа сцены 1, после которой сцена 2 не решается. */
  record: readonly number[];
  alt: readonly number[];
  /** Решения сцены 2 с эталонной записью для законов now и late. */
  paths: readonly [readonly number[], readonly number[]];
}

/** Сертификация пары сцен: выбор пути в сцене 1 реально важен, оба закона решаются, эффект помощника срабатывает. */
export function certifyGift(c: { variantId: string; idea: GiftIdea; scene1: GiftScene1; scene2: GiftScene2 }): GiftSnapshot | null {
  const effect = GIFT_IDEAS[c.idea].effect;
  const wins = scene1Wins(c.scene1, GIFT_MAX);
  if (wins.length < 2) return null;
  const min = Math.min(...wins.map((w) => w.length));
  if (min < 3) return null;
  const record = wins.find((w) => w.length === min)!;
  const paths = GIFT_LAWS.map((law) => scene2Solve(c.scene2, record, law, effect, undefined, { states: 20_000, depth: 12 }));
  if (paths.some((p) => !p || p.length < 4)) return null;
  const [a, b] = paths as [number[], number[]];
  const used = (path: number[], law: GiftLaw) => {
    let s = scene2Start(c.scene2, record, law, effect);
    let hit = false, won = false;
    for (const d of path) {
      const r = scene2Step(c.scene2, record, law, effect, s, d);
      if (!r.valid) return { hit, won: false };
      hit ||= r.events.some((e) => e === 'bridge' || e === 'lantern' || e === 'helper-star');
      s = r.state; won = r.won;
    }
    return { hit, won };
  };
  if (!used(a, 'now').hit || !used(b, 'late').hit) return null;
  if (used(a, 'late').won || used(b, 'now').won) return null;
  const alt = wins.find((w) => w.join() !== record.join() && !scene2Solve(c.scene2, w, 'now', effect, undefined, { states: 20_000, depth: 12 }));
  if (!alt) return null;
  return {
    variantId: c.variantId, idea: c.idea,
    scene1: { ...c.scene1, cells: [...c.scene1.cells] },
    scene2: { ...c.scene2, cells: [...c.scene2.cells], limit: Math.max(a.length, b.length) + 2 },
    record, alt, paths: [a, b],
  };
}

export interface GiftGame { version: 3; hero: Hero; variantId: string; law: GiftLaw }

const index = new Map(giftV1.map((g) => [g.variantId, g]));

export function validateGift(value: unknown): GiftGame {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join() !== 'hero,law,variantId,version') {
    throw new GiftError('Неверные поля');
  }
  const v = value as Record<string, unknown>;
  if (v.version !== 3 || typeof v.variantId !== 'string' || !index.has(v.variantId)) throw new GiftError('Неизвестная карта');
  if (typeof v.hero !== 'string' || !(HEROES as readonly string[]).includes(v.hero)) throw new GiftError('Неизвестный герой');
  if (!GIFT_LAWS.includes(v.law as GiftLaw)) throw new GiftError('Недопустимый закон');
  return { version: 3, hero: v.hero as Hero, variantId: v.variantId, law: v.law as GiftLaw };
}

export function createGift(idea: GiftIdea, hero: Hero = 'cat', law: GiftLaw = 'now'): GiftGame {
  const snap = giftV1.find((g) => g.idea === idea);
  if (!snap) throw new GiftError('Нет карты');
  return validateGift({ version: 3, hero, variantId: snap.variantId, law });
}

export const editGiftLaw = (game: GiftGame): GiftGame => validateGift({ ...validateGift(game), law: game.law === 'now' ? 'late' : 'now' });

export interface GiftScene2Session {
  cells: readonly VCell[];
  start: GiftState;
  limit: number;
  record: GiftRecord;
  step(state: GiftState, dir: number): GiftStep;
  hint(state: GiftState): number | null;
  won(state: GiftState): boolean;
}

export function openGift(game: GiftGame) {
  const g = validateGift(game);
  const snap = index.get(g.variantId)!;
  const idea = GIFT_IDEAS[snap.idea];
  return {
    game: g, idea: snap.idea, title: idea.title, text: idea.text, lawText: idea.lawText[GIFT_LAWS.indexOf(g.law)],
    scene1: {
      cells: snap.scene1.cells, start: scene1Start(snap.scene1), limit: snap.scene1.limit,
      step: (s: ReturnType<typeof scene1Start>, dir: number) => scene1Step(snap.scene1, s, dir),
    },
    /** Запись из победы сцены 1 (бросает GiftError, если победы нет или ходов больше GIFT_MAX). */
    record: (moves: readonly number[]) => makeRecord(g.variantId, snap.scene1, moves),
    /** Сцена 2 по записи: сумма и победа сцены 1 перепроверяются. */
    scene2(record: unknown): GiftScene2Session {
      const r = verifyRecord(g.variantId, snap.scene1, record);
      const effect = idea.effect;
      return {
        cells: snap.scene2.cells, start: scene2Start(snap.scene2, r.moves, g.law, effect), limit: snap.scene2.limit, record: r,
        step: (s, d) => scene2Step(snap.scene2, r.moves, g.law, effect, s, d),
        hint: (s) => scene2Solve(snap.scene2, r.moves, g.law, effect, s)?.[0] ?? null,
        won: (s) => snap.scene2.cells[s.at] === 'goal' && !s.left,
      };
    },
  };
}

export const giftIds = () => [...index.keys()];
