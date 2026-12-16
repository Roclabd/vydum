// «Застенчивый зверёк выходит, когда я отхожу» (ТЗ, раздел 03, направление «Забота»). Механика-данные v6:
// у норок свои привычки. Пока дракон рядом, зверёк сидит в норке; если отойти подальше и подождать, он выглядывает
// и ест ягоды у норки. Каждая съеденная ягода — шаг доверия; если подойти к зверьку вплотную, он прячется и доверие
// падает. Три шага доверия — зверёк становится другом и больше не прячется. Цель — подружиться со всеми тремя.
// Ягоды берутся у куста (корзинка на две), поэтому тупика нет: ягоды не кончаются, грядки под ягоды не исчезают.
// Правка словами «Пусть друзья угощают соседей»: друг сам кладёт ягоды на соседние полянки — тот же путь игрока
// даёт другой итог (соседей кормят друзья, подходить и пугать их уже не нужно).
import { validateV6, type GameV6, type Kind, type V6Rule } from './contract.ts';
import { startState, tick, type SimState } from './sim.ts';
import type { Macro } from './quality.ts';

/**
 * Карта: B — норка, S — полянка под ягоду, T — ягодный куст, «.» — пустая трава (по ней можно ходить).
 * Норки стоят наискосок цепочкой: полянка между двумя норками кормит обе — выгодно, но там ближе к обоим.
 */
export const SHY_MAP = ['BS....T', 'SBS....', '.SB....', '.......', '.......'] as const;
/** Ягод в корзинке. */
export const SHY_BASKET = 2;
/** Сколько тактов дракон должен держаться подальше, чтобы зверёк выглянул (1,5 с). */
export const SHY_PATIENCE = 15;
/** Шагов доверия до дружбы. */
export const SHY_TRUST = 3;
/** «Подальше»: столько шагов (с диагональю) от норки зверёк считает безопасными. */
export const SHY_FAR = 3;

const far = { dist: 'hero', op: '>=', value: SHY_FAR } as const;

/** Правила. Порядок — часть детерминизма. */
function shyRules(): V6Rule[] {
  return [
    // Куст наполняет корзинку (count у героя — сколько ягод уже разложено из корзинки).
    { id: 'pick', when: { on: 'tap', kinds: ['tree'] }, then: [{ do: 'set', to: { rel: 'hero' }, var: 'count', value: 0 }] },
    {
      id: 'place', when: { on: 'tap', kinds: ['soil'] }, if: [{ of: 'hero', var: 'count', op: '<', value: SHY_BASKET }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'berry' }, { do: 'set', to: { rel: 'self' }, var: 'count', value: 0 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }],
    },
    // Передумал: ягоду можно забрать обратно в корзинку.
    {
      id: 'unplace', when: { on: 'tap', kinds: ['berry'] },
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'soil' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
    },
    // Привычка норки: спокойствие копится, пока дракон далеко, и обнуляется, если он подошёл.
    { id: 'quiet', when: { on: 'tick', every: 1, kinds: ['burrow'] }, if: [far], then: [{ do: 'add', to: { rel: 'self' }, var: 'count', value: 1 }] },
    { id: 'startle', when: { on: 'tick', every: 1, kinds: ['burrow'] }, if: [{ dist: 'hero', op: '<', value: SHY_FAR }], then: [{ do: 'set', to: { rel: 'self' }, var: 'count', value: 0 }] },
    {
      id: 'peek', when: { on: 'reach', kinds: ['burrow'], var: 'count', gte: SHY_PATIENCE },
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'critter' }, { do: 'set', to: { rel: 'self' }, var: 'count', value: 0 }],
    },
    // Подошёл вплотную — зверёк прячется, доверие падает.
    {
      id: 'hide', when: { on: 'tick', every: 1, kinds: ['critter'] }, if: [{ dist: 'hero', op: '<=', value: 1 }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'burrow' }, { do: 'add', to: { rel: 'self' }, var: 'grow', value: -1 }],
    },
    // Зверёк надкусывает ягоды рядом; надкушенная ягода съедается и даёт доверие всем зверькам рядом с ней.
    { id: 'nibble', when: { on: 'tick', every: 5, kinds: ['critter'] }, then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: ['berry'] }, var: 'count', value: 1 }] },
    {
      id: 'eaten', when: { on: 'reach', kinds: ['berry'], var: 'count', gte: 1 },
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'soil' }, { do: 'add', to: { rel: 'neighbors', kinds: ['critter'] }, var: 'grow', value: 1 }],
    },
    { id: 'tame', when: { on: 'reach', kinds: ['critter'], var: 'grow', gte: SHY_TRUST }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'friend' }] },
  ];
}

/** Правка «Пусть друзья угощают соседей»: друг раз в секунду кладёт ягоды на пустые полянки рядом. */
export const FRIENDS_SHARE_RULE: V6Rule = {
  id: 'friends-share', when: { on: 'tick', every: 10, kinds: ['friend'] },
  then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['soil'] }, kind: 'berry' }, { do: 'set', to: { rel: 'neighbors', kinds: ['berry'] }, var: 'count', value: 0 }],
};

