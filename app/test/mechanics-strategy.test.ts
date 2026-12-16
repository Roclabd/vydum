// TIM-150, «Генерация и модели»: словарь библиотеки и три стратегии выбора механик (economy / auto / creative)
// для игр из общих компонентов. Модель — только мок; проверяется путь «ответ → схема → план» и честные отказы.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose, componentsOf, compose, coverageGaps, editOf, planFromPhrase, specFromWords, type SpecProvider } from '../src/shared/mechanics/index.ts';
import { flakyModel, mockModel } from '../src/shared/mechanics/mock-model.ts';

const actionOf = (t: string) => specFromWords(t)?.action ?? null;

test('словарь: основы слов с начала слова — «растаяло» не стая, «следом» не лёд, замок из кубиков не мост', () => {
  assert.equal(actionOf('мороженое растаяло и я грущу'), 'serve');
  assert.notEqual(actionOf('мороженое растаяло и я грущу'), 'herd');
  assert.deepEqual(specFromWords('утята идут следом, веду их домой')?.rules, []);
  assert.equal(actionOf('построить замок из кубиков'), null);
  assert.equal(actionOf('готовиться к прыжку и прыгать по облакам'), null);
  assert.equal(actionOf('доставать звёзды с неба'), null);
});

test('словарь: действие узнаётся по разным глаголам, мост — по мосту или «строю через реку»', () => {
  for (const t of ['дракон печёт блины и разносит их по столикам', 'подаю суп гостям', 'несу письмо на облако', 'отношу рыбок домой'])
    assert.equal(actionOf(t), 'serve', t);
  for (const t of ['строю мост', 'робот делает пролёт через овраг', 'строю дорогу через речку']) assert.equal(actionOf(t), 'build', t);
  for (const t of ['веду котят домой', 'утята идут за мной', 'пастух гонит овечек в загон']) assert.equal(actionOf(t), 'herd', t);
  // Ледяная переправа — это лёд, а не мост: доставка со льдом.
  const s = specFromWords('я подаю пирожные по ледяной переправе через речку');
  assert.equal(s?.action, 'serve');
  assert.ok(s?.rules.includes('freeze'));
});

test('правила из первой фразы: таяние на солнце собирается сразу; у моста льда нет — правило не теряется молча', () => {
  const r = planFromPhrase('повар замораживает ручей мороженым, но на солнце лёд тает');
  assert.ok(r.ok);
  assert.deepEqual(componentsOf(compose(r.plan)), ['day-night', 'cook', 'freeze', 'melt-in-sun', 'order']);
  const herd = planFromPhrase('я замораживаю речку чтобы малыши дракона перешли в гнездо');
  assert.ok(herd.ok && herd.action === 'herd' && herd.plan.components.includes('freeze'));
  // Мост и лёд вместе — ледяной мост (склад льдин + заморозка), правило таяния сохраняется.
  const b = planFromPhrase('строю мост, а лёд тает на солнце');
  assert.ok(b.ok && b.action === 'build' && b.plan.theme === 'icebuilder');
  assert.deepEqual(b.dropped, []);
  assert.deepEqual(componentsOf(compose(b.plan)), ['day-night', 'carry-stock', 'freeze', 'melt-in-sun']);
});

test('правка словами: разные слова таяния вместе с солнцем или жарой; без солнца — не угадываем', () => {
  for (const t of ['днём лёд пусть подтаивает', 'днём лёд плавится', 'солнышко растапливает лёд', 'от жары лёд исчезает', 'когда жарко лёд пропадает']) assert.equal(editOf(t), 'ice-melts', t);
  for (const t of ['пусть будет ночь', 'лёд плавится', 'пусть гость ждёт подольше']) assert.equal(editOf(t), undefined, t);
});

test('economy: только библиотека, без обращений к модели; непонятное — вопрос с вариантами', async () => {
  const d = await choose('economy', 'хочу игру', mockModel);
  assert.equal(d.calls, 0);
  assert.equal(d.path, 'library');
  assert.ok(!d.choice.ok && d.choice.offers.length === 3);
});

test('auto: покрытая просьба остаётся в библиотеке, потерянное действие или условие уходит к модели с причиной', async () => {
  const simple = await choose('auto', 'веду утят домой', mockModel);
  assert.equal(simple.path, 'library');
  assert.equal(simple.calls, 0);
  assert.deepEqual(coverageGaps('веду утят домой', specFromWords('веду утят домой')), []);
  const lost = await choose('auto', 'хочу вести за собой детёнышей пингвинов', mockModel);
  assert.equal(lost.path, actionOf('хочу вести за собой детёнышей пингвинов') ? 'library' : 'model');
  // Покрытие — по реестру всех движков: «готовлю и прыгаю» целиком выполняет act1 («Принеси» с прыжками),
  // модель не нужна. Две части, которых не выполнит одна игра («готовлю и строю мост»), — пробел.
  const covered = await choose('auto', 'готовлю мороженое и прыгаю по облакам', mockModel);
  assert.equal(covered.path, 'library');
  assert.equal(covered.calls, 0);
  assert.equal(covered.coverage?.engine, 'act');
  const extra = await choose('auto', 'готовлю мороженое и строю мост', mockModel);
  assert.equal(extra.path, 'model');
  assert.match(extra.reason, /Ещё действие/);
  assert.equal(extra.calls, 1);
  assert.equal(extra.mock, true);
  const off = await choose('auto', 'готовлю мороженое и строю мост', mockModel, { maxCalls: 0, timeout: 100, reserve: true });
  assert.equal(off.calls, 0);
  assert.match(off.reason, /модель отключена/);
});

