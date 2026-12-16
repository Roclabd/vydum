// Контракт v6: игра как данные. Модель и генератор поставляют только этот JSON, исполняемого кода в нём нет.
// Правила: событие → условия → изменения состояния. Операции, виды объектов и переменные — из закрытых списков,
// значения ограничены, число объектов, правил и событий за такт тоже. Цепочки реакций проверяются до запуска
// (validateV6): возможный цикл — отказ, а не «посмотрим, остановится ли».
// Версии 1, 2, 4, 5 сюда не попадают и открываются прежним кодом; v6 живёт за флагом VYDUM_V6=on.
import { z } from 'zod';
import { heroRaster } from '../hero-art.ts';

/** Лимиты. Меняются только вверх и только вместе с проверкой производительности симуляции. */
export const V6_LIMITS = {
  objects: 64,
  rules: 16,
  conditions: 3,
  effects: 4,
  /** Раундов реакций за такт: событие → правило → изменение → событие … */
  chain: 4,
  /** Событий за такт всего; превышение — ошибка игры, а не тихое обрезание. */
  eventsPerTick: 96,
  /** Длина игры в тактах (10 тактов = 1 с): 3 минуты. */
  ticks: 1800,
  value: 1000,
  grid: 24,
} as const;

/** Длительность такта симуляции. Фиксированный шаг: одинаковый ввод — одинаковый итог на любом устройстве. */
export const TICK_MS = 100;

/** Виды объектов. Вид может меняться правилом become (грядка → цветок → озеро). */
export const KINDS = [
  'hero', 'soil', 'flower', 'lake', 'house', 'boat', 'tree', 'rock', 'star', 'beacon', 'baby', 'shadow', 'bridge', 'island', 'mill', 'wind',
  // Река в гору (v6-river): канава, вода в канаве, крутящаяся мельница. Дописываются в конец — прежние данные валидны.
  'ditch', 'stream', 'wheel',
  // Застенчивый зверёк (v6-shy): норка, зверёк снаружи, прирученный друг, ягода.
  'burrow', 'critter', 'friend', 'berry',
  // Детектив (v6-detective): подозреваемый, оправданный (алиби), найденный виновник, след, рассмотренный след.
  'suspect', 'alibi', 'culprit', 'track', 'studied',
  // Почта между облаками (v6-mail): почтовое облако, облако-адресат, облако с доставленными письмами.
  'post', 'mailbox', 'delivered',
  // Пчёлы и сад (v6-bees): улей, росток, цветок, который опылили пчёлы (сад меняет цвет).
  'hive', 'bud', 'bloom',
  // Дорога из хлопков (v6-claps): короткая нота (один хлопок), длинная нота (два хлопка подряд), готовый камень дороги.
  'note', 'long', 'stone',
  // Мост для слона (v6-elephant): пролёт без доски, доска настила, место под опору, опора, слон.
  'span', 'beam', 'pier', 'pillar', 'elephant',
  // Общие компоненты библиотеки механик (src/shared/mechanics, v6.1): станция (кафе, почта, сеть с рыбками), клиент
  // и обслуженный клиент, вода и лёд, тень, стена, склад материала, флажок цели. Имена для ребёнка — в presentation.names.
  'source', 'client', 'served', 'water', 'ice', 'shade', 'wall', 'stock', 'flag',
] as const;
export type Kind = (typeof KINDS)[number];

/** Переменные состояния объекта. Целые 0..V6_LIMITS.value, по умолчанию 0. */
export const VARS = ['wet', 'water', 'grow', 'height', 'heat', 'light', 'sound', 'count'] as const;
export type Var = (typeof VARS)[number];

