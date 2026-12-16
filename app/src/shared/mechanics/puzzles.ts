import { windMailTasks } from '../v6/wind-mail.ts';
import { validateV6, type GameV6 } from '../v6/contract.ts';
import { tokenize } from '../mix/intent.ts';
import { gentle, guide } from './guidance.ts';
import { compile, turnRules, WIN, type Task } from './turns.ts';
import { field } from './field.ts';
import { garden } from './garden.ts';
import { travel } from './travel.ts';
import { workshop } from './workshop.ts';

import { expeditions } from './expeditions.ts';
import { gen2 } from './gen2.ts';
import { variants } from './variants.ts';
import { launch } from './launch.ts';
import { scenes } from './scenes.ts';
import { easyMemory, isMemory, memory, memoryGoal } from './memory.ts';
import { underwater, underwaterGoal } from './underwater.ts';

const tasks = { ...launch, ...scenes, ...expeditions, ...gen2, ...variants, ...travel, ...workshop, ...garden, ...field, ...underwater, ...memory, ...windMailTasks };
export type PuzzleId = `turn-${keyof typeof tasks}`;
export const puzzles = new Map((Object.entries(tasks) as [keyof typeof tasks, Task][]).map(([name, task]) => {
  const { labels, next, states } = compile(task);
  const id: PuzzleId = `turn-${name}`;
  return [id, { ...task, id, labels, next, states, rules: () => turnRules(id, next) }] as const;
}));
export type Puzzle = NonNullable<ReturnType<typeof puzzles.get>>;

// Специальное действие точнее общего, например отладка — точнее команды роботу.
const refines: Partial<Record<PuzzleId, PuzzleId[]>> = {
  'turn-skipstamp': ['turn-robot', 'turn-trail', 'turn-stamps'],
  'turn-railway': ['turn-train'], 'turn-locomotive': ['turn-train'],
  'turn-tables': ['turn-guests', 'turn-courses'],
  'turn-harbor': ['turn-window'], 'turn-current': ['turn-currents'],
  'turn-backtrack': ['turn-returntrail'],
  'turn-parcel': ['turn-robot', 'turn-stamps', 'turn-trail'],
  'turn-apples': ['turn-tower'], 'turn-roadway': ['turn-ink'],
  'turn-replace': ['turn-guests'], 'turn-gears': ['turn-climb'],
  'turn-courses': ['turn-guests'],
  'turn-tidaldive': ['turn-tide', 'turn-dive'],
  'turn-mirrors': ['turn-light'], 'turn-coral': ['turn-plant', 'turn-light'],
  'turn-loop': ['turn-robot'], 'turn-debug': ['turn-robot'], 'turn-stamps': ['turn-robot', 'turn-trail'],
  'turn-stamploop': ['turn-stamps', 'turn-robot', 'turn-loop'],
  'turn-timer': ['turn-plant', 'turn-rain'],
  'turn-sensor': ['turn-rain', 'turn-plant'], 'turn-echo': ['turn-signal'], 'turn-rays': ['turn-paint'],
  'turn-ladder': ['turn-plant'], 'turn-rotate': ['turn-plant'], 'turn-pollinate': ['turn-plant'],
  'turn-land': ['turn-plant'], 'turn-rain': ['turn-plant'], 'turn-swing': ['turn-jump'],
  'turn-appleport': ['turn-trade', 'turn-sail'], 'turn-utility': ['turn-power', 'turn-elevator'],
  'turn-port': ['turn-window', 'turn-harbor'],
  'turn-buried': ['turn-island'], 'turn-owl': ['turn-signal'],
  'turn-thaw': ['turn-stone'], 'turn-slowcatch': ['turn-slow'],
  'turn-fixedport': ['turn-dock'], 'turn-missingbeat': ['turn-rhythm', 'turn-melody'],
  'turn-belay': ['turn-climb', 'turn-pair'],
  'turn-melody': ['turn-rhythm'],
};

