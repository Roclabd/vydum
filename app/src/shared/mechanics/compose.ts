// Сборщик игр из общих компонентов (TIM-150, первый сквозной пример). План — данные: мир (карта), тема (как
// называть виды), набор компонентов и цель. Код не знает ни про кафе, ни про рыбок: тема только подписывает виды,
// карта только расставляет их. Результат — обычная игра v6.1, которая проходит validateV6 и общую симуляцию.
import { validateV6, type GameV6, type Kind, type V6Rule } from '../v6/contract.ts';
import { COMPONENTS, ORDER, SERVE_FULL, WINDOW_DAY, WINDOW_NIGHT, type ComponentId } from './components.ts';
import { puzzleStages } from './puzzles.ts';

/**
 * Легенда карт: «.» — земля, «@» — герой, C — станция, G — клиент (цифра после буквы не нужна: сколько ждёт —
 * в плане), «~» — вода на солнце, «s» — вода в тени, T — тень (дерево, облако, скала), «#» — стена,
 * K — склад материала, F — флажок цели, b — детёныш стаи, N — гнездо.
 */
export const LEGEND: Record<string, Kind | 'hero' | null> = {
  '.': null, '@': 'hero', C: 'source', G: 'client', '~': 'water', s: 'water', T: 'shade', '#': 'wall', K: 'stock', F: 'flag', b: 'baby', N: 'house',
};

/** Рельеф — общий для всех игр мира; остальные объекты ставятся, только если они нужны выбранным компонентам или цели. */
const TERRAIN: ReadonlySet<Kind> = new Set(['water', 'shade', 'wall']);

/** Карты общего мира. Одна карта — разные игры: какие клетки «работают», решают компоненты и цель. */
export const MAPS = {
  // Летающие острова — один мир для всех просьб про дракона. Кафе и склад досок слева, гость справа, между ними
  // ручей: прямо — заморозить ручей, в тени деревьев — переправа длиннее, внизу ручей кончается — обход сушей.
  // В правом нижнем углу — островок с флажком за двумя клетками воды: туда без моста не попасть. Детёныши стаи
  // гуляют за ручьём, гнездо — слева.
  islands: [
    '.....~.....',
    '.C@..~...G.',
    '.K..T~.....',
    '.....s..b..',
    '.N...~T..b.',
    '.....~..~~~',
    '......b.~~~',
    '........~~F',
  ],
  // Луг — для отгона стаи (drive). Загон слева за ручьём, две овечки справа, кафе для порций льда. Ручей внизу
  // кончается: овечек можно гнать в обход или по льду напрямую.
  meadow: [
    '....~....',
    '.N..~..C.',
    '....~.b..',
    '....s..@.',
    '....~..b.',
    '.........',
  ],
  // Гавань — для заказов с окнами времени. Слева кафе и гость у причала, справа за ручьём второй гость; внизу ручей
  // кончается — можно обойти сушей. Кто из гостей дневной, а кто ночной, задаёт план (windows), карта одна.
  harbor: [
    '.....~.....',
    '.C@..~...G.',
    '.....~.....',
    '..G..s.....',
    '...........',
  ],
} as const;
export type MapId = keyof typeof MAPS;

export interface Theme {
  hero: string;
  title: string;
  names: Partial<Record<Kind, string>>;
  hints: string[];
}