/** Управление: что делают пальцы. */
export const CONTROLS = ['tap', 'drag', 'hold', 'drag-hold', 'free', 'fly', 'steps'] as const;
/** Чего ребёнок явно не хочет («никого не догонять»): генератор не имеет права это добавить. */
export const FORBIDDEN = ['race', 'timer', 'chase', 'lose', 'enemy', 'darkness', 'falling'] as const;
/** Главные действия (глаголы реестра), без исходной фразы. */
export const ACTIONS = [
  'rain', 'grow', 'build', 'drive', 'fly', 'search', 'race', 'carry', 'cook', 'flow', 'sail', 'free-play', 'hide', 'light', 'sort',
  'care', 'detect', 'deliver', 'clap',
  // Общие компоненты (v6.1): вести стаю.
  'herd', 'solve',
] as const;
/** Обещанная реакция мира: что изменится от действий ребёнка. */
export const PROMISES = ['flowers-grow', 'lakes-form', 'lakes-help', 'city-grows', 'houses-float', 'river-turns', 'baby-answers', 'rival-flies', 'critters-trust', 'friends-share', 'culprit-found', 'culprit-confesses', 'mail-delivered', 'mail-relay', 'garden-colors', 'bees-spread', 'road-from-claps', 'echo-builds', 'elephant-crosses', 'planks-bend'] as const;

const id = z.string().regex(/^[a-z][a-z0-9-]{0,23}$/);
const small = (lo: number, hi: number) => z.number().int().min(lo).max(hi);
const value = small(0, V6_LIMITS.value);
const kinds = z.array(z.enum(KINDS)).min(1).max(4);

export const intentSchema = z.strictObject({
  /** Роль героя (вид из словаря существ или стихия). */
  role: z.enum(['cloud', 'dragon', 'cat', 'train', 'robot', 'fox']),
  actions: z.array(z.enum(ACTIONS)).min(1).max(3),
  forbidden: z.array(z.enum(FORBIDDEN)).max(FORBIDDEN.length),
  promises: z.array(z.enum(PROMISES)).max(3),
});

export const controlsSchema = z.strictObject({
  kind: z.enum(CONTROLS),
  /** Что значит удержание пальца (для hold и drag-hold). */
  hold: z.enum(['rain', 'dig', 'call', 'listen']).optional(),
});

const objectSchema = z.strictObject({
  id,
  kind: z.enum(KINDS),
  x: small(0, V6_LIMITS.grid - 1),
  y: small(0, V6_LIMITS.grid - 1),
  vars: z.partialRecord(z.enum(VARS), value).optional(),
});
export type V6Object = z.infer<typeof objectSchema>;

/**
 * Пешее перемещение (v6.1). Без него герой переносится туда, где палец (v6.0). С ним герой каждые every тактов
 * делает шаг по сетке (4 стороны) к пальцу кратчайшим путём в обход объектов видов solid; объект solid рядом с героем
 * (или под пальцем на клетке героя) — цель касания и удержания, а не место для шага. Так появляются маршруты.
 */
export const walkSchema = z.strictObject({
  solid: z.array(z.enum(KINDS)).min(1).max(12),
  every: small(1, 10),
});

export const worldSchema = z.strictObject({
  dim: z.enum(['2d', '3d']),
  w: small(1, V6_LIMITS.grid),
  h: small(1, V6_LIMITS.grid),
  /** Объекты, включая героя (ровно один kind: 'hero'). Порядок — порядок обработки, он часть детерминизма. */
  objects: z.array(objectSchema).min(1).max(V6_LIMITS.objects),
  walk: walkSchema.optional(),
});

/** Событие, на которое отвечает правило. Субъект события — объект, с которым оно случилось. */
export const eventSchema = z.discriminatedUnion('on', [
  /** Каждые every тактов, субъект — каждый объект видов kinds. */
  z.strictObject({ on: z.literal('tick'), every: small(1, 600), kinds }),
  /** Каждый такт, пока палец держит героя над объектом видов kinds. */
  z.strictObject({ on: z.literal('hold'), kinds }),
  /** Герой оказался над объектом (такт входа). */
  z.strictObject({ on: z.literal('enter'), kinds }),
  /** Касание (палец только что опустился) над объектом. */
  z.strictObject({ on: z.literal('tap'), kinds }),
  /** Переменная объекта перешла порог снизу вверх (было < gte, стало ≥ gte). */
  z.strictObject({ on: z.literal('reach'), kinds, var: z.enum(VARS), gte: small(1, V6_LIMITS.value) }),
  /** Объект стал одним из видов kinds. */
  z.strictObject({ on: z.literal('become'), kinds }),
]);
export type V6Event = z.infer<typeof eventSchema>;

