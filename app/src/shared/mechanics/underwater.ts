// Карты глубин для общего пошагового движка. Видимые позиции, воздух,
// найденные предметы и спутник — состояние игры, а не текст из запроса.
import { task } from './turns.ts';

const directions = ['Глубже', 'Всплыть', 'Влево', 'Вправо'];
const depth = (cell: number) => Math.floor(cell / 3);
function move(cell: number, b: number, grid: string) {
  const x = cell % 3 + [0, 0, -1, 1][b];
  const y = depth(cell) + [1, -1, 0, 0][b];
  const to = y * 3 + x;
  return x < 0 || x > 2 || y < 0 || y > 3 || grid[to] === '#' ? cell : to;
}
function chart(tile: (cell: number) => string) {
  return [0, 3, 6, 9].map(i => [i, i + 1, i + 2].map(tile).join('  ')).join('\n');
}

const air = /воздух|кислород|пузыр|дыш|вдох/;
const down = /ныр|погру|спус|спущ|опуск|глубин|глубже|под вод|подвод|водолаз|акваланг/;
const shell = /ракуш/;
const coral = /корал/;
const exit = /выход|выбрат|выплыть/;
const whale = /китен|китят|маленьк[а-я]* кит|малыш[а-я]* кит/;
const home = /обратн|верн[уе]|возвращ|назад|домой|к лагун|до лагун/;
const partner = /сопровож|сопровод|провод|веду|вести|со мной|вместе|с ним|за мной|за собой|с китенком/;
const seek = /искать|ищ[уе]|найт|разыск|найд|отыск/;

function dive(goal: 'shells' | 'coral' | 'exit', back = false) {
  const shells = goal === 'shells', reef = goal === 'coral';
  const map = goal === 'exit'
    ? ['#H#', '#.O', '##.', 'E..']
    : ['#H#', 'O.#', (shells ? 'S' : '.') + '.O', shells ? '##S' : '##C'];
  const grid = map.join('');
  const title = shells ? (back ? 'Ракушки для лодки' : 'Ракушки на глубине') :
    reef ? (back ? 'От рифа к лодке' : 'Кораллы в глубине') : 'Выход из подводного грота';
  const hint = shells ? 'Собери две ракушки. У пузыря вдохни воздух.' :
    reef ? 'Вдохни у каждого пузыря, чтобы нырнуть глубже к кораллам.' :
      'Доберись до выхода. У пузыря можно вдохнуть. Обходи скалы.';
  const capacity = 4;
  const buttons = [...directions, 'Вдохнуть'];
  if (shells) buttons.push('Взять ракушку');
  const bit = (pos: number) => pos === grid.indexOf('S') ? 1 : 2;
  const glyph: Record<string, string> = { H: '⚓', '#': '▧', O: '○', C: '✳', E: '↗', S: '✦', '.': '·' };
  const cues = [down, air, shells ? shell : reef ? coral : exit, /плыв|плыт|лавл|ловл|пойма|набр|пополн|подним|всплы|взят|собир|собр/, home];
  // progress: маска двух разных ракушек либо число достигнутых рубежей рифа.
  return task('M006', cues, title, hint + (back ? ' Вернись к лодке.' : ''), buttons, [1, capacity, 0],
    ([pos, left, progress]) => {
      const tile = (i: number) => grid[i] === 'S' && (progress & bit(i)) ? '.' : grid[i];
      const here = tile(pos);
      const note = here === 'O' && left < capacity ? 'Пузырь · Вдохнуть' :
        left === 0 ? 'Нет воздуха! Всплыть к лодке' :
        here === 'S' ? 'Здесь ракушка ✦' :
        back && progress === 3 ? 'Теперь назад к лодке ⚓' :
        shells ? 'Ракушки: ' + (progress ? 1 : 0) + '/2' :
        reef ? 'Пузыри: ' + progress + '/2' : 'Найди выход ↗';
      return 'Глубина: ' + depth(pos) + ' · Воздух: ' + left + '/' + capacity + '\n' +
        chart(i => i === pos ? '◆' : glyph[tile(i)]) + '\n' + note;
    },
    (state, b) => {
      const [pos, left, progress] = state;
      if (b === 4 && grid[pos] === 'O') {
        return [pos, capacity, reef ? Math.max(progress, depth(pos)) : progress];
      }
      // Спасательное всплытие — новый заход, не способ засчитать возврат.
      if (!left) return b === 1 ? [1, capacity, 0] : state;
      if (b === 5 && grid[pos] === 'S') {
        const picked = progress | bit(pos);
        return picked === 3 && !back ? 'win' : [pos, left, picked];
      }
      if (b >= 4) return state;
      const next = move(pos, b, grid);
      if (next === pos || (reef && depth(next) > progress + 1)) return state;
      if (grid[next] === 'E' || grid[next] === 'C' && !back || grid[next] === 'H' && back && progress === 3) return 'win';
      return [next, grid[next] === 'H' ? capacity : left - 1, grid[next] === 'C' ? 3 : progress];
    });
}

