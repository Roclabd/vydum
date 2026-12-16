// «Построй дорогу из моих хлопков» (ТЗ, раздел 03, направление «Музыка»: повтор ритма, движение в такт, визуальный
// ритм без звука). Механика-данные v6: через реку надо проложить дорогу из шести камней. Каждый камень — нота:
// короткая строится одним хлопком, длинная — двумя хлопками на двух соседних ударах. Хлопок засчитывается только
// в такт и один на удар: удар раз в секунду, окно — первые 0,3 с удара. Поэтому дорога звучит как ритм:
// короткая нота — один удар, длинная — два. Узор коротких и длинных нот
// на реке — ритм, который ребёнок повторяет; seed задаёт узор. Хлопок мимо такта сбивает недостроенную длинную ноту,
// пропущенный удар — тоже. Проиграть нельзя: ноты ждут сколько угодно.
// Часы ударов — у героя (heat 0…9), там же отметка «в этот удар уже хлопали» (hero.sound): условия v6 читают
// только себя и героя. Ритм виден без звука: клиент пульсирует
// дорогой и героем по heat, окно такта — heat < CLAP_WINDOW. Хлопок в клиенте — касание ноты (или микрофон, если
// разрешён); в данных это одно и то же касание.
// Правка словами «Пусть хлопок отзывается эхом»: новый камень сам хлопает по следующей ноте — один хлопок строит
// подряд все короткие ноты до длинной, а длинной остаётся один хлопок вместо двух.
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import { startState, tick, type SimState } from './sim.ts';
import type { Macro } from './quality.ts';

/** Удар раз в столько тактов (1 с). */
export const CLAP_BEAT = 10;
/** Окно такта: хлопок засчитывается, пока heat < CLAP_WINDOW (0,3 с от начала удара). */
export const CLAP_WINDOW = 3;
/** Нот на дороге и длинных среди них. */
export const CLAP_ROAD = 6;
export const CLAP_LONGS = 2;

/** Узоры: пары мест длинных нот (15 вариантов). */
const PATTERNS: [number, number][] = [];
for (let a = 0; a < CLAP_ROAD; a++) for (let b = a + 1; b < CLAP_ROAD; b++) PATTERNS.push([a, b]);

/** Узор дороги по seed: «.» — короткая нота, «—» — длинная (для подсказки и тестов). */
export const clapPattern = (seed: number) => {
  const longs = PATTERNS[seed % PATTERNS.length];
  return Array.from({ length: CLAP_ROAD }, (_, i) => (longs.includes(i) ? '—' : '.')).join('');
};

const inBeat = { of: 'hero', var: 'heat', op: '<', value: CLAP_WINDOW } as const;
const ready = { of: 'self', var: 'light', op: '>=', value: 1 } as const;

/** Правила. Порядок — часть детерминизма: граница удара раньше хлопка, хлопок раньше «камень готов», часы — в конце. */
function clapRules(): V6Rule[] {
  return [
    // Начало удара: длинная нота, по которой в прошлый удар не хлопали, сбивается.
    { id: 'miss', when: { on: 'tick', every: CLAP_BEAT, kinds: ['long'] }, if: [{ of: 'self', var: 'sound', op: '==', value: 0 }], then: [{ do: 'set', to: { rel: 'self' }, var: 'count', value: 0 }] },
    { id: 'hush', when: { on: 'tick', every: CLAP_BEAT, kinds: ['long'] }, then: [{ do: 'set', to: { rel: 'self' }, var: 'sound', value: 0 }] },
    {
      id: 'clap', when: { on: 'tap', kinds: ['note', 'long'] }, if: [ready, inBeat, { of: 'hero', var: 'sound', op: '==', value: 0 }],
      then: [
        { do: 'add', to: { rel: 'self' }, var: 'count', value: 1 }, { do: 'set', to: { rel: 'self' }, var: 'sound', value: 1 },
        { do: 'set', to: { rel: 'hero' }, var: 'sound', value: 1 },
      ],
    },
    {
      id: 'offbeat', when: { on: 'tap', kinds: ['long'] }, if: [ready, { of: 'hero', var: 'heat', op: '>=', value: CLAP_WINDOW }],
      then: [{ do: 'set', to: { rel: 'self' }, var: 'count', value: 0 }, { do: 'set', to: { rel: 'self' }, var: 'sound', value: 0 }],
    },
    // «Камень готов» — по такту, а не по переходу порога: так эхо из правки не замыкает цепочку на себя.
    { id: 'settle', when: { on: 'tick', every: 1, kinds: ['note'] }, if: [{ of: 'self', var: 'count', op: '>=', value: 1 }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'stone' }] },
    { id: 'settle-long', when: { on: 'tick', every: 1, kinds: ['long'] }, if: [{ of: 'self', var: 'count', op: '>=', value: 2 }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'stone' }] },
    { id: 'next', when: { on: 'become', kinds: ['stone'] }, then: [{ do: 'set', to: { rel: 'neighbors', kinds: ['note', 'long'] }, var: 'light', value: 1 }] },
    { id: 'clock', when: { on: 'tick', every: 1, kinds: ['hero'] }, then: [{ do: 'add', to: { rel: 'self' }, var: 'heat', value: 1 }] },
    // Новый удар: часы с нуля, хлопать снова можно.
    { id: 'beat', when: { on: 'reach', kinds: ['hero'], var: 'heat', gte: CLAP_BEAT }, then: [{ do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 }, { do: 'set', to: { rel: 'self' }, var: 'sound', value: 0 }] },
  ];
}

