import { TICK_MS, V6_LIMITS, validateV6, type GameV6, type Kind, type V6Rule } from './contract.ts';
import { disagreement } from '../mechanics/guidance.ts';
import { puzzleSequence, puzzleStages, withDifficulty } from '../mechanics/puzzles.ts';
import { ruleReplay, type Certificate } from './quality.ts';
import type { SimState } from './sim.ts';

const number = '(\\d{1,3}|один|одно|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)(?![а-я0-9])';
const numerals = ['один одно одну', 'два две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять'];
const count = (value: string) => /^\d+$/.test(value) ? Number(value) : numerals.findIndex(n => n.split(' ').includes(value)) + 1;
const kinds: readonly [RegExp, Kind][] = [
  [/^(?:льд|лед)/, 'ice'], [/^вод/, 'water'], [/^кам/, 'stone'], [/^мост/, 'bridge'],
  [/^(?:фонар|маяк)/, 'beacon'], [/^цвет/, 'flower'], [/^флаг/, 'flag'],
];
const kind = (word: string) => kinds.find(([re]) => re.test(word))?.[1];
const quantity = new RegExp('(?:для победы|чтобы победить|нужно|цель)\\s*(?:[:—-]\\s*)?(?:[а-я]+\\s+){0,3}?' + number + '(?:\\s+([а-я]+))?');
const budget = new RegExp('(?:за|не больше|не более|лимит|осталось)\\s+' + number + '\\s+(ход[а-я]*|секунд[а-я]*|минут[а-я]*)');
const changeOn = /(?:когда|при)\s+(касани[а-я]*|вход[а-я]*)\s+(?:на\s+|к\s+)?([а-я]+)\s*,?\s*(?:он[а-я]?\s+)?(?:станов[а-я]*|превращ[а-я]*)\s+в\s+([а-я]+)$/;

export function ruleOptions(game: GameV6): string[] {
  const options = game.world.walk ? ['Герой ходит быстрее', 'Герой ходит медленнее'] : [];
  if (game.goal.type === 'count' && game.goal.atLeast > 1) {
    const target = game.goal.kind === 'served' ? 'заказа' : game.goal.kind === 'friend' ? 'малыша' : undefined;
    if (target) options.push('Для победы нужно ' + (game.goal.atLeast - 1) + ' ' + target);
  }
  if (!game.intent.forbidden.includes('lose')) {
    if (puzzleStages(game).length && !game.difficulty) options.push('Пройти за 20 ходов');
    if (game.world.walk && !game.intent.forbidden.includes('timer')) options.push('Пройти за 2 минуты');
  }
  const stages = puzzleStages(game);
  if (stages.length && (!game.limit || game.difficulty)) {
    if (game.difficulty !== 'easy') options.push('Сделать легче');
    if (game.difficulty) options.push('Обычная сложность');
    if (game.difficulty !== 'hard' && !game.intent.forbidden.includes('lose')) options.push('Сделать сложнее');
  }
  return options;
}

export function changeRule(base: GameV6, parent: string, text: string): GameV6 | undefined {
  if (base.world.dim !== '2d' || base.goal.type === 'free' || /(?<![а-я])(?:не|без)\s+(?!больше|более)/.test(text.toLowerCase())) return;
  const t = text.toLowerCase().replace(/ё/g, 'е').trim().replace(/[.!?]+$/, '');
  if (!base.limit || base.difficulty) {
    if (/^(?:(?:сделай|сделать|хочу) )?(?:легче|попроще|проще|легк(?:ий|ая) (?:уровень|режим|сложность))$/.test(t))
      return withDifficulty(base, 'easy', parent);
    if (/^(?:(?:сделай|сделать|хочу) )?(?:сложнее|труднее|посложнее|сложн(?:ый|ая) (?:уровень|режим|сложность))$/.test(t))
      return withDifficulty(base, 'hard', parent);
    if (/^(?:верни |вернуть )?(?:обычн|нормальн)(?:ую|ая|ый) (?:сложность|уровень|режим)$/.test(t))
      return withDifficulty(base, 'normal', parent);
  }
  const update = (patch: Partial<GameV6>, edit: string) => validateV6({ ...base, ...patch, revision: { ...base.revision, parent, edit } });
  const timing = t.match(budget);
  const wanted = t.match(quantity);
  const event = t.match(changeOn);
  const faster = /быстрее|ускор/.test(t), slower = /медленнее|замедл/.test(t);
  const speed = faster !== slower && /геро|движен|скорост|ходит|бежит|ходьб/.test(t);
  const goalChange = wanted && (!timing || wanted.index !== undefined && timing.index !== undefined &&
    wanted.index + wanted[0].length <= timing.index);
  if ([timing, goalChange, event, speed].filter(Boolean).length !== 1) return;
  if (timing) {
    if (base.difficulty) return;
    const n = count(timing[1]);
    const by = timing[2].startsWith('ход') ? 'moves' as const : 'ticks' as const;
    const max = by === 'moves' ? n : n * (timing[2].startsWith('минут') ? 60 : 1) * 1000 / TICK_MS;
    if (!max || max > (by === 'moves' ? 100 : V6_LIMITS.ticks) || (by === 'moves' && !puzzleStages(base).length) ||
        (by === 'ticks' && !base.world.walk) || base.intent.forbidden.includes('lose') ||
        (by === 'ticks' && base.intent.forbidden.includes('timer'))) return;
    return update({ limit: { by, max } }, 'rule-limit');
  }
  const walking = base.world.walk;
  if (walking && speed) {
    const every = walking.every + (faster ? -1 : 1);
    if (every < 1 || every > 10) return;
    return update({ world: { ...base.world, walk: { ...walking, every } } }, 'rule-speed');
  }
  if (goalChange && wanted && base.goal.type === 'count' && !puzzleStages(base).length) {
    const atLeast = count(wanted[1]);
    const word = wanted[2];
    const target = word && (kind(word) ?? (/заказ/.test(word) ? 'served' : /детеныш|друз|малыш/.test(word) ? 'friend' : undefined));
    if (!atLeast || atLeast > V6_LIMITS.objects || (word && target !== base.goal.kind)) return;
    return update({ goal: { ...base.goal, atLeast } }, 'rule-quantity');
  }
  if (event) {
    const [from, to] = [kind(event[2]), kind(event[3])];
    if (!from || !to || from === to || !base.world.objects.some(o => o.kind === from) || puzzleStages(base).length) return;
    const rule: V6Rule = { id: 'author-event', when: { on: event[1].startsWith('вход') ? 'enter' : 'tap', kinds: [from] },
      then: [{ do: 'become', to: { rel: 'self' }, kind: to }] };
    const rules = base.rules.filter(r => r.id !== rule.id);
    if (rules.length >= V6_LIMITS.rules) return;
    return update({ rules: [...rules, rule] }, 'rule-event');
  }
}

