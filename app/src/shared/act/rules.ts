// Каталог act1: взаимодействия с миром и существами поверх способов движения mix (version 4).
// Отдельное семейство: mix1 (version 2) и его опубликованные levelId не затрагиваются.
import { HEROES, LAWS, MODE_TITLES, type Hero } from '../mix/rules.ts';

export { HEROES, type Hero };

/** Взаимодействия. Порядок не менять: он задаёт порядок каталога. */
export const ACTS = ['sleep', 'carry', 'follow', 'throw', 'lever', 'bridge', 'shape', 'paint', 'light', 'swim', 'hide', 'plant', 'sort', 'fly'] as const;
export type Act = (typeof ACTS)[number];

/** Способы движения из 20 режимов mix, с которыми работают взаимодействия. Законы — те же, что в mix. */
export const ACT_MODES = ['walk', 'slide'] as const;
export type ActMode = (typeof ACT_MODES)[number];

export const ACT_LAWS: Record<ActMode, readonly [string, string]> = { walk: LAWS.walk, slide: LAWS.slide };
export const ACT_MODE_TITLES: Record<ActMode, readonly [string, string, string]> = { walk: MODE_TITLES.walk, slide: MODE_TITLES.slide };

/**
 * Сочетания «взаимодействие × движение». Исключений сейчас нет: генератор нашёл проверенные поля для всех 18.
 * Если сочетание окажется бессмысленным, его убирают отсюда, а не из движка.
 */
export const ACT_ALLOWED: Record<Act, readonly ActMode[]> = {
  sleep: ['walk', 'slide'], carry: ['walk', 'slide'], follow: ['walk', 'slide'], throw: ['walk', 'slide'],
  lever: ['walk', 'slide'], bridge: ['walk', 'slide'], shape: ['walk', 'slide'], paint: ['walk', 'slide'], light: ['walk', 'slide'],
  swim: ['walk', 'slide'], hide: ['walk', 'slide'], plant: ['walk', 'slide'], sort: ['walk', 'slide'], fly: ['walk', 'slide'],
};

/** [название, короткое правило для ребёнка, обязательное событие на победном пути]. */
export const ACT_INFO: Record<Act, readonly [string, string, ActEvent]> = {
  sleep: ['Не разбуди', 'Рядом со спящим ходи только по коврику. Собери звёзды.', 'tiptoe'],
  carry: ['Принеси', 'Подбери гостинец и отнеси другу: подойди к нему с гостинцем в лапах.', 'gave'],
  follow: ['Доведи домой', 'Подойди к малышу — он пойдёт следом. Доведи всех до домика.', 'home'],
  throw: ['Снежки', 'Возьми снежок. Следующая стрелка бросает его по прямой — сбей звезду.', 'hit'],
  lever: ['Рычаг', 'Рычаг меняет двери: закрытые открываются, открытые закрываются.', 'door'],
  bridge: ['Мостик', 'В воду нельзя. Возьми доску — она станет мостиком.', 'bridge'],
  shape: ['Превращение', 'Гриб меняет рост. Маленький пролезает в щель, большой толкает камень.', 'grow'],
  paint: ['Раскраска', 'Наступи на краску, потом раскрась клетки в их цвет.', 'paint'],
  light: ['Свет и тень', 'Свет лампы опасен. Выключатель гасит и зажигает все лампы.', 'lit'],
  swim: ['Течение', 'Течение несёт по стрелке, пока не кончится вода. Плыви туда, куда нужно.', 'drift'],
  hide: ['Прятки', 'Сторож ходит туда-сюда и смотрит вперёд. Прячься в кустах, чтобы он не заметил.', 'hidden'],
  plant: ['Огород', 'Возьми семечко и посади в грядку. Цветок вырастет через три хода — пока растёт, не наступай на грядку.', 'bloom'],
  sort: ['Уборка', 'Возьми игрушку и отнеси в коробку её цвета: подойди к коробке с игрушкой в лапах.', 'sort'],
  fly: ['Шарик', 'Возьми воздушный шарик — три хода летишь над водой. Кончится полёт над водой — плюх!', 'lift'],
};

/** Клетки поля 5×5. Существа, двери и камни задаются снимком; их изменения живут в состоянии. */
export const ACT_CELLS = [
  '', 'wall', 'star',
  'sleeper', 'rug',
  'gift', 'friend',
  'pup', 'home',
  'ball',
  'lever', 'door', 'gate',
  'water', 'plank',
  'mushroom', 'gap', 'rock',
  'paint1', 'paint2', 'paint3', 'canvas1', 'canvas2', 'canvas3',
  'lamp', 'switch',
  'flowU', 'flowR', 'flowD', 'flowL',
  'guardH', 'guardV', 'bush',
  'seed', 'soil',
  'toy1', 'toy2', 'toy3', 'box1', 'box2', 'box3',
  'balloon',
] as const;
export type ActCell = (typeof ACT_CELLS)[number];