/** Правка «Пусть хлопок отзывается эхом»: новый камень сам хлопает по следующей ноте. */
export const CLAPS_ECHO_RULE: V6Rule = {
  id: 'claps-echo', when: { on: 'become', kinds: ['stone'] },
  then: [{ do: 'add', to: { rel: 'neighbors', kinds: ['note', 'long'] }, var: 'count', value: 1 }, { do: 'set', to: { rel: 'neighbors', kinds: ['long'] }, var: 'sound', value: 1 }],
};

export function clapRoad(seed = 1): GameV6 {
  const pattern = clapPattern(seed);
  const objects: GameV6['world']['objects'] = [{ id: 'dragon', kind: 'hero', x: 0, y: 1, vars: { heat: 0, sound: 0 } }];
  [...pattern].forEach((c, i) => objects.push({
    id: 'note' + (i + 1), kind: c === '—' ? 'long' : 'note', x: i + 1, y: 1, vars: i === 0 ? { light: 1 } : {},
  }));
  objects.push({ id: 'shore', kind: 'island', x: CLAP_ROAD + 1, y: 1 });
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['clap', 'build'], forbidden: [], promises: ['road-from-claps'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: CLAP_ROAD + 2, h: 3, objects },
    rules: clapRules(),
    goal: { type: 'count', kind: 'stone', atLeast: CLAP_ROAD },
    presentation: {
      hero: 'dragon',
      title: 'Дорога из хлопков',
      camera: 'side',
      hints: ['Хлопай, когда дорога вспыхивает', 'Один хлопок на вспышку', 'Короткая нота — один хлопок', 'Длинная — два хлопка на двух вспышках подряд', 'Мимо такта длинная нота сбивается'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как дорога из хлопков: хлопок по готовой ноте, часы ударов у героя, цель — камни. */
function clapShape(g: GameV6) {
  const clap = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('note'));
  const clock = g.rules.some((r) => r.when.on === 'tick' && r.when.kinds.includes('hero'));
  return clap && clock && g.goal.type === 'count' && g.goal.kind === 'stone';
}

/**
 * Кандидат решения «как музыкант»: на каждом ударе, пока окно открыто, один хлопок по готовой ноте; иначе ждать
 * такт. Ход строится по прогону симуляции, поэтому годится из середины игры. Доказательство — обычный прогон.
 */
export function planClaps(g: GameV6, from: SimState = startState(g)): Macro[] | undefined {
  if (!clapShape(g)) return undefined;
  const { w } = g.world;
  const cellOf = (o: { x: number; y: number }) => o.y * w + o.x;
  const out: Macro[] = [];
  let s = from;
  const step = (m: Macro) => {
    out.push(m);
    if (m.ticks < 0) {
      s = tick(g, s, { cell: m.cell, down: true }).state;
      if (!s.won && !s.error) s = tick(g, s, { cell: m.cell, down: false }).state;
    } else s = tick(g, s, { cell: m.cell, down: false }).state;
  };
  const shore = s.objects.find((o) => o.kind === 'island');
  const rest = shore ? cellOf(shore) : 0;
  for (let n = 0; n < 600 && !s.won && !s.error; n++) {
    const next = s.objects.find((o) => (o.kind === 'note' || o.kind === 'long') && (o.vars.light ?? 0) >= 1);
    const hero = s.objects[s.heroIndex].vars;
    if (next && (hero.heat ?? 0) < CLAP_WINDOW && !hero.sound) step({ cell: cellOf(next), ticks: -1 });
    else step({ cell: rest, ticks: 0 });
  }
  return s.won ? out : undefined;
}
