// Генератор 3D-мира из готовых деталей (STUDIO §6B). Из фразы собираются три связанные части: карта (рельеф,
// зоны, высоты, проходы), механики (как двигаться и что мир делает в ответ) и задание вокруг объектов этой карты.
// Подход «создать и проверить»: кандидат по seed строится детерминированно, затем verify.ts доказывает проходимость,
// а критерий темы — что механика действительно меняет путь игрока. Не прошёл — следующий кандидат из того же seed.
import { WORLD3D_VERSION, dist3, type Link3, type Node3, type Theme3, type World3 } from './contract.ts';
import { solveWorld3, verifyWorld3, type World3Report } from './verify.ts';

export function rng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = ReturnType<typeof rng>;
const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: Rand, xs: T[]) => xs[Math.floor(r() * xs.length)];

function link(nodes: Node3[], a: string, b: string, via: Link3['via']): Link3 {
  const byId = (id: string) => nodes.find((x) => x.id === id)!;
  return { a, b, via, length: dist3(byId(a), byId(b)) };
}

function connectedBy(nodes: Node3[], links: Link3[]) {
  const parent = new Map(nodes.map((x) => [x.id, x.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const l of links) parent.set(find(l.a), find(l.b));
  return find;
}

/** Подводные пещеры: лагуна на поверхности, под ней три яруса гротов, связанных затопленными ходами с кольцами;
 * воздушные карманы, узкие трещины-короткие пути (китёнку не пролезть) и гнездо китёнка на самом дне. */
function diveCandidate(r: Rand, seed: number): World3 {
  const nodes: Node3[] = [{ id: 'lagoon', part: 'lagoon', x: 0, y: 0, z: 0 }];
  const rows = 3, cols = 3;
  const id = (row: number, col: number) => `g${row}${col}`;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    nodes.push({ id: id(row, col), part: 'grotto', x: (col - 1) * 12 + int(r, -2, 2), y: -7 * (row + 1) + int(r, -1, 1), z: 10 + row * 11 + int(r, -2, 2) });
  }
  const links: Link3[] = [link(nodes, 'lagoon', id(0, 1), 'tunnel')];
  if (r() < 0.5) links.push(link(nodes, 'lagoon', id(0, pick(r, [0, 2])), 'tunnel'));
  const all: Array<[string, string]> = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (col + 1 < cols) all.push([id(row, col), id(row, col + 1)]);
    if (row + 1 < rows) all.push([id(row, col), id(row + 1, col)]);
  }
  const optional: Array<[string, string]> = [];
  for (const p of all) (r() < 0.65 ? links.push(link(nodes, p[0], p[1], 'tunnel')) : optional.push(p));
  // Связность: недостающие ходы добавляются из отложенных.
  for (const p of optional) {
    const find = connectedBy(nodes, links);
    if (find(p[0]) !== find(p[1])) links.push(link(nodes, p[0], p[1], 'tunnel'));
  }
  // Трещины-диагонали: короткий путь для дракона, но не для китёнка.
  for (let k = 0; k < 2; k++) {
    const row = int(r, 0, rows - 2), col = int(r, 0, cols - 1), to = col + pick(r, [-1, 1]);
    if (to < 0 || to >= cols) continue;
    const a = id(row, col), b = id(row + 1, to);
    if (!links.some((l) => [l.a, l.b].sort().join() === [a, b].sort().join())) links.push(link(nodes, a, b, 'crack'));
  }
  const nest = id(rows - 1, int(r, 0, cols - 1));
  nodes.find((x) => x.id === nest)!.part = 'calf-nest';
  const free = nodes.filter((x) => x.part === 'grotto' && x.id[1] !== String(rows - 1));
  for (let k = 0; k < 2; k++) {
    const g = free.splice(Math.floor(r() * free.length), 1)[0];
    if (g) g.part = 'air-pocket';
  }
  return {
    version: WORLD3D_VERSION, theme: 'dive', seed, title: 'Китёнок и подводные пещеры', start: 'lagoon', nodes, links,
    mechanics: { moves: ['swim'], interactions: ['escort'], breath: 26 },
    quest: { type: 'escort', from: nest, to: 'lagoon' },
    revision: { parent: null, edit: 'new' },
  };
}

