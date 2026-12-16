// Реестр возможностей движков (TIM-STUDIO-200 §3.2). Один источник правды о том, что умеет каждый движок:
// команды игрока, события, состояние, допустимые параметры, несовместимости, размер мира, способ проверки победы
// и смыслы замысла (MeaningId), которые он способен выполнить. Данные не копируются: перечни берутся из модулей
// движков, поэтому новый режим или компонент попадает в реестр сам.
// Адаптер meaningsOfGame читает любую хранимую игру (v1, v2, v4, v5, v6.0, v6.1) без изменения её данных и id.
import { ACT_ABSORB } from './act/intent.ts';
import { ACT_EVENTS, ACT_INFO, ACT_LAWS, ACTS } from './act/rules.ts';
import type { ActPlan } from './act/index.ts';
import { COMPONENTS, ORDER, type ComponentId } from './mechanics/components.ts';
import { componentsOf } from './mechanics/compose.ts';
import { puzzles } from './mechanics/puzzles.ts';
import { WISH_COMPONENT, type ActionId } from './mechanics/phrase.ts';
import { ALLOWED, HEROES, LAWS, MODES, PROPERTIES, TAP_MODES, type Mode } from './mix/rules.ts';
import { ACTIONS, CONTROLS, KINDS, V6_LIMITS, VARS, eventSchema, parseV6 } from './v6/contract.ts';
import { LAWS3D } from './world3d/index.ts';

/** Темы занятий (activity.ts): у каждой свой генератор уровней. */
export const ACTIVITY_THEMES = ['robot', 'race', 'rail', 'pets', 'city', 'gravity'] as const;

/** Идентификатор смысла: `act:…`, `mix:…`, `mech:…`, `v6:…`, `core:…`, `arcade:…`, `move:…`, `rule:…`, `goal:…`. */
export type MeaningId = string;

export type EngineId = 'arcade' | 'mix' | 'act' | 'core' | 'v6' | 'mech' | 'world3d' | 'activity' | 'space';

/** Как движок доказывает, что игру можно пройти. Случайный прогон доказательством не считается. */
export type WinCheck =
  /** Поиск в ширину по состояниям с пределом: найден путь к победе. */
  | 'solver'
  /** Решатель находит путь при обоих законах (правка закона не ломает уровень). */
  | 'certify-both-laws'
  /** Записанный маршрут прогоняется симулятором, условие победы исполняется. */
  | 'replay-trajectory'
  /** Свободная игра: проверяются доступность объектов, выход и один законченный цикл действия. */
  | 'free-cycle'
  /** Уровень строится генератором вокруг заранее известного решения; тесты семейства проигрывают это решение. */
  | 'constructed';

export interface Param {
  /** Допустимые значения (перечень) либо целый диапазон. */
  values?: readonly string[];
  range?: readonly [number, number];
  /** Можно ли менять параметр правкой без пересоздания игры. */
  editable: boolean;
}

export interface EngineCaps {
  id: EngineId;
  /** Версия хранимого формата; у world3d своей записи нет (пример и проверка графа). */
  version: number | null;
  title: string;
  /** Что делает игрок: стрелки, касание клетки, удержание, выбор опоры. */
  commands: readonly string[];
  /** События, на которые реагируют правила движка. */
  events: readonly string[];
  /** Переменные состояния, видимые правилам и проверке. */
  state: readonly string[];
  params: Readonly<Record<string, Param>>;
  /** Несовместимые сочетания значений параметров: [параметр=значение, параметр=значение]. */
  conflicts: readonly (readonly [string, string])[];
  world: { dim: '2d' | '3d'; w: readonly [number, number]; h: readonly [number, number] };
  win: WinCheck;
  /** Пределы проверки: состояния поиска, глубина или такты. */
  limits: { states?: number; depth?: number; ticks?: number };
  /** Смыслы замысла, которые движок может выполнить. */
  meanings: readonly MeaningId[];
}

