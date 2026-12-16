import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { board, replay, solve, step } from '../src/shared/mix/engine.ts';
import { levelsMix1 } from '../src/shared/mix/data/levels.mix1.ts';
import { proofsMix1 } from '../src/shared/mix/data/proofs.mix1.ts';
import {
  LAWS, MixError, createMix, decodeMix, editMixLaw, mixChoices, nextMixLevel, openMix, parseModelPlan, suggestMix, validateMix,
  type MixGame, type MixState,
} from '../src/shared/mix/index.ts';

// Лаборатория mix20 лежит рядом с репозиторием в комплекте ночной смены; если её нет, сверка пропускается.
const adjacent = new URL('../../mix20/engine.js', import.meta.url);
const LAB = existsSync(adjacent)?adjacent:new URL('../../../../mix20/engine.js', import.meta.url);
const lab = existsSync(LAB) ? createRequire(import.meta.url)(fileURLToPath(LAB)) : null;

const example: MixGame = { version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' };

test('все 288 полей: снимок = поле из seed, оба эталона выигрывают, чужой закон проигрывает', () => {
  assert.equal(levelsMix1.length, 288);
  assert.equal(Object.keys(proofsMix1).length, 288);
  for (const level of levelsMix1) {
    const game = validateMix({ version: 2, hero: 'cat', mode: level.mode, properties: [...level.properties], law: LAWS[level.mode][0], levelId: level.levelId });
    const w = board(decodeMix(game));
    assert.deepEqual(w.cells, level.cells, level.levelId);
    const { paths, limit } = proofsMix1[level.levelId];
    paths.forEach((path, law) => {
      assert.ok(path.length >= 3 && path.length < limit, level.levelId);
      assert.ok(replay(w, path, law).win, level.levelId + ' law ' + law);
      assert.ok(!replay(w, path, 1 - law).win, level.levelId + ' swap ' + law);
    });
  }
});

test('паритет с лабораторией mix20: каждый ход эталонов и случайных партий совпадает', { skip: !lab && 'нет папки mix20' }, () => {
  let rand = 12345;
  const next = (n: number) => { rand = (Math.imul(rand, 1103515245) + 12345) >>> 0; return rand % n; };
  let compared = 0;
  for (const level of levelsMix1) {
    const g = decodeMix(validateMix({ version: 2, hero: 'cat', mode: level.mode, properties: [...level.properties], law: LAWS[level.mode][0], levelId: level.levelId }));
    for (const law of [0, 1] as const) {
      const ours = board({ ...g, law }), theirs = lab.board({ ...g, law });
      const { paths } = proofsMix1[level.levelId];
      const sequences = [paths[0], paths[1], Array.from({ length: 12 }, () => next(level.mode === 'rain' || ['knight', 'web', 'lights', 'beam', 'flood', 'stack'].includes(level.mode) ? 25 : 4))];
      for (const seq of sequences) {
        let a: MixState = ours.start, b = theirs.start;
        for (const action of seq) {
          const x = step(ours, a, action, law), y = lab.step(theirs, b, action, law);
          assert.deepEqual({ ...x, hits: [...x.hits].sort(), events: [...x.events].sort() },
            { ...y, hits: [...y.hits].sort(), events: [...y.events].sort() }, level.levelId + ' law ' + law);
          compared++;
          if (x.dead) break;
          a = x.state; b = y.state;
        }
      }
      // Поиск решений тоже совпадает с лабораторией.
      assert.deepEqual(solve(ours, law), lab.solve(theirs, law), level.levelId + ' solve ' + law);
    }
  }
  assert.ok(compared > 5000);
});

test('контракт: createMix → editMixLaw сохраняет поле, повторная правка возвращает исходник', () => {
  for (const choice of mixChoices()) {
    for (let i = 0; i < 4; i++) {
      const x = createMix({ hero: 'dragon', mode: choice.mode, properties: choice.properties, law: choice.laws[0] }, i);
      const y = editMixLaw(x);
      assert.equal(y.levelId, x.levelId);
      assert.equal(y.law, choice.laws[1]);
      assert.deepEqual(editMixLaw(y), x);
    }
  }
  const other = nextMixLevel(example);
  assert.notEqual(other.levelId, example.levelId);
  assert.equal(other.law, example.law);
});

test('openMix: эталон проходит через сессию, подсказка ведёт к победе, тот же ход после смены закона проигрывает', () => {
  const s = openMix(example);
  assert.equal(s.control, 'tap');
  let state = s.start;
  for (const a of s.solution) {
    assert.ok(s.legal(state).includes(a));
    const r = s.step(state, a);
    assert.equal(r.dead, false);
    state = r.state;
  }
  assert.ok(s.won(state));
  // подсказка из начального состояния доводит до победы
  let h = s.start, guard = 0;
  while (!s.won(h) && guard++ < s.limit) {
    const a = s.hint(h);
    assert.notEqual(a, null);
    h = s.step(h, a!).state;
  }
  assert.ok(s.won(h));
  // прежний путь при обратном законе не побеждает
  const flipped = openMix(editMixLaw(example));
  let f = flipped.start, lost = false;
  for (const a of s.solution) {
    const r = flipped.step(f, a);
    if (r.dead) { lost = true; break; }
    f = r.state;
  }
  assert.ok(lost || !flipped.won(f));
});

test('валидация: лишние поля, чужой закон, повтор свойства, неизвестное поле, код вместо данных', () => {
  for (const change of [{ version: 1 }, { levelId: 'fake' }, { law: 'mirror' }, { properties: ['relay', 'relay'] }, { code: 'alert(1)' }, { hero: '__proto__' }]) {
    assert.throws(() => validateMix({ ...example, ...change }), MixError);
  }
  assert.throws(() => validateMix(null), MixError);
  assert.throws(() => validateMix([]), MixError);
  assert.throws(() => parseModelPlan('not json'), MixError);
  assert.throws(() => parseModelPlan(JSON.stringify(example)), MixError); // levelId модели не принадлежит
  assert.throws(() => parseModelPlan('x'.repeat(2000)), MixError);
  assert.throws(() => createMix({ hero: 'cat', mode: 'walk', properties: ['portal', 'key'], law: 'step' }, -1), MixError);
  const plan = parseModelPlan(JSON.stringify({ hero: 'cat', mode: 'walk', properties: ['key', 'portal'], law: 'leap' }));
  assert.deepEqual(plan.properties, ['portal', 'key']); // канонический порядок каталога
});

test('локальный подбор по фразе совпадает с лабораторией на контрольных примерах', () => {
  for (const [text, mode] of [['Ленивый дракон тушит пожар в деревне', 'rain'], ['Два брата ходят наоборот', 'duo'], ['Пингвин скользит', 'slide'], ['Зайчик прыгает', 'walk']] as const) {
    assert.equal(suggestMix(text).game.mode, mode);
  }
  assert.deepEqual(suggestMix('Кот прыгает с грибом и магнитом').game.properties, ['growth', 'magnet']);
  const dragon = suggestMix('Дракон тушит пожар вёдрами и бережёт пчёлку').game;
  assert.deepEqual(dragon, { version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' });
});
