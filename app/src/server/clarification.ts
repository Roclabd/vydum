// Ответ связываем с закрытым идентификатором правила/плана. Не разбираем
// надпись кнопки как новую просьбу и не сохраняем слова ребёнка в игре.
import { alternatives, type RequestIdea } from '../shared/fidelity.ts';
import { AVAILABLE, planFor } from '../shared/mechanics/phrase.ts';
import { compose } from '../shared/mechanics/compose.ts';
import { experimentalScene, puzzleGame, puzzles, type PuzzleId } from '../shared/mechanics/puzzles.ts';
import { createMix, mixChoices } from '../shared/mix/index.ts';
import { createAct } from '../shared/act/index.ts';
import { ACT_LAWS, ACTS } from '../shared/act/rules.ts';
import type { ClarifyOption } from '../shared/v6/intent.ts';
import { templateById } from '../shared/templates.ts';
import { buildTemplate } from './templates.ts';

type Choice = { id: string; label: string };
const trains = new Map<string, PuzzleId>([['drive-train', 'turn-locomotive'], ['build-rails', 'turn-railway']]);
const names = new Map([
  ['drive-train', 'Вести поезд'], ['build-rails', 'Строить железную дорогу'],
  ['mix-lights', 'Переключать огоньки'], ['act-light', 'Прятаться от света'],
  ['mix-crate', 'Толкать ящики'], ['act-sort', 'Раскладывать по коробкам'],
  ['mix-flood', 'Поливать сад'], ['act-swim', 'Плыть по течению'],
  ['act-throw', 'Кидать снежки'], ['mix-slide', 'Кататься с горки'],
  ['act-plant', 'Сажать семечки'], ['v6-cloud-garden', 'Поливать сад из облака'],
  ['v6-cloud-city', 'Растить город дождём'],
]);

// Для пояснений берём только известные действия, а не содержимое поля
// (оно может содержать имя или другие личные данные). Незнакомые условия
// не выдаём за выполненные даже при совпадении темы или главного героя.
const topics: [RegExp, string][] = [
  [/стрелк|семафор|сигнал|светофор/, 'управления стрелками и сигналами'],
  [/достав|развоз|перевоз|перевез|привез|отвез|посыл|груз/, 'доставки грузов'],
  [/нектар|мед[ауо]?($| )/, 'сбора нектара'], [/убег|убеж|погон|догон|спаса/, 'погони'],
  [/собир|собрат|собер/, 'сбора предметов'], [/рису|рисов|раскрас/, 'рисования'],
  [/фотограф/, 'фотосъёмки'], [/танц/, 'танца'], [/чита/, 'чтения'],
  [/песн|музык|петь|поют/, 'музыки'], [/поле[тч]|летат|летаю/, 'полёта'],
  [/прыж|прыг/, 'прыжков'], [/(?:^| )(?:стро|постро|мост)/, 'стройки'], [/плы|плав/, 'плавания'],
  [/замор|ледян|льд/, 'заморозки'], [/готов|рецепт|испеч|сварить/, 'готовки'],
  [/откр|закр/, 'открывания и закрывания'], [/выраст|выращ|посад/, 'выращивания растений'],
  [/програм|команд|алгоритм|штамп/, 'программы робота'], [/почт|письм/, 'почты'],
  [/переключ|поменя|менять/, 'переключения'], [/ловит|ловлю|пойма/, 'ловли'],
];
export function replacementTopic(wish: RequestIdea) {
  const match = topics.filter(([re]) => re.test(wish.said)).map(([, topic]) => topic);
  if (match.length > 1 || /(?:^| )(?:затем|потом|одновременно)(?: |$)/.test(wish.said))
    return 'всех условий вместе' + (match.length ? ' (' + match.slice(0, 2).join(' и ') + ')' : '');
  return match[0];
}

