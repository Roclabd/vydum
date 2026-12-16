export type RaceLane = 0 | 1 | 2;
export type RaceAir = 'tailwind' | 'crosswind';
export type RaceSector = { safe: RaceLane; fast: RaceLane; air: RaceAir };
export type RaceLevel = {
  title: string;
  sectors: readonly RaceSector[];
  rivalSpeed: number;
  gatesNeeded: number;
};
export type RaceState = {
  distance: number;
  rivalDistance: number;
  lane: RaceLane;
  braced: boolean;
  gates: number;
  ticks: number;
  event: 'ready' | 'flight' | 'boost' | 'gust' | 'gate' | 'miss' | 'won' | 'lost';
};

export const raceLevelCount = 3;
export const raceSectorLength = 100;
export const raceLanes = [0, 1, 2] as const;
const stages = [
  { title: 'Утро над лугами', length: 6, rivalSpeed: 8.6, gatesNeeded: 4 },
  { title: 'Перевал ветров', length: 8, rivalSpeed: 9.1, gatesNeeded: 6 },
  { title: 'Кубок заката', length: 10, rivalSpeed: 9.5, gatesNeeded: 8 },
] as const;

export function createRaceLevel(seed: number, stage = 0): RaceLevel {
  const { title, length, rivalSpeed, gatesNeeded } = stages[stage] ?? stages[0];
  let cursor = (seed ^ Math.imul(stage + 1, 0x9e3779b9)) >>> 0;
  function next(limit: number) {
    cursor = (cursor + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(cursor ^ (cursor >>> 15), cursor | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  }
  const sectors = Array.from({ length }, (_, i): RaceSector => {
    const safe = raceLanes[next(3)];
    const fast = raceLanes[(safe + 1 + next(2)) % 3];
    const air = i === 0 || (i % 3 !== 2 && next(3) >= stage) ? 'tailwind' : 'crosswind';
    return { safe, fast, air };
  });
  return { title, sectors, rivalSpeed, gatesNeeded };
}

export function startRace(): RaceState {
  return { distance: 0, rivalDistance: 0, lane: 1, braced: false, gates: 0, ticks: 0, event: 'ready' };
}

export function raceSector(level: RaceLevel, distance: number): RaceSector | undefined {
  return level.sectors[Math.floor(distance / raceSectorLength)];
}

export function steerRace(state: RaceState, lane: RaceLane): RaceState {
  if (state.event === 'won' || state.event === 'lost') return state;
  return { ...state, lane };
}

export function braceRace(state: RaceState): RaceState {
  if (state.event === 'won' || state.event === 'lost') return state;
  return { ...state, braced: !state.braced };
}

export function stepRace(level: RaceLevel, state: RaceState): RaceState {
  const sector = raceSector(level, state.distance);
  if (!sector || state.event === 'won' || state.event === 'lost') return state;
  const inFast = state.lane === sector.fast;
  const gusty = sector.air === 'crosswind';
  const speed = inFast ? (gusty ? (state.braced ? 12 : 10) : (state.braced ? 8 : 15)) : 8;
  const finish = level.sectors.length * raceSectorLength;
  const distance = Math.min(finish, state.distance + speed);
  const local = state.distance % raceSectorLength;
  const pushed = inFast && gusty && !state.braced && local < 50 && local + speed >= 50;
  const lane = pushed ? raceLanes.find(lane => lane !== sector.safe && lane !== sector.fast) ?? state.lane : state.lane;
  const atGate = local + speed >= raceSectorLength;
  const throughGate = atGate && (lane === sector.safe || lane === sector.fast);
  const gates = state.gates + Number(throughGate);
  const rivalDistance = Math.min(finish, state.rivalDistance + level.rivalSpeed);
  let event: RaceState['event'] = speed > 8 ? 'boost' : 'flight';
  if (pushed) event = 'gust';
  if (atGate) event = throughGate ? 'gate' : 'miss';
  if (distance === finish) {
    // When both finish during this tick, compare the fraction of the tick each needed.
    const arrival = (finish - state.distance) / speed;
    const rivalArrival = (finish - state.rivalDistance) / level.rivalSpeed;
    event = gates >= level.gatesNeeded && arrival < rivalArrival ? 'won' : 'lost';
  }
  return { distance, rivalDistance, lane, braced: state.braced, gates, ticks: state.ticks + 1, event };
}