test('creative: ответ модели проверяется схемой — чужие поля, чужие действия и не-JSON отклоняются', async () => {
  const answers = ['не json', '{"action":"fly","rules":[]}', '{"action":"build","rules":[],"components":["herd"]}', '{"action":"serve","rules":["teleport"]}'];
  for (const a of answers) {
    const p: SpecProvider = { id: 'bad', mock: true, complete: async () => a };
    const d = await choose('creative', 'строю мост через ручей', p, { maxCalls: 1, timeout: 200, reserve: false });
    assert.equal(d.rejected, 1, a);
    assert.equal(d.path, 'reserve');
    assert.ok(!d.choice.ok);
  }
  // Тема у не-доставки убирается, а не подставляется.
  const p: SpecProvider = { id: 'x', mock: true, complete: async () => '{"action":"herd","theme":"reef","rules":[]}' };
  const d = await choose('creative', 'что угодно', p);
  assert.ok(d.choice.ok && d.choice.spec.theme === undefined && d.choice.plan.theme === 'flock');
});

test('creative: брак — повтор в пределах лимита, затем резерв из библиотеки; зависший ответ обрывается по времени', async () => {
  const flaky = flakyModel(1);
  const d = await choose('creative', 'строю мост через ручей', flaky, { maxCalls: 2, timeout: 200, reserve: true });
  assert.equal(d.calls, 2);
  assert.equal(d.rejected, 2);
  assert.equal(d.path, 'reserve');
  assert.ok(d.choice.ok && d.choice.spec.action === 'build');
  const half = await choose('creative', 'строю мост через ручей', flakyModel(2), { maxCalls: 2, timeout: 200, reserve: true });
  assert.ok(half.calls <= 2 && half.choice.ok);
  const hang: SpecProvider = { id: 'hang', mock: true, complete: (_, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) };
  const t0 = performance.now();
  const h = await choose('creative', 'веду утят домой', hang, { maxCalls: 1, timeout: 50, reserve: true });
  assert.ok(performance.now() - t0 < 1000);
  assert.equal(h.rejected, 1);
  assert.ok(h.choice.ok && h.choice.spec.action === 'herd');
});

test('решатель A*: нижняя оценка не больше настоящего остатка, длина победы как у Дейкстры', async () => {
  const { lowerBound, planFor, solveWalk } = await import('../src/shared/mechanics/index.ts');
  const { run, startState } = await import('../src/shared/v6/sim.ts');
  const specs = [
    { action: 'serve', rules: [] }, { action: 'serve', rules: ['melt-in-sun'] }, { action: 'build', rules: [] },
    { action: 'herd', rules: [] }, { action: 'herd', rules: ['freeze'] },
  ] as const;
  for (const spec of specs) {
    const g = compose(planFor({ ...spec, rules: [...spec.rules] }).plan);
    const c = solveWalk(g);
    assert.ok(c, JSON.stringify(spec));
    // Вдоль найденного пути на каждом такте оценка не превышает оставшиеся такты.
    for (let t = 0; t <= c.ticks; t += 3) {
      const s = t === 0 ? startState(g) : run(g, c.trajectory, t).state;
      assert.ok(lowerBound(g, s) <= c.ticks - s.tick, `${JSON.stringify(spec)} такт ${s.tick}: ${lowerBound(g, s)} > ${c.ticks - s.tick}`);
    }
    // Чистая Дейкстра для стаи со льдом долгая (секунды) — её длину сверяем с найденной без льда: путь тот же.
    const blind = spec.action === 'herd' && spec.rules.length ? solveWalk(g, { blind: true, ban: ['cook', 'freeze'] }) : solveWalk(g, { blind: true });
    assert.ok(blind && c.ticks <= blind.ticks, JSON.stringify(spec));
    if (!(spec.action === 'herd' && spec.rules.length)) assert.equal(c.ticks, blind!.ticks, JSON.stringify(spec));
  }
});

