import assert from 'node:assert/strict';
import test from 'node:test';
import { fallbackQuestBlueprint, questBlueprintResponseSchema, validateQuestBlueprint, requiredSceneForPlainQuestIdea } from '../src/server/quest/blueprint.ts';

test('closed blueprint, varying theme mechanics, exact locks, no raw fallback echo', () => {
  const locked = { hero: { name: 'Сова', emoji: '🦉' }, location: 'Лесной сад', goal: 'Найти подарок' };
  const b = fallbackQuestBlueprint('Лесная игра', locked);
  assert.deepEqual(b.hero, locked.hero);
  assert.equal(b.location, locked.location);
  assert.equal(b.goal, locked.goal);
  assert.deepEqual(validateQuestBlueprint(b, locked), b);
  assert.equal(validateQuestBlueprint({ ...b, location: 'Лунная станция' }, locked), undefined);
  assert.notDeepEqual(b.scenes.map(s => s.mechanic), fallbackQuestBlueprint('Играй в космосе').scenes.map(s => s.mechanic));
  const privateIdea = 'Позвони мне на 89001234567. Я сова.';
  assert.equal(JSON.stringify(fallbackQuestBlueprint(privateIdea)).includes('89001234567'), false);
  assert.equal(questBlueprintResponseSchema.additionalProperties, false);
});

test('rejects structural additions, duplicate mechanics, unsafe text across fields and invisible glyphs', () => {
  const b = fallbackQuestBlueprint('');
  assert.equal(validateQuestBlueprint({ ...b, rules: [] }), undefined);
  assert.equal(validateQuestBlueprint({ ...b, scenes: [b.scenes[0], ...b.scenes] }), undefined);
  assert.equal(validateQuestBlueprint({ ...b, scenes: [b.scenes[0], b.scenes[0], b.scenes[0]] }), undefined);
  assert.equal(validateQuestBlueprint({ ...b, hero: { ...b.hero, emoji: 'x' } }), undefined);
  assert.equal(validateQuestBlueprint({ ...b, title: 'мой номер', hero: { ...b.hero, name: 'телефона' } }), undefined);
  let ran = false;
  const getter = Object.defineProperty({ ...b }, 'title', { enumerable: true, get() { ran = true; return b.title; } });
  assert.equal(validateQuestBlueprint(getter), undefined);
  assert.equal(ran, false);
});

test('checks named hero and a plainly stated exact pickup, without inventing a missing match', () => {
  const b = fallbackQuestBlueprint('', { hero: { name: 'Сова', emoji: '🦉' } });
  const scene = b.scenes[0];
  assert.ok(validateQuestBlueprint(b, {}, 'Я сова. Собери два жетона.'));
  assert.equal(validateQuestBlueprint(b, {}, 'Я лиса. Собери два жетона.'), undefined);
  assert.equal(validateQuestBlueprint(b, {}, 'Я сова. Собери три жетона.'), undefined);
  assert.equal(validateQuestBlueprint(b, {}, 'Я сова. Собери два яблока.'), undefined);
  assert.equal(validateQuestBlueprint({ ...b, scenes: [{ ...scene, count: 5 }, b.scenes[1], b.scenes[2]] }), undefined);
});

test('same explicit hero and place, different goals vary tasks and preserve anchors', () => {
  const idea = 'Я — Искристик. Место: Облачный музей. Цель: ';
  const found = fallbackQuestBlueprint(idea + 'найти фонарь.');
  const delivered = fallbackQuestBlueprint(idea + 'доставить свиток.');
  assert.deepEqual(found.hero, delivered.hero);
  assert.equal(found.hero.name, 'искристик');
  assert.equal(found.location, 'облачный музей');
  assert.equal(found.location, delivered.location);
  assert.equal(found.goal, 'найти фонарь');
  assert.equal(delivered.goal, 'доставить свиток');
  assert.notDeepEqual(found.scenes.map(s => s.mechanic), delivered.scenes.map(s => s.mechanic));
});

test('bad model response can use a valid template that preserves simple exact pickup', () => {
  const idea = 'Я — Звездолап. Место: Парк. Цель: починить часы. Собери три шестерёнки.';
  assert.equal(validateQuestBlueprint({ scene: 'broken' }, {}, idea), undefined);
  const local = fallbackQuestBlueprint(idea);
  assert.ok(validateQuestBlueprint(local, {}, idea));
  assert.equal(local.hero.name, 'звездолап');
  assert.equal(local.goal, 'починить часы');
  assert.ok(local.scenes.some(s => s.mechanic === 'collect' && s.count === 3 && s.item === 'шестеренки'));
});

