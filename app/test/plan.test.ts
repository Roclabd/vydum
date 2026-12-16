// TIM-STUDIO-200 §3.2: общий план (сцены, роли, ресурсы, порядок целей, условия, эффекты, финал) из хранимых игр
// всех версий. Адаптеры не меняют запись и сохраняют её id; план проходит проверку ссылок; правка видна как разница.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivity } from '../src/server/activity.ts';
import { localPlan } from '../src/server/core.ts';
import { createAct } from '../src/shared/act/index.ts';
import { ACTS, ACT_LAWS } from '../src/shared/act/rules.ts';
import { ACTIVITY_THEMES, ENGINES } from '../src/shared/engines.ts';
import { games } from '../src/shared/game.ts';
import { compose } from '../src/shared/mechanics/index.ts';
import { createMix, mixChoices } from '../src/shared/mix/index.ts';
import { LAWS } from '../src/shared/mix/rules.ts';
import { checkPlan, diffPlans, planOf, summarizePlan, type GamePlan } from '../src/shared/plan.ts';
import { beeGarden } from '../src/shared/v6/bees.ts';
import { clapRoad } from '../src/shared/v6/claps.ts';
import { applyCloudEdit, cloudGarden } from '../src/shared/v6/cloud.ts';
import { rainbowThief } from '../src/shared/v6/detective.ts';
import { elephantBridge } from '../src/shared/v6/elephant.ts';
import { archipelago } from '../src/shared/v6/island.ts';
import { cloudMail } from '../src/shared/v6/mail.ts';
import { riverMills } from '../src/shared/v6/river.ts';
import { shyMeadow } from '../src/shared/v6/shy.ts';

/** План строится, согласован и не меняет исходную запись. */
function sound(game: unknown, label: string): GamePlan {
  const before = JSON.stringify(game);
  const p = planOf(game);
  assert.ok(p, label + ': план не построен');
  assert.deepEqual(checkPlan(p), [], label);
  assert.equal(JSON.stringify(game), before, label + ': запись изменилась');
  return p;
}

const v6Worlds = () => [
  cloudGarden(), beeGarden(), clapRoad(), rainbowThief(), elephantBridge(), cloudMail(), riverMills(), shyMeadow(),
  archipelago('search'), archipelago('race'), archipelago('free'),
  compose({ map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components: ['drive'] }),
  compose({ map: 'islands', theme: 'flock', goal: { type: 'home' }, components: ['herd'] }),
  compose({ map: 'harbor', theme: 'harbor', goal: { type: 'serve' }, components: ['day-night', 'cook', 'order'] }),
];

test('v1 аркада: три секции — три сцены по порядку, цель в последней, раскладка сохранена', () => {
  for (const [name, g] of Object.entries(games)) {
    const p = sound(g, name);
    assert.equal(p.scenes.length, 3);
    assert.deepEqual(p.goals.map((x) => x.order), [0, 1, 2]);
    assert.equal(p.goals[2].meaning, 'arcade:' + g.goal);
    assert.equal(p.source.law, g.law);
    assert.equal(p.finale.check, 'replay-trajectory');
  }
});

test('v2 mix: все режимы, id уровня и закон сохранены, роли — клетки снимка', () => {
  const seen = new Set<string>();
  for (const c of mixChoices()) {
    if (seen.has(c.mode)) continue;
    seen.add(c.mode);
    for (const law of LAWS[c.mode]) {
      const g = createMix({ hero: 'fox', mode: c.mode, properties: c.properties, law });
      const p = sound(g, c.mode + '/' + law);
      assert.equal(p.source.id, g.levelId);
      assert.equal(p.source.law, law);
      assert.equal(p.roles.filter((r) => r.kind === 'hero')[0].ref, 'fox');
      assert.ok(p.roles.some((r) => r.id.startsWith('cell:')), c.mode);
      // Номера клеток — исходные: все в пределах поля 5×5.
      for (const r of p.roles) for (const id of r.ids) if (r.kind !== 'hero') assert.ok(/^c([0-9]|1[0-9]|2[0-4])$/.test(id), id);
    }
  }
  assert.ok(seen.size >= 20);
});

test('v4 act1: обязательное событие — первая цель, звёзды — вторая, проигрыши по клеткам', () => {
  for (const act of ACTS) {
    for (const mode of ['walk', 'slide'] as const) {
      for (const law of ACT_LAWS[mode]) {
        let g;
        try {
          g = createAct({ hero: 'cat', mode, act, law });
        } catch {
          continue; // не каждое взаимодействие есть в каждом режиме
        }
        const p = sound(g, act + '/' + mode + '/' + law);
        assert.equal(p.source.id, g.levelId);
        assert.equal(p.goals[0].meaning, 'act:' + act);
        assert.equal(p.goals[0].order, 0);
        if (act === 'bridge') assert.ok(p.finale.lose.includes('splash'));
        if (act === 'sleep') assert.ok(p.finale.lose.includes('woke'));
        assert.ok(!p.finale.lose.includes('lost'), 'малыш отстал — не проигрыш');
      }
    }
  }
});