const enumParam = (values: readonly string[], editable = false): Param => ({ values, editable });

/** Смыслы сборщика механик (v6.1) по его действиям. */
const MECH_ACTIONS: readonly ActionId[] = ['serve', 'build', 'herd'];
/** Какое действие сборщика реализует компонент. Компоненты без своего действия (день и ночь, лёд) — правила. */
const COMPONENT_ACTION: Partial<Record<ComponentId, ActionId>> = {
  cook: 'serve', order: 'serve', 'order-window': 'serve', bridge: 'build', herd: 'herd', drive: 'herd',
};
const WISH_OF: Partial<Record<ComponentId, string>> = Object.fromEntries(Object.entries(WISH_COMPONENT).map(([wish, c]) => [c, wish]));

const v6Events = eventSchema.options.map((o) => o.shape.on.value);
const conflictPairs = (): (readonly [string, string])[] => {
  const out: [string, string][] = [];
  for (const id of ORDER) for (const c of COMPONENTS[id].conflicts) if (id < c) out.push(['component=' + id, 'component=' + c]);
  return out;
};

export const ENGINES: Readonly<Record<EngineId, EngineCaps>> = {
  arcade: {
    id: 'arcade', version: 1, title: 'Аркада Тимофея',
    commands: ['left', 'right', 'jump'], events: ['land', 'touch', 'finish'], state: ['x', 'y', 'vy'],
    params: { theme: enumParam(['cat', 'drop']), law: enumParam(['steady', 'shrink', 'sun-one', 'sun-two'], true), difficulty: enumParam(['easy', 'normal', 'hard']) },
    conflicts: [['theme=cat', 'law=sun-one'], ['theme=cat', 'law=sun-two'], ['theme=drop', 'law=steady'], ['theme=drop', 'law=shrink']],
    world: { dim: '2d', w: [1, 1], h: [1, 1] }, win: 'replay-trajectory', limits: {},
    meanings: ['arcade:wake', 'arcade:quiet', 'arcade:flower', 'move:jump'],
  },
  mix: {
    id: 'mix', version: 2, title: 'Поле 5×5: 20 режимов',
    commands: ['arrow:0-3', 'tap:0-24'], events: ['move', 'star', 'dead', 'won'], state: ['at', 'stars', 'law-state'],
    params: { hero: enumParam(HEROES), mode: enumParam(MODES), properties: enumParam(PROPERTIES), law: { values: ['0', '1'], editable: true } },
    conflicts: MODES.flatMap((m) => PROPERTIES.filter((p) => !ALLOWED[m].includes(p)).map((p) => ['mode=' + m, 'property=' + p] as const)),
    world: { dim: '2d', w: [5, 5], h: [5, 5] }, win: 'certify-both-laws', limits: { states: 60000, depth: 40 },
    meanings: [...MODES.filter((m) => m !== 'walk' && m !== 'slide').map((m) => 'mix:' + m), 'move:walk', 'move:slide', 'move:jump'],
  },
  act: {
    id: 'act', version: 4, title: 'Взаимодействия act1',
    commands: ['arrow:0-3'], events: ACT_EVENTS, state: ['at', 'hold', 'stars', 'followers'],
    params: { act: enumParam(ACTS), mode: enumParam(Object.keys(ACT_LAWS)), law: { values: ['0', '1'], editable: true } },
    conflicts: [], world: { dim: '2d', w: [5, 5], h: [5, 5] }, win: 'certify-both-laws', limits: { states: 60000, depth: 40 },
    meanings: [...ACTS.map((a) => 'act:' + a), 'move:walk', 'move:slide', 'move:jump'],
  },
  core: {
    id: 'core', version: 5, title: 'Кафе: рецепты',
    commands: ['tap:item', 'tap:verb'], events: ['take', 'cook', 'serve'], state: ['hand', 'orders'],
    params: { recipe: { range: [1, 3], editable: true }, law: { values: ['0', '1'], editable: true } },
    conflicts: [], world: { dim: '2d', w: [1, 1], h: [1, 1] }, win: 'certify-both-laws', limits: {},
    meanings: ['core:cook'],
  },
  v6: {
    id: 'v6', version: 6, title: 'Живые миры v6.0',
    commands: CONTROLS.filter((c) => c !== 'steps'), events: v6Events, state: VARS,
    params: { action: enumParam(ACTIONS), dim: enumParam(['2d', '3d']), kinds: enumParam(KINDS), edit: enumParam([], true) },
    // Чего ребёнок не хочет, генератор добавить не может: гонка с соперником — это и «гонка», и «таймер».
    conflicts: [['forbidden=race', 'goal=race'], ['forbidden=timer', 'goal=race'], ['forbidden=race', 'action=race']],
    world: { dim: '2d', w: [1, V6_LIMITS.grid], h: [1, V6_LIMITS.grid] }, win: 'replay-trajectory', limits: { ticks: V6_LIMITS.ticks },
    meanings: ACTIONS.filter((a) => a !== 'fly').map((a) => 'v6:' + a),
  },
  mech: {
    id: 'mech', version: 6, title: 'Сборщик механик v6.1',
    commands: ['tap:cell', 'hold:cell', 'wait'], events: v6Events, state: VARS,
    params: { component: enumParam(ORDER), seed: { range: [0, 2 ** 31 - 1], editable: true } },
    conflicts: conflictPairs(), world: { dim: '2d', w: [1, V6_LIMITS.grid], h: [1, V6_LIMITS.grid] }, win: 'solver', limits: { states: 20000 },
    meanings: [...MECH_ACTIONS.map((a) => 'mech:' + a), ...[...puzzles.keys()].map(id => 'mech:' + id),
      ...Object.keys(WISH_COMPONENT).map((w) => 'rule:' + w), 'move:walk'],
  },
  world3d: {
    id: 'world3d', version: null, title: 'Луна под столом (граф опор)',
    commands: ['node:0-17'], events: ['move', 'ladder', 'transfer', 'item', 'invalid', 'limit', 'won'], state: ['at', 'moves', 'items'],
    params: { law: { values: LAWS3D, editable: true } },
    conflicts: [], world: { dim: '3d', w: [3, 3], h: [3, 3] }, win: 'solver', limits: { states: 400 },
    meanings: ['move:walk', 'goal:beacon'],
  },
  activity: {
    id: 'activity', version: 2, title: 'Занятия: робот, гонка, поезд, питомцы, город, гравитация',
    commands: ['tap:card', 'tap:tool', 'tap:lane', 'tap:switch'], events: ['step', 'won', 'lost'], state: ['stage', 'level-state'],
    params: { theme: enumParam(ACTIVITY_THEMES), seed: { range: [0, 2 ** 31 - 1], editable: true }, edit: enumParam([], true) },
    conflicts: [], world: { dim: '2d', w: [1, 12], h: [1, 12] }, win: 'constructed', limits: {},
    meanings: ACTIVITY_THEMES.map((t) => 'family:' + t),
  },
  space: {
    id: 'space', version: null, title: 'Пространство: острова и прыжки',
    commands: ['left', 'right', 'jump'], events: ['land', 'take', 'won'], state: ['x', 'y', 'items'],
    params: { seed: { range: [0, 2 ** 31 - 1], editable: true } },
    conflicts: [], world: { dim: '2d', w: [1, 1], h: [1, 1] }, win: 'free-cycle', limits: {},
    meanings: ['family:space', 'move:jump', 'move:walk'],
  },
};

