import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  braceRace, createRaceLevel, raceLanes, raceLevelCount, raceSector, startRace, steerRace, stepRace,
  type RaceLevel, type RaceState,
} from '../src/shared/race.ts';

function fly(level: RaceLevel, pilot: (state: RaceState) => RaceState) {
  let state = startRace();
  for (let i = 0; i < 160 && state.event !== 'won' && state.event !== 'lost'; i++) {
    state = stepRace(level, pilot(state));
  }
  return state;
}

test('race snapshots are repeatable by seed and offer three distinct course lengths', () => {
  for (let stage = 0; stage < raceLevelCount; stage++) {
    assert.deepEqual(createRaceLevel(120, stage), createRaceLevel(120, stage));
    assert.equal(createRaceLevel(120, stage).sectors.length, 6 + 2 * stage);
    assert.ok(new Set(Array.from({ length: 20 }, (_, seed) =>
      JSON.stringify(createRaceLevel(seed, stage).sectors))).size > 15);
  }
});

test('untended crosswind pushes into the lane without gates, while bracing counters it', () => {
  const level: RaceLevel = {
    title: 'Пробный порыв', sectors: [{ safe: 0, fast: 1, air: 'crosswind' }],
    rivalSpeed: 8, gatesNeeded: 1,
  };
  const approaching = { ...startRace(), distance: 45 };
  const blown = stepRace(level, approaching);
  assert.equal(blown.event, 'gust');
  assert.equal(blown.lane, 2);
  const stable = stepRace(level, braceRace(approaching));
  assert.equal(stable.event, 'boost');
  assert.equal(stable.lane, 1);
  assert.ok(stable.distance > blown.distance);
});

test('tailwinds accelerate, but holding course trades away the boost', () => {
  const level = createRaceLevel(0);
  const state = steerRace(startRace(), level.sectors[0].fast);
  assert.equal(stepRace(level, state).event, 'boost');
  assert.equal(stepRace(level, braceRace(state)).event, 'flight');
});

test('boost routes can win on all generated courses, the safe route clears gates but loses the race', () => {
  for (let seed = -16; seed <= 16; seed++) {
    for (let stage = 0; stage < raceLevelCount; stage++) {
      const level = createRaceLevel(seed, stage);
      const boosted = fly(level, state => {
        const sector = raceSector(level, state.distance)!;
        const placed = steerRace(state, sector.fast);
        return (sector.air === 'crosswind') === state.braced ? placed : braceRace(placed);
      });
      assert.equal(boosted.event, 'won');
      assert.equal(boosted.gates, level.sectors.length);
      const safe = fly(level, state => steerRace(state, raceSector(level, state.distance)!.safe));
      assert.equal(safe.event, 'lost');
      assert.equal(safe.gates, level.sectors.length);
    }
  }
});

test('finishing without enough gates loses even if the rival is behind', () => {
  const base = createRaceLevel(123, 0);
  const level = { ...base, rivalSpeed: 1 };
  const final = fly(level, state => {
    const sector = raceSector(level, state.distance)!;
    return steerRace(state, raceLanes.find(lane => lane !== sector.safe && lane !== sector.fast)!);
  });
  assert.equal(final.event, 'lost');
  assert.equal(final.gates, 0);
  assert.equal(stepRace(level, final), final);
});

test('when both pilots finish on the same tick, the earlier arrival wins', () => {
  const level: RaceLevel = {
    title: 'Фотофиниш', sectors: [{ safe: 0, fast: 1, air: 'tailwind' }],
    rivalSpeed: 8, gatesNeeded: 1,
  };
  const state = { ...startRace(), distance: 89, rivalDistance: 93 };
  assert.equal(stepRace(level, state).event, 'won');
  assert.equal(stepRace(level, { ...state, rivalDistance: 95 }).event, 'lost');
});
