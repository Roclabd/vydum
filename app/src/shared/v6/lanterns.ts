// «Сад ночных фонарей». Обычные данные v6: и касание, и правка, и сброс
// воспроизводятся тем же симулятором при открытии опубликованной копии.
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import type { Macro } from './quality.ts';
import type { SimState } from './sim.ts';

const SIDE = 4;
const CELLS = SIDE * SIDE;
const LIMIT = 12;
const LIFETIME = 3;
const initial = new Set([0, 1, 2, 3, 4, 7]); // арка света
const tapped = { of: 'self', var: 'wet', op: '==', value: 1 } as const;
const reset = { of: 'hero', var: 'count', op: '==', value: LIMIT } as const;
const self = { rel: 'self' } as const;
const hero = { rel: 'hero' } as const;
const touch: V6Rule['when'] = { on: 'tap', kinds: ['star', 'shadow'] };
const all: V6Rule['when'] = { on: 'tick', every: 1, kinds: touch.kinds };
const clock: V6Rule['when'] = { on: 'tick', every: 1, kinds: ['hero'] };
const star: V6Rule['when'] = { on: 'tick', every: 1, kinds: ['star'] };

function lanternRules(fading: boolean): V6Rule[] {
  // Очередь tick выбирает виды ДО хода. Крест помечаем до переключения:
  // каждый из его участников переключается ровно раз, диагонали не затронуты.
  const rules: V6Rule[] = [
    { id: 'gen-tap-0', when: touch, then: [
      { do: 'set', to: self, var: 'wet', value: 1 },
      { do: 'set', to: { rel: 'neighbors' }, var: 'wet', value: 1 },
      { do: 'set', to: hero, var: 'sound', value: 1 },
    ] },
    // Сброс — на отпускании после 12-го касания. Победа на последнем
    // нажатии уже зафиксирована движком и не может быть сброшена.
    { id: 'lantern-reset', when: all, if: [reset], then: [
      { do: 'become', to: self, kind: 'shadow' },
      { do: 'set', to: self, var: 'heat', value: 0 },
    ] },
    { id: 'arch', when: all, if: [reset, { of: 'self', var: 'light', op: '==', value: 1 }],
      then: [{ do: 'become', to: self, kind: 'star' }] },
    { id: 'retry', when: clock, if: [reset], then: [
      { do: 'set', to: self, var: 'count', value: 0 },
      { do: 'set', to: self, var: 'water', value: 1 },
    ] },
    { id: 'tap', when: touch, then: [
      { do: 'add', to: hero, var: 'count', value: 1 },
      { do: 'set', to: hero, var: 'water', value: 0 },
    ] },
  ];
  if (fading) rules.push(
    // sound — однократный импульс хода, а не таймер. На отпускании,
    // удержании или паузе возраст не меняется. Стареет только прежний свет.
    { id: 'age', when: star, if: [
      { of: 'hero', var: 'sound', op: '==', value: 1 },
      { of: 'self', var: 'wet', op: '==', value: 0 },
    ], then: [{ do: 'add', to: self, var: 'heat', value: 1 }] },
    { id: 'fade', when: { on: 'reach', kinds: ['star'], var: 'heat', gte: LIFETIME + 1 },
      then: [{ do: 'become', to: self, kind: 'shadow' }] },
  );
  rules.push(
    { id: 'on', when: { on: 'tick', every: 1, kinds: ['shadow'] }, if: [tapped], then: [
      { do: 'become', to: self, kind: 'star' },
      { do: 'set', to: self, var: 'heat', value: 0 },
      { do: 'set', to: self, var: 'wet', value: 0 },
    ] },
    { id: 'off', when: star, if: [tapped], then: [
      { do: 'become', to: self, kind: 'shadow' },
      { do: 'set', to: self, var: 'wet', value: 0 },
    ] },
    { id: 'idle', when: clock, then: [{ do: 'set', to: self, var: 'sound', value: 0 }] },
  );
  return rules;
}

export function lanternGame(fading = false): GameV6 {
  const lamps = Array.from({ length: CELLS }, (_, i) => ({
    id: 'l' + i, x: i % SIDE, y: Math.floor(i / SIDE),
    ...(initial.has(i) ? { kind: 'star', vars: { light: 1 } } : { kind: 'shadow' }),
  }));
  return validateV6({
    version: 6, revision: { engine: 'v6.1', parent: null, edit: fading ? 'lantern-fade' : null, seed: 1 },
    intent: { role: 'cloud', actions: ['light', 'fly'], forbidden: [], promises: [] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: SIDE, h: SIDE, objects: [{ id: 'moth', kind: 'hero', x: 0, y: 1 }, ...lamps] },
    goal: { type: 'count', kind: 'star', atLeast: CELLS }, rules: lanternRules(fading),
    presentation: {
      camera: 'top', time: 'night', title: 'Сад ночных фонарей', hero: 'moth',
      names: { star: 'Горит', shadow: 'Фонарь погашен', hero: 'Мотылёк' },
      hints: [
        'Зажги все фонари за 12 ходов, чтобы мотылёк долетел до домика',
        'Касание меняет фонарь и соседей по четырём сторонам',
        ...(fading ? ['Через три хода свет гаснет. Попробуй сначала погасить всё'] : []),
      ],
    },
  });
}

