// TIM-STUDIO-200 §3.1: общий формат замысла. Обязательные действия, правила и запреты отдельно от декораций;
// «не прыгает, а строит мост» исключает прыжки; потеря обязательного действия запрещает автоматическое принятие;
// для журнала — только идентификаторы, без слов ребёнка. Контрольные наборы act1: control3 (12 прежних промахов)
// и control6 (слепые перефразировки и отрицания, первый прогон записан в phrases-act-firstrun.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { inventAny } from '../src/shared/act/intent.ts';
import { ACT_LAWS } from '../src/shared/act/rules.ts';
import { actPlanMeanings, checkActPlan, checkIdea, ideaFromText, summarizeIdea } from '../src/shared/idea.ts';

const load = (f: string) => JSON.parse(readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8'));

test('«Кот не прыгает, а строит мост»: мостик без прыжков, прыжок в плане — нарушение запрета', () => {
  const text = 'Кот не прыгает, а строит мост';
  const idea = ideaFromText(text);
  assert.deepEqual(idea.forbidden.map((f) => f.id), ['move:jump']);
  const required = idea.actions.filter((a) => a.required).map((a) => a.id);
  assert.ok(required.includes('act:bridge') && required.includes('mech:build'), required.join());
  assert.equal(idea.goal?.id, 'goal:bridge');
  assert.deepEqual(idea.decor.map((d) => d.kind + ':' + d.value), ['hero:cat']);

  const r = inventAny(text);
  assert.equal(r.kind, 'act');
  if (r.kind !== 'act') return;
  assert.equal(r.game.act, 'bridge');
  assert.notEqual(r.game.law, ACT_LAWS.walk[1], 'прыжок через клетку исключён');
  assert.equal(checkActPlan(text, r.game).autoAccept, true);
  const jump = { ...r.game, mode: 'walk' as const, law: ACT_LAWS.walk[1] };
  assert.deepEqual(checkActPlan(text, jump).violated, ['move:jump']);
});

test('запрет сильнее привычки героя: «пингвин не скользит» играет шагом, без запрета — горкой', () => {
  const no = inventAny('Пингвин не скользит, а несёт рыбку другу');
  const yes = inventAny('Пингвин несёт рыбку другу');
  assert.ok(no.kind === 'act' && yes.kind === 'act');
  if (no.kind !== 'act' || yes.kind !== 'act') return;
  assert.equal(no.game.act, 'carry');
  assert.equal(no.game.mode, 'walk');
  assert.equal(yes.game.mode, 'slide');
});

test('«не спит» снимает «Не разбуди», только если сна больше нигде нет; «не разбудить» — опасность', () => {
  const lever = inventAny('Хомяк не спит, а дёргает рубильник');
  assert.ok(lever.kind === 'act' && lever.game.act === 'lever');
  assert.ok(ideaFromText('Хомяк не спит, а дёргает рубильник').forbidden.some((f) => f.id === 'act:sleep'));
  const sneak = inventAny('Медведь не спит, он крадётся мимо спящего волка');
  assert.ok(sneak.kind === 'act' && sneak.game.act === 'sleep');
  const wake = inventAny('Мышка идёт тихо, чтобы не разбудить кота');
  assert.ok(wake.kind === 'act' && wake.game.act === 'sleep');
});

test('потеря обязательного действия запрещает автоматическое принятие; тот же смысл в другом движке — не потеря', () => {
  const idea = ideaFromText('Лиса бросает снежок и раскрашивает дорожку');
  const paint = checkIdea(idea, actPlanMeanings({ hero: 'fox', mode: 'walk', act: 'paint', law: ACT_LAWS.walk[0] }));
  assert.deepEqual(paint.lost, ['act:throw']);
  assert.equal(paint.autoAccept, false);

  const bridge = ideaFromText('Слон строит мост через речку');
  const check = checkIdea(bridge, actPlanMeanings({ hero: 'cat', mode: 'walk', act: 'bridge', law: ACT_LAWS.walk[0] }));
  assert.deepEqual(check.lost, [], 'mech:build и act:bridge — один смысл');
  assert.equal(check.autoAccept, true);

  // Лампы у «Свет и тень» — часть игры, а не потерянное действие.
  const light = ideaFromText('Кот выключает лампы, потому что свет жжётся');
  const r = inventAny('Кот выключает лампы, потому что свет жжётся');
  assert.ok(r.kind === 'act' && r.game.act === 'light');
  if (r.kind === 'act') assert.equal(checkIdea(light, actPlanMeanings(r.game)).autoAccept, true);
});

test('для журнала замысел без слов ребёнка: только идентификаторы', () => {
  const text = 'Привидение прячется от сфета в тёмный угол';
  const summary = summarizeIdea(ideaFromText(text));
  const json = JSON.stringify(summary);
  for (const w of text.toLowerCase().split(/\s+/)) if (w.length > 3) assert.ok(!json.includes(w), 'в сводке слово «' + w + '»: ' + json);
  assert.ok(summary.actions.includes('act:light'), json);
});

type Row = { text: string; group?: string; expect: { kind: string; act?: string; not?: string; noHero?: boolean } };
// В control6 герой вне библиотеки не размечен (спецификация набора о действиях): героя там не сверяем.
const pass = (p: Row, hero = true) => {
  const r = inventAny(p.text);
  if (p.expect.kind === 'unsupported') return r.kind === 'unsupported';
  if (r.kind !== 'act' || r.game.act !== p.expect.act || (hero && Boolean(r.fallback) !== Boolean(p.expect.noHero))) return false;
  if (p.expect.not === r.game.act) return false;
  return checkActPlan(p.text, r.game).violated.length === 0;
};

test('control3: 12 прежних промахов исправлены общими правилами (48/48)', () => {
  const rows = load('phrases-act-control3.json').phrases as Row[];
  assert.deepEqual(rows.filter((p) => !pass(p)).map((p) => p.text), []);
});

test('control6 (слепые перефразировки и «не X, а Y»): первый прогон 62/66 записан, сейчас 66/66', () => {
  const rows = load('phrases-act-control6.json').phrases as Row[];
  assert.equal(rows.length, 66);
  const first = load('phrases-act-firstrun.json').runs['phrases-act-control6.json'] as Record<string, { ok: boolean }>;
  assert.equal(Object.values(first).filter((f) => f.ok).length, 62);
  assert.deepEqual(rows.filter((p) => !pass(p, false)).map((p) => p.text), []);
});

test('прежние контрольные наборы act1 не просели', () => {
  const now = (f: string) => (load(f).phrases as Row[]).filter((p) => !p.expect.not && pass(p)).length;
  assert.ok(now('phrases-act-control.json') >= 32);
  assert.ok(now('phrases-act-control2.json') >= 37);
  assert.ok(now('phrases-act-control4.json') >= 51);
  assert.ok(now('phrases-act-control5.json') >= 42);
});