export function shyMeadow(seed = 1): GameV6 {
  const objects: GameV6['world']['objects'] = [];
  const names: Record<string, [string, Kind] | undefined> = { B: ['burrow', 'burrow'], S: ['glade', 'soil'], T: ['bush', 'tree'], '.': undefined };
  const counts = new Map<string, number>();
  SHY_MAP.forEach((row, y) => [...row].forEach((c, x) => {
    const named = names[c];
    if (!named) return;
    const [name, kind] = named;
    const n = (counts.get(name) ?? 0) + 1;
    counts.set(name, n);
    objects.push({ id: name + n, kind, x, y });
  }));
  // Дракон начинает внизу, на траве, не рядом с норками.
  objects.unshift({ id: 'dragon', kind: 'hero', x: 4, y: 4, vars: { count: 0 } });
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['care'], forbidden: [], promises: ['critters-trust'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: SHY_MAP[0].length, h: SHY_MAP.length, objects },
    rules: shyRules(),
    goal: { type: 'count', kind: 'friend', atLeast: 3 },
    presentation: {
      hero: 'dragon',
      title: 'Застенчивые зверьки',
      camera: 'top',
      hints: ['Возьми ягоды у куста', 'Положи ягоду на полянку у норки', 'Отойди подальше и подожди — зверёк выглянет', 'Подойдёшь близко — спрячется', 'Три ягоды — и зверёк твой друг'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как «застенчивые зверьки»: норка выглядывает по спокойствию, зверёк приручается доверием. */
function shyShape(g: GameV6) {
  const peek = g.rules.some((r) => r.when.on === 'reach' && r.when.kinds.includes('burrow') && r.then.some((e) => e.do === 'become' && e.kind === 'critter'));
  const tame = g.rules.some((r) => r.when.on === 'reach' && r.when.kinds.includes('critter') && r.then.some((e) => e.do === 'become' && e.kind === 'friend'));
  const pick = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('tree'));
  return peek && tame && pick && g.goal.type === 'count' && g.goal.kind === 'friend';
}

const cheb = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const near4 = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/**
 * Кандидат решения: раунды «к кусту → разложить ягоды на полянки, где больше неприручённых соседей → отойти
 * на траву подальше от всех и ждать, пока ягоды съедят». Ход строится по прогону симуляции, поэтому план годится
 * и из середины игры (после ошибок ребёнка). Это только предложение: доказательство — обычный прогон (certifyV6).
 */
export function planShy(g: GameV6, from: SimState = startState(g)): Macro[] | undefined {
  if (!shyShape(g)) return undefined;
  const { w, h } = g.world;
  const out: Macro[] = [];
  let s = from;
  const step = (m: Macro) => {
    out.push(m);
    if (m.ticks < 0) {
      s = tick(g, s, { cell: m.cell, down: true }).state;
      if (!s.won && !s.error) s = tick(g, s, { cell: m.cell, down: false }).state;
    } else s = tick(g, s, { cell: m.cell, down: false }).state;
  };
  const cellOf = (o: { x: number; y: number }) => o.y * w + o.x;
  const bush = s.objects.find((o) => o.kind === 'tree');
  if (!bush) return undefined;
  const wild = () => s.objects.filter((o) => o.kind === 'burrow' || o.kind === 'critter');
  // Ждать на пустой траве, где ближайшая неприручённая норка дальше всего.
  const occupied = new Set(s.objects.filter((_, i) => i !== s.heroIndex).map(cellOf));
  const grass = Array.from({ length: w * h }, (_, c) => c).filter((c) => !occupied.has(c));
  for (let round = 0; round < 12 && !s.won && !s.error; round++) {
    if ((s.objects[s.heroIndex].vars.count ?? 0) > 0) step({ cell: cellOf(bush), ticks: -1 });
    const glades = s.objects
      .filter((o) => o.kind === 'soil')
      .map((o) => ({ o, score: wild().filter((b) => near4(b, o)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
    for (const { o } of glades) if (!s.won) step({ cell: cellOf(o), ticks: -1 });
    if (s.won) break;
    const spot = grass
      .map((c) => ({ c, d: Math.min(...wild().map((b) => cheb(b, { x: c % w, y: Math.floor(c / w) }))) }))
      .sort((a, b) => b.d - a.d)[0];
    if (!spot) return undefined;
    // Ждать, пока у норок не останется ягод (и не дольше 8 с).
    for (let t = 0; t < 80 && !s.won && !s.error; t++) {
      step({ cell: spot.c, ticks: 0 });
      const left = s.objects.some((o) => o.kind === 'berry' && wild().some((b) => near4(b, o)));
      if (!left && t > SHY_PATIENCE) break;
    }
  }
  return s.won ? out : undefined;
}