/** Вулканы: долина у подножия, два вулкана с кратерами высоко над ней, маяки на скалах разной высоты, тёплые
 * отдушины на уступах. Вверх больше 4 м — только восходящим потоком; тепло остывает в пути. */
export function volcanoCandidate(r: Rand, seed: number): World3 {
  const nodes: Node3[] = [{ id: 'valley', part: 'ash-valley', x: 0, y: 0, z: 0 }];
  const ring = (k: number, n: number, rad: number) => {
    const a = (k / n) * Math.PI * 2 + r() * 0.5;
    return { x: Math.round(Math.cos(a) * rad), z: Math.round(Math.sin(a) * rad) };
  };
  for (let k = 0; k < 3; k++) nodes.push({ id: `v${k}`, part: 'ash-valley', ...ring(k, 3, int(r, 14, 18)), y: int(r, 0, 2) });
  for (let k = 0; k < 2; k++) {
    const p = ring(k * 1.5 + 0.3, 3, int(r, 26, 32));
    nodes.push({ id: `c${k}`, part: 'crater', ...p, y: int(r, 18, 24) });
    nodes.push({ id: `l${k}`, part: 'ledge', x: Math.round(p.x * 0.7), z: Math.round(p.z * 0.7), y: int(r, 8, 12) });
  }
  nodes.push({ id: 'vent', part: 'vent', ...ring(int(r, 0, 5), 6, int(r, 20, 26)), y: int(r, 9, 13) });
  const heights = [int(r, 5, 8), int(r, 14, 18), int(r, 19, 24)];
  for (let k = 0; k < 3; k++) nodes.push({ id: `b${k}`, part: 'beacon', ...ring(k + 0.5 + r(), 3, int(r, 22, 36)), y: heights[k] });
  const links: Link3[] = [];
  // Воздух между близкими участками; восходящие потоки — с низких мест вверх к ближайшим высоким.
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    if (dist3(nodes[i], nodes[j]) <= 22) links.push(link(nodes, nodes[i].id, nodes[j].id, 'air'));
  }
  // Каждое высокое место получает один поток снизу — от одного из двух ближайших участков пониже. Какой из двух,
  // решает seed: так меняется, откуда вообще можно подняться к кратеру или маяку.
  for (const hi of nodes.filter((x) => x.y > 4)) {
    const lower = nodes.filter((x) => x.y <= hi.y - 5).map((lo) => ({ lo, d: dist3(lo, hi) })).filter((x) => x.d <= 34).sort((a, b) => a.d - b.d);
    if (!lower.length) continue;
    const lo = lower[Math.min(lower.length - 1, Math.floor(r() * 2))].lo;
    const at = links.findIndex((l) => [l.a, l.b].sort().join() === [lo.id, hi.id].sort().join());
    if (at >= 0) links.splice(at, 1);
    links.push(link(nodes, lo.id, hi.id, 'updraft'));
  }
  return {
    version: WORLD3D_VERSION, theme: 'volcano', seed, title: 'Маяки над вулканами', start: 'valley', nodes, links,
    mechanics: { moves: ['fly'], interactions: ['carry-heat', 'light-beacon'], heat: { capacity: 12, decay: 8, need: 5, vent: 10 } },
    quest: { type: 'light', beacons: ['b0', 'b1', 'b2'] },
    revision: { parent: null, edit: 'new' },
  };
}

/** Спина спящего великана: с луга у ладони тропы поднимаются в лес на спине, дальше водопад у уха и макушка.
 * Ландшафт в двух устойчивых состояниях: пока великан спит, одни тропы ровные; проснувшись, он поворачивает плечо и
 * поднимает руку — эти тропы уходят, открываются другие. Щекотное место будит и снова усыпляет. Только пешком. */