function replacement(topic: string, label: string) {
  return 'Вместо ' + topic + ' сделаем «' + label + '»';
}
const switchTrack = { id: 'space:rail', label: 'Переводить стрелки и развозить грузы' };
export function studioChoices(wish: RequestIdea, question: string, options: ClarifyOption[]) {
  // Чистая тема («про поезда») ещё не задаёт действие. Если просьба
  // конкретнее, предлагаем существующие планы именно как замены.
  const explicit = replacementTopic(wish);
  // Studio проверяет темы (включая «про ночь и свет») до выбора
  // механики. Лишь остров и поезд могут сработать по одному существительному.
  const broad = options.some(o => o.key === 'drive-train' || o.key === 'v6-island-search');
  const plainTopic = /^(?:хочу |хачу |сделай |давай )?(?:игр[ау] )?(?:про )?(?:поезд[а-я]*|остров[а-я]*|паровоз[а-я]*|электричк[а-я]*|вагон[а-я]*|рельс[а-я]*)$/.test(wish.said);
  const topic = explicit ?? (broad && !plainTopic ? 'исходной игры со всеми условиями' : undefined);
  const choices: Choice[] = [];
  if (options.some(o => o.key === 'drive-train') && /стрелк|семафор|сигнал|светофор/.test(wish.said)) {
    choices.push({ ...switchTrack, label: /стрелк/.test(wish.said) ? switchTrack.label :
      replacement(topic!, switchTrack.label) });
  }
  for (const { key: id, title } of options) {
    const label = names.get(id) ?? title;
    if (!choices.some(c => c.id === id)) choices.push({ id, label: topic ? replacement(topic, label) : label });
  }
  if (choices.length === 1) choices.push({ id: 'action:build', label: replacement('этой игры', 'Мост через ручей') });
  if (topic) question = 'Не все условия получились. Что попробуем вместо этого?';
  return { question, options: choices.map(c => c.label), choices };
}

export function spaceChoices(wish: RequestIdea) {
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  const choices = [{ id: 'space:robot', label: 'Вести робота по следам и ставить штампы' }, switchTrack]
    .map(c => ({ ...c, label: replacement(topic, c.label) }));
  // Старые клиенты /spaces принимают только строки; оставляем их контракт.
  // Современная форма использует исключительно choices с готовыми планами.
  return { clarify: { ...alternatives(wish, true).clarify, choices } };
}

export function actionChoices(wish: RequestIdea, reply: { question: string; options: string[] }) {
  const choices: Choice[] = [];
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  for (const text of reply.options) {
    const p = wish.puzzles.find(p => text === 'Сыграть «' + p.title + '»');
    const action = AVAILABLE.find(a => a.offer === text);
    if (!p && !action) continue;
    if (p && process.env.VYDUM_RULES !== 'on' && experimentalScene(p.id)) continue;
    const id = p?.id ?? 'action:' + action!.action;
    const label = p ? p.title : text[0].toUpperCase() + text.slice(1);
    if (choices.some(c => c.id === id)) continue;
    choices.push({ id, label: replacement(topic, label) });
  }
  for (const a of AVAILABLE) {
    if (choices.length >= 2) break;
    const id = 'action:' + a.action;
    if (!choices.some(c => c.id === id)) choices.push({ id, label: replacement(topic, a.offer) });
  }
  return { ...reply, choices: choices.slice(0, 3) };
}

export function choiceGame(id: string) {
  if (id === 'action:frozen-cafe') return compose(planFor({ action: 'serve', theme: 'cafe', rules: ['freeze'] }, 1).plan);
  const key = trains.get(id) ?? id;
  const task = puzzles.get(key as PuzzleId);
  if (task && !task.cues.some(re => re.source === '(?!)') &&
      (process.env.VYDUM_RULES === 'on' || !experimentalScene(task.id))) return puzzleGame(task, 1);
  const a = AVAILABLE.find(a => id === 'action:' + a.action);
  if (a) return compose(planFor({ action: a.action, rules: [] }, 1).plan);
  const act = ACTS.find(a => id === 'act-' + a);
  if (act) return createAct({ hero: 'cat', act, mode: 'walk', law: ACT_LAWS.walk[0] });
  const row = mixChoices().find(c => id === 'mix-' + c.mode);
  if (row) return createMix({ hero: 'cat', mode: row.mode, properties: row.properties, law: row.laws[0] });
  if (id.startsWith('template:')) {
    const t = templateById(id.slice(9));
    if (t?.engine === 'mech') {
      const out = buildTemplate(t.id, 1, 0);
      if (out.built.engine === 'mech') return out.built.game;
    }
  }
}

export function templateChoices(wish: RequestIdea, ids: string[]) {
  const topic = replacementTopic(wish) ?? 'исходной игры со всеми условиями';
  const choices = ids.map(id => ({ id: 'template:' + id, label: replacement(topic, templateById(id)!.title) }));
  if (choices.length === 1) choices.push({ id: 'action:build', label: 'Вместо этой игры сделаем мост через ручей' });
  return choices.slice(0, 3);
}
