// Общие компоненты механик (TIM-150). Компонент — кусок данных v6.1: правила «событие → условия → изменения» над
// общими видами (станция, клиент, вода, лёд, склад, флажок). Игра собирается из компонентов сборщиком (compose.ts),
// а не отдельной веткой кода под фразу: «кафе дракона», «рыбки на рифе» и «почта в облаках» — одни и те же
// компоненты с разными именами видов. Карточки и счёт — MECHANICS.md; id каталога — catalog.ts.
import type { Kind, V6Rule } from '../v6/contract.ts';
import { puzzles, type PuzzleId } from './puzzles.ts';

/** Сколько предметов помещается в руках/сумке героя (hero.count). */
export const BAG = 2;
/** Тактов удержания на одну готовую порцию (0,8 с). */
export const COOK = 8;
/** Порог «клиент получил всё»: клиент, который ждёт n, начинает с light = SERVE_FULL − n. */
export const SERVE_FULL = 3;
/** Сутки в тактах (12 с) и длина дня (8 с). Часы — hero.heat: условия v6 читают только себя и героя. */
export const CYCLE = 120;
export const DAY = 80;
/** Тактов между проверками таяния льда на солнце. */
export const MELT_EVERY = 5;

export type ComponentId = 'day-night' | 'cook' | 'order' | 'order-window' | 'freeze' | 'carry-stock' | 'bridge' | 'melt-in-sun' | 'herd' | 'drive' | PuzzleId;

/** Окно заказа клиента (переменная wet клиента): 0 — принимает только днём, 1 — только ночью. */
export const WINDOW_DAY = 0;
export const WINDOW_NIGHT = 1;

/** Детёныш стаи идёт за героем, если тот не дальше стольких клеток (и не ближе соседней). */
export const HERD_RANGE = 3;
/** Тактов на шаг детёныша: вдвое быстрее героя — стая догоняет, если её не бросить дальше HERD_RANGE. */
export const HERD_EVERY = 1;
/** Отгон: овца отходит, когда пастух рядом (включая диагональ), раз в столько тактов — с шагом героя. */
export const DRIVE_RANGE = 1;
export const DRIVE_EVERY = 2;

export interface Component {
  id: ComponentId;
  /** Карточки каталога, которые компонент реализует целиком или частично (статус — в MECHANICS.md). */
  catalog: readonly string[];
  title: string;
  /** Виды, без которых компонент бессмыслен (должны быть на карте или появляться по правилам). */
  needs: readonly Kind[];
  /** Компоненты, без которых этот не работает. */
  requires: readonly ComponentId[];
  /** С чем нельзя сочетать: оба используют одну и ту же руку героя для разных предметов. */
  conflicts: readonly ComponentId[];
  /** Что делает ребёнок (для подсказок и сравнения стратегий): касание, удержание, ожидание. */
  gesture: 'tap' | 'hold' | 'wait' | 'none';
  /** Подсказка ребёнку, которую сборщик добавляет к подсказкам темы (у компонентов, меняющих смысл действия). */
  hint?: string;
  rules(): V6Rule[];
}

const day = { of: 'hero', var: 'heat', op: '<', value: DAY } as const;

