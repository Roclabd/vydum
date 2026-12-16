export const CITY_BUILDINGS = {
  road: { name: 'Дорога', cost: 1, help: 'Соединяет постройки с ратушей.' },
  house: { name: 'Дом', cost: 4, help: 'Нужны дорога, соседний сквер и 2 единицы света. Мастерская должна быть в стороне.' },
  park: { name: 'Сквер', cost: 2, help: 'Нужны дорога и 1 единица света. Один сквер подходит нескольким домам.' },
  bridge: { name: 'Мост', cost: 4, help: 'Ставится на реке между двух дорог. По мосту проходит 4 единицы света, с балками — 8.' },
  workshop: { name: 'Мастерская', cost: 4, help: 'Строится у карьера и дороги. Её балки усиливают один мост.' },
} as const;

export type CityBuilding = keyof typeof CITY_BUILDINGS;
type Ground = 'lawn' | 'water' | 'quarry' | 'rock' | 'hall' | 'slope';
type CityCell = { ground: Ground; building?: CityBuilding; terraced?: boolean };

export const CITY_TERRACE_COST = 2;
export type CityLevel = {
  columns: number;
  rows: number;
  river: number;
  terrain: readonly Ground[];
  budget: number;
  energy: number;
  farHomes: number;
  stage: number;
  mirrored: boolean;
};

export const CITY_STAGES = [
  { title: 'Первый берег', budget: 23, farHomes: 1 },
  { title: 'Мост с балками', budget: 31, farHomes: 2 },
  { title: 'Огни большого города', budget: 42, farHomes: 3 },
] as const;

export type CityState = {
  cells: readonly CityCell[];
  coins: number;
  reserve: number;
};
export type CityAction =
  | { kind: 'place'; at: number; building: CityBuilding }
  | { kind: 'remove'; at: number }
  | { kind: 'terrace'; at: number }
  | { kind: 'reserve'; amount: number };

const columns = 7;
const rows = 6;
const river = 3;

export function createCityLevel(seed: number, stage = 0): CityLevel {
  const index = Math.max(0, Math.min(CITY_STAGES.length - 1, Number.isFinite(stage) ? Math.trunc(stage) : 0));
  const spec = CITY_STAGES[index];
  let hash = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = (hash ^ (hash >>> 16)) >>> 0;
  const mirrored = Boolean(hash & 1);
  const orient = (x: number, y: number) => (mirrored ? rows - 1 - y : y) * columns + x;
  const terrain: Ground[] = Array.from({ length: columns * rows }, (_, i) => i % columns === river ? 'water' : 'lawn');
  terrain[orient(0, 2)] = 'hall';
  terrain[orient(2, 4)] = 'quarry';
  if (index === 2) {
    terrain[orient(2, 2)] = 'slope';
    terrain[orient(2, 3)] = 'slope';
  }
  // Obstacles vary without blocking the central route or the space for three eastern homes.
  const rockSites = [[0, 0], [1, 5], [2, 0], [0, 4], [4, 5], [6, 4], [6, 0]] as const;
  const first = (hash >>> 2) % rockSites.length;
  const second = (first + 1 + ((hash >>> 7) % (rockSites.length - 1))) % rockSites.length;
  for (const [x, y] of [rockSites[first], rockSites[second]]) terrain[orient(x, y)] = 'rock';
  return { columns, rows, river, terrain, budget: spec.budget, energy: 11, farHomes: spec.farHomes, stage: index, mirrored };
}

export function createCityState(level: CityLevel): CityState {
  return { cells: level.terrain.map(ground => ({ ground })), coins: level.budget, reserve: 4 };
}

function neighbors(level: CityLevel, at: number): number[] {
  const x = at % level.columns;
  const y = Math.floor(at / level.columns);
  const nearby: number[] = [];
  if (x > 0) nearby.push(at - 1);
  if (x < level.columns - 1) nearby.push(at + 1);
  if (y > 0) nearby.push(at - level.columns);
  if (y < level.rows - 1) nearby.push(at + level.columns);
  return nearby;
}