export function puzzleMatches(text: string): Puzzle[] {
  // Общий токенизатор оставляет только буквы. Сохраняем числительные для
  // условий и различаем просьбу не перепутать заказы и отказ от заказов.
  const normalized = text.replace(/(?<![\p{L}\d])2(?![\p{L}\d])/gu, 'два')
    .replace(/(?<![\p{L}\d])3(?![\p{L}\d])/gu, 'три')
    .replace(/(?<![а-я])не\s+(?:пере)?пута[а-я]*/giu, 'разные');
  const words = tokenize(normalized);
  const said = words.filter(w => !w.negated).map(w => w.raw.toLowerCase().replace(/ё/g, 'е')).join(' ');
  const refused = words.filter(w => w.negated).map(w => w.n);
  const dive = underwaterGoal(said, refused);
  const recall = memoryGoal(said, refused);
  const matches = [...puzzles.values()].filter(p => {
    if (isMemory(p.id)) return p.id === 'turn-' + recall;
    if (Object.hasOwn(underwater, p.id.slice(5))) return p.id === 'turn-' + dive;
    return p.cues.every(re => re.test(said));
  });
  const weaker = new Set(matches.flatMap(p => refines[p.id] ?? []));
  if (dive) weaker.add('turn-dive');
  if (recall === 'colourmemory' && !/двойник|прошл|копия|плит/.test(said)) weaker.add('turn-ghost');
  // Маяк на берегу не превращает регату в задачу про строительство.
  if (matches.some(p => p.id === 'turn-sail') && !/(?<![а-я])стро|башн|подпор|блок/.test(said)) weaker.add('turn-tower');
  // Обгон под парусом не означает уклонение на автотрассе.
  if (matches.some(p => p.id === 'turn-sail') && !/машин|трасс|уклон|уворач|препятств/.test(said)) weaker.add('turn-dodge');
  return matches.filter(p => !weaker.has(p.id));
}

export function puzzleSequence(stages: readonly Puzzle[]) {
  if (!stages.length || stages.length > 3) return;
  const width = Math.max(...stages.map(p => p.buttons.length));
  const states: { puzzle: Puzzle; label: string; index: number }[] = [];
  const table: number[][] = [];
  for (const [i, puzzle] of stages.entries()) {
    const offset = states.length;
    const nextStage = i === stages.length - 1 ? WIN : offset + puzzle.next.length;
    states.push(...puzzle.labels.map((label, index) => ({ puzzle, label, index })));
    table.push(...puzzle.next.map((row, j) => Array.from({ length: width }, (_, b) =>
      row[b] === undefined ? offset + j : row[b] === WIN ? nextStage : offset + row[b])));
  }
  // В хранилище структуры зарезервировано 8192 байта, вместе с картой и правилами.
  if (states.length > 256 || JSON.stringify(table).length > 6000) return;
  return { width, states, table, minimum: guide(table).left(0), rules: turnRules(stages.length === 1 ? stages[0].id : 'turn-stages', table) };
}

export function puzzleGame(p: Puzzle, seed: number): GameV6;
export function puzzleGame(p: readonly Puzzle[], seed: number): GameV6 | undefined;
export function puzzleGame(p: Puzzle | readonly Puzzle[], seed: number): GameV6 | undefined {
  const stages = 'id' in p ? [p] : p;
  const sequence = puzzleSequence(stages);
  if (!sequence) return;
  const w = sequence.width;
  return validateV6({
    version: 6, revision: { engine: 'v6.1', parent: null, seed, edit: null },
    intent: { role: 'robot', actions: ['solve'], promises: [], forbidden: [] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w, h: 2, objects: [
      { id: 'hero', kind: 'hero', x: 0, y: 0 },
      ...Array.from({ length: w }, (_, x) => [
        { id: 'button-' + x, kind: 'stone', x, y: 0 },
        { id: 'lamp-' + x, kind: 'beacon', x, y: 1 },
      ]).flat(),
    ] },
    rules: sequence.rules, goal: { type: 'count', kind: 'flag', atLeast: 1 },
    ...(stages.length > 1 ? { stages: stages.map(stage => stage.id) } : {}),
    presentation: { title: stages[0].title, hero: 'robot', camera: 'top', hints: [stages[0].hint] },
  });
}