test('safe narrated subject is retained literally without a catalogue of names', () => {
  for (const [phrase, name] of [
    ['Жёлтый Вихролис ищет ключ.', 'Жёлтый Вихролис'],
    ['Жёлтый вихролис ищет ключ.', 'Жёлтый вихролис'],
    ['Бурбуль несёт коробку через луг.', 'Бурбуль'],
    ['Лоскутница спасает воробья.', 'Лоскутница'],
    ['Мохобот запоминает узор.', 'Мохобот'],
    ['Искорь ведёт помощника по тропе.', 'Искорь'],
  ] as const) {
    const b = fallbackQuestBlueprint(phrase);
    assert.equal(b.hero.name, name, phrase);
    assert.ok(validateQuestBlueprint(b, {}, phrase));
    assert.equal(validateQuestBlueprint({ ...b, hero: { name: 'Фея', emoji: '🧚' } }, {}, phrase), undefined);
  }
  assert.doesNotMatch(fallbackQuestBlueprint('Мохобот запоминает узор.').goal, /запомни/u);
});

test('commands, omitted subjects, locations, and competing alternatives do not become hero names', () => {
  for (const [phrase, notHero] of [
    ['Сегодня ищет цветок.', 'Сегодня'], ['В саду ищет цветок.', 'В саду'],
    ['Игра ищет приключения.', 'Игра'], ['Мохобот или Лоскутница ищет цветок.', 'Мохобот'],
    ['Мохобот ищет цветок или Лоскутница чинит мост.', 'Мохобот'],
    ['Мохобот, ищи цветок.', 'Мохобот'], ['Мохобот ищет цветок и Лоскутница несёт ключ.', 'Мохобот'],
  ] as const) assert.notEqual(fallbackQuestBlueprint(phrase).hero.name, notHero, phrase);
});

test('a narrow narrated objective changes names and keeps location only when it is a setting', () => {
  const find = fallbackQuestBlueprint('Лоскутница ищет яркую пуговицу в тихой мастерской.');
  assert.equal(find.goal, 'Найти яркую пуговицу');
  assert.equal(find.location, 'тихой мастерской');
  assert.ok(find.scenes.some(s => s.item === 'яркую пуговицу'));
  for (const verb of ['приносит', 'отвозит', 'везёт']) {
    const delivery = fallbackQuestBlueprint('Лоскутница ' + verb + ' фонарь.');
    assert.equal(delivery.goal, 'Доставить фонарь');
    assert.ok(delivery.scenes.some(s => s.mechanic === 'place' && s.item === 'фонарь'));
  }
  const exact = fallbackQuestBlueprint('Лоскутница собирает три бусины.');
  assert.equal(exact.goal, 'Собрать три бусины');
  assert.ok(exact.scenes.some(s => s.mechanic === 'collect' && s.count === 3 && s.item === 'бусины'));
  assert.equal(fallbackQuestBlueprint('Лоскутница чинит шестерёнку.').goal, 'Починить шестеренку');
  assert.equal(fallbackQuestBlueprint('Лоскутница спасает воробья.').goal, 'Спасти воробья');
});

test('story extraction abstains on complex or unsupported goals instead of promising them', () => {
  for (const text of [
    'Лоскутница везёт фонарь коту.', 'Лоскутница ищет ключ и жетон.', 'Лоскутница ищет ключ для ворот.',
    'Лоскутница запоминает цвета.', 'Лоскутница ищет фонарь в мастерской и кот несёт ключ.',
  ]) assert.equal(fallbackQuestBlueprint(text).goal, 'Пройди три небольших испытания.', text);
});

test('lowercase narration, disclosed explanations, modal actions and locative tails', () => {
  const b = fallbackQuestBlueprint('тучик хочет доставить конверт в музей, потому что пора домой.');
  assert.equal(b.hero.name, 'тучик');
  assert.equal(b.goal, 'Доставить конверт');
  assert.notEqual(b.location, 'музей');
  assert.equal(fallbackQuestBlueprint('вертушка обходит лужи: это значит, что она осторожная.').hero.name, 'вертушка');
  assert.equal(fallbackQuestBlueprint('пуфик учится чинить замок.').goal, 'Починить замок');
  assert.equal(fallbackQuestBlueprint('пуфик везёт ящик через мост.').goal, 'Доставить ящик');
  assert.notEqual(fallbackQuestBlueprint('тучик ищет ключ, а вертушка идёт домой.').hero.name, 'тучик');
  assert.notEqual(fallbackQuestBlueprint('пуфик хочет научить кота.').hero.name, 'пуфик');
});

test('model validation binds numbers in narrated collection as well as imperative collection', () => {
  const idea = 'пуфик собирает три бусины в парке.';
  const solved = fallbackQuestBlueprint(idea);
  assert.ok(validateQuestBlueprint(solved, {}, idea));
  const mutated = structuredClone(solved);
  const collect = mutated.scenes.find(s => s.mechanic === 'collect')!;
  collect.count = 2;
  assert.equal(validateQuestBlueprint(mutated, {}, idea), undefined);
  collect.count = 3; collect.item = 'Гайка';
  assert.equal(validateQuestBlueprint(mutated, {}, idea), undefined);
});