/**
 * Связь смыслов с каталогом M001–M150 (MECHANICS.md), где движок выполняет механику целиком или частично.
 * Смыслы act/mix стенд берёт ещё и из колонки «где в коде»; здесь — те, кого по коду не найти (миры v6, семьи
 * занятий, правила сборщика). Только механики со статусом «есть» или «частично».
 */
export const MEANING_MIDS: Readonly<Record<MeaningId, readonly string[]>> = {
  'v6:rain': ['M074', 'M071'], 'v6:grow': ['M071', 'M072'], 'v6:build': ['M031'], 'v6:flow': ['M033', 'M115'],
  'v6:search': ['M021', 'M089'], 'v6:deliver': ['M063', 'M086'], 'v6:clap': ['M111'], 'v6:detect': ['M098'],
  'v6:care': ['M082'], 'v6:herd': ['M084'], 'v6:sort': ['M065'], 'v6:sail': ['M041'],
  'mech:serve': ['M052', 'M063'], 'mech:build': ['M031'], 'mech:herd': ['M084'],
  'rule:freeze': ['M141'], 'rule:melt-in-sun': ['M141'], 'rule:night-guests': ['M063'], 'rule:drive': ['M084'],
  'core:cook': ['M054', 'M067', 'M144'],
  'arcade:wake': ['M007', 'M016'], 'arcade:quiet': ['M007', 'M016'], 'arcade:flower': ['M007', 'M016'],
  'family:robot': ['M131', 'M132', 'M136', 'M022', 'M134', 'M139'], 'family:race': ['M127'], 'family:rail': ['M042', 'M138'],
  'family:pets': ['M056', 'M081', 'M082', 'M083', 'M085'], 'family:city': ['M037', 'M064', 'M070'],
  'family:gravity': ['M012', 'M092', 'M103', 'M106'], 'family:space': ['M001', 'M007'],
};