// Лагуна занимает две соседние клетки у поверхности. Недостаточно доплыть
// самому: китёнок отстаёт на один шаг и тоже должен оказаться в лагуне.
function escort(find: boolean, breathe: boolean) {
  const grid = 'LL..........';
  const capacity = breathe ? (find ? 5 : 2) : 0;
  const start = find ? [0, -1, capacity] : [11, 10, capacity];
  const buttons = find ? directions : [directions[1], directions[0], ...directions.slice(2)];
  const hint = find ? 'Найди китёнка. Вернитесь вдвоём в лагуну.' : 'Плывите вдвоём в лагуну.';
  return task(breathe ? 'M006 M084' : 'M084', [whale, partner, seek, home, air, /плы|подним|всплы/],
    find ? (breathe ? 'За китёнком с аквалангом' : 'Поиски китёнка') : 'Китёнок и лагуна',
    hint + (breathe ? ' Без воздуха только вверх.' : ''), buttons, start,
    ([pos, buddy, left]) => {
      const distance = 2 - pos % 3 + 3 - depth(pos);
      const note = buddy < 0 ? 'До китёнка: ' + distance :
        !left && breathe ? 'За воздухом · Всплыть' : 'Китёнок рядом · оба к ≋';
      return 'Глубина: ' + depth(pos) + (breathe ? ' · Воздух: ' + left + '/' + capacity : '') + '\n' +
        chart(i => i === pos ? (buddy === pos ? '♥' : '◆') :
          buddy === i || buddy < 0 && distance === 1 && i === 11 ? '🐳' : grid[i] === 'L' ? '≋' : '·') + '\n' + note;
    },
    (state, b) => {
      const [pos, buddy, left] = state;
      const direction = find || b > 1 ? b : 1 - b;
      if (breathe && !left && direction !== 1) return state;
      const next = move(pos, direction, grid);
      if (next === pos) return state;
      const friend = buddy >= 0 ? pos : next === 11 ? next : -1;
      if (grid[next] === 'L' && grid[friend] === 'L') return 'win';
      return [next, friend, !breathe || !depth(next) ? capacity : Math.max(0, left - 1)];
    });
}

export const underwater = {
  shells: dive('shells'), shellhome: dive('shells', true), grotto: dive('exit'),
  reefdive: dive('coral'), reefhome: dive('coral', true),
  whalebay: escort(false, true), whalefind: escort(true, false), whaletank: escort(true, true),
};

// Только совместимые роли. Отдельно упомянутые вода, воздух, рыба или
// пузырь не должны перехватывать игру про течение, прилив, сад или полёт.
export function underwaterGoal(said: string, refused: string[]): keyof typeof underwater | undefined {
  if (!whale.test(said) && !(down.test(said) && air.test(said))) return;
  if (/прилив|отлив|течени|подводн[а-я]* лодк|раскрас|фотограф|рису|лечи|полива|выращ|посад|посе[яю]|маяк|светит/.test(said)) return;
  if (/рычаг|двер|замок|ключ|переключ|замор[оа]|льд|кнопк|шахт|картинк|(?:^| )фон(?: |$)/.test(said)) return;
  if (refused.some(w => /^(?:ныр|всплы|спуск|погру|пузыр|кислород|воздух|дыш|сопровож)/.test(w))) return;
  const collect = shell.test(said) && !refused.some(w => /^(?:сбор|собир|собр|взят|брат|подбир)/.test(w));
  const leave = exit.test(said) && (seek.test(said) || /выбрат|выплы|дойти|добра/.test(said));
  // Одно поле не подменяет два отдельных задания. Уточнение или цепочка
  // нескольких сцен остаются задачей общего планировщика.
  if ([collect, leave, coral.test(said), whale.test(said)].filter(Boolean).length !== 1) return;
  if (whale.test(said)) {
    if (!partner.test(said)) return;
    if (seek.test(said) && home.test(said)) return air.test(said) ? 'whaletank' : 'whalefind';
    if (air.test(said) && (home.test(said) || /плы|подним|всплы/.test(said))) return 'whalebay';
    return;
  }
  if (leave) return 'grotto';
  if (!/ныр|погру|спуска|спущ|спусти|опуска|плыв|плыт|плав|подобр|собир|собр|достать|ловл|лавл/.test(said)) return;
  if (collect) return home.test(said) ? 'shellhome' : 'shells';
  if (coral.test(said)) return home.test(said) ? 'reefhome' : 'reefdive';
}