export function replayRuleChange(before: GameV6, after: GameV6, a?: Certificate, b?: Certificate) {
  const limit = after.limit ?? before.limit;
  const waiting: Certificate | undefined = limit?.by === 'ticks'
    ? { trajectory: [], segments: [{ from: 0, cell: null, down: false }], ticks: Math.max(after.limit?.max ?? 0, before.limit?.max ?? 0) }
    : limit?.by === 'moves'
      ? { trajectory: Array.from({ length: Math.max(after.limit?.max ?? 0, before.limit?.max ?? 0) }, () => ({ cell: 0, ticks: -1 })), ticks: 0 }
      : undefined;
  const left = puzzleSequence(puzzleStages(before)), right = puzzleSequence(puzzleStages(after));
  const changedLevel = left && right && before.difficulty !== after.difficulty;
  const path = changedLevel ? disagreement(left.table, right.table) : undefined;
  const wrong = path && { trajectory: path.map(cell => ({ cell, ticks: -1 })), ticks: 0 };
  const repeats = changedLevel && waiting ? Array.from({ length: left.width }, (_, cell) => ({
    trajectory: waiting.trajectory.map((m, i) => ({ ...m, cell: (cell + i) % left.width })), ticks: 0,
  })) : [];
  // В задаче на память тот же ход может скрыть подсказку, сохранив сам граф.
  return ruleReplay(before, after, [a, b, wrong, waiting, ...repeats], left && right ? (oldState, newState) => {
    const oldIndex = oldState.objects[oldState.heroIndex].vars.count ?? 0;
    const newIndex = newState.objects[newState.heroIndex].vars.count ?? 0;
    return oldIndex > 0 && !oldState.won && !newState.won &&
      left.states[oldIndex]?.label !== right.states[newIndex]?.label;
  } : undefined);
}

export function ruleState(game: GameV6, state: SimState): string {
  if (state.won) return 'Победа';
  if (state.error === 'limit') return game.limit?.by === 'moves' ? 'Ходы закончились' : 'Время вышло';
  const puzzles = puzzleStages(game);
  if (puzzles.length) {
    const index = state.objects[state.heroIndex].vars.count ?? 0;
    return puzzleSequence(puzzles)?.states[index]?.label ?? 'Задача продолжается';
  }
  const names: Partial<Record<Kind, string>> = { ice: 'лёд', water: 'вода', stone: 'камень', bridge: 'мост', beacon: 'маяк', flower: 'цветок', flag: 'финиш' };
  const changes = state.objects.flatMap((o, i) => o.kind === game.world.objects[i].kind ? [] : [game.presentation.names?.[o.kind] ?? names[o.kind] ?? o.kind]);
  const goal = game.goal;
  const progress = goal.type === 'count' ? '\nВыполнено ' + state.objects.filter(o => o.kind === goal.kind).length + ' из ' + goal.atLeast : '';
  return ['Герой на клетке ' + (state.hero % game.world.w + 1) + ', ' + (Math.floor(state.hero / game.world.w) + 1),
    changes.length ? 'на карте: ' + changes.join(', ') : ''].filter(Boolean).join('\n') + progress;
}