export type Difficulty = 'easy' | 'normal' | 'hard';

function adjusted(task: Puzzle, level: Difficulty) {
  if (level !== 'easy') return task;
  // В игре на память ошибка должна быть видна: gentle скрыл бы вторую несовпавшую карту.
  // Делаем задание короче, не выбирая ответы за игрока.
  if (isMemory(task.id)) {
    const shorter = easyMemory[task.id.slice(5) as keyof typeof easyMemory];
    const { labels, next, states } = compile(shorter);
    return { ...task, ...shorter, labels, next, states, rules: () => turnRules(task.id, next) };
  }
  if (task.id === 'turn-islandmail') {
    // Coach a mistaken delivery without changing location, bag, or recipient flags.
    const empty = 1, repeated = 2;
    const hintFor = ([, bag, delivered]: readonly number[], to: number) =>
      !to ? 0 : delivered & (1 << (to - 1)) ? repeated : !bag ? empty : 0;
    const view = ([at, bag, delivered, hint]: readonly number[]) => task.view([at, bag, delivered]) +
      (hint === empty ? '\nСумка пуста. Вернись на почту за письмом.' :
        hint === repeated ? '\nНа этом острове письмо уже получили. Выбери остров без галочки.' : '');
    const step: Task['step'] = ([at, bag, delivered], to) => {
      const current = [at, bag, delivered];
      const next = task.step(current, to), hint = hintFor(current, to);
      return hint && typeof next !== 'string' ? [...next, hint] : next;
    };
    // Retain every existing index so a successful replay does not fake a
    // difference merely by renumbering states. Append only visible hint states.
    const states = [...task.states], labels = [...task.labels];
    const hintStates = new Map<string, number>();
    const continued: number[] = [];
    const next = task.next.map((row, i) => row.map((target, to) => {
      const state = task.states[i], arrived = task.states[target];
      const hint = state === 'retry' ? 0 : hintFor(state, to);
      if (!hint || !arrived || arrived === 'retry') return target;
      const key = target + ':' + hint;
      const existing = hintStates.get(key);
      if (existing !== undefined) return existing;
      const index = states.length;
      const coached = [...arrived, hint];
      hintStates.set(key, index);
      states.push(coached); labels.push(view(coached)); continued.push(target);
      return index;
    }));
    next.push(...continued.map(index => next[index]));
    return { ...task, view, step, states, labels, next, rules: () => turnRules(task.id, next) };
  }
  if (task.id !== 'turn-stars') return gentle(task);
  // Последовательность уже не сбрасывает звёзды. В Easy ранняя попытка
  // пройти открывает подсказку и счётчик, но не сокращает путь до ворот.
  const coached: Task = {
    ...task,
    view: ([stars, help]) => task.view([stars]) +
      (help ? '\nОсталось звёзд: ' + (3 - stars) + '. Нажми «Взять звезду».' : ''),
    step: ([stars], button) => button === 1 && stars < 3 ? [stars, 1] : task.step([stars], button),
  };
  const { labels, next, states } = compile(coached);
  return { ...task, ...coached, labels, next, states, rules: () => turnRules(task.id, next) };
}

export function withDifficulty(g: GameV6, level: Difficulty, parent: string) {
  const source = puzzleStages(g);
  if (!source.length || level === (g.difficulty ?? 'normal')) return;
  if (level === 'hard' && g.intent.forbidden.includes('lose')) return;
  const stages = source.map(p => adjusted(puzzles.get(p.id)!, level));
  const sequence = puzzleSequence(stages);
  if (!sequence || !Number.isFinite(sequence.minimum) || sequence.minimum > 100) return;
  const { difficulty: _old, limit: _budget, ...game } = g;
  return validateV6({ ...game, rules: sequence.rules,
    ...(level !== 'normal' ? { difficulty: level } : {}),
    ...(level === 'hard' ? { limit: { by: 'moves', max: sequence.minimum } } : {}),
    revision: { ...g.revision, parent, edit: 'rule-' + level } });
}