/** Темы — только слова и облик. Добавление темы не требует кода в симуляции и решателе. */
export const THEMES = {
  cafe: {
    hero: 'dragon', title: 'Кафе дракона на островах',
    names: { source: 'кафе', client: 'гость', served: 'довольный гость', water: 'ручей', ice: 'лёд', shade: 'дерево', stock: 'склад досок', flag: 'флажок' },
    hints: ['Держи палец у кафе — получится порция мороженого', 'Коснись гостя — отдашь порцию', 'Съешь порцию у ручья — он замёрзнет'],
  },
  reef: {
    hero: 'turtle', title: 'Спасение рыбок на рифе',
    names: { source: 'сеть с рыбками', client: 'домик-актиния', served: 'рыбки дома', water: 'сильное течение', ice: 'коралловый мостик', shade: 'скала', stock: 'груда ракушек', flag: 'грот' },
    hints: ['Держи палец у сети — распутаешь рыбку', 'Коснись актинии — отпустишь рыбку домой', 'Отдай рыбку кораллу у течения — вырастет мостик'],
  },
  mail: {
    hero: 'dragon', title: 'Почта в облаках',
    names: { source: 'почта', client: 'облако-адресат', served: 'облако с письмами', water: 'грозовая туча', ice: 'тихая туча', shade: 'тень облака', stock: 'склад бумаги', flag: 'маяк' },
    hints: ['Держи палец у почты — письмо будет готово', 'Коснись облака — отдашь письмо', 'Отдай письмо грозовой туче — она утихнет'],
  },
  builder: {
    hero: 'dragon', title: 'Дракон строит мосты',
    names: { source: 'кафе', client: 'гость', stock: 'склад досок', water: 'ручей', bridge: 'мост', shade: 'дерево', flag: 'флажок' },
    hints: ['Коснись склада — возьмёшь доску', 'Коснись ручья с доской — положишь пролёт', 'Дойди до флажка'],
  },
  // Ледяной мост — та же стройка, но материал — лёд со склада: укладка на воду замораживает её (компонент freeze),
  // поэтому лёд может таять на солнце, а доски — нет. Компоненты: склад + заморозка, без новой симуляции.
  icebuilder: {
    hero: 'dragon', title: 'Ледяной мост',
    names: { stock: 'склад льдин', water: 'ручей', ice: 'ледяной пролёт', shade: 'дерево', flag: 'флажок' },
    hints: ['Коснись склада — возьмёшь льдину', 'Коснись ручья со льдиной — вода замёрзнет', 'Дойди до флажка по льду'],
  },
  // Гавань с дневными и ночными гостями (окна заказа, M063): кафе то же, меняется только, когда гость принимает.
  harbor: {
    hero: 'dragon', title: 'Дневные и ночные гости',
    names: { source: 'кафе', client: 'гость', served: 'довольный гость', water: 'ручей', ice: 'лёд', shade: 'дерево' },
    hints: ['Держи палец у кафе — получится порция', 'Подумай, кого навестить до заката'],
  },
  // Отгон (drive): тот же мир и та же стая, но овцы уходят от дракона — загонять надо, заходя сзади.
  shepherd: {
    hero: 'dragon', title: 'Дракон-пастух',
    names: { baby: 'овечка', friend: 'овечка в загоне', house: 'загон', water: 'ручей', ice: 'лёд', shade: 'дерево' },
    hints: ['Подойди к овечке — она отойдёт от тебя', 'Загони всех в загон', 'Не загоняй её в угол'],
  },
  flock: {
    hero: 'dragon', title: 'Дракон ведёт стаю',
    names: { baby: 'дракончик', friend: 'дракончик дома', house: 'гнездо', water: 'ручей', shade: 'дерево' },
    hints: ['Подойди к дракончику — он пойдёт за тобой', 'Не уходи далеко, иначе он отстанет', 'Приведи всех к гнезду'],
  },
} satisfies Record<string, Theme>;
export type ThemeId = keyof typeof THEMES;

export type PlanGoal = { type: 'serve' } | { type: 'reach' } | { type: 'home' };

export interface Plan {
  map: MapId;
  theme: ThemeId;
  components: ComponentId[];
  goal: PlanGoal;
  /** Сколько ждёт каждый клиент (по порядку на карте). */
  wants?: number[];
  /** Окно каждого клиента для компонента order-window (по порядку на карте); по умолчанию — день. */
  windows?: ('day' | 'night')[];
  /** Материала на складе. */
  stock?: number;
  seed?: number;
  /**
   * Зеркало карты (вариация шаблона по seed): 1 — слева направо, 2 — сверху вниз, 3 — оба. Правила зависят только
   * от соседства клеток, поэтому зеркало сохраняет устройство задачи; проходимость всё равно доказывает решатель.
   * Без поля карта прежняя: старые планы собираются как раньше.
   */
  flip?: 0 | 1 | 2 | 3;
}

/** Карта плана с учётом зеркала. */
export function planRows(plan: Pick<Plan, 'map' | 'flip'>): readonly string[] {
  let rows: string[] = [...MAPS[plan.map]];
  if ((plan.flip ?? 0) & 1) rows = rows.map((r) => [...r].reverse().join(''));
  if ((plan.flip ?? 0) & 2) rows = rows.reverse();
  return rows;
}

