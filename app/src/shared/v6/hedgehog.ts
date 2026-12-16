import { gateText } from '../mechanics/conditions.ts';
import { validateV6, type GameV6, type Kind, type V6Object } from './contract.ts';
import { STARTER_CARDS } from './starter-card-list.ts';
import { certifyV6, type Certificate, type RuleReplay } from './quality.ts';
import { run } from './sim.ts';

export const HEDGEHOG_CARD = STARTER_CARDS.find(card => card.id === 'hedgehog')!;

export type FireflyCount = 2 | 3 | 4;
const tile = (id: string, kind: Kind, x: number, y: number): V6Object => ({ id, kind, x, y });
const fourth = (n: FireflyCount) => n === 4 ? [tile('fly-4', 'star', 4, 4)] : [];
const required = (n: FireflyCount) => ({ of: 'hero', var: 'count', op: '>=', value: n } as const);
const hints = (n: FireflyCount, trail = true) => [
  trail ? 'Коснись светлячка. Первый откроет короткую тропу на своей стороне.'
    : 'Коснись светлячка. Герой подойдёт за ним в обход кустов.',
  'Собери ' + n + ' светлячка. Клетка откроется сама, и ёжик побежит в норку.',
  'Успей за полторы минуты.',
];

export function hedgehogGame(need: FireflyCount = 3): GameV6 {
  if (need !== 2 && need !== 3 && need !== 4) throw new RangeError('Нужно от двух до четырёх светлячков');
  // Один проход к ёжику. Из любой точки сбора дорога из клетки идёт через
  // норку. Соседнее дерево касается только норки и непроходимого куста:
  // правило «дома» не может зачесть ни сбор ключей, ни один выход из клетки.
  const objects = [
    tile('hero', 'hero', 2, 4),
    tile('hedgehog', 'baby', 0, 0), tile('cage', 'rock', 1, 0),
    tile('burrow', 'house', 3, 0), tile('oak', 'tree', 4, 0),
    ...[0, 1, 2, 4].map(x => tile('hedge-' + x, 'wall', x, 1)),
    tile('hedge-left', 'shade', 1, 3), tile('hedge-right', 'shade', 3, 3),
    tile('fly-1', 'star', 0, 4), tile('fly-2', 'star', 0, 2), tile('fly-3', 'star', 4, 2),
    ...fourth(need),
  ];
  const enough = required(need);
  return validateV6({
    version: 6,
    revision: { engine: 'v6.1', parent: null, edit: null, seed: 1 },
    intent: { role: 'dragon', actions: ['search', 'care'], forbidden: [], promises: [] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: 5, h: 5, objects, walk: { solid: ['star', 'wall', 'tree', 'rock', 'shade'], every: 2 } },
    // Порог замка M135 из gate.ts, но вместо второй кнопки — проверка
    // сразу после подбора. Каждая звёздочка при касании тратится навсегда.
    rules: [
      { id: 'catch-firefly', when: { on: 'tap', kinds: ['star'] }, then: [
        { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 },
        { do: 'become', to: { rel: 'self' }, kind: 'served' },
      ] },
      // В момент поимки рядом ровно один из двух нижних кустов. Флаг light
      // не даёт открыть другой проход, если с тем же огоньком сменить сторону.
      { id: 'firefly-trail', when: { on: 'tick', kinds: ['shade'], every: 1 },
        if: [
          { of: 'hero', var: 'count', op: '==', value: 1 },
          { of: 'hero', var: 'light', op: '==', value: 0 },
          { dist: 'hero', op: '<=', value: 1 },
        ], then: [
          { do: 'become', to: { rel: 'self' }, kind: 'bridge' },
          { do: 'set', to: { rel: 'hero' }, var: 'light', value: 1 },
        ] },
      { id: 'hedgehog-open', when: { on: 'tick', kinds: ['rock'], every: 1 },
        if: [enough],
        then: [{ do: 'become', to: { rel: 'self' }, kind: 'bridge' }] },
      { id: 'follow', when: { on: 'tick', kinds: ['baby'], every: 1 }, if: [enough],
        then: [{ do: 'step', to: { rel: 'self' }, toward: 'hero' }] },
      { id: 'hedgehog-home', when: { on: 'tick', kinds: ['tree'], every: 1 }, if: [enough],
        then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['baby'] }, kind: 'friend' }] },
    ],
    goal: { type: 'count', kind: 'friend', atLeast: 1 },
    limit: { by: 'ticks', max: 900 },
    presentation: {
      title: HEDGEHOG_CARD.title, hero: 'dragon', camera: 'top', sound: true, hints: hints(need),
      names: { baby: 'Ёжик', friend: 'Ёжик в норке', star: 'Светлячок', served: 'Светлячок пойман',
        wall: 'Куст', shade: 'Куст с тайной тропой', rock: 'Замок', bridge: 'Проход открыт', house: 'Норка', tree: 'Дуб' },
    },
  });
}

const threshold = (game: GameV6) => game.rules.find(r => r.id === 'hedgehog-open')?.if?.[0]?.value;

export function editHedgehog(game: GameV6, text: string, parent: string | null = null): GameV6 | undefined {
  const current = threshold(game);
  if (!current || !game.world.walk) return;
  const phrase = gateText(text)
    .replace(/^(?:(?:а|ну|теперь|давай|снова|опять|пусть|пожалуйста|мне|нам) )+/u, '')
    .replace(/^(?:для (?:клетки|замка) )?(?:(?:хватит|достаточно|нужно|надо|нужны|понадобится|сделай|будет) )?/u, '')
    .replace(/^(?:клетка (?:сама )?откроется (?:после|от) |(?:только |всего )?(?:собрать |поймать )?)/u, '')
    .replace(/ (?:хватит|достаточно|пожалуйста)$/u, '');
  const match = /^(2|два|двух|пара|пары|3|три|трех|4|четыре|четырех) светлячк(?:а|ов)$/u.exec(phrase);
  if (!match) return;
  const need = /^(?:2|два|двух|пар[аы])$/u.test(match[1]) ? 2 : /^(?:3|три|трех)$/u.test(match[1]) ? 3 : 4;
  if (need === current) return;
  // Меняем только порог и четвёртого светлячка. У старых игр и их копий
  // оба куста остаются стенами: новая тропа не должна менять старый маршрут.
  const objects = [...game.world.objects.filter(o => o.id !== 'fly-4'), ...fourth(need)];
  const rules = game.rules.map(r => ['hedgehog-open', 'follow', 'hedgehog-home'].includes(r.id)
    ? { ...r, if: [required(need)] } : r);
  return validateV6({
    ...game,
    rules, world: { ...game.world, objects },
    revision: { ...game.revision, parent, edit: 'rule-fireflies-' + need },
    presentation: { ...game.presentation, hints: hints(need, rules.some(r => r.id === 'firefly-trail')) },
  });
}

// Четвёртый светлячок виден уже на старте, но само его появление ещё не
// доказывает изменения исхода. Повторяем до победы на меньшем пороге.
export function hedgehogReplay(before: GameV6, after: GameV6, a?: Certificate, b?: Certificate): RuleReplay | undefined {
  const x = threshold(before), y = threshold(after);
  if (!x || !y || x === y) return;
  const proof = x < y ? a ?? certifyV6(before) : b ?? certifyV6(after);
  if (!proof?.segments?.length) return;
  const { segments, ticks } = proof;
  const left = run(before, segments, ticks).state;
  const right = run(after, segments, ticks).state;
  if (left.error || right.error || left.won !== (x < y) || right.won !== (y < x)) return;
  return { segments, ticks, before: left, after: right };
}