export function isLanternGame(game: GameV6): boolean {
  return game.rules[1]?.id === 'lantern-reset' && game.world.w === SIDE && game.world.h === SIDE;
}
const fades = (game: GameV6) => game.rules.some(r => r.id === 'fade');

export function lanternEdit(game: GameV6, text: string): GameV6 | undefined {
  if (!isLanternGame(game)) return;
  const s = text.toLowerCase().replace(/ё/gu, 'е').replace(/[,!.?]/gu, ' ').replace(/\s+/gu, ' ').trim();
  // Разрешаем менять порядок слов, но не теряем отрицание, другие
  // сроки или вторую просьбу: остаток после разбора должен быть пуст.
  const parts = s.split(' ').filter(w =>
    !['теперь', 'пусть', 'все', 'будут', 'будет', 'давай', 'пускай', 'пожалуйста'].includes(w)).join(' ');
  const remove = (phrase: string, pattern: RegExp) => phrase.replace(pattern, ' ').replace(/ +/gu, ' ').trim();
  const noun = remove(parts, /(?:^| )(?:фонар(?:и|ики|ь|ик)|свет|лампочки)(?= |$)/u);
  const verb = remove(noun, /(?:^| )(?:(?:по|за)?гас(?:нут|нет|ли|нуть)|(?:по)?тух(?:нут|нет|ли|нуть))(?= |$)/u);
  if (noun === parts || verb === noun) return;
  const fading = /^через (?:3|три) хода$/u.test(verb);
  if ((!fading && verb !== 'не') || fading === fades(game)) return;
  const edited = lanternGame(fading);
  return validateV6({ ...game, rules: edited.rules,
    presentation: { ...game.presentation, hints: edited.presentation.hints },
    revision: { ...game.revision, edit: fading ? 'lantern-fade' : 'lantern-steady' } });
}

// Доказательство строим из самой карты. Перебираем 16 подмножеств
// верхнего ряда. Следующий ряд вынужден: только кнопка под лампой ещё
// может изменить её. Для правки сначала гасим сад, затем покрываем его
// четырьмя крестами. Последний свет вспыхивает, когда первому три хода.
function cross(i: number): number {
  let mask = 1 << i;
  if (i % SIDE) mask |= 1 << (i - 1);
  if (i % SIDE < SIDE - 1) mask |= 1 << (i + 1);
  if (i >= SIDE) mask |= 1 << (i - SIDE);
  if (i < CELLS - SIDE) mask |= 1 << (i + SIDE);
  return mask;
}

function solve(mask: number) {
  let best: number[] | undefined;
  for (let first = 0; first < 1 << SIDE; first++) {
    let board = mask;
    const steps: number[] = [];
    for (let i = 0; i < CELLS; i++) {
      if (!(i < SIDE ? first & (1 << i) : board & (1 << (i - SIDE)))) continue;
      board ^= cross(i);
      steps.push(i);
    }
    if (!board && (!best || steps.length < best.length)) best = steps;
  }
  return best;
}
export function planLanterns(game: GameV6): Macro[] | undefined {
  if (!isLanternGame(game)) return;
  const lit = game.world.objects.reduce((mask, o) =>
    o.kind === 'star' ? mask | (1 << (o.y * SIDE + o.x)) : mask, 0);
  const full = (1 << CELLS) - 1;
  const steps = solve(fades(game) ? lit : lit ^ full);
  if (!steps) return;
  if (fades(game)) {
    const cover = solve(full);
    if (!cover || cover.length > LIFETIME + 1) return;
    steps.push(...cover);
  }
  if (!steps.length || steps.length > LIMIT) return;
  return steps.map(cell => ({ cell, ticks: -1 }));
}

export function lanternGrid(game: GameV6, state: SimState) {
  const vars = state.objects[state.heroIndex].vars;
  const moves = vars.count ?? 0;
  const retry = !!vars.water;
  const lamps = state.objects.filter(o => o.kind !== 'hero').map(o => ({
    x: o.x, y: o.y, cell: o.x + o.y * SIDE, lit: o.kind === 'star',
    age: o.kind === 'star' ? o.vars.heat ?? 0 : 0,
  }));
  const lit = lamps.filter(o => o.lit).length;
  return {
    lamps, lit, moves, retry, limit: LIMIT, fading: fades(game),
    moth: { x: state.won ? SIDE : -1, y: 1 }, home: { x: SIDE, y: 1 },
    flight: state.won ? [4, 5, 6, 7] : [],
    message: state.won ? 'Мотылёк дома!' : retry ? 'Попробуй ещё раз' :
      'Горит: ' + lit + '/16 · Осталось ходов: ' + (LIMIT - moves),
  };
}