const compare = z.enum(['<', '<=', '==', '>=', '>']);
/**
 * Условие на субъект события или на героя: переменная объекта, либо расстояние от субъекта до героя
 * ({ dist: 'hero' }) в шагах с диагональю (max(|dx|, |dy|)): 1 — соседняя клетка, в том числе наискосок.
 */
export const conditionSchema = z.union([
  z.strictObject({ of: z.enum(['self', 'hero']), var: z.enum(VARS), op: compare, value }),
  z.strictObject({ dist: z.literal('hero'), op: compare, value: small(0, V6_LIMITS.grid) }),
]);
export type V6Condition = z.infer<typeof conditionSchema>;

/** Кому адресовано изменение: самому субъекту, герою или соседям субъекта по сетке (4 стороны). */
export const targetSchema = z.strictObject({
  rel: z.enum(['self', 'hero', 'neighbors']),
  kinds: kinds.optional(),
});

export const effectSchema = z.discriminatedUnion('do', [
  // Пошаговая задача. Строка — текущее состояние, столбец — номер кнопки.
  z.strictObject({ do: z.literal('turn'), to: z.strictObject({ rel: z.literal('hero'), kinds: kinds.optional() }),
    var: z.literal('count'), next: z.array(z.array(value).min(2).max(8)).min(1).max(256) }),
  z.strictObject({ do: z.literal('add'), to: targetSchema, var: z.enum(VARS), value: small(-100, 100) }),
  z.strictObject({ do: z.literal('set'), to: targetSchema, var: z.enum(VARS), value }),
  /** Поднять до значения, если меньше (полить «не меньше чем»). Не уменьшает. */
  z.strictObject({ do: z.literal('atLeast'), to: targetSchema, var: z.enum(VARS), value }),
  z.strictObject({ do: z.literal('become'), to: targetSchema, kind: z.enum(KINDS) }),
  /**
   * Шаг объекта (v6.1, только пеший режим): на одну клетку к герою кратчайшим путём по проходимым клеткам,
   * но не в клетку героя и не дальше соседней с ним. Событий не порождает.
   */
  // toward 'away' (v6.1, 14.12) — шаг от героя: отгон стаи положением пастуха (M084). Дописано в перечень, прежние
  // данные с 'hero' валидны как были.
  z.strictObject({ do: z.literal('step'), to: targetSchema, toward: z.enum(['hero', 'away']) }),
]);
export type V6Effect = z.infer<typeof effectSchema>;

export const ruleSchema = z.strictObject({
  id,
  when: eventSchema,
  if: z.array(conditionSchema).max(V6_LIMITS.conditions).optional(),
  then: z.array(effectSchema).min(1).max(V6_LIMITS.effects),
});
export type V6Rule = z.infer<typeof ruleSchema>;

export const goalSchema = z.discriminatedUnion('type', [
  /** Одновременно atLeast объектов вида kind. */
  z.strictObject({ type: z.literal('count'), kind: z.enum(KINDS), atLeast: small(1, V6_LIMITS.objects) }),
  /** Герой добрался до объекта вида kind. */
  z.strictObject({ type: z.literal('reach'), kind: z.enum(KINDS) }),
  /** Гонка: добраться до kind раньше соперника (3D-остров; серверная проверка финиша — §1.7). */
  z.strictObject({ type: z.literal('race'), kind: z.enum(KINDS), rivalTicks: small(10, V6_LIMITS.ticks) }),
  /** Поиск источника сигнала (звук + видимый аналог). */
  z.strictObject({ type: z.literal('explore'), kind: z.enum(KINDS) }),
  /** Свободная игра: победы нет, есть сохранение, отмена и выход из тупика. */
  z.strictObject({ type: z.literal('free') }),
]);