/**
 * События шага для отрисовки:
 * woke — спящий проснулся (проигрыш); tiptoe — прошёл рядом со спящим по коврику;
 * picked — взял вещь в лапы; gave — отдал гостинец другу; follows — малыш пошёл следом; home — малыш дома; lost — малыш отстал;
 * throw — бросок; hit — снежок сбил звезду; door — двери переключились; bridge — положил мостик; splash — упал в воду (проигрыш);
 * grow / shrink — смена роста; push — толкнул камень; brush — набрал краску; paint — покрасил клетку;
 * lit — свет переключился; seen — попал под свет (проигрыш); star — взял звезду;
 * drift — течение понесло героя; hidden — сторож рядом, но герой в кустах; caught — сторож заметил (проигрыш);
 * plant — посадил семечко; bloom — цветок вырос; trample — наступил на росток (проигрыш);
 * sort — положил игрушку в коробку её цвета; wrong — подошёл к коробке с игрушкой другого цвета (ничего не меняется);
 * lift — взлетел на воздушном шарике; land — полёт кончился, герой опустился (над водой — ещё и splash, проигрыш).
 */
export const ACT_EVENTS = [
  'woke', 'tiptoe', 'picked', 'gave', 'follows', 'home', 'lost', 'throw', 'hit', 'door', 'bridge', 'splash',
  'grow', 'shrink', 'push', 'brush', 'paint', 'lit', 'seen', 'star',
  'drift', 'hidden', 'caught',
  'plant', 'bloom', 'trample',
  'sort', 'wrong',
  'lift', 'land',
] as const;
export type ActEvent = (typeof ACT_EVENTS)[number];

/** Что в лапах: 0 — пусто, 1 — гостинец, 2 — доска, 3 — снежок, 4 — семечко, 5..7 — игрушка цвета 1..3. */
export type Hold = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Сколько ходов растёт цветок после посадки (ход посадки не считается). */
export const GROW_TURNS = 3;

/** Сколько ходов длится полёт на шарике после хода, в котором герой его взял. */
export const FLY_TURNS = 3;

/** Состояние партии. Все поля есть всегда; ненужные для взаимодействия остаются нулями. */
export interface ActState {
  /** Клетка героя 0..24. */
  a: number;
  /** Маска невыполненных целей: звёзды, голодные друзья, неверно раскрашенные клетки, пустые грядки и коробки. */
  left: number;
  hold: Hold;
  /** Маска использованных клеток-вещей (взятые гостинцы, доски, снежки). */
  used: number;
  /** Маска воды, где лежит мостик. */
  bridge: number;
  /** 0 — двери закрыты, ворота открыты; 1 — наоборот. */
  door: 0 | 1;
  /** 0 — лампы горят, 1 — погашены. */
  dark: 0 | 1;
  /** 0 — маленький, 1 — большой. */
  form: 0 | 1;
  /** Маска клеток с камнями. */
  rocks: number;
  /** Малыши, которые идут следом (первый — ближе к герою). */
  fol: number[];
  /** Маска малышей, которые ждут на месте. */
  wait: number;
  /** Цвет краски на кисти: 0 — нет, 1..3. */
  brush: 0 | 1 | 2 | 3;
  /** Номер хода по кругу обхода сторожей. Есть только на полях со сторожем. */
  tick?: number;
  /**
   * Ростки «Огорода»: клетка × 4 + сколько ходов осталось расти (1..GROW_TURNS), по возрастанию клетки.
   * Есть только после первой посадки; в снимках полей его нет.
   */
  sprout?: number[];
  /** Сколько ходов осталось лететь на шарике (1..FLY_TURNS). Есть только в полёте; в снимках полей его нет. */
  air?: number;
}

export interface ActSnapshot {
  levelId: string;
  act: Act;
  mode: ActMode;
  cells: readonly ActCell[];
  start: ActState;
}

export interface ActProof {
  paths: readonly [readonly number[], readonly number[]];
  limit: number;
}

export const isAct = (v: unknown): v is Act => typeof v === 'string' && (ACTS as readonly string[]).includes(v);
export const isActMode = (v: unknown): v is ActMode => typeof v === 'string' && (ACT_MODES as readonly string[]).includes(v);
