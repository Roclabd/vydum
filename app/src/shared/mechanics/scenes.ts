import { task, sequence, type Task } from './turns.ts';
import { gateTasks } from '../v6/gate.ts';
import { lightGateTasks } from '../v6/light-gate.ts';
import { motionGateTasks } from '../v6/motion-gate.ts';
import { zoneTasks } from '../v6/zone.ts';
import { orderedGateTasks } from '../v6/ordered-gate.ts';
import { storyGates } from '../v6/story-gate.ts';

// The full, unstripped phrase is matched on the server. In particular we must
// not discard negation ("не лей на пчёл") through the general cue matcher.
const {'beacon-build': _beaconLaunch, ...orderedScenes} = orderedGateTasks;
const {'zone-rain-lamp': _lampLaunch, 'zone-rain-flowers': _flowersLaunch, ...sceneZones} = zoneTasks;
const rules = {...sceneZones, ...orderedScenes, ...storyGates, ...lightGateTasks, ...motionGateTasks};
const composed = Object.fromEntries(Object.entries(rules).map(([name, task]) =>
  [name, {...task, cues:[/(?!)/u], easyHint:task.hint}])) as Record<keyof typeof rules,Task>;
const {trainfix: _trainLaunch, ...sceneGates} = gateTasks;

// Положение на плитке определяет свет. Отдельный флаг освещения не сохраняем.
export const scenes = {
  ...sceneGates, ...composed,
  harbor: task('M063', [/порт|причал|гаван/, /судно|кораб|ящик|груз/, /час|врем|расписан/],
    'Расписание порта', 'Подойди к причалу и выгрузи ящики с 3 до 4 часов. Успей до закрытия.',
    ['Плыть', 'Ждать', 'Выгрузить'], [0, 0],
    ([hour, distance]) => 'Часы: ' + hour + ' · ' + (hour >= 3 ? 'Порт открыт' : 'Порт закрыт') +
      '\nДо причала: ' + (2 - distance),
    ([hour, distance], b) => b === 2 ? hour >= 3 && distance === 2 ? 'win' : 'retry'
      : hour === 4 ? 'retry' : [hour + 1, Math.min(2, distance + (b === 0 ? 1 : 0))]),
  current: task('M017 M092', [/рыб/, /течени|поток/, /камн|камен|клетк/, /переключ|направ|повер/],
    'Выход из бухты', 'Поверни оба потока к выходу, затем открой клетку с рыбками.',
    ['Первый поток', 'Второй поток', 'Выпустить'], [0],
    ([mask]) => 'Рыбки ▷  ' + (mask & 1 ? '→' : '←') + '  ' + (mask & 2 ? '→' : '←') + '  Выход',
    ([mask], b) => b === 2 ? mask === 3 ? 'win' : 'retry' : [mask ^ (1 << b)]),
  backtrack: sequence('M024', [/метк|отметк|помет/, /дорог|троп|путь|заблуд/, /домой|верну|обратн/],
    'Дорога домой', 'По пути из дома ты оставил метки. Иди по ним в обратном порядке.',
    ['Круг', 'Квадрат', 'Треугольник'], ['Дом → ○ □ △ □ → ты', 'Дом → ○ □ △', 'Дом → ○ □', 'Дом → ○'], [1, 2, 1, 0]),
  plate: task('M097', [/робот|ботик/, /плит|кноп|платформ/, /мост|переправ/, /свет|сия|загор|загора|горит/],
    'Синий мост', 'Зажги мост, пропусти поезд и вернись на берег. Проверь свет ещё раз.',
    ['На плитку', 'На берег', 'Пропустить поезд'], [0, 0],
    ([on, passed]) => (on ? 'Робот на синей плитке · мост светится' : 'Робот на берегу · мост погас') +
      '\n' + (passed ? 'Поезд прошёл. Вернись на берег.' : 'Поезд ждёт света.'),
    ([on, passed], b) => b === 0 ? [1, passed] : b === 1 ? passed ? 'win' : [0, 0] : [on, on || passed]),
  stars: task('M135', [/собер|собир|наб[еир]|подбер/, /(?:три|3) звезд/, /двер|проход|ворот/, /откр|разблок/],
    'Звёздные ворота', 'Собери три звезды и пройди через ворота.',
    ['Взять звезду', 'Пройти'], [0],
    ([n]) => '★'.repeat(n) + '☆'.repeat(3 - n) + (n === 3 ? '\nВорота открыты' : '\nВорота закрыты'),
    ([n], b) => !b ? [Math.min(n + 1, 3)] : n === 3 ? 'win' : [n]),
  parcel: task('M022 M063', [/робот|почтал/, /след/, /коротк|срез|быстр/, /льдин|запас льда/, /достав|заказ|посыл/],
    'Почта через реку', 'Пройди по следам. Выбери путь, построй переправу и доставь заказ.',
    ['Влево', 'Вправо', 'Дальше'], [0, 0],
    ([stage, ice]) => [
      '1 · Следы ведут влево ←', '1 · Теперь вправо →',
      '2 · Выбор пути\n← Срезать до узкого места · 1 льдина\n→ Взять запас · 2 льдины',
      '3 · До берега: ' + ice + '\nДальше — положить льдину',
      '3 · Переправа готова. Дальше — отдать заказ',
    ][stage],
    ([stage, ice], b) => {
      if (stage < 2) return b === stage ? [stage + 1, 0] : 'retry';
      if (stage === 2) return b === 2 ? [2, 0] : [3, b + 1];
      if (b !== 2) return [stage, ice];
      return stage === 4 ? 'win' : ice === 1 ? [4, 0] : [3, ice - 1];
    }),
  tables: task('M060 M056', [/каф|повар|заказ|официант/, /(?:два|2) стол|один хочет.*друг/, /перепут|кажд|один хочет|разны/],
    'Два заказа', 'Возьми блюдо и отнеси за нужный стол. Обслужи обоих гостей.',
    ['Суп', 'Пирог', 'К столу 1', 'К столу 2'], [0, 0],
    ([served, dish]) => '1 · ' + (served & 1 ? '✓' : 'Суп') + '     2 · ' + (served & 2 ? '✓' : 'Пирог') +
      '\nПоднос: ' + ['пусто', 'суп', 'пирог'][dish],
    ([served, dish], b) => {
      if (b < 2) return [served, b + 1];
      if (dish !== b - 1) return 'retry';
      const next = served | (1 << (b - 2));
      return next === 3 ? 'win' : [next, 0];
    }),
};