// Одного имени правила недостаточно. Сверяем и таблицу переходов.
export function puzzleOf(g: GameV6): Puzzle | undefined {
  const original = puzzles.get(g.rules[0]?.id as PuzzleId);
  const p = original && adjusted(original, g.difficulty ?? 'normal');
  return p && JSON.stringify(g.rules) === JSON.stringify(p.rules()) ? p : undefined;
}

export function puzzleStages(g: GameV6): Puzzle[] {
  if (!g.stages) {
    const puzzle = puzzleOf(g);
    return puzzle ? [puzzle] : [];
  }
  const stages = g.stages.map(id => puzzles.get(id as PuzzleId));
  if (!stages.every((p): p is Puzzle => !!p)) return [];
  const active = stages.map(p => adjusted(p, g.difficulty ?? 'normal'));
  const sequence = puzzleSequence(active);
  return sequence?.width === g.world.w && JSON.stringify(g.rules) === JSON.stringify(sequence.rules) ? active : [];
}


export const puzzleChanges: Partial<Record<PuzzleId, { target: PuzzleId; label: string; match: RegExp }>> = {
  'turn-riverjump': {target: 'turn-catbridge', label: 'Строить мост вместо прыжков', match: /(?:стро|постро|сооруж|сдела).*мост|мост.*(?:стро|сооруж)/},
  'turn-chicks': {target: 'turn-nearice', label: 'Лёд держится только рядом с героем', match: /(?=.*(?:лед|льд))(?=.*(?:рядом|близ|вблизи))(?=.*(?:держ|тает|сохран|прочн))/},
  'turn-trade': {target: 'turn-doubletrade', label: 'За яблоко давать два ореха', match: /(?=.*яблок)(?=.*(?:два|двух|пар[уы]) орех)/},
  'turn-sail': {target: 'turn-tacking', label: 'Против ветра идти зигзагом', match: /(?=.*(?:ветер|ветр))(?=.*(?:встреч|зигзаг|галс|против))/},
  'turn-pollinate': {target: 'turn-redbee', label: 'Опылять только красные цветы', match: /(?=.*красн)(?=.*(?:опыл|цвет|бутон|садит))(?=.*(?:только|лишь|исключит))/},
  'turn-tower': {target: 'turn-braces', label: 'Подпереть башню от ветра', match: /(?=.*(?:ветер|ветр))(?=.*(?:подп[иео]р|опор|укреп))/},
  'turn-ladder': {target: 'turn-rainsteps', label: 'Лестница растёт только в дождь', match: /(?=.*(?:дожд|ливен|ливн))(?=.*(?:лестниц|ступен|раст[еи]|росл|рост))/},
  'turn-stones': {target: 'turn-leaf', label: 'Плыть на листе по течению', match: /(?=.*лист)(?=.*(?:плы|поплы|течен|сплав))/},
  'turn-training': {target: 'turn-whisper', label: 'Щенок слушается только тихих команд', match: /(?=.*(?:тих|шепот|шепч))(?=.*(?:команд|голос|говор|слуш|щен))/},
  'turn-gems': {target: 'turn-lantern', label: 'Кристаллы видны только при свете фонаря', match: /(?=.*(?:фонар|подсвет))(?=.*(?:кристалл|самоцвет|видн|появ))(?=.*(?:только|лишь|исключит))/},
  'turn-littles': {target: 'turn-momcall', label: 'Расчистить дорогу, малыши идут на голос мамы', match: /(?=.*мам)(?=.*(?:голос|зов|позов))(?=.*(?:расчист|расчищ|убира|убра))/},
  'turn-elephant': {target: 'turn-strong', label: 'Усилить мост дополнительными опорами', match: /(?=.*(?:опор|подпор))(?=.*(?:тяжел|креп|прочн|дополни|еще|усил|больше))/},
  'turn-island': {target: 'turn-locate', label: 'Искать клад по двум маякам', match: /(?:два|двум|двух|пар[еуы]) маяк/},
  'turn-tomatoes': {target: 'turn-frost', label: 'Накрывать грядки перед заморозками', match: /(?=.*(?:мороз|холод))(?=.*(?:накр[ыо]|укр[ыо]|закр[ыо]|защит))/},
  'turn-taxi': {target: 'turn-greenwave', label: 'Синхронизировать светофоры', match: /(?=.*светофор)(?=.*(?:синхрон|одновремен|зелен[а-я]* волн|в такт))/},
  'turn-crumb': {target: 'turn-cup', label: 'Обойти чашку на столе', match: /(?=.*(?:чашк|кружк))(?=.*(?:стол|кухн|обой|обход))/},
  'turn-penguin': {target: 'turn-balance', label: 'Идти, удерживая равновесие', match: /(?=.*(?:равновес|баланс))(?=.*(?:ид[те]|шаг|пеш|ход|пойд))/},
  'turn-fixedport': {target: 'turn-syncport', label: 'Подогнать скорость к вращению станции', match: /(?=.*(?:вращ|крут))(?=.*(?:скорост|станц|шлюз))/},
  'turn-rhythm': {target: 'turn-missingbeat', label: 'Угадать пропущенный бит', match: /(?=.*(?:б[ий]т|нот|такт|удар))(?=.*(?:пропущ|пропус|пропал|пропад))(?=.*(?:угада|догад|восстан|найти))/},
  'turn-fox': {target: 'turn-fog', label: 'Ставить маяки в тумане', match: /(?=.*туман)(?=.*маяк)(?=.*(?:став|расстав|постав|устан))/},
  'turn-pair': {target: 'turn-downhill', label: 'Кот тянет, мышь тормозит на спуске', match: /(?=.*(?:тормоз|приторм))(?:.*(?:спуск|вниз|с гор))/},
  'turn-climb': {target: 'turn-belay', label: 'Лезть в связке по очереди', match: /(?=.*(?:верев|связк|страхов))(?=.*(?:очеред|поперемен))/},
  'turn-letters': {target: 'turn-clapmail', label: 'Менять адрес по хлопку', match: /хлоп/},
  'turn-land': {target: 'turn-refuel', label: 'Мало топлива и дозаправка на спутнике', match: /(?=.*топлив)(?=.*заправ)(?=.*спутник)/},
  'turn-apples': {target: 'turn-slowfruit', label: 'Яблоки медленнее, корзина рывками', match: /(?=.*медлен)(?=.*рывк)/},
  'turn-jump': {target: 'turn-portals', label: 'Перемещаться порталом', match: /портал/},
  'turn-chorus': {target: 'turn-applause', label: 'Управлять ритмом хлопков', match: /хлоп/},
  'turn-roadway': {target: 'turn-shortcut', label: 'Мало чернил, сократить дорогу', match: /чернил.*мало|мало чернил/},
  'turn-cookbook': {target: 'turn-recipe', label: 'Спрятать рецепт после первого показа', match: /спрят|скры[ть]|запом|помнить/},
  'turn-stamps': {target: 'turn-stamploop', label: 'Повторять три шага циклом', match: /(?:цикл|повтор).*?(?:три|3) шага|(?:три|3) шага.*?(?:цикл|повтор)/},
  'turn-sensor': {target: 'turn-timer', label: 'Полив по таймеру', match: /таймер/},
};

