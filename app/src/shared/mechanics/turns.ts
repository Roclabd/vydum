// Конечный граф ходов. В игру попадают только числа, подписи берутся из словаря.
import type { V6Rule } from '../v6/contract.ts';

export const WIN = 1000;
export type State = readonly number[];
export type Step = (state: State, button: number) => State | 'win' | 'retry';
export interface Task {
  catalog: string[];
  cues: RegExp[];
  title: string;
  hint: string;
  /** Optional extra guidance for a puzzle that is already forgiving. */
  easyHint?: string;
  buttons: string[];
  start: State;
  view: (state: State) => string;
  step: Step;
}

export function task(mid: string, cues: RegExp[], title: string, hint: string, buttons: string[],
  start: State, view: Task['view'], step: Step): Task {
  return { catalog: mid.split(' '), cues, title, hint, buttons, start, view, step };
}

// Одна вершина на каждое достижимое состояние. Ошибка не запирает игрока.
export function compile(task: Task) {
  const states: (State | 'retry')[] = [];
  const indices = new Map<string, number>();
  function visit(state: ReturnType<Step>): number {
    if (state === 'win') return WIN;
    const key = JSON.stringify(state);
    const index = indices.get(key);
    if (index !== undefined) return index;
    if (states.length >= 256) throw new Error('Слишком много состояний у задачи «' + task.title + '»');
    indices.set(key, states.length);
    return states.push(state) - 1;
  }
  visit(task.start);
  const next: number[][] = [];
  const labels: string[] = [];
  for (const state of states) {
    labels.push(state === 'retry' ? 'Не получилось. Нажми любую кнопку, чтобы начать заново.' : task.view(state));
    next.push(task.buttons.map((_, b) => state === 'retry' ? 0 : visit(task.step(state, b))));
  }
  return { next, labels, states };
}

export function turnRules(id: string, next: number[][]): V6Rule[] {
  return [
    { id, when: { on: 'tap', kinds: ['stone'] }, then: [{ do: 'turn', to: { rel: 'hero' }, var: 'count', next }] },
    { id: 'finish', when: { on: 'reach', kinds: ['hero'], var: 'count', gte: WIN },
      then: [{ do: 'become', to: { rel: 'neighbors', kinds: ['beacon'] }, kind: 'flag' }] },
  ];
}

// Путь с запасом сил. Числа задают расход на участках, отрицательные — пополнение.
export function route(mid: string, cues: RegExp[], title: string, hint: string, buttons: string[], resource: string,
  capacity: number, roads: number[][]) {
  const cost = (n: number) => n >= 99 ? '×' : n > 0 ? '−' + n : '+' + -n;
  return task(mid, cues, title, hint, buttons, [0, capacity],
    ([i, left]) => resource + ' ' + left + '/' + capacity + '\n' +
      roads.map((r, j) => (j === i ? '▶ ' : j < i ? '✓ ' : '   ') + r.map(cost).join('     ')).join('\n'),
    ([i, left], b) => {
      const after = Math.min(capacity, left - roads[i][b]);
      return after < 0 ? 'retry' : i + 1 === roads.length ? 'win' : [i + 1, after];
    });
}

// Последовательность сигналов. При ошибке начинаем с первого шага.
export function sequence(mid: string, cues: RegExp[], title: string, hint: string, buttons: string[],
  signals: string[], order: number[]) {
  return task(mid, cues, title, hint, buttons, [0], ([i]) => signals[i] + '\n' +
    order.map((_, j) => j < i ? '●' : '○').join(' '),
    ([i], b) => b !== order[i] ? 'retry' : i + 1 === order.length ? 'win' : [i + 1]);
}

// Выключатели с общей цепью. Каждый ход изменяет все связанные разряды.
export function switches(mid: string, cues: RegExp[], title: string, hint: string, buttons: string[],
  masks: number[], target: number, describe: (mask: number) => string) {
  return task(mid, cues, title, hint, buttons, [0], ([mask]) => describe(mask),
    ([mask], b) => (mask ^ masks[b]) === target ? 'win' : [mask ^ masks[b]]);
}

export function dots(n: number, length: number, on = '●', off = '○') {
  return Array.from({ length }, (_, i) => n & (1 << i) ? on : off).join('  ');
}

export const track = (n: number, length: number, marker: string) =>
  Array.from({ length }, (_, i) => i === n ? marker : '·').join(' ');

// Два регулятора с независимыми шагами и общей целью.
export function adjust(mid: string, cues: RegExp[], title: string, hint: string, buttons: string[],
  deltas: number[][], target: number[], describe: (values: State) => string) {
  return task(mid, cues, title, hint, buttons, target.map(() => 0), describe, (values, b) => {
    const changed = values.map((n, i) => n + deltas[b][i]);
    if (changed.some((v, i) => v < 0 || v > target[i])) return 'retry';
    return changed.every((v, i) => v === target[i]) ? 'win' : changed;
  });
}
