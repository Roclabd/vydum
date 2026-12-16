import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAiWorldGlyph } from '../src/shared/ai-world/glyph.ts';

test('world glyph allows one bounded emoji, including compound glyphs', () => {
  for (const glyph of ['🧑‍🚀', '👩🏽‍🚒', '👨‍👩‍👧‍👦', '☃', '☃️', '🏳️‍🌈', '🇳🇱', '1️⃣', '👍🏽']) {
    assert.equal(isAiWorldGlyph(glyph), true, glyph);
  }
  for (const bad of [null, [], '', 'a', '1', 'https://x.ru', '🤖🚀', '🤖\n', '🤖 ', '\u200D🤖',
    '🤖\u200D', '🤖\u200D\u200D🚀', '🤖\u200Dtext', '🤖\u202E', '🤖\u200B', '\u{1F9D1}\u200D\u{1F427}', '\uFE0F', '🤖\uFE0F\uFE0F',
    '🏽', '🚀🏽', '🇳', '🇳🇱🇷🇺', ['🧑','🧑','🧑','🧑','🧑','🧑'].join('\u200D')]) {
    assert.equal(isAiWorldGlyph(bad), false, JSON.stringify(bad));
  }
});
