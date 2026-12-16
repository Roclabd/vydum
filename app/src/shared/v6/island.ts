// Проверка открытого мира v6 (§1.7 STUDIO): связность участков, достижимость предметов и финиша гонки
// после каждого изменения мира (постройка или снос моста). Мир — сетка; суша и мосты проходимы пешком,
// полёт проходит над водой, но не сквозь скалы. Это проверка данных до запуска, а не замена игре на телефоне.
import { validateV6, type GameV6, type Kind } from './contract.ts';

/** На этих видах можно стоять (суша, мосты и то, что стоит на суше). */
const GROUND: ReadonlySet<Kind> = new Set(['island', 'bridge', 'beacon', 'baby', 'star', 'tree', 'house', 'mill', 'flower', 'soil']);
/** Сквозь это не пролететь. */
const SOLID: ReadonlySet<Kind> = new Set(['rock']);
/** Тактов на клетку полёта и пешком: контрольная скорость для гонки. */
export const TICKS_PER_CELL = { fly: 4, walk: 6 } as const;
/** Запас на ошибку ребёнка: контрольный маршрут должен успевать с запасом 30 %. */
export const RACE_MARGIN = 1.3;

export interface IslandReport {
  ok: boolean;
  /** Участки суши в одном куске (по суше и мостам). */
  connected: boolean;
  /** Объекты цели, до которых не добраться. */
  unreachable: string[];
  /** Для гонки: тактов контрольному маршруту и сколько есть у соперника. */
  race?: { need: number; rival: number };
  reasons: string[];
}

function grid(g: GameV6) {
  const kind = new Map<number, Kind>();
  for (const o of g.world.objects) if (o.kind !== 'hero') kind.set(o.y * g.world.w + o.x, o.kind);
  return kind;
}

/** Расстояния в клетках от героя: пешком (только по суше) или в полёте (везде, кроме скал). */
export function distances(g: GameV6, mode: 'walk' | 'fly'): Map<number, number> {
  const { w, h } = g.world;
  const kind = grid(g);
  const hero = g.world.objects.find((o) => o.kind === 'hero')!;
  const start = hero.y * w + hero.x;
  const ok = (c: number) => {
    const k = kind.get(c);
    return mode === 'fly' ? !(k && SOLID.has(k)) : !!k && GROUND.has(k);
  };
  const dist = new Map([[start, 0]]);
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % w, y = Math.floor(c / w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || dist.has(n) || !ok(n)) continue;
      dist.set(n, dist.get(c)! + 1);
      q.push(n);
    }
  }
  return dist;
}

export function checkIsland(g: GameV6): IslandReport {
  const reasons: string[] = [];
  const mode = g.controls.kind === 'fly' ? 'fly' : 'walk';
  const kind = grid(g);
  // Связность суши: все участки острова и мостов — один кусок.
  const land = [...kind].filter(([, k]) => k === 'island' || k === 'bridge').map(([c]) => c);
  let connected = true;
  if (land.length) {
    const { w } = g.world;
    const seen = new Set([land[0]]);
    const q = [land[0]];
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      for (const n of [c + 1, c - 1, c + w, c - w]) {
        if (seen.has(n) || !land.includes(n) || (Math.abs((n % w) - (c % w)) > 1)) continue;
        seen.add(n);
        q.push(n);
      }
    }
    connected = seen.size === land.length;
    if (!connected) reasons.push('острова не соединены сушей или мостами');
  }
  const dist = distances(g, mode);
  const goal = g.goal;
  const targets = goal.type === 'free' ? [] : g.world.objects.filter((o) => 'kind' in goal && o.kind === goal.kind);
  const unreachable = targets.filter((o) => !dist.has(o.y * g.world.w + o.x)).map((o) => o.id);
  if (unreachable.length) reasons.push('не добраться: ' + unreachable.join(', '));
  let race: IslandReport['race'];
  if (goal.type === 'race') {
    const best = Math.min(...targets.map((o) => dist.get(o.y * g.world.w + o.x) ?? Infinity));
    race = { need: Math.ceil(best * TICKS_PER_CELL[mode] * RACE_MARGIN), rival: goal.rivalTicks };
    if (!(race.need <= race.rival)) reasons.push('тень прилетит раньше даже при хорошем полёте');
  }
  // Для пешего режима связность обязательна: иначе часть острова недоступна навсегда.
  const ok = !unreachable.length && (mode === 'fly' || connected) && !reasons.some((r) => r.startsWith('тень'));
  return { ok, connected, unreachable, race, reasons };
}

