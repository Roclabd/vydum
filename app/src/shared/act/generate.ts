// Офлайн-генератор полей act1. Используется только scripts/build-act-levels.ts и тестом паритета:
// опубликованная игра открывается по снимку, поэтому правка генератора её не меняет.
import { at, guardRoutes, litMask } from './engine.ts';
import type { Act, ActCell, ActMode, ActState } from './rules.ts';
import type { ActWorld } from './engine.ts';

const N = 25;
const lcg = (x: number) => (Math.imul(1664525, x) + 1013904223) >>> 0;

export const emptyState = (a: number): ActState => ({
  a, left: 0, hold: 0, used: 0, bridge: 0, door: 0, dark: 0, form: 0, rocks: 0, fol: [], wait: 0, brush: 0,
});

/** Поле для (взаимодействие, движение, seed) или null, если стартовая позиция сразу проигрышная. */
export function generate(act: Act, mode: ActMode, seed: number): ActWorld | null {
  let x = lcg(seed * 7919 + act.length * 104729 + (mode === 'slide' ? 13 : 0));
  const rnd = (n: number) => { x = lcg(x); return (x >>> 8) % n; };
  const cells: ActCell[] = Array.from({ length: N }, () => '');
  const free = new Set(Array.from({ length: N }, (_, i) => i));
  const take = (p: number, c: ActCell) => { cells[p] = c; free.delete(p); return p; };
  const put = (c: ActCell) => {
    const list = [...free];
    if (!list.length) return -1;
    return take(list[rnd(list.length)], c);
  };
  const putMany = (c: ActCell, n: number) => { const out: number[] = []; for (let i = 0; i < n; i++) { const p = put(c); if (p >= 0) out.push(p); } return out; };
  const near = (p: number) => [0, 1, 2, 3].map((d) => at(p, d)).filter((q) => q >= 0);

  const startCell = [20, 21, 22, 23, 24, 15, 19][rnd(7)];
  const s = emptyState(take(startCell, ''));
  const stars = (n: number) => { for (const p of putMany('star', n)) if (p >= 0) s.left |= 1 << p; };
  const walls = (lo: number, hi: number) => putMany('wall', lo + rnd(hi - lo + 1));

  /** Сплошная линия (ряд или столбец) из клеток c, кроме одной-двух клеток other. */
  const line = (c: ActCell, other: ActCell | null) => {
    const vertical = rnd(2) === 1, k = 1 + rnd(3);
    const cellsOf = Array.from({ length: 5 }, (_, i) => (vertical ? i * 5 + k : k * 5 + i));
    if (cellsOf.includes(s.a)) return [];
    const hole = other ? cellsOf[rnd(5)] : -1;
    for (const p of cellsOf) if (free.has(p)) take(p, p === hole ? other! : c);
    return cellsOf;
  };

  switch (act) {
    case 'sleep': {
      const sleepers = putMany('sleeper', 1 + rnd(2));
      for (const z of sleepers) {
        const around = near(z).filter((q) => free.has(q));
        for (let i = 0; i < Math.min(around.length, 1 + rnd(2)); i++) take(around.splice(rnd(around.length), 1)[0], 'rug');
      }
      stars(3); walls(2, 4);
      break;
    }
    case 'carry': {
      const friends = putMany('friend', 1 + rnd(2));
      for (const f of friends) s.left |= 1 << f;
      putMany('gift', friends.length);
      stars(rnd(2)); walls(3, 5);
      break;
    }
    case 'follow': {
      const pups = putMany('pup', 1 + rnd(2));
      for (const p of pups) s.wait |= 1 << p;
      put('home'); stars(rnd(2)); walls(3, 5);
      break;
    }
    case 'throw': {
      if (rnd(2)) line('water', null); else line('wall', null);
      putMany('ball', 1 + rnd(2)); stars(2 + rnd(2)); walls(1, 3);
      break;
    }
    case 'lever': {
      line('wall', rnd(2) ? 'door' : 'gate');
      put('lever'); putMany('door', rnd(2)); putMany('gate', rnd(2)); stars(2 + rnd(2)); walls(1, 3);
      break;
    }
    case 'bridge': {
      line('water', rnd(3) ? null : 'wall');
      putMany('plank', 1 + rnd(2)); stars(2 + rnd(2)); walls(1, 3);
      break;
    }
    case 'shape': {
      line('wall', 'gap');
      putMany('mushroom', 1 + rnd(2));
      for (const r of putMany('rock', 1 + rnd(2))) if (r >= 0) s.rocks |= 1 << r;
      stars(2 + rnd(2)); walls(1, 3);
      if (rnd(2)) s.form = 1;
      break;
    }
    case 'paint': {
      const colors = 2 + rnd(2);
      const kinds: [ActCell, ActCell][] = [['paint1', 'canvas1'], ['paint2', 'canvas2'], ['paint3', 'canvas3']];
      for (let i = 0; i < colors; i++) {
        put(kinds[i][0]);
        for (const p of putMany(kinds[i][1], colors === 2 ? 2 : 1 + rnd(2))) if (p >= 0) s.left |= 1 << p;
      }
      walls(2, 4);
      break;
    }
    case 'light': {
      putMany('lamp', 1 + rnd(2)); put('switch'); stars(2 + rnd(2)); walls(2, 4);
      break;
    }
    case 'swim': {
      // Река по ряду или столбцу: течение вдоль неё, иногда поворот в конце.
      const vertical = rnd(2) === 1, k = 1 + rnd(3);
      const river = Array.from({ length: 5 }, (_, i) => (vertical ? i * 5 + k : k * 5 + i));
      if (!river.includes(s.a)) {
        const flow: ActCell = vertical ? (rnd(2) ? 'flowD' : 'flowU') : rnd(2) ? 'flowR' : 'flowL';
        const len = 3 + rnd(3);
        const from = rnd(6 - len);
        for (const p of river.slice(from, from + len)) if (free.has(p)) take(p, flow);
        if (rnd(2)) { const extra: ActCell[] = ['flowU', 'flowR', 'flowD', 'flowL']; put(extra[rnd(4)]); }
      }
      stars(2 + rnd(2)); walls(2, 4);
      break;
    }
    case 'hide': {
      const vertical = rnd(2) === 1, k = rnd(5);
      const lane = Array.from({ length: 5 }, (_, i) => (vertical ? i * 5 + k : k * 5 + i)).filter((p) => free.has(p));
      if (lane.length >= 3) {
        take(lane[rnd(lane.length)], vertical ? 'guardV' : 'guardH');
        const side = lane.flatMap((p) => near(p)).filter((q) => free.has(q));
        for (let i = 0; i < 1 + rnd(2) && side.length; i++) take(side.splice(rnd(side.length), 1)[0], 'bush');
        if (rnd(2)) { const l2 = lane.filter((p) => free.has(p)); if (l2.length) take(l2[rnd(l2.length)], 'bush'); }
      }
      stars(2 + rnd(2)); walls(1, 3);
      if (cells.some((c) => c === 'guardH' || c === 'guardV')) s.tick = 0;
      break;
    }
    case 'plant': {
      // Грядки — цели; семечек столько же. Звезда иногда, чтобы было куда идти, пока растёт.
      const beds = putMany('soil', 1 + rnd(2));
      for (const b of beds) s.left |= 1 << b;
      putMany('seed', beds.length); stars(rnd(2)); walls(2, 4);
      break;
    }
    case 'sort': {
      // Коробки — цели, по одной игрушке на коробку. Иногда лишняя игрушка: если взять её не вовремя, лапы заняты.
      const colors = 2 + rnd(2);
      const kinds: [ActCell, ActCell][] = [['toy1', 'box1'], ['toy2', 'box2'], ['toy3', 'box3']];
      for (let i = 0; i < colors; i++) {
        const b = put(kinds[i][1]);
        if (b >= 0) s.left |= 1 << b;
        put(kinds[i][0]);
      }
      if (rnd(2)) put(kinds[rnd(colors)][0]);
      walls(2, 4);
      break;
    }
    case 'fly': {
      // Река поперёк поля, иногда в две клетки шириной; шарики и звёзды где придётся.
      const river = line('water', null);
      if (river.length && rnd(3) === 0) line('water', null);
      putMany('balloon', 1 + rnd(2)); stars(2 + rnd(2)); walls(1, 3);
      break;
    }
  }
  if (cells.includes('' as ActCell) === false) return null;
  const w: ActWorld = { act, mode, cells, start: s };
  if (litMask(w, s) & (1 << s.a)) return null;
  if (near(s.a).some((q) => cells[q] === 'sleeper')) return null;
  if (s.tick !== undefined) {
    const { routes } = guardRoutes(cells);
    if (routes.some((r) => r.includes(s.a))) return null;
  }
  return w;
}
