// «Когда прилетают пчёлы, сад меняет цвет» (ТЗ, раздел 03, направление «Экосистема»: рост, взаимодействие видов,
// смена дня и ночи). Механика-данные v6: дракон сажает семечки, ростки растут только днём и становятся цветами.
// Днём пчёлы вылетают из ульев и опыляют цветы рядом с ульем; опылённый цветок меняет цвет. Ночью рост и пчёлы
// замирают. Цель — четыре цветных цветка, а семечек три: четвёртое даст дикий цветок, к которому пчёлы не долетают,
// если его выкопать. Любой цветок можно выкопать — семечко вернётся, поэтому тупика нет. Решения ребёнка — где
// сажать (только рядом с ульем цветок поменяет цвет) и что сделать с диким цветком.
// Часы дня и ночи хранятся у героя (heat): условия v6 читают только себя и героя, поэтому общий для всех объектов
// счётчик живёт там. Правка словами «Пусть цветные цветы зовут пчёл к соседям»: цветной цветок раз в секунду
// делится пыльцой с соседними цветами — дикий цветок можно не выкапывать, а окружить посадками, и он расцветёт сам.
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import { startState, tick, type SimState } from './sim.ts';
import type { Macro } from './quality.ts';

/** Длина суток в тактах (6 с) и сколько из них длится день (4 с). */
export const BEE_CYCLE = 60;
export const BEE_DAY = 40;
/** Семечек у дракона. */
export const BEE_SEEDS = 3;
/** Сколько дневных секунд растёт росток и сколько раз пчёлы должны прилететь к цветку. */
export const BEE_GROW = 2;
export const BEE_POLLEN = 2;
/** Цветных цветов для победы. */
export const BEE_GOAL = 4;

/**
 * Карты: S — грядка, H — улей, F — дикий цветок, «.» — дорожка (здесь стоит дракон). seed выбирает карту.
 * Дикий цветок стоит между грядками у ульев, но сам к улью не примыкает: без правки пчёлы до него не долетают
 * (его можно выкопать ради пятого семечка), с правкой он расцветает от цветных соседей.
 */
export const BEE_MAPS = [
  ['SSFSS', 'SHSHS', 'SSSSS', '.....'],
  ['SHSSS', 'SSFSS', 'SSSHS', '.....'],
  ['SFSSS', 'SSHSS', 'SSSSS', '.....'],
] as const;

const day = { of: 'hero', var: 'heat', op: '<', value: BEE_DAY } as const;

/** Правила. Порядок — часть детерминизма: часы, рост, пчёлы, касания. */
function beeRules(): V6Rule[] {
  return [
    { id: 'clock', when: { on: 'tick', every: 1, kinds: ['hero'] }, then: [{ do: 'add', to: { rel: 'self' }, var: 'heat', value: 1 }] },
    { id: 'dawn', when: { on: 'reach', kinds: ['hero'], var: 'heat', gte: BEE_CYCLE }, then: [{ do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 }] },
    { id: 'sprout', when: { on: 'tick', every: 10, kinds: ['bud'] }, if: [day], then: [{ do: 'add', to: { rel: 'self' }, var: 'grow', value: 1 }] },
    { id: 'open', when: { on: 'reach', kinds: ['bud'], var: 'grow', gte: BEE_GROW }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'flower' }] },
    { id: 'bees', when: { on: 'tick', every: 10, kinds: ['hive'] }, if: [day], then: [{ do: 'add', to: { rel: 'neighbors', kinds: ['flower'] }, var: 'sound', value: 1 }] },
    { id: 'color', when: { on: 'reach', kinds: ['flower'], var: 'sound', gte: BEE_POLLEN }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'bloom' }] },
    {
      id: 'plant', when: { on: 'tap', kinds: ['soil'] }, if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'bud' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
    },
    // Передумал: росток или нецветной цветок можно выкопать — семечко вернётся.
    {
      id: 'dig', when: { on: 'tap', kinds: ['bud', 'flower'] },
      then: [
        { do: 'become', to: { rel: 'self' }, kind: 'soil' }, { do: 'set', to: { rel: 'self' }, var: 'grow', value: 0 },
        { do: 'set', to: { rel: 'self' }, var: 'sound', value: 0 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 },
      ],
    },
  ];
}

/** Правка «Пусть цветные цветы зовут пчёл к соседям»: днём раз в секунду цветной цветок опыляет соседние цветы. */
export const BEES_SPREAD_RULE: V6Rule = {
  id: 'bees-spread', when: { on: 'tick', every: 10, kinds: ['bloom'] }, if: [day],
  then: [{ do: 'add', to: { rel: 'neighbors', kinds: ['flower'] }, var: 'sound', value: 1 }],
};

