import type { State, Task } from './turns.ts';

// Задачи не приписывают себе M051: в каталоге это именно рецепт.
// Для пути и ряда общие фазы: показ, ответ по памяти, следующий раунд.
function recall(title: string, hint: string, cues: RegExp[], choices: string[], pattern: number[], first: number): Task {
  const growing = first < pattern.length;
  const buttons = ['Запомнил', ...choices];
  // Длина образца, позиция в ответе (-1 — идёт показ), ошибка.
  return {
    title, hint, cues, buttons, catalog: [], start: [first, -1, 0],
    view: ([length, cursor, wrong]) => {
      if (cursor === -1) return (growing ? 'Ряд' : 'Путь') + ' · ' + length + '\n' +
        pattern.slice(0, length).map(i => choices[i]).join(' → ') + '\nЗапомни порядок';
      const status = wrong ? (growing ? 'Не тот цвет. Повтори ряд.' : 'Не тот поворот. Начни путь заново.') :
        growing ? 'Ряд скрыт' : 'Путь скрыт';
      return status + '\nВерно: ' + cursor + ' из ' + length;
    },
    step: (state, b) => {
      const [length, cursor] = state;
      if (cursor === -1) return b === 0 ? [length, 0, 0] : state;
      if (b === 0) return state; // Нет подсматривания после подтверждения.
      if (b - 1 !== pattern[cursor]) return [length, 0, 1];
      if (cursor + 1 < length) return [length, cursor + 1, 0];
      return length === pattern.length ? 'win' : [length + 1, -1, 0];
    },
  };
}

const way = /путь|пут[ияе]|маршрут|доро[гж]|тропин|троп[аеуы]/;
const turn = /поверн|повор|направлен|налево|направо/;
const remember = /запом|памят|помн/;
const show = /покаж|показы|увиж|смотр|видел/;
const repeat = /повтор|воспроиз|пройд|пройт|пройти|сам(?:а|ому)?(?: |$)|по памяти/;
const series = /(?:^| )(?:ряд|последоват|сери|поряд|очеред|цепоч)/;
const colors = /цвет[аоуые]|цветн|красн|син(?:ий|его)|желт/;
const grow = /удлин|длинне|добав|выраст|растет|стан[еоу][а-я]* (?:на [а-я]+ (?:цвет )?)?больше|увелич/;
const reproduce = /наж|повтор|воспроиз|такой же|том же поряд|запом/;
const images = /карточ|картин|изображ|рисунк|карт[ыуе]/;
const same = /одинаков|совпад|(?:^| )пар(?:[аыуе]|ные|ами)?(?: |$)/;
const flip = /перевер|переворач|откр|спрятан|рубашк|скрыт/;

function picturePairs(easy: boolean): Task {
  const faces = ['⚽ Мяч', '🐟 Рыба', '🦉 Сова'];
  const slots = [0, 1, 2, 1, 0, 2];
  const deck = easy ? slots.filter(face => face < 2) : slots;
  const buttons = slots.map((_, i) => 'Карта ' + (i + 1));
  const compare = buttons.push('Сравнить') - 1;
  const matched = (mask: number, i: number) => Boolean(mask & (1 << i));
  // Ширина старой карты сохраняется при смене сложности. Неиспользуемые
  // места закрываем маской: это не найденные пары, их нет на экране и в счёте.
  const all = (1 << slots.length) - 1;
  const inactive = all ^ ((1 << deck.length) - 1);
  return {
    title: 'Парные картинки',
    hint: easy ? 'Открой две карты и сравни их. Найди две пары.' :
      'Открой две карты и сравни их. Найди три пары.',
    cues: [images, same, flip, /ищу|найт|наход/], catalog: [], buttons,
    // Закреплённые карты, первая открытая, вторая открытая, итог сравнения.
    start: [inactive, -1, -1, 0],
    view: ([mask, a, b, result]) => {
      const count = deck.filter((_, i) => matched(mask, i)).length / 2;
      const cards = deck.map((face, i) => (i + 1) + ': ' +
        (matched(mask, i) || i === a || i === b ? faces[face] : '?'));
      const note = b !== -1 ? 'Две открыты. Сравни!' : a !== -1 ? 'Открой вторую' :
        result === 1 ? 'Пара найдена!' : result === 2 ? 'Не пара. Ищи снова!' : 'Открой первую';
      return 'Пары: ' + count + '/' + deck.length / 2 + '\n' +
        [0, 2, 4].filter(i => i < deck.length).map(i => cards.slice(i, i + 2).join('   ')).join('\n') + '\n' + note;
    },
    step: (state, i) => {
      const [mask, a, b] = state;
      if (i === compare) {
        if (b === -1) return state;
        if (deck[a] !== deck[b]) return [mask, -1, -1, 2];
        const kept = mask | (1 << a) | (1 << b);
        return kept === all ? 'win' : [kept, -1, -1, 1];
      }
      if (b !== -1 || i === a || matched(mask, i)) return state;
      return a === -1 ? [mask, i, -1, 0] : [mask, a, i, 0];
    },
  };
}

function challenges(length: 3 | 4) {
  return {
    pathmemory: recall('Повороты по памяти', 'Посмотри один раз. Нажми «Запомнил» и пройди путь по памяти.',
      [way, turn, remember, show, repeat], ['Налево', 'Прямо', 'Направо'], [0, 1, 2, 0].slice(0, length), length),
    colourmemory: recall('Цвета по памяти', 'Запомни ряд. Повтори его без ошибок, и в следующем раунде добавится цвет.',
      [series, colors, grow, reproduce], ['Красный', 'Синий', 'Жёлтый'], [0, 1, 2, 1].slice(0, length), 2),
    picturepairs: picturePairs(length === 3),
  };
}

export const memory = challenges(4);
export const easyMemory = challenges(3);
export const isMemory = (id: string) => id.startsWith('turn-') && Object.hasOwn(memory, id.slice(5));

// Не определяем допустимость по тому, изменится ли состояние: при повторной
// ошибке это подсказало бы правильный ответ. Решает только фаза показа.
export function memoryButton(id: string, state: State | 'retry', button: number) {
  if (state === 'retry') return true;
  if (id !== 'turn-picturepairs') return (state[1] === -1) === (button === 0);
  const [mask, first, second] = state;
  const compare = memory.picturepairs.buttons.length - 1;
  if (second !== -1) return button === compare;
  return button !== compare && first !== button && !(mask & (1 << button));
}

export function memoryGoal(said: string, refused: string[]): keyof typeof memory | undefined {
  if (/парол|пинкод|звук|мелоди|музык|нот[аыу]|слуш|рецепт|робот|команд|двер|ключ|рычаг|железн|стрелк|поезд|чернил|рисую|раскрас|сортир|полива|гряд|клумб|посад|печат|штамп/.test(said)) return;
  if (refused.some(w => /^(?:повтор|запом|покаж|перевер|откр|удлин|увелич)/.test(w))) return;
  if (way.test(said) && turn.test(said) && (remember.test(said) || show.test(said)) && repeat.test(said)) return 'pathmemory';
  if (series.test(said) && colors.test(said) && grow.test(said) && reproduce.test(said)) return 'colourmemory';
  if (images.test(said) && same.test(said) && flip.test(said)) return 'picturepairs';
}