export class ComposeError extends Error {
  readonly code: 'unknown' | 'requires' | 'conflict' | 'needs' | 'goal';
  constructor(code: ComposeError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** Проверка набора компонентов до сборки: зависимости, конфликты, нужные виды на карте. */
export function checkComponents(ids: readonly ComponentId[], onMap: ReadonlySet<Kind>): void {
  const set = new Set(ids);
  for (const id of set) {
    const c = COMPONENTS[id];
    if (!c) throw new ComposeError('unknown', 'нет компонента ' + id);
    for (const r of c.requires) if (!set.has(r)) throw new ComposeError('requires', id + ' требует ' + r);
    for (const x of c.conflicts) if (set.has(x)) throw new ComposeError('conflict', id + ' конфликтует с ' + x);
    for (const k of c.needs) if (!onMap.has(k)) throw new ComposeError('needs', id + ': на карте нет «' + k + '»');
  }
}

export function compose(plan: Plan): GameV6 {
  const map = planRows(plan);
  checkComponents(plan.components, new Set([...map.join('')].map((c) => LEGEND[c]).filter((k): k is Kind => !!k && k !== 'hero')));
  const theme: Theme = THEMES[plan.theme];
  const objects: GameV6['world']['objects'] = [];
  let hero: GameV6['world']['objects'][number] | undefined;
  let client = 0, sources = 0, stocks = 0, waters = 0, shades = 0, walls = 0, flags = 0, babies = 0, nests = 0;
  const used = new Set<Kind>([...TERRAIN, ...plan.components.flatMap((id) => COMPONENTS[id].needs), ...(plan.goal.type === 'reach' ? (['flag'] as const) : [])]);
  map.forEach((row, y) => [...row].forEach((ch, x) => {
    const k = LEGEND[ch];
    if (k === undefined) throw new ComposeError('needs', 'неизвестный знак карты ' + ch);
    if (k === null || (k !== 'hero' && !used.has(k))) return;
    if (k === 'hero') { hero = { id: 'hero', kind: 'hero', x, y, vars: { count: 0 } }; return; }
    if (k === 'client') {
      const want = plan.wants?.[client] ?? 1;
      const vars: Record<string, number> = { light: SERVE_FULL - Math.max(1, Math.min(SERVE_FULL, want)) };
      if (plan.components.includes('order-window')) vars.wet = plan.windows?.[client] === 'night' ? WINDOW_NIGHT : WINDOW_DAY;
      objects.push({ id: 'client' + ++client, kind: k, x, y, vars });
    } else if (k === 'source') objects.push({ id: 'source' + ++sources, kind: k, x, y });
    else if (k === 'stock') objects.push({ id: 'stock' + ++stocks, kind: k, x, y, vars: { water: plan.stock ?? 3 } });
    else if (k === 'water') objects.push({ id: 'water' + ++waters, kind: k, x, y, vars: { light: ch === 's' ? 0 : 1 } });
    else if (k === 'shade') objects.push({ id: 'shade' + ++shades, kind: k, x, y });
    else if (k === 'wall') objects.push({ id: 'wall' + ++walls, kind: k, x, y });
    else if (k === 'baby') objects.push({ id: 'baby' + ++babies, kind: k, x, y });
    else if (k === 'house') objects.push({ id: 'nest' + ++nests, kind: k, x, y });
    else objects.push({ id: 'flag' + ++flags, kind: k, x, y });
  }));
  if (!hero) throw new ComposeError('needs', 'на карте нет героя');
  const rules: V6Rule[] = ORDER.filter((id) => plan.components.includes(id)).flatMap((id) => COMPONENTS[id].rules());
  let goal: GameV6['goal'];
  if (plan.goal.type === 'serve') {
    if (!client || !(plan.components.includes('order') || plan.components.includes('order-window'))) throw new ComposeError('goal', 'цель «обслужить» без клиентов и заказа');
    goal = { type: 'count', kind: 'served', atLeast: client };
  } else if (plan.goal.type === 'home') {
    if (!babies || !(plan.components.includes('herd') || plan.components.includes('drive'))) throw new ComposeError('goal', 'цель «привести домой» без стаи');
    goal = { type: 'count', kind: 'friend', atLeast: babies };
  } else {
    if (!flags) throw new ComposeError('goal', 'цель «дойти» без флажка');
    goal = { type: 'reach', kind: 'flag' };
  }
  const actions: GameV6['intent']['actions'] = [];
  if (plan.components.includes('cook')) actions.push('cook');
  if (plan.components.includes('order') || plan.components.includes('order-window')) actions.push('deliver');
  if (plan.components.includes('bridge')) actions.push('build');
  if (plan.components.includes('herd') || plan.components.includes('drive')) actions.push('herd');
  if (!actions.length) actions.push('carry');
  const names = Object.fromEntries(Object.entries(theme.names).filter(([k]) => objects.some((o) => o.kind === k) || rules.some((r) => r.then.some((e) => e.do === 'become' && e.kind === k)) || k === 'served' || (k === 'friend' && babies > 0)));
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions, forbidden: [], promises: [] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: map[0].length, h: map.length, objects: [hero, ...objects], walk: { solid: ['source', 'client', 'served', 'water', 'shade', 'wall', 'stock'], every: 2 } },
    rules,
    goal,
    presentation: { hero: theme.hero, title: theme.title, camera: 'top', hints: [...new Set([...theme.hints, ...plan.components.flatMap((id) => COMPONENTS[id].hint ?? [])])].slice(0, 6), sound: true, names },
    revision: { parent: null, engine: 'v6.1', seed: plan.seed ?? 1, edit: null },
  });
}

/** Какие компоненты собраны в игре (по id правил). Для правок, отчётов и сравнения стратегий. */
export function componentsOf(g: GameV6 | { version: 1 | 2 | 4 | 5 }): ComponentId[] {
  if (g.version !== 6) return [];
  const stages = puzzleStages(g);
  if (stages.length) return stages.map(puzzle => puzzle.id);
  const ids = new Set(g.rules.map((r) => r.id));
  return ORDER.filter((id) => COMPONENTS[id].rules().every((r) => ids.has(r.id)));
}
