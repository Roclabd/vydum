import assert from 'node:assert/strict';
import { test } from 'node:test';
import { giftV1 } from '../src/shared/variants/data/gift.v1.ts';
import {
  GIFT_IDEA_IDS, GIFT_MAX, GiftError, certifyGift, createGift, editGiftLaw, giftSum, openGift, validateGift,
} from '../src/shared/variants/gift-index.ts';
import { parseStored } from '../src/shared/stored.ts';

test('«Подарок из будущего»: три идеи, снимки пересобираются детерминированно', () => {
  assert.equal(giftV1.length, 3);
  assert.deepEqual(giftV1.map((g) => g.idea).sort(), [...GIFT_IDEA_IDS].sort());
  for (const g of giftV1) {
    const again = certifyGift({ variantId: g.variantId, idea: g.idea, scene1: g.scene1, scene2: { ...g.scene2, limit: 14 } });
    assert.deepEqual(again, g, g.variantId);
  }
});

test('«Подарок»: победа сцены 1 → запись → помощник во второй сцене; решение и подсказка', () => {
  for (const idea of GIFT_IDEA_IDS) {
    const snap = giftV1.find((g) => g.idea === idea)!;
    for (const law of ['now', 'late'] as const) {
      const g = openGift(createGift(idea, 'robot', law));
      let s1 = g.scene1.start;
      for (const d of snap.record) s1 = g.scene1.step(s1, d).state;
      const record = g.record(snap.record);
      assert.equal(record.sum, giftSum(snap.variantId, snap.record));
      const scene = g.scene2(record);
      let s = scene.start;
      const plan = snap.paths[law === 'now' ? 0 : 1];
      for (const d of plan) s = scene.step(s, d).state;
      assert.ok(scene.won(s), idea + ' ' + law + ': решение второй сцены');
      // Подсказка доводит до победы.
      s = scene.start;
      for (let i = 0; i < scene.limit && !scene.won(s); i++) s = scene.step(s, scene.hint(s)!).state;
      assert.ok(scene.won(s), idea + ': подсказки');
    }
  }
});

test('«Подарок»: другой победный путь сцены 1 оставляет бесполезного помощника — выбор важен', () => {
  for (const snap of giftV1) {
    const g = openGift(createGift(snap.idea));
    const scene = g.scene2(g.record(snap.alt));
    assert.equal(scene.hint(scene.start), null, snap.idea + ': с другой записью вторая сцена не решается');
  }
});

test('«Подарок»: негатив — испорченная, чужая, слишком длинная или не победная запись отклоняется', () => {
  const snap = giftV1[0];
  const g = openGift(createGift(snap.idea));
  const good = g.record(snap.record);
  assert.throws(() => g.scene2({ ...good, sum: '00000000' }), GiftError);
  assert.throws(() => g.scene2({ moves: [...good.moves].reverse(), sum: good.sum }), GiftError);
  assert.throws(() => g.scene2({ ...good, extra: 1 }), GiftError);
  const other = giftV1[1];
  assert.throws(() => g.scene2({ moves: other.record, sum: giftSum(other.variantId, other.record) }), GiftError, 'чужая карта');
  assert.throws(() => g.record(Array(GIFT_MAX + 1).fill(0)), GiftError);
  assert.throws(() => g.record(snap.record.slice(0, -1)), GiftError, 'без победы записи нет');
});

test('«Подарок»: правка закона — та же карта, прежний план второй сцены не выигрывает', () => {
  for (const snap of giftV1) {
    const game = createGift(snap.idea, 'cat', 'now');
    const edited = editGiftLaw(game);
    assert.equal(edited.variantId, game.variantId);
    assert.equal(edited.law, 'late');
    const scene = openGift(edited).scene2(openGift(edited).record(snap.record));
    let s = scene.start;
    let won = false;
    for (const d of snap.paths[0]) {
      const r = scene.step(s, d);
      if (!r.valid) break;
      s = r.state;
      won ||= r.won;
    }
    assert.equal(won, false, snap.idea);
  }
  assert.throws(() => validateGift({ ...createGift('bridge'), law: 'soon' }), GiftError);
  assert.equal(parseStored(createGift('bridge')), undefined, 'сервер пока не хранит');
});
