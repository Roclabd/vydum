import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compile, play } from '../src/shared/ai-world/engine.ts';
import { buildQuestScene } from '../src/server/quest/scene.ts';
import { findQuestThemeSelection, loadQuestThemeCatalog, QuestThemeCatalogError,
  type QuestThemeCatalogErrorCode } from '../src/server/quest-themes/catalog.ts';

const fixtures = fileURLToPath(new URL('../src/server/quest-themes/themes/', import.meta.url));
const letterScene = () => ({
  mechanic: 'order', title: 'Письмо другу', item: 'Письмо', target: 'Почтовый ящик',
  zone: 'Снежная тропа', count: 1, itemEmoji: '✉️', targetEmoji: '📫', zoneEmoji: '🟦',
  itemForms: { one: 'письмо', few: 'письма', many: 'писем' },
});
const winter = () => ({
  id: 'winter',
  label: 'Зимняя почта',
  heroes: [
    { id: 'penguin', label: 'Пингвин', emoji: '🐧' },
    { id: 'fox', label: 'Песец', emoji: '🦊' },
  ],
  goals: [
    { id: 'find-friends', label: 'Найти друзей', heroIds: ['penguin', 'fox'],
      requiredScene: { ...letterScene(), mechanic: 'collect', item: 'Товарищ', itemEmoji: '🐧',
        itemForms: { one: 'товарища', few: 'товарищей', many: 'товарищей' } } },
    { id: 'deliver-letter', label: 'Отнести письмо', heroIds: ['penguin'], requiredScene: letterScene() },
  ],
});