test('presentation-only word forms are optional locally, related to the base and mandatory on new wire', () => {
  const b = fallbackQuestBlueprint('');
  const base = { ...b.scenes[1], item: 'Синяя монета', target: 'Большая кнопка' };
  const clean = { ...base, itemForms: { one: 'синюю монету', few: 'синие монеты', many: 'синих монет' }, targetTouch: 'большой кнопки' };
  assert.deepEqual(validateQuestBlueprint({ ...b, scenes: [b.scenes[0], clean, b.scenes[2]] })?.scenes[1], clean);
  assert.deepEqual(validateQuestBlueprint(b), b);
  assert.match(JSON.stringify(questBlueprintResponseSchema), /"required":\["mechanic"[^\]]+"itemForms","targetTouch"\]/u);
  for (const form of [
    { ...clean, itemForms: true, targetTouch: ['большой кнопки'] },
    { ...clean, itemForms: { ...clean.itemForms, few: 'две синие монеты' }, targetTouch: 'моего адреса' },
    { ...clean, itemForms: { ...clean.itemForms, many: 'синих конфет' }, targetTouch: 'кнопки' },
    { ...clean, itemForms: { ...clean.itemForms, many: 'синих монет 5' }, targetTouch: '<большой кнопки>' },
  ]) assert.deepEqual(validateQuestBlueprint({ ...b, scenes: [b.scenes[0], form, b.scenes[2]] })?.scenes[1], base);
});

test('mandatory scene binds exact pickup and repair objects, not just presentation', () => {
  for (const [idea, item, count] of [
    ['Собери три медные гайки!', 'медные гайки', 3],
    ['Найди 4 барабана.', 'барабана', 4],
    ['Шестерёнка собирает две ленточки.', 'ленточки', 2],
  ] as const) {
    const s = requiredSceneForPlainQuestIdea(idea);
    assert.deepEqual([s?.mechanic, s?.item, s?.count], ['collect', item, count]);
  }
  assert.equal(requiredSceneForPlainQuestIdea('Цель: починить красный фонарь.')?.target, 'красный фонарь');
  const repair = requiredSceneForPlainQuestIdea('Суслик чинит ворота.');
  assert.deepEqual([repair?.mechanic, repair?.target], ['transform', 'ворота']);
});

test('mandatory scene abstains on extra conditions, transport, missing counts and ambiguous targets', () => {
  for (const idea of [
    'Собери медные гайки.', 'Собери пять гаек.', 'Собери три гайки перед флагом.',
    'Собери три гайки и два ключа.', 'Найди три ключа. Потом открой дверь.',
    'Выиграй за три хода.', 'Принеси три гайки.', 'Цель: доставить флажок.',
    'Цель: починить фонарь и насос.', 'Суслик чинит ворота в саду.',
    'Суслик чинит ворота, потом идёт домой.', 'Найди три ключа только ночью.',
  ]) assert.equal(requiredSceneForPlainQuestIdea(idea), undefined, idea);
});

test('lean wire omits per-scene prose; server supplies stable captions and rejects unsafe legacy prose', () => {
  const b = fallbackQuestBlueprint('');
  const thin = { ...b, scenes: b.scenes.map(({title: _t, goal: _g, ...s}) =>
    ({ ...s, itemForms: { one: '', few: '', many: '' }, targetTouch: '' })) };
  const wire = JSON.parse(JSON.stringify(questBlueprintResponseSchema));
  assert.equal(wire.properties.scenes.items.properties.title, undefined);
  assert.equal(wire.properties.scenes.items.properties.goal, undefined);
  assert.ok(wire.properties.goal);
  assert.deepEqual(validateQuestBlueprint(thin), b);
  assert.equal(validateQuestBlueprint({ ...b, scenes: [{ ...b.scenes[0], title: 'Напиши мне в личку' }, ...b.scenes.slice(1)] }), undefined);
  assert.equal(validateQuestBlueprint({ ...b, scenes: [{ ...b.scenes[0], coordinates: [0,1] }, ...b.scenes.slice(1)] }), undefined);
});

test('unused mechanic slots can be blank without rejecting distinct, playable roles', () => {
  const b = fallbackQuestBlueprint('');
  const [collect, order, steps] = b.scenes;
  const place = { ...steps, mechanic: 'place', target: '', targetEmoji: '' };
  const blankCollect = { ...collect, target: '', targetEmoji: '', zone: '', zoneEmoji: '' };
  const blankOrder = { ...order, zone: '', zoneEmoji: '' };
  const blankSteps = { ...steps, item: '', itemEmoji: '', zone: '', zoneEmoji: '' };
  for (const scenes of [[blankCollect, blankOrder, place], [blankCollect, blankOrder, blankSteps],
    [blankCollect, { ...blankOrder, zone: blankOrder.item }, place]]) assert.ok(validateQuestBlueprint({ ...b, scenes }));
  for (const bad of [
    { ...blankOrder, mechanic: 'avoid', target: '', targetEmoji: '' },
    { ...blankOrder, targetEmoji: '' },
    { ...blankOrder, target: blankOrder.item },
    { ...blankOrder, mechanic: 'place', zone: '' },
  ]) assert.equal(validateQuestBlueprint({ ...b, scenes: [blankCollect, bad, blankSteps] }), undefined);
});
