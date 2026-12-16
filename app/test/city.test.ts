import assert from 'node:assert/strict';
import test from 'node:test';
import { createCityLevel, createCityState, playCityTurn, readCity, type CityBuilding, type CityLevel } from '../src/shared/city.ts';

function session(level: CityLevel) {
  let state = createCityState(level);
  function at(x: number, y: number) {
    return (level.mirrored ? level.rows - 1 - y : y) * level.columns + x;
  }
  return {
    at,
    get state() { return state; },
    get report() { return readCity(level, state); },
    put(building: CityBuilding, x: number, y: number) {
      const result = playCityTurn(level, state, { kind: 'place', at: at(x, y), building });
      assert.equal(result.error, undefined);
      state = result.state;
    },
    terrace(x: number, y: number) {
      const result = playCityTurn(level, state, { kind: 'terrace', at: at(x, y) });
      assert.equal(result.error, undefined);
      state = result.state;
    },
    remove(x: number, y: number) {
      const result = playCityTurn(level, state, { kind: 'remove', at: at(x, y) });
      assert.equal(result.error, undefined);
      state = result.state;
    },
    reserve(amount: number) {
      const result = playCityTurn(level, state, { kind: 'reserve', amount });
      assert.equal(result.error, undefined);
      state = result.state;
    },
  };
}

function mainRoad(city: ReturnType<typeof session>) {
  for (const x of [1, 2, 4, 5]) {
    if (city.state.cells[city.at(x, 2)].ground === 'slope') city.terrace(x, 2);
    city.put('road', x, 2);
  }
  city.put('bridge', 3, 2);
}

function firstHomes(city: ReturnType<typeof session>) {
  city.put('house', 1, 1);
  city.put('park', 2, 1);
  city.put('house', 4, 1);
  city.put('park', 5, 1);
}

test('Генерация города воспроизводима, семена меняют карту', () => {
  assert.deepEqual(createCityLevel(903, 2), createCityLevel(903, 2));
  assert.ok(new Set(Array.from({ length: 64 }, (_, seed) => createCityLevel(seed).terrain.join())).size > 20);
  assert.deepEqual([0, 1, 2].map(stage => createCityLevel(1, stage).farHomes), [1, 2, 3]);
});

test('Все уровни на 100 семенах имеют решение в пределах бюджета', () => {
  for (let seed = -10; seed < 90; seed++) {
    for (const stage of [0, 1, 2]) {
      const level = createCityLevel(seed, stage);
      const city = session(level);
      mainRoad(city);
      firstHomes(city);
      if (stage >= 1) {
        city.put('road', 6, 2);
        city.put('house', 6, 1);
        if (stage === 2) city.terrace(2, 3);
        city.put('workshop', 2, 3);
        city.reserve(stage === 1 ? 5 : 8);
      }
      if (stage === 2) {
        city.put('house', 5, 3);
        city.put('park', 4, 3);
      }
      assert.equal(city.report.won, true, `seed=${seed} stage=${stage}`);
      assert.ok(city.state.coins >= 0);
    }
  }
});

test('M031 + M067: на мост нужны два устоя, балки появляются лишь у подключённой мастерской', () => {
  const city = session(createCityLevel(18, 1));
  city.put('workshop', 2, 3);
  city.put('road', 1, 2);
  city.put('road', 2, 2);
  city.put('bridge', 3, 2);
  assert.equal(city.report.bridgeCapacity, 0);
  city.put('road', 4, 2);
  assert.equal(city.report.bridgeCapacity, 8);
  assert.ok(city.report.reinforced.has(city.at(3, 2)));
  city.remove(2, 3);
  assert.equal(city.report.bridgeCapacity, 4);
  city.remove(2, 2);
  assert.equal(city.report.bridgeCapacity, 0);
});

test('M038 + M064: дорога, соседний сквер и свет определяют заселение', () => {
  const city = session(createCityLevel(42, 0));
  mainRoad(city);
  firstHomes(city);
  assert.deepEqual(city.report.homes, [1, 1]);
  city.reserve(2);
  assert.deepEqual(city.report.homes, [1, 0]);
  city.reserve(4);
  city.remove(2, 1);
  assert.deepEqual(city.report.homes, [0, 1]);
  city.remove(5, 2);
  assert.deepEqual(city.report.homes, [0, 0]);
});