export function playCityTurn(level: CityLevel, state: CityState, action: CityAction): { state: CityState; error?: string } {
  if (action.kind === 'reserve') {
    if (!Number.isInteger(action.amount) || action.amount < 0 || action.amount > level.energy) {
      return { state, error: 'Раздели свет между берегами.' };
    }
    return { state: action.amount === state.reserve ? state : { ...state, reserve: action.amount } };
  }
  const cell = Number.isInteger(action.at) ? state.cells[action.at] : undefined;
  if (!cell) return { state, error: 'Выбери участок на карте.' };
  const cells = [...state.cells];
  if (action.kind === 'terrace') {
    if (cell.ground !== 'slope' || cell.terraced) return { state, error: 'Выбери участок на крутом склоне.' };
    const { connected } = readCity(level, state);
    if (!neighbors(level, action.at).some(i => connected.has(i) && state.cells[i].building !== 'bridge')) {
      return { state, error: 'Подведи к склону дорогу от ратуши, чтобы привезти камень.' };
    }
    if (state.coins < CITY_TERRACE_COST) return { state, error: 'Для террасы нужно 2 монеты.' };
    cells[action.at] = { ...cell, terraced: true };
    return { state: { ...state, cells, coins: state.coins - CITY_TERRACE_COST } };
  }
  if (action.kind === 'remove') {
    if (cell.building) {
      const { building, ...ground } = cell;
      cells[action.at] = ground;
      return { state: { ...state, cells, coins: state.coins + CITY_BUILDINGS[building].cost } };
    }
    if (!cell.terraced) return { state, error: 'Здесь пока нечего убирать.' };
    cells[action.at] = { ground: cell.ground };
    return { state: { ...state, cells, coins: state.coins + CITY_TERRACE_COST } };
  }
  if (cell.building) return { state, error: 'Участок занят. Постройку можно убрать и вернуть монеты.' };
  if (action.building !== 'bridge' && cell.ground === 'slope' && !cell.terraced) {
    return { state, error: 'Склон крутой. Сначала сделай террасу.' };
  }
  if (action.building === 'bridge' ? cell.ground !== 'water' : cell.ground !== 'lawn' && !cell.terraced) {
    return { state, error: action.building === 'bridge' ? 'Положи мост поперёк реки.' : 'Для постройки нужен свободный участок травы.' };
  }
  if (action.building === 'workshop' && !neighbors(level, action.at).some(i => state.cells[i].ground === 'quarry')) {
    return { state, error: 'Мастерская должна стоять бок о бок с карьером.' };
  }
  const { cost } = CITY_BUILDINGS[action.building];
  if (state.coins < cost) return { state, error: 'Не хватает монет. Убери лишнюю постройку или отмени ход.' };
  cells[action.at] = { ...cell, building: action.building };
  return { state: { ...state, cells, coins: state.coins - cost } };
}

