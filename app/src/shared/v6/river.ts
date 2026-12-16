// «Я дракон, хочу, чтобы река текла в гору» (ТЗ, раздел 02, таблица «один мир — один герой»). Механика-данные v6:
// касание копает канаву из ограниченного запаса, вода из родника бежит по канавам в любую сторону — и в гору тоже,
// мельница рядом с водой начинает крутиться. Цель — обе мельницы крутятся одновременно.
// Решение игрока: скала перекрывает прямой путь, канав хватает только на одну магистраль поверху, а не на две ветки.
// Правка словами «Пусть вода размывает камни»: вода превращает соседнюю скалу в канаву — тот же жест даёт другой итог.
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import type { Macro } from './quality.ts';

/** Карта: M — мельница, R — скала, W — родник, «.» — земля. Строка — y, символ — x. Мельницы наверху (в гору). */
export const RIVER_MAP = ['M...M', '..R..', 'R...R', '..W..'] as const;
/** Канав в запасе: кратчайшая магистраль к обеим мельницам — 6 (обход скалы поверху), две отдельные ветки — 7. */
export const RIVER_DITCHES = 6;

/** Правила реки. Порядок — часть детерминизма: копать, закапывать, течь, крутить. */
function riverRules(): V6Rule[] {
  return [
    {
      id: 'dig', when: { on: 'tap', kinds: ['soil'] }, if: [{ of: 'hero', var: 'count', op: '<', value: RIVER_DITCHES }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'ditch' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }],
    },
    // Выход из ошибки без сброса: сухую канаву можно закопать и вернуть её в запас.
    {
      id: 'fill', when: { on: 'tap', kinds: ['ditch'] },
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'soil' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
    },
    { id: 'flow', when: { on: 'tick', every: 1, kinds: ['stream'] }, then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['ditch'] }, kind: 'stream' }] },
    { id: 'turn', when: { on: 'tick', every: 1, kinds: ['stream'] }, then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['mill'] }, kind: 'wheel' }] },
  ];
}

/** Правка «Пусть вода размывает камни»: скала рядом с водой становится канавой (вода сама прокладывает путь). */
export const ERODE_RULE: V6Rule = {
  id: 'rocks-erode', when: { on: 'tick', every: 2, kinds: ['stream'] },
  then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['rock'] }, kind: 'ditch' }],
};

export function riverMills(seed = 1): GameV6 {
  const objects: GameV6['world']['objects'] = [];
  let spring = { x: 0, y: 0 };
  const names: Record<string, [string, GameV6['world']['objects'][number]['kind']]> = { M: ['mill', 'mill'], R: ['rock', 'rock'], W: ['spring', 'stream'], '.': ['land', 'soil'] };
  const counts = new Map<string, number>();
  RIVER_MAP.forEach((row, y) => [...row].forEach((c, x) => {
    const [name, kind] = names[c];
    const n = (counts.get(name) ?? 0) + 1;
    counts.set(name, n);
    objects.push({ id: name + n, kind, x, y });
    if (c === 'W') spring = { x, y };
  }));
  objects.unshift({ id: 'dragon', kind: 'hero', x: spring.x, y: spring.y, vars: { count: 0 } });
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['flow', 'build'], forbidden: [], promises: ['river-turns'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: RIVER_MAP[0].length, h: RIVER_MAP.length, objects },
    rules: riverRules(),
    goal: { type: 'count', kind: 'wheel', atLeast: 2 },
    presentation: {
      hero: 'dragon',
      title: 'Река в гору',
      camera: 'top',
      hints: ['Коснись земли — выкопаешь канаву', 'Вода бежит по канавам даже в гору', 'Канав всего ' + RIVER_DITCHES + ' — коснись канавы, чтобы закопать', 'Нужно, чтобы крутились обе мельницы'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как река: касанием копается канава, вода растекается по канавам. Распознаётся по устройству правил. */
function riverShape(g: GameV6) {
  const dig = g.rules.find((r) => r.when.on === 'tap' && r.then.some((e) => e.do === 'become' && e.to.rel === 'self' && e.kind === 'ditch'));
  const flow = g.rules.find((r) => r.when.on === 'tick' && r.when.kinds.includes('stream') && r.then.some((e) => e.do === 'become' && e.kind === 'stream' && e.to.rel === 'neighbors'));
  const erodes = g.rules.some((r) => r.when.on === 'tick' && r.when.kinds.includes('stream') && r.then.some((e) => e.do === 'become' && e.kind === 'ditch' && e.to.kinds?.includes('rock')));
  return dig && flow && g.goal.type === 'count' ? { erodes, goal: g.goal.kind } : undefined;
}

/**
 * Кандидат решения для реки: дерево канав минимальной цены от воды к клеткам рядом с каждой целью
 * (земля — 1 канава, скала при размыве — 0, иначе непроходима), копается от воды наружу, затем ожидание.
 * Это только предложение: доказательство — обычный прогон симуляции (replayWins), как у любой игры v6.
 */
export function planRiver(g: GameV6): Macro[] | undefined {
  const shape = riverShape(g);
  if (!shape) return undefined;
  const { w, h } = g.world;
  const at = new Map<number, string>();
  for (const o of g.world.objects) if (o.kind !== 'hero') at.set(o.y * w + o.x, o.kind);
  const cost = (c: number) => { const k = at.get(c); return k === 'soil' || k === 'ditch' ? 1 : k === 'rock' && shape.erodes ? 0 : Infinity; };
  const near = (c: number) => [c - w, c + w, ...(c % w ? [c - 1] : []), ...(c % w < w - 1 ? [c + 1] : [])].filter((n) => n >= 0 && n < w * h);
  const targets = [...at].filter(([, k]) => k === shape.goal || (shape.goal === 'wheel' && k === 'mill')).map(([c]) => c);
  let tree = new Set([...at].filter(([, k]) => k === 'stream').map(([c]) => c));
  const dug: number[] = [];
  // Жадно: каждый раз ближайшая к дереву цель (0-1 поиск по цене канав), путь добавляется к дереву.
  const left = new Set(targets);
  while (left.size) {
    const dist = new Map<number, number>(), prev = new Map<number, number>();
    const dq: number[] = [...tree];
    for (const c of tree) dist.set(c, 0);
    let best: { t: number; via: number } | undefined;
    while (dq.length) {
      const c = dq.shift()!;
      for (const n of near(c)) {
        if (left.has(n) && (!best || dist.get(c)! < dist.get(best.via)!)) best = { t: n, via: c };
        const step = cost(n);
        if (!Number.isFinite(step)) continue;
        const d = dist.get(c)! + step;
        if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); prev.set(n, c); if (step === 0) dq.unshift(n); else dq.push(n); }
      }
    }
    if (!best) return undefined;
    const path: number[] = [];
    for (let c = best.via; !tree.has(c); c = prev.get(c)!) path.unshift(c);
    for (const c of path) if (at.get(c) === 'soil') dug.push(c);
    tree = new Set([...tree, ...path]);
    left.delete(best.t);
    // Цель рядом с деревом закрывает и другие цели рядом с той же клеткой.
    for (const t of [...left]) if (near(t).some((n) => tree.has(n))) left.delete(t);
  }
  // Ожидание: пролёт над родником (не касание) — вода успевает дойти до мельниц.
  const spring = [...at].find(([, k]) => k === 'stream')![0];
  return [...dug.map((cell): Macro => ({ cell, ticks: -1 })), ...Array.from({ length: w * h }, (): Macro => ({ cell: spring, ticks: 0 }))];
}