test('M038: жилой дом у мастерской не заселяется даже при доступе к скверу и свету', () => {
  const city = session(createCityLevel(42, 0));
  mainRoad(city);
  city.put('workshop', 2, 3);
  city.put('house', 1, 3);
  city.put('park', 0, 3);
  assert.match(city.report.status[city.at(1, 3)], /шумно/);
  city.remove(2, 3);
  assert.equal(city.report.homes[0], 1);
});

test('На последнем уровне вместо мастерской можно провести свет по второму мосту', () => {
  const city = session(createCityLevel(42, 2));
  mainRoad(city);
  firstHomes(city);
  city.put('road', 6, 2);
  city.put('house', 6, 1);
  city.put('house', 5, 3);
  city.put('park', 6, 3);
  city.reserve(8);
  assert.equal(city.report.won, false);
  city.terrace(2, 3);
  city.put('road', 2, 3);
  city.put('road', 4, 3);
  city.put('bridge', 3, 3);
  assert.equal(city.report.bridgeCapacity, 8);
  assert.deepEqual(city.report.usage, [3, 8]);
  assert.equal(city.report.won, true);
});

test('M070: бюджет ограничивает покупку, снос возвращает полную цену', () => {
  const level = createCityLevel(1);
  const city = session(level);
  mainRoad(city);
  firstHomes(city);
  assert.equal(city.state.coins, 3);
  const action = { kind: 'place', at: city.at(5, 3), building: 'house' } as const;
  const rejected = playCityTurn(level, city.state, action);
  assert.match(rejected.error ?? '', /монет/);
  assert.equal(rejected.state, city.state);
  city.remove(1, 1);
  assert.equal(city.state.coins, 7);
  const result = playCityTurn(level, city.state, action);
  assert.equal(result.error, undefined);
  assert.equal(result.state.coins, 3);
  const invalid = playCityTurn(level, city.state, { kind: 'place', at: city.at(3, 3), building: 'park' });
  assert.equal(invalid.state, city.state);
});

test('M037 + M031 + M067: на террасах помещаются устой моста и мастерская', () => {
  const level = createCityLevel(2, 2);
  const city = session(level);
  const slope = city.at(2, 2);
  const money = city.state.coins;
  const placeRoad = { kind: 'place', at: slope, building: 'road' } as const;
  const flattenSlope = { kind: 'terrace', at: slope } as const;
  assert.match(playCityTurn(level, city.state, placeRoad).error ?? '', /Сначала сделай террасу/);
  const rejected = playCityTurn(level, city.state, flattenSlope);
  assert.match(rejected.error ?? '', /Подведи к склону дорогу/);
  assert.equal(rejected.state.coins, money);
  city.put('road', 1, 2);
  city.put('road', 4, 2);
  city.put('bridge', 3, 2);
  assert.equal(city.report.bridgeCapacity, 0);
  city.terrace(2, 2);
  assert.equal(city.state.coins, money - 8);
  assert.match(city.report.status[slope], /Терраса готова/);
  city.put('road', 2, 2);
  assert.equal(city.report.bridgeCapacity, 4);
  city.terrace(2, 3);
  city.put('workshop', 2, 3);
  assert.equal(city.report.bridgeCapacity, 8);
  city.remove(2, 2);
  assert.equal(city.state.cells[slope].terraced, true);
  assert.equal(city.report.bridgeCapacity, 0);
  city.remove(2, 2);
  assert.equal(city.state.cells[slope].terraced, undefined);
  assert.equal(city.state.coins, money - 12);
});

test('У сохранённого третьего уровня без склонов сохраняются прежние правила', () => {
  const generated = createCityLevel(2, 2);
  const oldSnapshot: CityLevel = JSON.parse(JSON.stringify({
    ...generated,
    terrain: generated.terrain.map(ground => ground === 'slope' ? 'lawn' : ground),
    budget: 38,
  }));
  const city = session(oldSnapshot);
  mainRoad(city);
  firstHomes(city);
  city.put('road', 6, 2);
  city.put('house', 6, 1);
  city.put('workshop', 2, 3);
  city.reserve(8);
  city.put('house', 5, 3);
  city.put('park', 4, 3);
  assert.equal(city.report.won, true);
  assert.equal(city.state.coins, 3);
});