export function readCity(level: CityLevel, state: CityState) {
  const { cells } = state;
  const status = cells.map(() => '');
  const bridges = new Set<number>();
  const onFarShore = (at: number) => at % level.columns > level.river;
  cells.forEach((cell, i) => {
    if (cell.building !== 'bridge') return;
    if (cells[i - 1].building === 'road' && cells[i + 1].building === 'road') bridges.add(i);
    else status[i] = 'Поставь по дороге у обоих концов моста.';
  });
  const hall = cells.findIndex(cell => cell.ground === 'hall');
  const connected = new Set([hall]);
  const queue = [hall];
  for (const current of queue) {
    for (const next of neighbors(level, current)) {
      if (connected.has(next)) continue;
      const bridgeEnd = current % level.columns === next % level.columns
        && (bridges.has(current) || bridges.has(next));
      if (bridgeEnd || (cells[next].building !== 'road' && !bridges.has(next))) continue;
      connected.add(next);
      queue.push(next);
    }
  }

  const roadside = (at: number) => neighbors(level, at).some(i => connected.has(i) && !bridges.has(i));
  const workshops = cells.reduce<number[]>((result, cell, i) => {
    if (cell.building === 'workshop' && roadside(i)) result.push(i);
    return result;
  }, []);
  const connectedBridges = [...bridges].filter(i => connected.has(i));
  const reinforced = new Set(connectedBridges.slice(0, workshops.length));
  const bridgeCapacity = connectedBridges.reduce((capacity, i) => capacity + (reinforced.has(i) ? 8 : 4), 0);
  const remaining = [level.energy - state.reserve, Math.min(state.reserve, bridgeCapacity)];
  const usage = [0, 0];
  const lit = new Set<number>();
  function supply(at: number, demand: number) {
    const shore = Number(onFarShore(at));
    if (remaining[shore] < demand) {
      status[at] = shore && bridgeCapacity < state.reserve
        ? 'Мостам не хватает прочности для передачи света.'
        : 'Этому берегу нужно больше света.';
      return false;
    }
    remaining[shore] -= demand;
    usage[shore] += demand;
    lit.add(at);
    return true;
  }
  const homes = [0, 0];
  const parks = new Set<number>();
  // Set aside energy only for parks which can serve a home.
  const quiet = (at: number) => !neighbors(level, at).some(i => cells[i].building === 'workshop');
  const usableHomes = new Set<number>();
  cells.forEach((cell, i) => {
    if (cell.building !== 'house') return;
    if (!roadside(i)) status[i] = 'Соедини дом дорогой с ратушей.';
    else if (!quiet(i)) status[i] = 'У дома шумно. Оставь место между ним и мастерской.';
    else usableHomes.add(i);
  });
  // Try houses in map order, reusing a nearby powered park before lighting another one.
  for (const at of usableHomes) {
    const nearby = neighbors(level, at).filter(i => cells[i].building === 'park' && roadside(i));
    if (!nearby.length) {
      status[at] = 'Поставь рядом сквер, соединённый дорогой с ратушей.';
      continue;
    }
    const park = nearby.find(i => parks.has(i)) ?? nearby[0];
    const shore = Number(onFarShore(at));
    const need = 2 + Number(!parks.has(park));
    if (remaining[shore] < need) {
      status[at] = shore && bridgeCapacity < state.reserve
        ? 'Усиль мост балками или построй второй мост.'
        : 'Добавь свет этому берегу.';
      continue;
    }
    if (!parks.has(park) && supply(park, 1)) parks.add(park);
    if (supply(at, 2)) homes[shore]++;
  }
  cells.forEach((cell, i) => {
    if (cell.ground === 'slope' && !cell.building) {
      status[i] = cell.terraced ? 'Терраса готова. Здесь можно строить.' : 'Крутой склон. Подведи дорогу и сделай террасу.';
    }
    if (cell.building === 'road') status[i] = connected.has(i) ? 'Дорога ведёт к ратуше.' : 'Продли дорогу до ратуши.';
    if (cell.building === 'bridge' && bridges.has(i)) {
      status[i] = connected.has(i)
        ? reinforced.has(i) ? 'Мост усилен балками. Передаёт 8 единиц света.' : 'Мост передаёт 4 единицы света.'
        : 'Соедини мост дорогой с ратушей.';
    }
    if (cell.building === 'workshop') {
      status[i] = workshops.includes(i) ? 'Карьер и дорога на месте. Балки для моста готовы.' : 'Подведи дорогу от мастерской к ратуше.';
    }
    if (cell.building === 'park' && !lit.has(i)) {
      status[i] = roadside(i) ? 'Сквер ждёт соседний дом со светом.' : 'Подведи дорогу к скверу.';
    }
    if (cell.building === 'house' && lit.has(i)) status[i] = 'Великаны заселились!';
  });
  return { status, connected, reinforced, bridgeCapacity, usage, homes, lit, won: homes[0] >= 1 && homes[1] >= level.farHomes };
}