test('словарь: предмет без своего глагола и с другим занятием — вопрос, а не подмена', async () => {
  for (const t of ['раскрашиваю мост на картинке в синий цвет', 'стая птиц пролетает, а я ловлю бабочек', 'письмо от бабушки читаю вслух кошке', 'кафе рисую на листочке'])
    assert.equal(actionOf(t), null, t);
  // Свой глагол есть — действие остаётся, даже рядом с другим занятием.
  assert.equal(actionOf('несу письмо на облако и пою песенку'), 'serve');
  assert.equal(actionOf('строю мост через речку и фотографирую его'), 'build');
  assert.equal(actionOf('веду стаю домой и считаю птенцов'), 'herd');
  // Предмет без другого занятия — по-прежнему игра («мост через речку хочу»).
  assert.equal(actionOf('хочу мост через речку'), 'build');
  const d = await choose('auto', 'несу письмо на облако и читаю его', mockModel);
  assert.match(d.reason, /Другое занятие/);
});

test('ледяной мост: склад льдин + заморозка — флажок только по льду; правка «тает на солнце» меняет тактику', async () => {
  const { planFor, solveWalk, applyEdit, replayWalk } = await import('../src/shared/mechanics/index.ts');
  const r = planFromPhrase('складываю льдины дорожкой через речку, чтобы дойти до острова');
  assert.ok(r.ok && r.action === 'build' && r.plan.theme === 'icebuilder', JSON.stringify(r));
  const g = compose(r.plan);
  assert.deepEqual(componentsOf(g), ['day-night', 'carry-stock', 'freeze']);
  const c = solveWalk(g);
  assert.ok(c && c.rules.includes('take') && c.rules.includes('freeze'));
  assert.equal(solveWalk(g, { ban: ['freeze'] }), undefined, 'без льда до флажка не дойти');
  // Доставка со льдом по пути осталась доставкой.
  assert.equal(specFromWords('я подаю пирожные по ледяной переправе через речку')?.action, 'serve');
  // Правка: лёд на солнце тает — прежний путь днём больше не выигрывает, победа есть (ночь или тень), но позже.
  const m = applyEdit(g, 'ice-melts', null);
  assert.equal(replayWalk(m, c).won, false);
  const cm = solveWalk(m);
  assert.ok(cm && cm.ticks > c.ticks, `${cm?.ticks} > ${c.ticks}`);
  // Сразу из фразы с таянием — та же игра, что после правки.
  const melt = compose(planFor({ action: 'build', rules: ['freeze', 'melt-in-sun'] }).plan);
  assert.deepEqual(componentsOf(melt), componentsOf(m));
});

test('словарь: ночные гости и отгон выбираются по фразе, ловушки — нет', async () => {
  const { solveWalk, replayWalk } = await import('../src/shared/mechanics/index.ts');
  const night = planFromPhrase('Хочу кафе, где по ночам прилетают летучие мыши за какао');
  assert.ok(night.ok && night.spec.rules.includes('night-guests'));
  assert.equal(night.plan.map, 'harbor');
  const g = compose(night.plan);
  assert.ok(componentsOf(g).includes('order-window'));
  const c = solveWalk(g);
  assert.ok(c && replayWalk(g, c).won);
  // «Ночью» про сам лёд — правило льда, а не окно заказа; «на ночь», «спокойной ночи» — не окно.
  assert.deepEqual(specFromWords('Развожу мороженое: днём лёд на ручье тает на солнце, а ночью держится')?.rules, ['freeze', 'melt-in-sun']);
  assert.ok(!specFromWords('Пеку пирог на ночь и угощаю бабушку')?.rules.includes('night-guests'));
  assert.ok(!specFromWords('Почтальон приносит письма, сова мне помогает')?.rules.includes('night-guests'));

  const drive = planFromPhrase('Я пастух и гоню овец в загон');
  assert.ok(drive.ok && drive.action === 'herd' && drive.spec.rules.includes('drive'));
  assert.equal(drive.plan.map, 'meadow');
  assert.deepEqual(componentsOf(compose(drive.plan)), ['drive']);
  // Вести за собой — прежняя стая; гонять мяч, догонять овечку, толкать тележку — не стая.
  assert.ok(!specFromWords('Козлята идут за мной до сарая')?.rules.includes('drive'));
  assert.equal(specFromWords('Козлята идут за мной до сарая')?.action, 'herd');
  for (const trap of ['Гоняю мяч во дворе', 'Догоняю овечку по полю', 'Толкаю тележку в магазине', 'Делаю мостик на физкультуре']) {
    assert.equal(planFromPhrase(trap).ok, false, trap);
  }
  // Ночные гости у стройки и отгон у кафе не собираются — правило возвращается в dropped, а не теряется молча.
  const { planFor } = await import('../src/shared/mechanics/index.ts');
  assert.deepEqual(planFor({ action: 'build', rules: ['night-guests'] }).dropped, ['night-guests']);
  assert.deepEqual(planFor({ action: 'serve', theme: 'cafe', rules: ['drive'] }).dropped, ['drive']);
  // auto: узнанный отгон и окно — не «второе действие» и не «связанное условие».
  assert.deepEqual(coverageGaps('Я пастух и гоняю овец в загон', specFromWords('Я пастух и гоняю овец в загон')), []);
  assert.deepEqual(coverageGaps('Гости приходят только ночью, я готовлю им суп', specFromWords('Гости приходят только ночью, я готовлю им суп')), []);
});