/**
 * Одинаковые смыслы в разных движках: группы эквивалентности. «Строю мост» сборщика механик — это «Мостик» act1
 * и мост для слона v6, «веду стаю» — «Доведи домой», «развожу заказы» — «Принеси».
 */
export const MEANING_GROUPS: readonly (readonly MeaningId[])[] = [
  ['mech:build', 'act:bridge', 'v6:build'],
  ['mech:herd', 'act:follow', 'v6:herd'],
  ['mech:serve', 'act:carry', 'v6:deliver'],
  ['core:cook', 'v6:cook'],
  ['mix:boomerang', 'act:throw'],
  ['mix:lights', 'act:light', 'v6:light'],
];

/** Совместимое представление групп для прежнего кода: смысл → его синонимы в других движках. */
export const SAME_MEANING: Readonly<Record<MeaningId, readonly MeaningId[]>> = Object.fromEntries(
  MEANING_GROUPS.flatMap((g) => g.map((id) => [id, g.filter((x) => x !== id)] as const)),
);

/** Тот же смысл (с учётом синонимов из групп). */
export const sameMeaning = (a: MeaningId, b: MeaningId) => a === b || (SAME_MEANING[a] ?? []).includes(b);

/** Движки, способные выполнить смысл (с учётом синонимов). */
export function enginesFor(meaning: MeaningId): EngineId[] {
  return (Object.keys(ENGINES) as EngineId[]).filter((e) => ENGINES[e].meanings.some((m) => sameMeaning(m, meaning)));
}

/** Что выполняет игра или план: обязательные действия, способ движения, поглощённые смыслы и правила. */
export interface Offered {
  engine: EngineId;
  actions: MeaningId[];
  moves: MeaningId[];
  absorbed: MeaningId[];
  rules: MeaningId[];
}

/** Смыслы плана act1: само взаимодействие и способ движения. */
export function actPlanMeanings(plan: ActPlan): Offered {
  const jump = plan.mode === 'walk' && plan.law === ACT_LAWS.walk[1];
  return {
    engine: 'act',
    actions: ['act:' + plan.act],
    moves: [plan.mode === 'slide' ? 'move:slide' : jump ? 'move:jump' : 'move:walk'],
    absorbed: ACT_ABSORB[plan.act].map((m) => 'mix:' + m),
    rules: [],
  };
}