export const COMPONENTS: Record<ComponentId, Component> = {
  ...Object.fromEntries<Component>([...puzzles.values()].map(({ id, title, catalog, rules }) => [id, {
    id, title, catalog, rules, needs: ['stone', 'beacon'], requires: [], conflicts: [], gesture: 'tap',
  }])) as Record<PuzzleId, Component>,
  'day-night': {
    id: 'day-night', catalog: [], title: 'Смена дня и ночи', needs: [], requires: [], conflicts: [], gesture: 'none',
    rules: () => [
      { id: 'clock', when: { on: 'tick', every: 1, kinds: ['hero'] }, then: [{ do: 'add', to: { rel: 'self' }, var: 'heat', value: 1 }] },
      { id: 'dawn', when: { on: 'reach', kinds: ['hero'], var: 'heat', gte: CYCLE }, then: [{ do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 }] },
    ],
  },
  // M052: держать палец у станции, пока порция не будет готова. Готовка идёт, только если в руках есть место.
  cook: {
    id: 'cook', catalog: ['M052'], title: 'Приготовить порцию удержанием', needs: ['source'], requires: [], conflicts: ['carry-stock'], gesture: 'hold',
    rules: () => [
      {
        id: 'cook', when: { on: 'hold', kinds: ['source'] }, if: [{ of: 'hero', var: 'count', op: '<', value: BAG }],
        then: [{ do: 'add', to: { rel: 'self' }, var: 'heat', value: 1 }],
      },
      {
        id: 'ready', when: { on: 'reach', kinds: ['source'], var: 'heat', gte: COOK },
        then: [{ do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }, { do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 }],
      },
    ],
  },
  // Заказ: клиент ждёт n предметов; отдать касанием, получив всё — клиент обслужен.
  order: {
    id: 'order', catalog: ['M060', 'M063'], title: 'Заказ и доставка клиенту', needs: ['client'], requires: [], conflicts: [], gesture: 'tap',
    rules: () => [
      {
        id: 'give', when: { on: 'tap', kinds: ['client'] },
        if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }, { of: 'self', var: 'light', op: '<', value: SERVE_FULL }],
        then: [{ do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }, { do: 'add', to: { rel: 'self' }, var: 'light', value: 1 }],
      },
      { id: 'served', when: { on: 'tick', every: 1, kinds: ['client'] }, if: [{ of: 'self', var: 'light', op: '>=', value: SERVE_FULL }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'served' }] },
    ],
  },
  // M063: заказ с окном времени. Каждый клиент принимает только в своё время суток (wet: 0 — днём, 1 — ночью),
  // в чужое время касание ничего не делает. Решение ребёнка — порядок маршрута: кого успеть до заката, кого
  // оставить на ночь. Заменяет обычный заказ (одна и та же рука отдаёт порцию), поэтому с ним не сочетается.
  // Условия «не больше заказа» нет (в правиле v6 не больше трёх условий): клиент становится served в том же такте,
  // когда получил всё (served идёт в очереди после give), а касание срабатывает только на вид client.
  'order-window': {
    id: 'order-window', catalog: ['M063'], title: 'Заказ с окном времени', needs: ['client'], requires: ['day-night'], conflicts: ['order'], gesture: 'tap',
    hint: 'Одни гости ждут днём, другие только ночью',
    rules: () => [
      {
        id: 'give-day', when: { on: 'tap', kinds: ['client'] },
        if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }, { of: 'self', var: 'wet', op: '<', value: WINDOW_NIGHT }, day],
        then: [{ do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }, { do: 'add', to: { rel: 'self' }, var: 'light', value: 1 }],
      },
      {
        id: 'give-night', when: { on: 'tap', kinds: ['client'] },
        if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }, { of: 'self', var: 'wet', op: '>=', value: WINDOW_NIGHT }, { of: 'hero', var: 'heat', op: '>=', value: DAY }],
        then: [{ do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }, { do: 'add', to: { rel: 'self' }, var: 'light', value: 1 }],
      },
      { id: 'served', when: { on: 'tick', every: 1, kinds: ['client'] }, if: [{ of: 'self', var: 'light', op: '>=', value: SERVE_FULL }], then: [{ do: 'become', to: { rel: 'self' }, kind: 'served' }] },
    ],
  },
  // M141: съесть предмет из рук и заморозить соседнюю воду — по льду можно пройти.
  freeze: {
    id: 'freeze', catalog: ['M141'], title: 'Заморозить воду и пройти по льду', needs: ['water'], requires: [], conflicts: ['bridge'], gesture: 'tap',
    rules: () => [
      {
        id: 'freeze', when: { on: 'tap', kinds: ['water'] }, if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }],
        then: [{ do: 'become', to: { rel: 'self' }, kind: 'ice' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
      },
    ],
  },
  // Склад материала: касание даёт один предмет, пока склад не пуст и есть место в руках.
  'carry-stock': {
    id: 'carry-stock', catalog: [], title: 'Взять материал со склада', needs: ['stock'], requires: [], conflicts: ['cook'], gesture: 'tap',
    rules: () => [
      {
        id: 'take', when: { on: 'tap', kinds: ['stock'] },
        if: [{ of: 'self', var: 'water', op: '>=', value: 1 }, { of: 'hero', var: 'count', op: '<', value: BAG }],
        then: [{ do: 'add', to: { rel: 'self' }, var: 'water', value: -1 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }],
      },
    ],
  },
  // Мост из материала: положить доску на соседнюю воду. Отличается от льда тем, что материал ограничен и не тает.
  bridge: {
    id: 'bridge', catalog: ['M031'], title: 'Положить пролёт моста через воду', needs: ['water'], requires: ['carry-stock'], conflicts: ['freeze'], gesture: 'tap',
    rules: () => [
      {
        id: 'lay', when: { on: 'tap', kinds: ['water'] }, if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }],
        then: [{ do: 'become', to: { rel: 'self' }, kind: 'bridge' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
      },
    ],
  },
  // Правка «лёд тает на солнце»: днём лёд на освещённой воде (light ≥ 1) тает сразу после заморозки и не держится,
  // пока на нём нет героя. В тени (light = 0) и ночью лёд держится.
  'melt-in-sun': {
    id: 'melt-in-sun', catalog: ['M141'], title: 'Лёд тает на солнце', needs: ['water'], requires: ['freeze', 'day-night'], conflicts: [], gesture: 'wait',
    rules: () => [
      { id: 'melt-now', when: { on: 'become', kinds: ['ice'] }, if: [{ of: 'self', var: 'light', op: '>=', value: 1 }, day], then: [{ do: 'become', to: { rel: 'self' }, kind: 'water' }] },
      {
        id: 'melt', when: { on: 'tick', every: MELT_EVERY, kinds: ['ice'] },
        if: [{ of: 'self', var: 'light', op: '>=', value: 1 }, day, { dist: 'hero', op: '>=', value: 1 }],
        then: [{ do: 'become', to: { rel: 'self' }, kind: 'water' }],
      },
    ],
  },
  // M084: стая идёт за героем, пока он рядом; у гнезда детёныш остаётся дома. Решение ребёнка — каким путём вести
  // (стая не ходит по воде) и не уходить слишком далеко, иначе отставшие останутся на месте.
  herd: {
    id: 'herd', catalog: ['M084'], title: 'Вести стаю за собой', needs: ['baby', 'house'], requires: [], conflicts: ['drive'], gesture: 'none',
    rules: () => [
      {
        id: 'follow', when: { on: 'tick', every: HERD_EVERY, kinds: ['baby'] },
        if: [{ dist: 'hero', op: '<=', value: HERD_RANGE }, { dist: 'hero', op: '>=', value: 2 }],
        then: [{ do: 'step', to: { rel: 'self' }, toward: 'hero' }],
      },
      { id: 'home', when: { on: 'tick', every: 1, kinds: ['house'] }, then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['baby'] }, kind: 'friend' }] },
    ],
  },
  // M084, вторая половина: отгон положением пастуха. Овца отходит от героя, когда он рядом, — прямо от него, если
  // можно; в воду и к другой овце не идёт, зажатая в угол стоит. Решение ребёнка — с какой стороны подойти, чтобы
  // загнать овцу в загон, а не в угол. Это другая рука стаи, чем «идти за мной», поэтому с herd не сочетается.
  drive: {
    id: 'drive', catalog: ['M084'], title: 'Загнать стаю, подходя сзади', needs: ['baby', 'house'], requires: [], conflicts: ['herd'], gesture: 'none',
    hint: 'Овечка отходит от тебя — зайди с другой стороны',
    rules: () => [
      {
        id: 'flee', when: { on: 'tick', every: DRIVE_EVERY, kinds: ['baby'] }, if: [{ dist: 'hero', op: '<=', value: DRIVE_RANGE }],
        then: [{ do: 'step', to: { rel: 'self' }, toward: 'away' }],
      },
      { id: 'home', when: { on: 'tick', every: 1, kinds: ['house'] }, then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['baby'] }, kind: 'friend' }] },
    ],
  },
};

/** Канонический порядок правил: часы, производство, перенос, преобразования, заказ, правки. Порядок — часть детерминизма. */
export const ORDER: readonly ComponentId[] = ['day-night', 'cook', 'carry-stock', 'freeze', 'bridge', 'melt-in-sun', 'herd', 'drive', 'order', 'order-window'];