// Матч на ключевое слово не разрешает игнорировать противоречие ему или
// независимую просьбу. Отказываемся от всей правки; HTTP предложит варианты.
function conflicts(id: PuzzleId, raw: string) {
  const said = raw.toLowerCase().replace(/ё/g, 'е');
  if (/(?:^|\s)(?:фотограф|сфотограф|танц|потанц|рису|нарис|раскрас|сочин|напиш|петь|поет|спой|чита|прочита|записыв|запиши|запус|стро[ий].*дом|постро[ий].*дом|учись|приготов|испек|свар[иь]|достав|отправ)/.test(said)) return true;
  if (/(?:^|[ ,])(?:а еще|а затем|а после|кроме того|плюс|вдобавок|а потом) /.test(said)) return true;
  if (id === 'turn-chicks') {
    // «Тает НЕ рядом» и «тает, когда я НЕ рядом» не равны «тает рядом».
    const far = /(?:не|нет) (?:стою |стоит |буду |находится )?(?:рядом|близ)|вдали|далеко|отойду/.test(said);
    const melts = /(?:тает|таял|растает|раста[ял]|ломает|исчез)/.test(said);
    const holds = /держ|сохран|прочн|креп/.test(said);
    return melts && !far && !/не (?:тает|растает|ломает)/.test(said) || holds && far && !melts;
  }
  if (id === 'turn-trade') {
    if (/(?:^| )(?:\d+|дв[аеу]|три|четыре|пять|шесть|несколько|пару|много)\S* яблок/.test(said)) return true;
    return /(?:^| )(?:три|четыре|пять|шесть|один|\d+) орех|яблок[а-я]* (?:на|за) (?:два|пару) орех[а-я]* вместо/.test(said);
  }
  if (id === 'turn-pair') {
    if (/кот[а-я]* [^,.;]*?тормоз|мыш[а-я]* [^,.;]*?(?:тян|вез|тащ)|тормозит кот|тянет мыш/.test(said)) return true;
    return /(?:собак|слон|заяц|герой|лиса|щенок|кролик|робот)[а-я]* [^,.;]*?(?:тормоз|тян|вез)/.test(said);
  }
  if (id === 'turn-riverjump') return /(?:не|без) (?:надо |нужно )?(?:стро|дела|сооруж)|(?:стро|сооруж)[^,]*не мост|(?:стро|сооруж)[^,]*мост[^,]* и (?!перей|прой|переб|доста|добра)/.test(said);
  if (id === 'turn-pollinate') return /(?:кроме|не) красн|красн[а-я]* и (?:син|желт|бел)|только (?:син|желт|бел)/.test(said);
  if (id === 'turn-training') return /(?:не|без) (?:тих|шеп)|только громк/.test(said);
  if (id === 'turn-elephant') return /(?:меньше|убра|убир|снять)[^,.]*опор/.test(said);
  if (id === 'turn-ladder') return /без дожд|после дожд|переста[а-я]* раст/.test(said);
  return false;
}

