// Справочники пошаговых режимов mix (5×5). Перенесено из лаборатории mix20 без изменения смысла.

export const HEROES = ['dragon', 'cat', 'rabbit', 'penguin', 'ghost', 'fox', 'robot', 'hamster', 'frog', 'unicorn'] as const;
export type Hero = (typeof HEROES)[number];

export const HERO_EMOJI: Record<Hero, string> = {
  dragon: '🐉', cat: '🐱', rabbit: '🐰', penguin: '🐧', ghost: '👻',
  fox: '🦊', robot: '🤖', hamster: '🐹', frog: '🐸', unicorn: '🦄',
};

/** Режимы второго набора: [название, закон 0, закон 1, id закона 0, id закона 1, подсказка, слова режима, слова второго закона]. */
export const EXTRA_SPECS = {
  snake: ['Змейка', 'Ползи', 'Рывок', 'crawl', 'dash', 'Собери звёзды. Не задень хвост! Рывок ведёт на две клетки.', 'змей|хвост', 'рывок|рывк'],
  echo: ['Эхо', 'Копирует', 'Наоборот', 'copy', 'invert', 'Тень ходит с задержкой на один ход. Собирайте звёзды вдвоём.', 'тень|тенью|эхо|прошл', 'наоборот|обрат'],
  gravity: ['Перевёртыш', 'Падай вниз', 'Взлетай', 'down', 'up', 'После шага вбок падай до упора. ↑ ↓ дают толчок на две клетки. Собери звёзды по пути.', 'гравитац|потол|пада|перев[ое]р', 'вверх|потол|взлет'],
  crate: ['Доставка', 'Толкай', 'Тяни', 'push', 'pull', 'Собери звёзды только ящиком. Для тяги встань перед ним и шагни от него.', 'ящик|посылк|коробк|груз', 'тяни|тащи|тянет'],
  inertia: ['Ракета', 'Двигатель', 'Торможение', 'thrust', 'brake', 'Стрелка меняет скорость по одной оси. Стена гасит скорость. Бери звёзды.', 'ракет|скорост|инерц', 'тормоз|тормож'],
  rover: ['Луноход', 'Правый руль', 'Левый руль', 'normal', 'reverse', '↑ вперёд, ↓ назад. Боковые стрелки поворачивают на месте. Собери звёзды.', 'луноход|рул|поворач|машин', 'левый|обратно'],
  blink: ['Ритм', 'С шага', 'С прыжка', 'odd', 'even', 'Шаг и прыжок через клетку чередуются. Собери звёзды точными посадками.', 'ритм|черед|танц', 'прыжка|сначала прыж'],
  boomerang: ['Бумеранг', 'Отскок вправо', 'Влево', 'right', 'left', 'Брось до стены за звёздами. После возврата герой шагает вбок от броска.', 'бумеранг|броса', 'влево|налево'],
  drill: ['Землекоп', 'Бур прямо', 'Веером', 'straight', 'fan', 'Бури стены стрелкой, затем иди за звёздами. Прямой бур сразу везёт в тоннель, веер чистит и бока.', 'бурит|копа|землекоп|тоннел|крот', 'веер'],
  wind: ['Парус', 'Ветер вправо', 'Ветер влево', 'east', 'west', 'Ходи за звёздами. Каждый второй ход ветер сдвигает героя на одну клетку.', 'ветер|ветр|парус', 'влево|запад'],
  knight: ['Шахматный конь', 'Буквой Г', 'По прямой', 'knight', 'rook', 'Касайся подсвеченных клеток. Прыгай буквой Г или скользи по прямой за звёздами.', 'конь|конём|шахмат|буквой г', 'прям|ладь'],
  web: ['Паутинка', 'По нитям', 'С уголком', 'thread', 'elbow', 'Соединяй звёзды касанием. Нити идут прямо до стены. Уголок поворачивает через две клетки.', 'паук|паутин|нитя', 'уг[ло]'],
  lights: ['Ночник', 'Плюс', 'Уголок', 'plus', 'corner', 'Погаси все лампы. Касание меняет свет в центре и по сторонам или справа и снизу.', 'ламп|свет|ночник|огоньк', 'угол'],
  beam: ['Луч', 'По часовой', 'Против', 'clockwise', 'counter', 'Касайся края. Луч идёт внутрь, в зеркале поворачивает. Зажги все звёзды.', 'луч|зеркалами|лазер', 'против'],
  flood: ['Сад', 'Вширь', 'Ввысь', 'wide', 'tall', 'Касайся зелёного сада. Он растёт на две клетки по главной оси и на одну по другой. Покрой звёзды.', 'сад|растени|цветы|выраст', 'ввысь|высот'],
  stack: ['Желейки', 'Сверху', 'Слева', 'top', 'side', 'Выбери столбец или ряд. Желе скользит до края или стопки и берёт звезду в точке остановки.', 'желе|стопк|уклады|кубик', 'слева|ряд'],
} as const;
export type ExtraMode = keyof typeof EXTRA_SPECS;
export const EXTRA_MODES = Object.keys(EXTRA_SPECS) as ExtraMode[];
export const BASE_MODES = ['walk', 'slide', 'duo', 'rain'] as const;
export type BaseMode = (typeof BASE_MODES)[number];
export type Mode = BaseMode | ExtraMode;
export const MODES: readonly Mode[] = [...BASE_MODES, ...EXTRA_MODES];