test('v5 кафе: формулы — правила, цель — приготовить, отпечаток шаблона сохранён, подписей нет', () => {
  const plan = localPlan('кафе для кота')!;
  const rec = { ...plan, version: 5, law: 1, template: 'a'.repeat(64), origin: 'local' };
  const p = sound(rec, 'кафе');
  assert.equal(p.source.id, 'a'.repeat(64));
  assert.equal(p.goals[0].type, 'craft');
  assert.equal(p.goals[0].atLeast, plan.program.count);
  assert.equal(new Set(p.effects.map((e) => e.rule)).size, plan.program.rules.length);
  // Подписи предметов и имя героя (могли прийти от модели) в план не попадают.
  const text = JSON.stringify(p);
  for (const label of [plan.heroName, ...plan.items]) assert.ok(!text.includes(label), label);
});

test('v2 занятия: уровни — сцены и цели по порядку, сид сохранён', () => {
  for (const theme of ACTIVITY_THEMES) {
    const a = createActivity(theme, 7, '');
    const p = sound(a, theme);
    assert.equal(p.source.engine, 'activity');
    assert.equal(p.source.seed, 7);
    assert.equal(p.goals.length, a.levels.length);
    assert.equal(p.goals[0].meaning, 'family:' + theme);
  }
});

test('v6: id объектов и правил сохранены, ссылки целы, виды из превращений — роли с нулём', () => {
  for (const g of v6Worlds()) {
    const p = sound(g, g.presentation.title);
    const ids = new Set(p.roles.flatMap((r) => r.ids));
    for (const o of g.world.objects) assert.ok(ids.has(o.id), o.id);
    for (const r of g.rules) {
      assert.ok(p.conditions.some((c) => c.rule === r.id), r.id);
      assert.equal(p.effects.filter((e) => e.rule === r.id).length, r.then.length, r.id);
    }
    assert.equal(p.source.seed, g.revision.seed);
    assert.equal(p.source.revision, g.revision.engine);
    assert.equal(p.source.engine, g.revision.engine === 'v6.1' && p.offered.engine === 'mech' ? 'mech' : p.offered.engine);
    assert.equal(p.finale.check, ENGINES[p.source.engine].win);
    if (g.goal.type === 'free') assert.equal(p.finale.type, 'free');
  }
});

test('правка v6 видна как разница планов: родитель и ключ правки, изменённые правила', () => {
  const base = cloudGarden();
  const lakes = applyCloudEdit(base, 'lakes-help', '00000000-0000-4000-8000-000000000001');
  const a = planOf(base)!;
  const b = planOf(lakes)!;
  const d = diffPlans(a, b);
  assert.ok(d.source.includes('parent'));
  assert.ok(d.source.includes('edit'));
  assert.ok(d.added.length + d.removed.length + d.changed.length > 0, 'правка что-то меняет в плане');
  // Та же игра — пустая разница.
  assert.deepEqual(diffPlans(a, planOf(base)!), { source: [], added: [], removed: [], changed: [] });
});

test('проверка ловит битые ссылки, повторы, пропуск в порядке целей и чужую проверку победы', () => {
  const p = planOf(elephantBridge())!;
  const broken: GamePlan = structuredClone(p);
  broken.goals[0].target = 'kind:nothing';
  broken.effects.push({ id: broken.effects[0].id, rule: 'ghost', do: 'set', roles: ['kind:ghost'], resource: 'var:none' });
  broken.goals.push({ id: 'goal:extra', order: 5, type: 'free', scene: 'world' });
  broken.finale.check = 'constructed';
  const problems = checkPlan(broken).join('\n');
  for (const m of ['нет роли kind:nothing', 'повтор', 'нет роли kind:ghost', 'нет ресурса var:none', 'правило без условия', 'порядок целей', 'проверка победы']) {
    assert.ok(problems.includes(m), m + '\n' + problems);
  }
});

test('неизвестное и битое — undefined без исключения; сводка без слов', () => {
  for (const x of [null, 1, 'x', [], {}, { version: 3 }, { version: 2 }, { version: 4, act: 'nope' }, { version: 6 }, { version: 5 }]) {
    assert.equal(planOf(x), undefined, JSON.stringify(x));
  }
  const s = summarizePlan(planOf(beeGarden())!);
  assert.equal(s.scenes, 1);
  assert.ok(s.goals.every((g) => /^goal:[a-z]+$/.test(g)));
});