/** Смыслы игры mix: режим и способ движения (закон walk[1] — прыжок через клетку). */
function mixMeanings(mode: Mode, law: string): Offered {
  const move = mode === 'slide' ? 'move:slide' : mode === 'walk' && law === LAWS.walk[1] ? 'move:jump' : TAP_MODES.includes(mode) ? null : 'move:walk';
  return { engine: 'mix', actions: mode === 'walk' || mode === 'slide' ? [] : ['mix:' + mode], moves: move ? [move] : [], absorbed: [], rules: [] };
}

/**
 * Адаптер чтения: смыслы любой хранимой игры. Данные не меняются, id уровня, версия и закон остаются прежними.
 * Неизвестная версия или битые данные — undefined.
 */
export function meaningsOfGame(game: unknown): Offered | undefined {
  if (!game || typeof game !== 'object') return undefined;
  const g = game as Record<string, unknown>;
  switch (g.version) {
    case 1:
      return typeof g.goal === 'string' ? { engine: 'arcade', actions: ['arcade:' + g.goal], moves: ['move:jump'], absorbed: [], rules: [] } : undefined;
    case 2:
      return (MODES as readonly unknown[]).includes(g.mode) ? mixMeanings(g.mode as Mode, String(g.law)) : undefined;
    case 4:
      return (ACTS as readonly unknown[]).includes(g.act) && typeof g.mode === 'string' && typeof g.law === 'string'
        ? actPlanMeanings(g as unknown as ActPlan)
        : undefined;
    case 5:
      return { engine: 'core', actions: ['core:cook'], moves: [], absorbed: [], rules: [] };
    case 6: {
      const v = parseV6(game);
      if (!v) return undefined;
      const parts = v.revision.engine === 'v6.1' ? componentsOf(v) : [];
      if (parts.length) {
        const actions = [...new Set(parts.flatMap((c) => (COMPONENT_ACTION[c] ? ['mech:' + COMPONENT_ACTION[c]] : [])))];
        if (parts.includes('carry-stock') && parts.includes('freeze')) actions.push('mech:build');
        for (const id of parts) if (id.startsWith('turn-')) actions.push('mech:' + id);
        const rules = parts.flatMap((c) => (WISH_OF[c] ? ['rule:' + WISH_OF[c]] : []));
        return { engine: 'mech', actions, moves: v.world.walk ? ['move:walk'] : [], absorbed: [], rules };
      }
      return { engine: 'v6', actions: v.intent.actions.filter((a) => a !== 'fly').map((a) => 'v6:' + a), moves: [], absorbed: [], rules: [] };
    }
    default:
      return undefined;
  }
}

/** Самопроверка реестра: пустые перечни, несуществующие смыслы в группах, неизвестные события act1. */
export function checkRegistry(): string[] {
  const problems: string[] = [];
  const all = new Set((Object.keys(ENGINES) as EngineId[]).flatMap((e) => ENGINES[e].meanings));
  for (const e of Object.values(ENGINES)) {
    if (!e.commands.length) problems.push(e.id + ': нет команд');
    if (!e.meanings.length) problems.push(e.id + ': нет смыслов');
    if (e.world.w[0] > e.world.w[1] || e.world.h[0] > e.world.h[1]) problems.push(e.id + ': размер мира');
  }
  for (const g of MEANING_GROUPS) for (const id of g) if (!all.has(id)) problems.push('группа: ' + id + ' не выполняет ни один движок');
  for (const [id, mids] of Object.entries(MEANING_MIDS)) {
    if (!all.has(id)) problems.push('M-ID: ' + id + ' не выполняет ни один движок');
    for (const m of mids) if (!/^M(0\d\d|1[0-4]\d|150)$/.test(m)) problems.push('M-ID: ' + id + ' → ' + m + ' вне каталога');
  }
  for (const a of ACTS) if (!ACT_EVENTS.includes(ACT_INFO[a][2])) problems.push('act:' + a + ': событие победы вне ACT_EVENTS');
  return problems;
}