/** Изменение мира: построить мост или убрать объект в клетке. Новая версия — только если остров по-прежнему проходим. */
export function editWorld(g: GameV6, op: { build: 'bridge'; x: number; y: number } | { remove: true; x: number; y: number }, parent: string | null):
  { ok: true; game: GameV6; report: IslandReport } | { ok: false; report: IslandReport } {
  const next: GameV6 = structuredClone(g);
  const at = next.world.objects.findIndex((o) => o.kind !== 'hero' && o.x === op.x && o.y === op.y);
  if ('build' in op) {
    if (at >= 0) return { ok: false, report: { ok: false, connected: true, unreachable: [], reasons: ['клетка занята'] } };
    let n = 1;
    while (next.world.objects.some((o) => o.id === 'bridge-' + n)) n++;
    next.world.objects.push({ id: 'bridge-' + n, kind: 'bridge', x: op.x, y: op.y });
  } else {
    if (at < 0) return { ok: false, report: { ok: false, connected: true, unreachable: [], reasons: ['здесь ничего нет'] } };
    next.world.objects.splice(at, 1);
  }
  next.revision = { ...g.revision, parent, edit: 'build' in op ? 'build-bridge' : 'remove' };
  const game = validateV6(next);
  const report = checkIsland(game);
  return report.ok ? { ok: true, game, report } : { ok: false, report };
}

/**
 * «Архипелаг спящих великанов» (первый остров ТЗ): лес на спине, водопад у уха, маяк на макушке. Один мир — три игры:
 * найти малыша (explore), гонка с тенью до маяка (race), свободная постройка мостов и деревни (free).
 * Короткий путь — над водой между ухом и макушкой, длинный — по суше вокруг скал.
 */
export type IslandMode = 'search' | 'race' | 'free';
export function archipelago(mode: IslandMode, seed = 1): GameV6 {
  const objects: GameV6['world']['objects'] = [{ id: 'dragon', kind: 'hero', x: 0, y: 4 }];
  const put = (id: string, kind: Kind, x: number, y: number) => objects.push({ id, kind, x, y });
  // Спина великана: лес.
  for (const [x, y] of [[0, 3], [1, 3], [0, 2], [1, 2]]) put('back-' + x + y, 'island', x, y);
  put('forest-1', 'tree', 1, 4); put('forest-2', 'tree', 2, 3);
  // Ухо: водопад и мост со спины.
  put('ear-1', 'island', 3, 2); put('ear-2', 'island', 4, 2); put('ear-bridge', 'bridge', 2, 2); put('falls', 'lake', 4, 3);
  // Макушка: маяк, скалы закрывают прямой путь, длинный путь — по кромке.
  put('top-1', 'island', 4, 0); put('top-2', 'island', 5, 0); put('lighthouse', 'beacon', 6, 0); put('cliff-1', 'rock', 5, 1); put('cliff-2', 'rock', 6, 1);
  put('edge-1', 'island', 4, 1);
  if (mode === 'search') put('baby', 'baby', 6, 3);
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: mode === 'search' ? ['fly', 'search'] : mode === 'race' ? ['fly', 'race'] : ['fly', 'build'], forbidden: [], promises: mode === 'search' ? ['baby-answers'] : mode === 'race' ? ['rival-flies'] : [] },
    controls: { kind: 'fly' },
    world: { dim: '3d', w: 7, h: 5, objects },
    rules: [],
    goal: mode === 'search' ? { type: 'explore', kind: 'baby' } : mode === 'race' ? { type: 'race', kind: 'beacon', rivalTicks: 60 } : { type: 'free' },
    presentation: { hero: 'dragon', title: mode === 'search' ? 'Найди малыша' : mode === 'race' ? 'Гонка с тенью до маяка' : 'Острова и мосты', camera: 'behind', sound: true },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}
