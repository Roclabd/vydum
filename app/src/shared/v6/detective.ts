// «Узнай по следам, кто съел радугу» (ТЗ, раздел 03, направление «Детектив»). Механика-данные v6:
// на поляне три подозреваемых и три следа. Рассмотренный след — это знание дракона (примета виновника);
// подозреваемый без этой приметы сразу получает алиби. Когда найдены две улики, можно указать на подозреваемого:
// виновник признаётся, невиновный показывает алиби. Догадку можно проверить двумя разными парами улик —
// или третьей уликой, или вопросом подозреваемому (причинная цепочка «след → примета → кто отпадает»).
// Правка словами «Пусть виноватый сам признаётся»: как только найдены две улики, виновник выходит сам.
import { validateV6, type GameV6, type Kind, type V6Rule, type Var } from './contract.ts';

/** Приметы: грязные лапы, большой рост, радужное свечение. Какие из них у кого — зависит от seed. */
export const DETECTIVE_TRAITS = ['wet', 'height', 'light'] as const satisfies readonly Var[];
type Trait = (typeof DETECTIVE_TRAITS)[number];
/** Сколько улик нужно, чтобы указать на подозреваемого. */
export const DETECTIVE_EVIDENCE = 2;

/** Карта: P — место подозреваемого, K — след, T — дерево, «.» — трава. */
export const DETECTIVE_MAP = ['.P.P.P', '......', 'T....T', 'K.K.K.'] as const;

/** Перестановка из seed: порядок примет (6 вариантов) × кто где стоит (3 варианта). */
function deal(seed: number) {
  const perms: Trait[][] = [];
  for (const a of DETECTIVE_TRAITS) for (const b of DETECTIVE_TRAITS) for (const c of DETECTIVE_TRAITS) if (a !== b && b !== c && a !== c) perms.push([a, b, c]);
  const [t0, t1, t2] = perms[seed % 6];
  // Виновник — все три приметы; первый невиновный — t0 и t1 (без t2), второй — только t2.
  const roles = [{ traits: [t0, t1, t2], culprit: true }, { traits: [t0, t1], culprit: false }, { traits: [t2], culprit: false }];
  const shift = Math.floor(seed / 6) % 3;
  return { order: [t0, t1, t2], roles: roles.map((_, i) => roles[(i + shift) % 3]) };
}

function detectiveRules(): V6Rule[] {
  const look = DETECTIVE_TRAITS.map((t): V6Rule => ({
    id: 'look-' + t, when: { on: 'tap', kinds: ['track'] }, if: [{ of: 'self', var: t, op: '>=', value: 1 }],
    then: [{ do: 'atLeast', to: { rel: 'hero' }, var: t, value: 1 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }, { do: 'become', to: { rel: 'self' }, kind: 'studied' }],
  }));
  const clear = DETECTIVE_TRAITS.map((t): V6Rule => ({
    id: 'clear-' + t, when: { on: 'tick', every: 1, kinds: ['suspect'] },
    if: [{ of: 'hero', var: t, op: '>=', value: 1 }, { of: 'self', var: t, op: '==', value: 0 }],
    then: [{ do: 'become', to: { rel: 'self' }, kind: 'alibi' }],
  }));
  const enough = { of: 'hero', var: 'count', op: '>=', value: DETECTIVE_EVIDENCE } as const;
  return [
    ...look,
    ...clear,
    { id: 'accuse', when: { on: 'tap', kinds: ['suspect'] }, if: [enough, { of: 'self', var: 'heat', op: '>=', value: 1 }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'culprit' }] },
    { id: 'ask', when: { on: 'tap', kinds: ['suspect'] }, if: [enough, { of: 'self', var: 'heat', op: '==', value: 0 }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'alibi' }] },
  ];
}

/** Правка «Пусть виноватый сам признаётся»: при двух уликах виновник выходит сам, указывать не нужно. */
export const CONFESS_RULE: V6Rule = {
  id: 'confess', when: { on: 'tick', every: 1, kinds: ['suspect'] },
  if: [{ of: 'hero', var: 'count', op: '>=', value: DETECTIVE_EVIDENCE }, { of: 'self', var: 'heat', op: '>=', value: 1 }],
  then: [{ do: 'become', to: { rel: 'self' }, kind: 'culprit' }],
};

/**
 * Игра «Кто съел радугу». Виновник отмечен heat = 1 — клиент это не показывает (это ответ загадки).
 * Приметы у подозреваемых и следов — переменные wet / height / light = 1.
 */
export function rainbowThief(seed = 1): GameV6 {
  const { order, roles } = deal(seed);
  const objects: GameV6['world']['objects'] = [{ id: 'dragon', kind: 'hero', x: 0, y: 1, vars: { count: 0 } }];
  let p = 0, k = 0, t = 0;
  DETECTIVE_MAP.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === 'P') {
      const r = roles[p++];
      const vars: Partial<Record<Var, number>> = Object.fromEntries(r.traits.map((tr) => [tr, 1]));
      if (r.culprit) vars.heat = 1;
      objects.push({ id: 'suspect' + p, kind: 'suspect', x, y, vars });
    } else if (c === 'K') {
      objects.push({ id: 'track' + (k + 1), kind: 'track', x, y, vars: { [order[k]]: 1 } });
      k++;
    } else if (c === 'T') objects.push({ id: 'tree' + ++t, kind: 'tree' as Kind, x, y });
  }));
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['detect'], forbidden: [], promises: ['culprit-found'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: DETECTIVE_MAP[0].length, h: DETECTIVE_MAP.length, objects },
    rules: detectiveRules(),
    goal: { type: 'count', kind: 'culprit', atLeast: 1 },
    presentation: {
      hero: 'dragon',
      title: 'Кто съел радугу',
      camera: 'top',
      hints: ['Коснись следа — рассмотришь примету', 'Кто без этой приметы — не виноват', 'Две улики — можно указать на подозреваемого', 'Не уверен? Найди третью улику или спроси'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}