export function changePuzzle(base: GameV6, parent: string, text: string) {
  const puzzle = puzzleOf(base);
  const change = puzzle && puzzleChanges[puzzle.id];
  const words = tokenize(text).filter(w => !w.negated).map(w => w.raw.toLowerCase().replace(/ё/g, 'е')).join(' ');
  if (!puzzle || !change || !change.match.test(words) || conflicts(puzzle.id, text)) return;
  const target = adjusted(puzzles.get(change.target)!, base.difficulty ?? 'normal');
  if (target.buttons.length !== base.world.w) return;
  return validateV6({...base, rules: target.rules(),
    ...(base.difficulty === 'hard' ? {limit: {by: 'moves', max: guide(target.next).left(0)}} : {}),
    presentation: {...base.presentation, title: target.title, hints: [target.hint]},
    revision: {...base.revision, parent, edit: target.id}});
}

export function experimentalScene(id: PuzzleId) {
  return id === 'turn-stars' || id === 'turn-plate' || id === 'turn-parcel';
}

export function preferPuzzle(id: PuzzleId, text: string) {
  // Карточки с циклом редактируются в пошаговой задаче. Для свободной
  // программы и почты по следам сохраняем поле с очередью команд.
  if (isMemory(id) || Object.hasOwn(underwater, id.slice(5))) return true;
  return Object.hasOwn(launch, id.slice(5)) || experimentalScene(id) || ['turn-tables', 'turn-harbor', 'turn-backtrack', 'turn-current', 'turn-pollinate', 'turn-cookbook'].includes(id) ||
    id === 'turn-sensor' || (id === 'turn-stamps' && /карточ|цикл/iu.test(text));
}