export const presentationSchema = z.strictObject({
  /** Optional 16×16 indexed raster: appearance only, never physics or model input. */
  heroArt: heroRaster.optional(),
  hero: z.string().regex(/^[a-z][a-z-]{1,39}$/),
  title: z.string().trim().min(1).max(44).regex(/^[\p{L}\d«»!,.\- ]+$/u),
  camera: z.enum(['top', 'side', 'behind']),
  /** Подписи к видам объектов (короткие, из словаря сервера). */
  hints: z.array(z.string().trim().min(1).max(80)).max(6).optional(),
  sound: z.boolean().optional(),
  /** «Тот же уровень, но ночью»: только отображение, уровень и правила не меняются. */
  time: z.enum(['day', 'night']).optional(),
  /** Как называть виды в этой игре (v6.1): «source» → «кафе», «почта» или «сеть с рыбками». Только отображение. */
  names: z.partialRecord(z.enum(KINDS), z.string().trim().min(1).max(24).regex(/^[\p{L}\d ,\-]+$/u)).optional(),
});

export const revisionSchema = z.strictObject({
  /** Родительская версия (id черновика) — правка словами создаёт новую, прежняя не меняется. */
  parent: z.string().uuid().nullable(),
  /** v6.0 — прежние игры; v6.1 — игры с пешим перемещением и общими компонентами. Опубликованное v6.0 не меняется. */
  engine: z.enum(['v6.0', 'v6.1']),
  seed: small(0, 2 ** 31 - 1),
  /** Какая правка породила версию (ключ правки, не фраза ребёнка). */
  edit: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/).nullable(),
});

export const gameV6Schema = z.strictObject({
  version: z.literal(6),
  intent: intentSchema,
  controls: controlsSchema,
  world: worldSchema,
  rules: z.array(ruleSchema).max(V6_LIMITS.rules),
  goal: goalSchema,
  difficulty: z.enum(['easy', 'hard']).optional(),
  stages: z.array(id).min(2).max(3).optional(),
  limit: z.discriminatedUnion('by', [
    z.strictObject({ by: z.literal('ticks'), max: small(1, V6_LIMITS.ticks) }),
    z.strictObject({ by: z.literal('moves'), max: small(1, 100) }),
  ]).optional(),
  presentation: presentationSchema,
  revision: revisionSchema,
});
export type GameV6 = z.infer<typeof gameV6Schema>;
export type Goal = GameV6['goal'];

export class V6Error extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Какие события может породить изменение: для статической проверки цепочек. */
function produces(e: V6Effect, listener: V6Event): boolean {
  if (listener.on === 'become') return e.do === 'become' && listener.kinds.includes(e.kind);
  if (e.do === 'step') return false;
  if (listener.on !== 'reach' || e.do === 'become' || e.var !== listener.var) return false;
  // set/atLeast со значением ниже порога порог не пересечёт; add с отрицательным значением — тоже.
  if (e.do === 'turn') return e.next.some((row) => row.some((n) => n >= listener.gte));
  if (e.do === 'add') return e.value > 0;
  return e.value >= listener.gte;
}

/**
 * Смысловая проверка поверх схемы: один герой, уникальные id, объекты в пределах сетки и без наложений,
 * цель достижима по видам, запреты из intent не нарушены, граф «правило → правило» без циклов и не длиннее chain.
 */
