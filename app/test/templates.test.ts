// Реестр шаблонов и подбор (TIM-STUDIO-200 §3.3, §6): карточки, отсев противоречий, один вопрос, сборка по seed
// и закону с доказательством проходимости.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEMPLATES, checkTemplates, pickTemplate, summarizePick } from '../src/shared/templates.ts';
import { buildTemplate, TemplateError } from '../src/server/templates.ts';
import { compose, solveWalk, type Plan } from '../src/shared/mechanics/index.ts';

const accepted = TEMPLATES.filter((t) => t.status === 'accepted');

test('карточки шаблонов заполнены и самопроверка чистая', () => {
  assert.deepEqual(checkTemplates(), []);
  assert.deepEqual(TEMPLATES.map((t) => t.id).slice(0, 6), ['T006', 'T011', 'T022', 'T031', 'T041', 'T052']);
  assert.equal(accepted.length, 5);
});

test('примеры выбирают свой шаблон без вопроса, отрицательные — нет', () => {
  for (const card of accepted) {
    for (const e of card.examples) {
      const p = pickTemplate(e);
      assert.equal(p.template, card.id, card.id + ': ' + e);
      assert.equal(p.autoAccept, true, card.id + ' без вопроса: ' + e + ' ' + p.reasons.join('; '));
      assert.equal(p.question, null);
    }
    for (const e of card.negatives) {
      const p = pickTemplate(e);
      assert.ok(!(p.template === card.id && p.autoAccept), card.id + ' не должен приниматься: ' + e);
    }
  }
});

test('кандидат без механики не предлагается', () => {
  const p = pickTemplate('Черепаха переключает течения, чтобы рыбки выплыли из сети');
  assert.equal(p.autoAccept, false);
  assert.ok(!p.candidates.some((c) => c.id === 'T052'));
  assert.throws(() => buildTemplate('T052', 1), (e: unknown) => e instanceof TemplateError && e.code === 'candidate');
});

test('запрет отсеивает шаблон, который использует запрещённое', () => {
  const p = pickTemplate('Кот не прыгает, а развозит письма по облачным островам');
  assert.ok(p.rejected.some((r) => r.id === 'T011' && r.ids.includes('move:jump')));
  assert.notEqual(p.template, 'T011');
});

test('другой смысл — один вопрос, после ответа вопроса нет', () => {
  // Единственный шаблон стройки — ледяной: просьба о мосте без льда получает вопрос, а не молчаливую подмену.
  const p = pickTemplate('Кот не прыгает, а строит мост');
  assert.equal(p.autoAccept, false);
  assert.deepEqual(p.question?.options, ['T022']);
  const again = pickTemplate('Кот не прыгает, а строит мост', { asked: true });
  assert.equal(again.question, null);
  // «Веду дракончиков, они идут за мной» — не отгон.
  const follow = pickTemplate('Дракон ведёт дракончиков к гнезду, они идут за ним');
  assert.equal(follow.autoAccept, false);
});

test('неизвестное действие и тема без действия не принимаются', () => {
  const p = pickTemplate('Дракон перепутывает письма');
  assert.equal(p.autoAccept, false);
  assert.ok(p.reasons.includes('Неизвестное действие'));
  assert.equal(pickTemplate('Кафе на островах').autoAccept, false);
  assert.equal(pickTemplate('Пингвин гуляет по льду').autoAccept, false);
});

test('сводка подбора не содержит слов ребёнка', () => {
  const text = 'Дракон Чешуйка развозит почту между облачными островами, острова движутся';
  const s = JSON.stringify(summarizePick(pickTemplate(text)));
  for (const w of ['Чешуйка', 'почту', 'островами']) assert.ok(!s.includes(w));
});

test('каждый принятый шаблон собирается и доказывается на трёх seed и двух законах', () => {
  for (const card of accepted) {
    const maps = new Set<string>();
    for (const law of [0, 1] as const) {
      for (const seed of [1, 2, 3]) {
        const b = buildTemplate(card.id, seed, law);
        assert.equal(b.proof.ok, true, card.id + ' ' + seed + ' ' + law);
        assert.equal(b.template, card.id);
        assert.equal(b.built.engine, card.engine);
        maps.add(JSON.stringify(b.built.game));
      }
    }
    assert.ok(maps.size >= 3, card.id + ': разные партии по seed и закону');
  }
});

test('повтор: тот же seed и закон дают ту же игру', () => {
  for (const card of accepted) assert.deepEqual(buildTemplate(card.id, 5, 1, { cache: false }).built, buildTemplate(card.id, 5, 1, { cache: false }).built);
});

test('решения шаблона осмысленны: лёд короче обхода, обход тоже есть', () => {
  for (const seed of [1, 2, 3, 4]) {
    const b = buildTemplate('T006', seed, 0);
    assert.ok(b.proof.rules.includes('freeze'), 'T006 ' + seed + ': переправа по льду');
    assert.ok(b.built.engine === 'mech' && solveWalk(b.built.game, { ban: ['freeze'] }), 'T006 ' + seed + ': обход');
    const d = buildTemplate('T041', seed, 1);
    assert.ok(d.proof.rules.includes('freeze'), 'T041 ' + seed + ': лёд у отгона');
    const ice = buildTemplate('T022', seed, 0);
    assert.ok(ice.built.engine === 'mech' && !solveWalk(ice.built.game, { ban: ['freeze'] }), 'T022: без льда не дойти');
  }
});

test('зеркало карты не меняет прежние планы', () => {
  const plan: Plan = { map: 'islands', theme: 'cafe', goal: { type: 'serve' }, components: ['day-night', 'cook', 'order', 'freeze'], seed: 4 };
  assert.deepEqual(compose(plan), compose({ ...plan, flip: 0 }));
  assert.notDeepEqual(compose(plan).world.objects, compose({ ...plan, flip: 1 }).world.objects);
});

test('TEMPLATES.md собран из реестра и свежий', async () => {
  const { readFileSync } = await import('node:fs');
  const { templatesMarkdown } = await import('../scripts/templates-md.ts');
  assert.equal(readFileSync(new URL('../TEMPLATES.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n'), templatesMarkdown().replace(/\r\n/g, '\n'), 'запусти node scripts/templates-md.ts');
});