function perExtra<T>(f: (m: ExtraMode) => T): Record<ExtraMode, T> {
  const out = {} as Record<ExtraMode, T>;
  for (const m of EXTRA_MODES) out[m] = f(m);
  return out;
}

/** Режимы, где ход — касание клетки 0–24, а не стрелка. */
export const TAP_MODES: readonly Mode[] = ['knight', 'web', 'lights', 'beam', 'flood', 'stack', 'rain'];
/** Режимы без героя на поле (покрыть/погасить площадь). */
export const AREA_MODES: readonly ExtraMode[] = ['lights', 'beam', 'flood', 'stack'];

/** [название, закон 0, закон 1] для каждого режима. */
export const MODE_TITLES: Record<Mode, readonly [string, string, string]> = {
  walk: ['Прыжки', 'Шаг', 'Прыжок через клетку'],
  slide: ['Ледяная горка', 'До преграды', 'До двух клеток'],
  duo: ['Напарники', 'Вместе', 'Зеркально'],
  rain: ['Ливень', 'Крестом', 'По диагонали'],
  ...perExtra((m): readonly [string, string, string] => [EXTRA_SPECS[m][0], EXTRA_SPECS[m][1], EXTRA_SPECS[m][2]]),
};

/** Устойчивые идентификаторы законов: law в опубликованной игре — строка, во внутреннем движке — индекс 0/1. */
export const LAWS: Record<Mode, readonly [string, string]> = {
  walk: ['step', 'leap'],
  slide: ['glide', 'short'],
  duo: ['together', 'mirror'],
  rain: ['cross', 'diagonal'],
  ...perExtra((m): readonly [string, string] => [EXTRA_SPECS[m][3], EXTRA_SPECS[m][4]]),
};

export const PROPERTIES = ['portal', 'key', 'growth', 'ice', 'spring', 'magnet', 'relay', 'armor', 'safe', 'moon'] as const;
export type Property = (typeof PROPERTIES)[number];

export const PROPERTY_INFO: Record<Property, readonly [string, string]> = {
  portal: ['🌀', 'Воронки переносят друг к другу'],
  key: ['🔑', 'Ключ открывает замок 🔒'],
  growth: ['🍄', 'Гриб толкает вперёд и даёт силу пройти сквозь 🪨'],
  ice: ['🧊', 'Льдина ломается после ухода'],
  spring: ['🟢', 'Пружина толкает ещё на клетку'],
  magnet: ['🧲', 'Магнит собирает соседние звёзды по сторонам'],
  relay: ['🪣', 'Ведро заливает восемь соседей и запускает другие вёдра'],
  armor: ['🌋', 'Вулкан нужно залить дважды'],
  safe: ['🐝', 'Не намочи пчёлку'],
  moon: ['🌙', 'Коснись Луны после сбора всех звёзд'],
};

export const ALLOWED: Record<Mode, readonly Property[]> = {
  walk: ['portal', 'key', 'growth', 'ice', 'spring', 'magnet'],
  slide: ['portal', 'key', 'growth', 'ice', 'magnet'],
  duo: ['portal', 'ice', 'spring', 'magnet'],
  rain: ['relay', 'armor', 'safe'],
  ...perExtra((m): readonly Property[] =>
    (AREA_MODES as readonly string[]).includes(m) ? ['relay', 'safe'] : m === 'crate' ? ['magnet', 'safe'] : ['magnet', 'safe', 'moon']),
};

export type Cell = '' | 'wall' | 'star' | 'lock' | 'rock' | 'mirror' | Property;

/** Состояние партии. Поля после flags есть только у отдельных режимов. */
export interface MixState {
  a: number;
  b: number;
  left: number;
  broken: number;
  flags: number;
  tail?: number[];
  last?: number;
  vx?: number;
  vy?: number;
  face?: number;
  phase?: number;
  garden?: number;
}

export interface CatalogRow {
  mode: Mode;
  mods: readonly [Property, Property];
  seeds: readonly number[];
}

export interface LevelSnapshot {
  levelId: string;
  mode: Mode;
  properties: readonly Property[];
  cells: readonly string[];
  start: MixState;
}

/** Внутреннее представление для движка (аналог a.decode в лаборатории). */
export interface MixInternal {
  version: 2;
  hero: Hero;
  mode: Mode;
  mods: [Property, Property];
  law: 0 | 1;
  seed: number;
}

export const isExtra = (m: Mode): m is ExtraMode => (EXTRA_MODES as readonly string[]).includes(m);
