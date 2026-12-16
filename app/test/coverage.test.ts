// TIM-STUDIO-200 §3, §3.3: покрытие замысла реестром всех движков и связь смыслов с каталогом M001–M150.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { coverIdea, ideaParts, summarizeCoverage } from '../src/shared/coverage.ts';
import { ENGINES, MEANING_MIDS, checkRegistry } from '../src/shared/engines.ts';
import { ideaFromText } from '../src/shared/idea.ts';

test('один движок выполняет замысел целиком — принять без вопроса', () => {
  for (const [text, engine] of [
    ['веду утят домой', 'mech'],
    ['Хочу развозить мороженое гостям', 'mech'],
    ['Облачко поливает сад дождём', 'v6'],
    ['Робот ходит по карточкам-командам', 'activity'],
    ['Кот не прыгает, а строит мост', 'mech'],
  ] as const) {
    const c = coverIdea(text);
    assert.equal(c.engine, engine, text);
    assert.ok(c.full, text + ': ' + c.gaps.join(' · '));
  }
});

test('дождь и рост одного мира, синонимы движков — одна часть замысла, а не два действия', () => {
  const parts = ideaParts('Облачко поливает сад дождём', ideaFromText('Облачко поливает сад дождём'));
  assert.equal(parts.length, 1);
  assert.ok(parts[0].includes('v6:rain') && parts[0].includes('v6:grow'));
  // «Несу письмо»: доставка сборщика, «Принеси» act1 и почта v6 — один смысл.
  assert.equal(ideaParts('несу письмо на облако', ideaFromText('несу письмо на облако')).length, 1);
});

test('две части, которых не выполнит одна игра, — потеря обязательного действия, без автопринятия', () => {
  const c = coverIdea('Я готовлю мороженое и строю мост');
  assert.equal(c.full, false);
  assert.equal(c.lost.length, 1);
  assert.match(c.gaps.join(' '), /Ещё действие/);
});

test('глагол, которого не знает ни один движок, — не подмена, а пробел', () => {
  for (const text of ['несу письмо на облако и читаю его', 'Я пингвин-повар, у меня два столика. Помоги ничего не перепутать.', 'Натяни пружину, чтобы мячик попал в окошко.']) {
    const c = coverIdea(text);
    assert.equal(c.full, false, text);
    assert.ok(c.unknown.length > 0, text);
  }
  // Узнанные глаголы пробелом не считаются: «вести за собой» — стая сборщика, «строит» — мост.
  assert.deepEqual(coverIdea('хочу вести за собой детёнышей пингвинов').unknown, []);
  assert.deepEqual(coverIdea('Кот не прыгает, а строит мост').unknown, []);
});

test('тема без действия не принимается: «кафе» — декорация, а не замысел', () => {
  const c = coverIdea('Хочу игру про кафе');
  assert.equal(c.full, false);
});

test('сводка покрытия для журнала — без слов ребёнка', () => {
  const s = summarizeCoverage(coverIdea('несу письмо на облако и читаю его'));
  assert.equal(typeof s.unknown, 'number');
  assert.ok(!JSON.stringify(s).includes('чита'));
});

test('M-ID у смыслов реестра: существуют в каталоге и реализованы хотя бы частично', () => {
  assert.deepEqual(checkRegistry(), []);
  const doc = readFileSync('MECHANICS.md', 'utf8').replace(/\r\n/g, '\n');
  const status = new Map([...doc.slice(doc.indexOf('## Перемещение (M001')).matchAll(/^\| (M\d{3}) \| [^|]+ \| (есть|частично|нет) \|/gm)].map((m) => [m[1], m[2]]));
  for (const [meaning, mids] of Object.entries(MEANING_MIDS)) {
    for (const id of mids) assert.notEqual(status.get(id) ?? 'нет', 'нет', meaning + ' → ' + id);
  }
  // Каждый смысл миров v6 (кроме свободных и неоформленных) связан с каталогом.
  const linked = ENGINES.v6.meanings.filter((m) => MEANING_MIDS[m]);
  assert.ok(linked.length >= 12, linked.join(' '));
  for (const theme of ENGINES.activity.meanings) assert.ok(MEANING_MIDS[theme]?.length, theme);
});