export function validateV6(input: unknown): GameV6 {
  const parsed = gameV6Schema.safeParse(input);
  if (!parsed.success) throw new V6Error('schema', parsed.error.issues.map((i) => i.path.join('.') + ': ' + i.message).slice(0, 4).join('; '));
  const g = parsed.data;
  const { objects, w, h } = g.world;
  if (objects.filter((o) => o.kind === 'hero').length !== 1) throw new V6Error('hero', 'нужен ровно один герой');
  if (new Set(objects.map((o) => o.id)).size !== objects.length) throw new V6Error('ids', 'повтор id объекта');
  const cells = new Set<number>();
  for (const o of objects) {
    if (o.x >= w || o.y >= h) throw new V6Error('bounds', o.id + ' вне поля');
    if (o.kind === 'hero') continue;
    const c = o.y * w + o.x;
    if (cells.has(c)) throw new V6Error('overlap', 'два объекта в одной клетке');
    cells.add(c);
  }
  if (new Set(g.rules.map((r) => r.id)).size !== g.rules.length) throw new V6Error('ids', 'повтор id правила');
  const steps = g.rules.some((r) => r.then.some((e) => e.do === 'step'));
  for (const r of g.rules) for (const e of r.then) if (e.do === 'turn') {
    if (r.when.on !== 'tap' || g.world.walk || g.revision.engine !== 'v6.1' ||
        e.next.some((row) => row.length !== w || row.some((n) => n !== V6_LIMITS.value && n >= e.next.length)))
      throw new V6Error('turn', 'ошибка в таблице ходов');
  }
  if (steps && !g.world.walk) throw new V6Error('walk', 'шаги объектов — только в пешем режиме');
  const v61 = g.world.walk !== undefined || g.presentation.names !== undefined || steps;
  if (v61 && g.revision.engine !== 'v6.1') throw new V6Error('engine', 'пешее перемещение и имена видов — только в v6.1');
  if (g.world.walk) {
    const solid = new Set(g.world.walk.solid);
    if (solid.has('hero')) throw new V6Error('walk', 'герой не может быть препятствием');
    const h = objects.find((o) => o.kind === 'hero')!;
    if (objects.some((o) => o.kind !== 'hero' && o.x === h.x && o.y === h.y && solid.has(o.kind))) throw new V6Error('walk', 'герой стоит в препятствии');
  }
  const f = new Set(g.intent.forbidden);
  if (g.difficulty && (g.world.dim !== '2d' || g.world.walk || !g.rules.some(r => r.then.some(e => e.do === 'turn')) ||
      g.difficulty === 'hard' && g.limit?.by !== 'moves' || g.difficulty === 'easy' && g.limit))
    throw new V6Error('difficulty', 'профиль подходит только пошаговой задаче');
  if (g.limit && (g.world.dim !== '2d' || g.goal.type === 'free' || f.has('lose') ||
      (g.limit.by === 'ticks' ? f.has('timer') : g.world.walk || !g.stages && !g.rules.some(r => r.then.some(e => e.do === 'turn')))))
    throw new V6Error('limit', 'этой игре не подходит такое ограничение');
  if (g.stages && (g.world.dim !== '2d' || !g.rules.some(r => r.then.some(e => e.do === 'turn'))))
    throw new V6Error('stages', 'этапам нужна пошаговая игра');
  // Ограничение по времени в v6 бывает только у гонки: «без таймера» и «никого не догонять» исключают её.
  if ((f.has('race') || f.has('chase') || f.has('timer')) && g.goal.type === 'race') throw new V6Error('forbidden', 'ребёнок просил без гонки и таймера');
  if (f.has('race') && g.intent.actions.includes('race')) throw new V6Error('forbidden', 'гонка и запрет гонки одновременно');
  if (g.world.dim === '2d' && (g.goal.type === 'race' || g.goal.type === 'explore'))
    throw new V6Error('goal', 'гонка и поиск — только в 3D-мире');
  if (g.goal.type === 'count' || g.goal.type === 'reach' || g.goal.type === 'explore') {
    const want = g.goal.kind;
    const can = objects.some((o) => o.kind === want) || g.rules.some((r) => r.then.some((e) => e.do === 'become' && e.kind === want));
    if (!can) throw new V6Error('goal', 'цели нет на поле и её нельзя получить правилами');
  }
  // Граф реакций: ребро a → b, если изменение из a может вызвать событие b. Корни — tick, hold, enter, tap.
  const next = g.rules.map((a) => g.rules.flatMap((b, j) => (a.then.some((e) => produces(e, b.when)) ? [j] : [])));
  const state = g.rules.map(() => 0); // 0 — не был, 1 — в стеке, 2 — готово
  const depth = g.rules.map(() => 1);
  const visit = (i: number): number => {
    if (state[i] === 1) throw new V6Error('cycle', 'правило «' + g.rules[i].id + '» может вызывать само себя по кругу');
    if (state[i] === 2) return depth[i];
    state[i] = 1;
    depth[i] = 1 + Math.max(0, ...next[i].map(visit));
    state[i] = 2;
    return depth[i];
  };
  for (let i = 0; i < g.rules.length; i++) {
    if (visit(i) > V6_LIMITS.chain) throw new V6Error('chain', 'цепочка реакций длиннее ' + V6_LIMITS.chain);
  }
  return g;
}

/** Мягкая проверка для разбора хранимых данных. */
export function parseV6(input: unknown): GameV6 | undefined {
  try {
    return validateV6(input);
  } catch {
    return undefined;
  }
}