export function beeGarden(seed = 1): GameV6 {
  const map = BEE_MAPS[seed % BEE_MAPS.length];
  const objects: GameV6['world']['objects'] = [{ id: 'dragon', kind: 'hero', x: 2, y: 3, vars: { count: BEE_SEEDS, heat: 0 } }];
  let beds = 0, hives = 0;
  map.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === 'S') objects.push({ id: 'bed' + ++beds, kind: 'soil', x, y });
    else if (c === 'H') objects.push({ id: 'hive' + ++hives, kind: 'hive', x, y });
    else if (c === 'F') objects.push({ id: 'wild', kind: 'flower', x, y });
  }));
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['grow'], forbidden: [], promises: ['garden-colors'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: map[0].length, h: map.length, objects },
    rules: beeRules(),
    goal: { type: 'count', kind: 'bloom', atLeast: BEE_GOAL },
    presentation: {
      hero: 'dragon',
      title: 'Пчёлы и сад',
      camera: 'top',
      hints: ['Коснись грядки — посадишь семечко', 'Ростки растут только днём', 'Днём пчёлы летят к цветам рядом с ульем', 'Опылённый цветок меняет цвет', 'Семечек три: дикий цветок можно выкопать — будет четвёртое'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как сад с пчёлами: посадка касанием, пчёлы из ульев, цель — цветные цветы. */
function beeShape(g: GameV6) {
  const plant = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('soil') && r.then.some((e) => e.do === 'become' && e.kind === 'bud'));
  const bees = g.rules.some((r) => r.when.on === 'tick' && r.when.kinds.includes('hive'));
  return plant && bees && g.goal.type === 'count' && g.goal.kind === 'bloom';
}

const near4 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/**
 * Кандидат решения «как садовник»: семечки сажать на грядки у ульев (при правке — вокруг дикого цветка); цветок,
 * до которого пчёлам не долететь, выкопать, если без его семечка цели не набрать; иначе ждать такт на дорожке. Ход строится по прогону
 * симуляции, поэтому годится из середины игры. Доказательство — обычный прогон (certifyV6).
 */
export function planBees(g: GameV6, from: SimState = startState(g)): Macro[] | undefined {
  if (!beeShape(g)) return undefined;
  const { w, h } = g.world;
  const cellOf = (o: { x: number; y: number }) => o.y * w + o.x;
  const spreads = g.rules.some((r) => r.when.on === 'tick' && r.when.kinds.includes('bloom'));
  const out: Macro[] = [];
  let s = from;
  const step = (m: Macro) => {
    out.push(m);
    if (m.ticks < 0) {
      s = tick(g, s, { cell: m.cell, down: true }).state;
      if (!s.won && !s.error) s = tick(g, s, { cell: m.cell, down: false }).state;
    } else s = tick(g, s, { cell: m.cell, down: false }).state;
  };
  const occupied = new Set(s.objects.filter((_, i) => i !== s.heroIndex).map(cellOf));
  const path = Array.from({ length: w * h }, (_, c) => c).find((c) => !occupied.has(c));
  if (path === undefined) return undefined;
  const around = (o: { x: number; y: number }) => s.objects.filter((n) => near4(n, o));
  const hives = (o: { x: number; y: number }) => around(o).filter((n) => n.kind === 'hive').length;
  // Цветок дождётся пчёл: рядом улей, или (при правке) рядом цветной цветок либо росток/цветок у улья.
  const fed = (o: { x: number; y: number }) =>
    hives(o) > 0 || (spreads && around(o).some((n) => n.kind === 'bloom' || ((n.kind === 'bud' || n.kind === 'flower') && hives(n) > 0)));
  // Грядка у улья; при правке лучше та, что рядом с диким цветком: она поможет и ему.
  const score = (o: { x: number; y: number }) => hives(o) * 2 + (spreads ? around(o).filter((n) => n.kind === 'flower' && hives(n) === 0).length : 0);
  for (let n = 0; n < 900 && !s.won && !s.error; n++) {
    const seeds = s.objects[s.heroIndex].vars.count ?? 0;
    // Выкапывать цветок без пчёл рядом — только если без его семечка цели не набрать.
    const hopeful = s.objects.filter((o) => o.kind === 'bloom' || ((o.kind === 'flower' || o.kind === 'bud') && fed(o))).length;
    const hopeless = seeds === 0 && hopeful < BEE_GOAL ? s.objects.find((o) => o.kind === 'flower' && !fed(o)) : undefined;
    const bed = s.objects
      .filter((o) => o.kind === 'soil' && hives(o) > 0)
      .sort((a, b) => score(b) - score(a))[0];
    if (hopeless) step({ cell: cellOf(hopeless), ticks: -1 });
    else if (seeds > 0 && bed) step({ cell: cellOf(bed), ticks: -1 });
    else step({ cell: path, ticks: 0 });
  }
  return s.won ? out : undefined;
}