export function giantCandidate(r: Rand, seed: number): World3 {
  const nodes: Node3[] = [{ id: 'meadow', part: 'meadow', x: 0, y: 0, z: 0 }];
  const rows = 4, cols = 3;
  const id = (row: number, col: number) => `f${row}${col}`;
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    nodes.push({ id: id(row, col), part: 'forest', x: (col - 1) * 11 + int(r, -2, 2), y: 2 + 2 * row + int(r, 0, 1), z: 10 + row * 11 + int(r, -2, 2) });
  }
  const top = nodes.filter((x) => x.id.startsWith(`f${rows - 1}`));
  const topY = Math.max(...top.map((x) => x.y));
  const side = pick(r, [-1, 1]);
  nodes.push({ id: 'falls', part: 'falls', x: side * 17, y: topY, z: 10 + (rows - 1) * 11 + int(r, 3, 7) });
  nodes.push({ id: 'crown', part: 'crown', x: int(r, -3, 3), y: topY + int(r, 2, 3), z: 10 + rows * 11 + int(r, 0, 3) });
  const links: Link3[] = [];
  const when = (): Link3['when'] => { const t = r(); return t < 0.6 ? undefined : t < 0.8 ? 'asleep' : 'awake'; };
  const add = (a: string, b: string, w: Link3['when']) => { const l = link(nodes, a, b, 'path'); if (w) l.when = w; links.push(l); };
  add('meadow', id(0, 1), undefined);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    if (col + 1 < cols) add(id(row, col), id(row, col + 1), when());
    if (row + 1 < rows) add(id(row, col), id(row + 1, col), when());
  }
  // Поднятая рука проснувшегося великана — мостик по диагонали.
  const row = int(r, 0, rows - 2), col = int(r, 0, cols - 2);
  if (r() < 0.5) add(id(row, col), id(row + 1, col + 1), 'awake');
  else add(id(row, col + 1), id(row + 1, col), 'awake');
  add(id(rows - 1, side < 0 ? 0 : cols - 1), 'falls', when());
  add(id(rows - 1, 1), 'crown', undefined);
  add('falls', 'crown', when());
  // Щекотные места и малыши — на разных деревьях леса.
  const forest = nodes.filter((x) => x.part === 'forest' && x.id !== id(0, 1));
  const takeOne = () => forest.splice(Math.floor(r() * forest.length), 1)[0];
  for (let k = 0; k < 2; k++) takeOne().part = 'tickle';
  const targets: string[] = [];
  for (let k = 0; k < 3; k++) { const c = takeOne(); c.part = 'cub'; targets.push(c.id); }
  // Первый малыш спрятан там, куда ведут только тропы спящего великана, второй — только тропы проснувшегося:
  // чтобы найти всех, придётся будить и усыплять. Третий — где выпадет.
  for (const l of links) {
    const touches = (k: number) => l.a === targets[k] || l.b === targets[k];
    if (touches(0)) l.when = 'asleep';
    else if (touches(1)) l.when = 'awake';
  }
  const unique = links.filter((l, i) => links.findIndex((m) => [m.a, m.b].sort().join() === [l.a, l.b].sort().join()) === i);
  return {
    version: WORLD3D_VERSION, theme: 'giant', seed, title: 'Малыши на спине великана', start: 'meadow', nodes,
    links: unique,
    mechanics: { moves: ['walk'], interactions: ['wake-giant'] },
    quest: { type: 'find', targets: targets.sort() },
    revision: { parent: null, edit: 'new' },
  };
}

/** Критерий темы: механика обязана менять путь, иначе это прежний остров с другими декорациями. */
export function themeMatters(w: World3, report: World3Report): string[] {
  const why: string[] = [];
  if (w.theme === 'dive') {
    const naive = solveWorld3(w, { ignoreBreath: true });
    if (!naive || naive.length >= report.length) why.push('запас воздуха и трещины не меняют путь с китёнком');
    if (w.links.length - w.nodes.length + 1 < 2) why.push('в сети ходов нет колец — нет выбора пути');
  }
  if (w.theme === 'volcano') {
    if (solveWorld3(w, { noVents: true })) why.push('отдушины не нужны — тепло не меняет маршрут');
    if (!report.used.some((k) => w.links.find((l) => [l.a, l.b].sort().join('|') === k)?.via === 'updraft')) why.push('решение не пользуется восходящими потоками');
    const ys = w.nodes.map((x) => x.y);
    if (Math.max(...ys) - Math.min(...ys) < 15) why.push('мало перепадов высот');
  }
  if (w.theme === 'giant') {
    // Оба состояния ландшафта нужны: ни спящий, ни проснувшийся великан в одиночку не открывает всех малышей.
    if (solveWorld3(w, { noToggle: true })) why.push('всех малышей можно найти, не будя великана');
    if (solveWorld3(w, { noToggle: true, startAwake: true })) why.push('проснувшийся великан один открывает все тропы');
    if (w.links.length - w.nodes.length + 1 < 3) why.push('в лесу нет колец — нет выбора тропы');
  }
  return why;
}