function workdir(t: TestContext): string {
  const directory = mkdtempSync(join(tmpdir(), 'quest-themes-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function writeTheme(directory: string, value: unknown, file = 'winter.json') {
  writeFileSync(join(directory, file), JSON.stringify(value), 'utf8');
}

function throwsCode(action: () => unknown, code: QuestThemeCatalogErrorCode, file?: string) {
  assert.throws(action, (error: unknown) =>
    error instanceof QuestThemeCatalogError && error.code === code &&
    (file === undefined || error.file === file));
}

test('Каталог квестов: загрузка рядом с модулем, поля публичной проекции, стабильный порядок', () => {
  const catalog = loadQuestThemeCatalog();
  assert.deepEqual(Object.keys(catalog), ['themes']);
  const ids = catalog.themes.map(theme => theme.id);
  for (const id of ['forest', 'garden', 'reef', 'space']) assert.ok(ids.includes(id), id);
  assert.deepEqual(ids, [...ids].sort());
  assert.ok(Object.isFrozen(catalog.themes));
  for (const theme of catalog.themes) {
    assert.deepEqual(Object.keys(theme), ['id', 'label', 'heroes', 'goals']);
    assert.ok(Object.isFrozen(theme) && Object.isFrozen(theme.heroes) && Object.isFrozen(theme.goals));
    for (const option of theme.heroes) assert.deepEqual(Object.keys(option), ['id', 'label', 'emoji']);
    for (const goal of theme.goals) {
      assert.deepEqual(Object.keys(goal), goal.heroIds ? ['id', 'label', 'heroIds'] : ['id', 'label']);
      if (goal.heroIds) assert.ok(Object.isFrozen(goal.heroIds));
    }
  }
  assert.deepEqual(loadQuestThemeCatalog(), catalog);
  const json = JSON.stringify(catalog);
  for (const privateKey of ['requiredScene', 'disabledReason', 'itemForms', 'itemEmoji', 'targetTouch'])
    assert.ok(!json.includes(privateKey), privateKey);
});

test('Одного JSON-файла достаточно для новой темы: проекция и тот же lookup видят добавление', t => {
  const directory = workdir(t);
  cpSync(fixtures, directory, { recursive: true });
  const old = loadQuestThemeCatalog(directory);
  assert.equal(old.themes.some(theme => theme.id === 'winter'), false);
  writeTheme(directory, winter(), 'a-new-file.json');
  writeFileSync(join(directory, 'README.txt'), 'Не является темой.', 'utf8');
  const current = loadQuestThemeCatalog(directory);
  assert.equal(current.themes.length, old.themes.length + 1);
  assert.deepEqual(current.themes.filter(theme => theme.id !== 'winter'), old.themes);
  const added = findQuestThemeSelection(current, {
    themeId: 'winter', heroId: 'penguin', goalId: 'deliver-letter',
  });
  assert.equal(added?.hero.emoji, '🐧');
  assert.equal(added?.goal.label, 'Отнести письмо');
  assert.deepEqual(added?.requiredScene, letterScene());
  assert.ok(Object.isFrozen(added?.requiredScene) && Object.isFrozen(added?.requiredScene?.itemForms));
  assert.deepEqual(added?.theme.heroes.map(hero => hero.id), ['fox', 'penguin']);
  assert.deepEqual(added?.theme.goals.map(goal => goal.id), ['deliver-letter', 'find-friends']);
  assert.deepEqual(added?.theme.goals[1].heroIds, ['fox', 'penguin']);
  assert.equal(findQuestThemeSelection(current, {
    themeId: 'winter', heroId: 'fox', goalId: 'deliver-letter',
  }), undefined, 'добавленная тема тоже проверяет ограничения');
});

test('Подбор разрешает общую цель, но отклоняет несовместимую или чужую пару', () => {
  const catalog = loadQuestThemeCatalog();
  const valid = { themeId: 'reef', heroId: 'turtle', goalId: 'rescue-fish' };
  const entry = findQuestThemeSelection(catalog, valid);
  assert.ok(entry);
  assert.equal(entry.theme.id, 'reef');
  assert.equal(entry.hero.id, 'turtle');
  assert.equal(entry.goal.id, 'rescue-fish');
  assert.ok(findQuestThemeSelection(catalog, { ...valid, heroId: 'octopus' }));
  assert.ok(findQuestThemeSelection(catalog, { ...valid, goalId: 'find-pearl' }));
  for (const invalid of [
    { ...valid, heroId: 'octopus', goalId: 'find-pearl' },
    { ...valid, heroId: 'robot' }, { ...valid, goalId: 'lights-home' },
    { ...valid, themeId: 'missing' }, { ...valid, goalId: 2 },
    { ...valid, themeId: 'Reef' }, { ...valid, themeId: '../reef' },
    { ...valid, directory: '/tmp' }, null, {},
  ]) assert.equal(findQuestThemeSelection(catalog, invalid), undefined);
});

test('Дубли темы, героев, целей и ссылок отклоняются с точной диагностикой', t => {
  const directory = workdir(t);
  writeTheme(directory, winter());
  writeTheme(directory, winter(), 'z-duplicate.json');
  throwsCode(() => loadQuestThemeCatalog(directory), 'duplicateTheme', 'z-duplicate.json');
  rmSync(join(directory, 'z-duplicate.json'));

  for (const [field, code] of [['heroes', 'duplicateHero'], ['goals', 'duplicateGoal']] as const) {
    const theme = winter();
    writeTheme(directory, { ...theme, [field]: [theme[field][0], theme[field][0]] });
    throwsCode(() => loadQuestThemeCatalog(directory), code, 'winter.json');
  }
  const theme = winter();
  theme.goals[0].heroIds.push('penguin');
  writeTheme(directory, theme);
  throwsCode(() => loadQuestThemeCatalog(directory), 'duplicateHeroRef', 'winter.json');
});

test('Неизвестный герой и герой без доступной цели отклоняются до использования каталога', t => {
  const directory = workdir(t);
  const theme = winter();
  theme.goals[0].heroIds = ['robot'];
  writeTheme(directory, theme);
  throwsCode(() => loadQuestThemeCatalog(directory), 'unknownHero', 'winter.json');
  theme.goals[0].heroIds = ['penguin'];
  writeTheme(directory, theme);
  throwsCode(() => loadQuestThemeCatalog(directory), 'unreachableHero', 'winter.json');
});

test('Формат закрыт: URL, разметка и служебные поля исключены из проекции', t => {
  const directory = workdir(t);
  const theme = winter();
  const invalid = [
    { ...theme, id: 'а'.repeat(4) }, { ...theme, id: 'a'.repeat(33) },
    { ...theme, id: 'winter\n' }, { ...theme, label: '\nЗимняя почта' },
    { ...theme, label: 'https://example.test' }, { ...theme, label: '<b>Зимняя почта</b>' },
    { ...theme, label: 'Снеж\u202Eинки' }, { ...theme, label: 'Т'.repeat(65) },
    { ...theme, label: 'Фо\u034Fнари' }, { ...theme, label: ' ' },
    { ...theme, goals: [] }, { ...theme, source: 'DO-NOT-LOG' },
    { ...theme, heroes: [{ ...theme.heroes[0], image: 'https://example.test' }] },
    { ...theme, goals: [{ ...theme.goals[0], heroIds: [] }] },
  ];
  for (const value of invalid) {
    writeTheme(directory, value);
    throwsCode(() => loadQuestThemeCatalog(directory), 'schema', 'winter.json');
  }
  writeTheme(directory, { ...theme, source: 'DO-NOT-LOG' });
  assert.throws(() => loadQuestThemeCatalog(directory), error => error instanceof Error &&
    !error.message.includes('DO-NOT-LOG') && !error.message.includes('source'));
});

test('Один emoji-графемный кластер: допустимы составные emoji, не допустимы буквы и обрывки', t => {
  const directory = workdir(t);
  const theme = winter();
  for (const emoji of ['🐧', '🧑🏽‍🚀', '🇷🇺', '1️⃣', '❤']) {
    theme.heroes[0].emoji = emoji;
    writeTheme(directory, theme);
    assert.equal(loadQuestThemeCatalog(directory).themes[0].heroes[1].emoji, emoji);
  }
  for (const emoji of ['🚀🐧', 'Р', '7', '🏽', '🇷', '🚀\n', '\u200D', '🚀\u200D']) {
    theme.heroes[0].emoji = emoji;
    writeTheme(directory, theme);
    throwsCode(() => loadQuestThemeCatalog(directory), 'schema', 'winter.json');
  }
});

test('UTF-8, неверный JSON и размер файла: ошибка без исходника и локального пути', t => {
  const directory = workdir(t);
  const file = join(directory, 'winter.json');
  writeFileSync(file, '\uFEFF' + JSON.stringify(winter()), 'utf8');
  assert.equal(loadQuestThemeCatalog(directory).themes[0].label, 'Зимняя почта');
  writeFileSync(file, Buffer.from([0xc3, 0x28]));
  throwsCode(() => loadQuestThemeCatalog(directory), 'utf8', 'winter.json');
  writeFileSync(file, '{"DO-NOT-LOG":', 'utf8');
  throwsCode(() => loadQuestThemeCatalog(directory), 'json', 'winter.json');
  assert.throws(() => loadQuestThemeCatalog(directory), error => error instanceof Error &&
    !error.message.includes('DO-NOT-LOG') && !error.message.includes(directory));
  writeFileSync(file, Buffer.alloc(64 * 1024 + 1, 0x20));
  throwsCode(() => loadQuestThemeCatalog(directory), 'tooLarge', 'winter.json');
});

test('Явный каталог: нет тем, лишние уровни пути, неверные имена и лимит файлов', t => {
  const directory = workdir(t);
  throwsCode(() => loadQuestThemeCatalog(directory), 'empty');
  throwsCode(() => loadQuestThemeCatalog('relative/path'), 'directory');
  throwsCode(() => loadQuestThemeCatalog(join(directory, 'missing')), 'directory');
  mkdirSync(join(directory, 'nested.json'));
  throwsCode(() => loadQuestThemeCatalog(directory), 'file', 'nested.json');
  rmSync(join(directory, 'nested.json'), { recursive: true });
  writeTheme(directory, winter(), 'not a filename.json');
  throwsCode(() => loadQuestThemeCatalog(directory), 'filename');
  rmSync(join(directory, 'not a filename.json'));
  for (let i = 0; i < 65; i++) writeTheme(directory, winter(), 'theme-' + i + '.json');
  throwsCode(() => loadQuestThemeCatalog(directory), 'tooMany');
});

test('JSON-симлинк не позволяет каталогизировать файл вне указанного каталога', t => {
  const directory = workdir(t);
  const outside = workdir(t);
  writeTheme(outside, winter());
  try {
    symlinkSync(join(outside, 'winter.json'), join(directory, 'winter.json'));
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    return t.skip('В этой конфигурации Windows недоступно создание симлинка.');
  }
  throwsCode(() => loadQuestThemeCatalog(directory), 'file', 'winter.json');
});

test('Публично видны только семь доказуемых целей и десять совместимых связок', () => {
  const catalog = loadQuestThemeCatalog();
  assert.equal(catalog.themes.length, 4);
  const garden = catalog.themes.find(theme => theme.id === 'garden')!;
  assert.deepEqual(garden.heroes.map(hero => hero.id), ['bee']);
  assert.deepEqual(garden.goals.map(goal => goal.id), ['gather-pollen']);
  for (const heroId of ['moth', 'bee'])
    assert.equal(findQuestThemeSelection(catalog, { themeId: 'garden', heroId, goalId: 'lights-home' }), undefined);
  const ids = catalog.themes.flatMap(theme => theme.heroes.flatMap(hero =>
    theme.goals.map(goal => findQuestThemeSelection(catalog, { themeId: theme.id, heroId: hero.id, goalId: goal.id })).filter(Boolean)));
  assert.equal(ids.length, 10);
  assert.equal(catalog.themes.flatMap(theme => theme.goals).length, 7);
  assert.ok(ids.every(selection => selection?.requiredScene));
  assert.equal(JSON.stringify(catalog).includes('Зажечь фонари'), false);
  const clone = JSON.parse(JSON.stringify(catalog));
  assert.equal(findQuestThemeSelection(clone, { themeId: 'forest', heroId: 'hedgehog', goalId: 'find-fireflies' })?.requiredScene, undefined);
});

test('Каждая доступная цель даёт реальные предметы, количество и доказуемую победу в штатном движке', () => {
  const catalog = loadQuestThemeCatalog();
  const expected = {
    'find-fireflies': ['collect', 'Светлячок', 3, undefined],
    'bring-berries': ['order', 'Ягода', 2, 'Домик'],
    'gather-pollen': ['order', 'Комочек пыльцы', 2, 'Улей'],
    'rescue-fish': ['place', 'Рыбка', 2, 'Рыбий домик'],
    'find-pearl': ['collect', 'Жемчужина', 1, undefined],
    'deliver-battery': ['order', 'Батарея', 1, 'Ракета'],
    'reach-station': ['avoid', 'Метеорит', 2, 'Станция'],
  } as const;
  const seen = new Set<string>();
  for (const theme of catalog.themes) for (const hero of theme.heroes) for (const goal of theme.goals) {
    if (goal.heroIds && !goal.heroIds.includes(hero.id)) continue;
    const picked = findQuestThemeSelection(catalog, { themeId: theme.id, heroId: hero.id, goalId: goal.id })!;
    const scene = picked.requiredScene!;
    const want = expected[goal.id as keyof typeof expected];
    assert.ok(want && scene, goal.id);
    const [mechanic, item, count, finish] = want;
    assert.equal(scene.mechanic, mechanic);
    assert.ok(scene.itemForms?.one && scene.itemForms.few && scene.itemForms.many);
    const compiled = buildQuestScene({ name: hero.label, emoji: hero.emoji }, { ...scene, goal: goal.label });
    assert.ok(compiled, [theme.id, hero.id, goal.id].join('/'));
    const { world, solution } = compiled;
    assert.equal(world.hero.name, hero.label);
    assert.equal(world.kinds.item.name, item);
    assert.equal(world.kinds.item.emoji, scene.itemEmoji);
    assert.equal(world.things.join('').split('').filter(char => char === world.kinds.item.char).length, count);
    if (mechanic === 'place') {
      assert.equal(world.kinds.item.push, true);
      assert.equal(world.kinds.zone.name, finish);
      assert.ok(world.kinds.zone.char && world.ground.join('').includes(world.kinds.zone.char));
    } else if (finish) {
      assert.equal(world.kinds.target.name, finish);
      assert.ok(world.kinds.target.char && world.things.join('').includes(world.kinds.target.char));
    } else assert.equal(world.kinds.target, undefined);
    const game = compile(world);
    assert.ok(!('err' in game));
    assert.equal(play(game, solution).end, 'win');
    assert.equal(play(game, solution.slice(0, -1)).end, '', 'the solution cannot finish early');
    seen.add(goal.id);
  }
  assert.deepEqual([...seen].sort(), Object.keys(expected).sort());
});

test('Внутренняя сцена валидируется как закрытая схема, без кода и подмены срока', t => {
  const directory = workdir(t);
  const good = winter();
  const goal = good.goals[1];
  const scene = goal.requiredScene;
  for (const value of [
    { ...scene, mechanic: 'follow' }, { ...scene, count: 0 }, { ...scene, count: 5 }, { ...scene, count: 1.5 },
    { ...scene, mechanic: 'steps', count: 1 }, { ...scene, itemEmoji: '🔋🔋' },
    { ...scene, targetEmoji: 'https://example.test' }, { ...scene, zoneEmoji: 'Б' },
    { ...scene, target: 'пИсьМо' }, { ...scene, zone: 'Почтовый  ящик' },
    { ...scene, item: 'назар '.repeat(5).trim() }, { ...scene, title: '<script>' },
    { ...scene, mechanic: 'transform', target: 'Почтовый ящик друга' },
    { ...scene, itemForms: { one: 'письмо', few: 'письма' } },
    { ...scene, itemForms: { ...scene.itemForms, unknown: 'DO-NOT-LOG' } },
    { ...scene, itemForms: { ...scene.itemForms, many: '<br>' } }, { ...scene, code: 'DO-NOT-LOG' },
  ]) {
    writeTheme(directory, { ...good, goals: [good.goals[0], { ...goal, requiredScene: value }] });
    throwsCode(() => loadQuestThemeCatalog(directory), 'schema', 'winter.json');
  }
  for (const label of ['Добраться до дома за 4 хода', 'Отнести письмо за четыре шага', 'Отнести письмо максимум за десять минут']) {
    writeTheme(directory, { ...good, goals: [good.goals[0], { ...goal, label, requiredScene: { ...scene, mechanic: 'steps', count: 4 } }] });
    throwsCode(() => loadQuestThemeCatalog(directory), 'schema', 'winter.json');
  }
  writeTheme(directory, { ...good, goals: [good.goals[0], { ...goal, disabledReason: 'Ещё не поддерживается' }] });
  throwsCode(() => loadQuestThemeCatalog(directory), 'schema', 'winter.json');
});

test('Отключённая цель не скрывает другого доступного героя или всю тему преждевременно', t => {
  const directory=workdir(t);
  const w = winter();
  const disabled = w.goals.map(({ requiredScene, ...goal }) => ({
    ...goal, disabledReason: 'Нет соответствующей механики',
  }));
  writeTheme(directory, { ...w, goals: [disabled[0], w.goals[1]] });
  const partly = loadQuestThemeCatalog(directory);
  assert.deepEqual(partly.themes[0].heroes.map(hero => hero.id), ['penguin']);
  assert.deepEqual(partly.themes[0].goals.map(goal => goal.id), ['deliver-letter']);
  assert.equal(findQuestThemeSelection(partly, { themeId: 'winter', heroId: 'fox', goalId: 'find-friends' }), undefined);
  writeTheme(directory, { ...w, goals: disabled });
  assert.deepEqual(loadQuestThemeCatalog(directory), { themes: [] });
});
