import { gateTasks } from '../v6/gate.ts';
import { zoneTasks } from '../v6/zone.ts';
import { orderedGateTasks } from '../v6/ordered-gate.ts';
import { task, track } from './turns.ts';

const signals = ['Зелёный', 'Красный', 'Платформа', 'Зелёный', 'Платформа'];
const rail = [0, 1, 1, 0];
const slots = ['Ровный участок', 'Поворот к лесу', 'Поворот к городу', 'Ровный участок'];

export const launch = {
  // The main form handles launch scenes before choosing the general train sandbox.
  // Server conditionIntent still validates the original full sentence before saving.
  trainfix: {...gateTasks.trainfix, cues:[/поезд|паровоз|электричк/u, /(?:почин|ремонт|чиню|восстанов|поправ|пока)/u,
    /(?:рельс|пут[ьи]|железн|дорог)/u, /(?:^| )(?:если|когда|када|после|пока|только|сначала|сперва|затем|потом|тогда)(?: |$)/u]},

  // A lighthouse alone belongs to the free 3D world. Only a sequence
  // involving houses on those islands needs the condition dispatcher.
  'beacon-build': {...orderedGateTasks['beacon-build'], easyHint:'Начни с маяка на первом острове.',
    cues:[/маяк/u, /остров/u, /(?:^| )дом(?:ик)?[а-я]*(?: |$)/u, /заж|вкл|загор|огн|горят|светят|пока/u, /потом|затем|после|тогда|когда|када|пока|как только/u]},

  'zone-rain-lamp': {...zoneTasks['zone-rain-lamp'], easyHint:zoneTasks['zone-rain-lamp'].hint, cues:[/облак|туч/u, /фонар|ламп|светильник/u,
    /дожд|ливен|ливн/u, /га(?:с|ш)|погас|тух|потух|выключ/u]},
  'zone-rain-flowers': {...zoneTasks['zone-rain-flowers'], easyHint:zoneTasks['zone-rain-flowers'].hint, cues:[/облак|туч/u, /цвет|клумб/u, /полив|дожд/u, /пчел|шмел/u]},

  locomotive: task('M042', [/поезд|паровоз|электричк|машинист/, /вес[тд]|вед[уе]|води|управл|машинист|рул|разгон|тормоз/],
    'Вести поезд', 'Езжай на зелёный, тормози на красный и открывай двери у платформы.',
    ['Вперёд', 'Тормоз', 'Открыть двери'], [0, 0],
    ([i, stopped]) => track(i, signals.length, '🚂') + '\n' + (stopped ? 'Теперь зелёный' : signals[i]),
    ([i, stopped], b) => {
      if (signals[i] === 'Красный' && !stopped) return b === 1 ? [i, 1] : 'retry';
      if (b !== (signals[i] === 'Платформа' ? 2 : 0)) return 'retry';
      return i + 1 === signals.length ? 'win' : [i + 1, 0];
    }),
  railway: task('M042', [/рельс|железн[а-я]* дорог|пут[ьи][а-я]* для поезд/, /стро|пролож|проклад|уклад|класть|чинить/],
    'Строить железную дорогу', 'Соедини вокзалы. Клади прямые рельсы и повороты, затем отправь поезд.',
    ['Прямо', 'Поворот', 'Отправить поезд'], [0],
    ([i]) => 'Вокзал ' + '═'.repeat(i) + '·'.repeat(rail.length - i) + ' Город\n' + (slots[i] ?? 'Путь готов!'),
    ([i], b) => i === rail.length ? b === 2 ? 'win' : 'retry' : rail[i] === b ? [i + 1] : 'retry'),
  skipstamp: task('M132', [/робот|печат|штамп/, /штамп|печат|оттиск/, /через од|кажд[а-я]* втор|через клет|черед/],
    'Печати через клетку', 'Шагай по следам. Поставь печать на каждую вторую клетку, начиная со второй.',
    ['Шаг', 'Печать'], [0, 0],
    ([i, marked]) => 'Клетка ' + i + '/6 · Печатей: ' + marked + '/3\n' + track(i, 7, '◆'),
    ([i, marked], b) => b === 0 ? i === 2 * marked + 2 ? 'retry' : [i + 1, marked] :
      i !== 2 * marked + 2 ? 'retry' : i === 6 ? 'win' : [i, marked + 1]),
  icepower: task('M052 M141', [/морожен|пломбир/, /готов|сдела|приготов|смеша/, /съем|съес|съеда|проб|ложк/, /замороз|заморож|замораж/, /рек|руч|реч|вод/],
    'Ложка ледяной силы', 'Сделай мороженое и попробуй его. Одной ложки хватит на один участок реки.',
    ['Приготовить', 'Съесть ложку', 'Заморозить'], [0, 0],
    ([power, ice]) => ['Нужен пломбир', 'Пломбир готов', 'Ледяная сила!'][power] + '\nРека ' + '❄'.repeat(ice) + '≈'.repeat(3 - ice),
    ([power, ice], b) => b !== power ? 'retry' : b < 2 ? [power + 1, ice] : ice === 2 ? 'win' : [0, ice + 1]),
  sheepwalk: task('M084', [/овеч|овц|бараш|ягнят/, /сара|хлев|амбар|ферм/, /за мной|за собой|следу|вед[уе]|вести|приве|не гон[юия]|не пуга/],
    'Овечки идут за мной', 'Иди к сараю. Подожди отставших овечек: они догонят тебя без погони.',
    ['Шаг к сараю', 'Подождать'], [0, 0, 0],
    ([you, first, last]) => track(you, 5, '◆') + ' Сарай\n' + track(first, 5, '🐑') + '\n' + track(last, 5, '🐑'),
    ([you, first, last], b) => {
      const x = Math.min(4, you + 1 - b);
      if (x - last > 2) return 'retry';
      const a = Math.min(you, first + 1), z = Math.min(first, last + 1);
      return z === 4 ? 'win' : [x, a, z];
    }),
};
