import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMix } from '../src/shared/mix/index.ts';
import { parseStored } from '../src/shared/stored.ts';
import { variantsV1 } from '../src/shared/variants/data/variants.v1.ts';
import {
  IDEAS, IDEA_IDS, VariantError, certify, createVariant, editVariantLaw, initialState, lawId, openVariant, replay,
  step, validateVariant, type VLaw,
} from '../src/shared/variants/index.ts';

test('variant/1: по три идеи на семейство, каждая карта пересобирается детерминированно', () => {
  assert.equal(IDEA_IDS.filter((i) => IDEAS[i].family === 'promises').length, 3);
  assert.equal(IDEA_IDS.filter((i) => IDEAS[i].family === 'rules').length, 3);
  assert.equal(variantsV1.length, 6);
  for (const v of variantsV1) {
    const again = certify({ variantId: v.variantId, idea: v.idea, cells: [...v.cells], start: v.start, limit: 16 });
    assert.deepEqual(again, v, v.variantId + ': снимок совпадает с пересчётом');
  }
});

test('variant/1: решение, негативный тест, подсказка и разница после правки закона — для каждой идеи', () => {
  for (const idea of IDEA_IDS) {
    for (const law of [0, 1] as const) {
      const game = createVariant(idea, 'fox', law);
      const s = openVariant(game);
      // Успешное решение.
      let state = s.start;
      for (const d of s.solution) state = s.step(state, d).state;
      assert.ok(s.won(state), idea + ' ' + game.law + ': решение');
      // Подсказка ведёт к победе за кратчайшее число ходов.
      state = s.start;
      for (let i = 0; i < s.solution.length; i++) {
        const h = s.hint(state);
        assert.notEqual(h, null);
        assert.ok(s.legal(state).includes(h!));
        state = s.step(state, h!).state;
      }
      assert.ok(s.won(state), idea + ': подсказки доводят до победы');
      assert.equal(s.hint(state), null);
      // Правка закона: та же карта, прежний план больше не выигрывает.
      const edited = openVariant(editVariantLaw(game));
      assert.equal(edited.game.variantId, game.variantId);
      assert.notEqual(edited.game.law, game.law);
      assert.notEqual(edited.lawText, s.lawText);
      let other = edited.start;
      let won = false;
      for (const d of s.solution) {
        const r = edited.step(other, d);
        other = r.state;
        won ||= r.won;
        if (r.dead || r.won || !r.valid) break;
      }
      assert.equal(won, false, idea + ': прежний план при другом законе не выигрывает');
    }
  }
});

test('«Два обещания»: нарушение обещания — проигрыш с причиной', () => {
  const v = variantsV1.find((x) => x.idea === 'lighthouse')!;
  const map = { cells: v.cells, start: v.start, limit: v.limit };
  const [light, dark] = IDEAS.lighthouse.laws as readonly [VLaw, VLaw];
  const viaBeacon = replay(map, dark, v.paths[0]);
  assert.equal(viaBeacon.dead, true);
  assert.equal(viaBeacon.reason, 'promise', 'зажёг маяк, хотя обещал оставить тёмным');
  const skipBeacon = replay(map, light, v.paths[1]);
  assert.equal(skipBeacon.win, false);
  assert.equal(skipBeacon.reason, 'promise', 'пришёл к Луне, не зажигая маяк');
  assert.notDeepEqual(v.paths[0], v.paths[1], 'на одной карте два разных плана');
});

test('«Правило с условием»: событие срабатывает один раз, эффект — со следующего хода, состояние в поиске', () => {
  for (const idea of ['wind', 'bridge', 'ice'] as const) {
    const v = variantsV1.find((x) => x.idea === idea)!;
    const map = { cells: v.cells, start: v.start, limit: 40 };
    for (const law of IDEAS[idea].laws as readonly VLaw[]) {
      // Случайные блуждания: «rule» появляется не больше одного раза.
      let seed = 7;
      for (let walk = 0; walk < 60; walk++) {
        let s = initialState(map);
        let fired = 0;
        for (let k = 0; k < 30; k++) {
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
          const r = step(map, law, s, seed % 4);
          if (r.events.includes('rule')) {
            fired++;
            assert.ok(!r.events.includes('wind') && !r.events.includes('slide'), 'эффект не в том же ходу');
          }
          if (r.won || r.dead) break;
          s = r.state;
        }
        assert.ok(fired <= 1, idea + ' ' + lawId(law));
      }
    }
  }
});

test('variant/1 изолирован: строгий формат, не путается с v1/v2, не попадает в публикацию', () => {
  const game = createVariant('owl');
  assert.deepEqual(validateVariant(game), game);
  for (const bad of [
    { ...game, version: 2 }, { ...game, law: 'wind-east' }, { ...game, hero: 'shark' },
    { ...game, variantId: 'var1-owl-999' }, { ...game, script: 'x' }, null, [],
  ]) assert.throws(() => validateVariant(bad), VariantError);
  assert.throws(() => validateMix(game));
  assert.equal(parseStored(game), undefined, 'сервер пока не хранит version 3');
  const s = openVariant(game);
  assert.equal(s.step(s.start, 7).valid, false);
});
