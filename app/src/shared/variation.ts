import { verifyWorld3, type Generated3, type Theme3 } from './v6/world3d-gen/index.ts';
export type Variation = { targets?: number; resource?: 'more' | 'less'; branches?: boolean };

export function wishes(theme: Theme3, text: string): Variation {
  const t = text.toLowerCase().replaceAll('ё', 'е'),
    v: Variation = {};
  const amount = t.match(
    /(?:^|\s)(один|одного|одну|два|двух|три|трех|четыре|четырех|пять|пяти|\d{1,2})\s+(маяк|малыш)/
  );
  if (
    amount &&
    ((theme === 'volcano' && amount[2] === 'маяк') || (theme === 'giant' && amount[2] === 'малыш'))
  ) {
    const words: Record<string, number> = {
      один: 1,
      одного: 1,
      одну: 1,
      два: 2,
      двух: 2,
      три: 3,
      трех: 3,
      четыре: 4,
      четырех: 4,
      пять: 5,
      пяти: 5,
    };
    v.targets = words[amount[1]] ?? Number(amount[1]);
  }
  if (theme !== 'giant') {
    const noun = theme === 'dive' ? 'воздух' : 'тепл';
    if (t.includes(noun)) {
      if (/(больше|много|дольше|медленнее)/.test(t)) v.resource = 'more';
      else if (/(меньше|мало|быстрее остыва)/.test(t)) v.resource = 'less';
    }
  }
  if (/развил|больше путей|много троп/.test(t)) v.branches = true;
  return v;
}

export function vary(g: Generated3, v: Variation): Generated3 | undefined {
  if (v.targets === undefined && !v.resource) return g;
  const world = structuredClone(g.world),
    q = world.quest;
  if (v.targets !== undefined) {
    if (!Number.isInteger(v.targets) || v.targets < 1 || v.targets > 5) return;
    if (q.type !== 'find' && q.type !== 'light') return;
    const ids = q.type === 'find' ? q.targets : q.beacons;
    const free = q.type === 'find' ? 'forest' : 'ledge';
    const goal = q.type === 'find' ? 'cub' : 'beacon';
    const node = (id: string) => world.nodes.find((n) => n.id === id)!;
    while (ids.length > v.targets) node(ids.pop()!).part = free;
    for (const n of world.nodes) {
      if (ids.length === v.targets) break;
      if (n.part !== free || n.id === world.start) continue;
      ids.push(n.id);
      n.part = goal;
    }
    if (ids.length !== v.targets) return;
  }
  if (v.resource) {
    if (q.type === 'escort') world.mechanics.breath = v.resource === 'more' ? 40 : 22;
    else if (q.type === 'light') world.mechanics.heat!.decay = v.resource === 'more' ? 12 : 6;
    else return;
  }
  const report = verifyWorld3(world);
  return report.ok ? { world, report, attempts: g.attempts } : undefined;
}
export function describe(v: Variation, theme: Theme3) {
  const parts: string[] = [];
  if (v.targets) parts.push((theme === 'giant' ? 'Малышей' : 'Маяков') + ' · ' + v.targets);
  if (v.resource)
    parts.push(
      theme === 'dive'
        ? 'Воздух · ' + (v.resource === 'more' ? 40 : 22) + ' м'
        : 'Расход тепла · 1 за ' + (v.resource === 'more' ? 12 : 6) + ' м'
    );
  return parts.join(' / ');
}