export interface Generated3 { world: World3; report: World3Report; attempts: number }

/** Мир темы по seed: первый кандидат, прошедший проверку проходимости и критерий темы. */
export function generateWorld3(theme: Theme3, seed: number): Generated3 {
  const r = rng(seed * 7919 + (theme === 'dive' ? 1 : theme === 'volcano' ? 2 : 3));
  const candidate = theme === 'dive' ? diveCandidate : theme === 'volcano' ? volcanoCandidate : giantCandidate;
  for (let attempt = 1; attempt <= 400; attempt++) {
    const world = candidate(r, seed);
    const report = verifyWorld3(world);
    if (report.ok && !themeMatters(world, report).length) return { world, report, attempts: attempt };
  }
  throw new Error(`world3d: не удалось собрать проверенный мир ${theme} для seed ${seed}`);
}

/** Отпечаток версии для revision.parent: стабильный FNV-1a от JSON. */
export function fingerprint3(w: World3): string {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(w)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/** Правка «оставь карту, но теперь хочу строить/исследовать»: география (участки и связи) не меняется ни на метр,
 * движения те же, задание и взаимодействия — новые. Участки для домов — на ровных местах (долины, уступы, гроты). */
export function reviseWorld3(w: World3, to: 'build' | 'explore'): World3 {
  const flat = new Set(['ash-valley', 'ledge', 'grotto', 'air-pocket', 'meadow', 'shore', 'forest']);
  // Если ландшафт меняется, когда великан просыпается, будить его можно и дальше: иначе часть карты закроется.
  const keep = w.mechanics.interactions.filter((x) => x === 'wake-giant');
  const building = to === 'build' || Boolean(w.houses?.length);
  const nodes = w.nodes.map((x) => (to === 'build' && flat.has(x.part) ? { ...x, lot: true } : { ...x }));
  return {
    ...w,
    nodes,
    links: w.links.map((l) => ({ ...l })),
    mechanics: { moves: [...w.mechanics.moves], interactions: building ? ['build-house', ...keep] : keep },
    quest: { type: to },
    revision: { parent: fingerprint3(w), edit: to },
  };
}

/** Один дом на участке. Повторное действие на том же участке убирает дом. */
export function toggleHouse(w: World3, id: string): World3 | undefined {
  if (!w.mechanics.interactions.includes('build-house') || !w.nodes.some((node) => node.id === id && node.lot)) return;
  const houses = new Set(w.houses);
  if (!houses.delete(id)) houses.add(id);
  return { ...w, houses: [...houses], revision: { parent: fingerprint3(w), edit: 'house' } };
}

/** Признаки устройства игры — то, что меняет занятие игрока, а не декорации. */
export function shape3(w: World3) {
  const ys = w.nodes.map((x) => x.y);
  return {
    moves: [...w.mechanics.moves].sort().join(','),
    vias: [...new Set(w.links.map((l) => l.via))].sort().join(','),
    quest: w.quest.type,
    interactions: [...w.mechanics.interactions].sort().join(','),
    vertical: Math.max(...ys) <= 0 ? 'below' : Math.min(...ys) >= 0 ? 'above' : 'both',
    loops: w.links.length - w.nodes.length + 1,
    /** Сколько устойчивых состояний у ландшафта. */
    states: w.links.some((l) => l.when) ? 2 : 1,
  };
}

/** Сколько признаков устройства различаются (декорации и названия не в счёт). */
export function shapeDifference(a: World3, b: World3): string[] {
  const sa = shape3(a), sb = shape3(b);
  return (Object.keys(sa) as Array<keyof typeof sa>).filter((k) => (k === 'loops' ? Math.abs(sa.loops - sb.loops) >= 3 : sa[k] !== sb[k]));
}
