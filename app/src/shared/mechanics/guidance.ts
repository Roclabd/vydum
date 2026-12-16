import { WIN, turnRules } from './turns.ts';
import type { Puzzle } from './puzzles.ts';

// Кратчайшее расстояние до победы для каждого состояния, включая возврат
// после ошибки. Не предполагаем, что номера вершин растут к цели.
export function guide(next: readonly number[][]) {
  const sources = new Map<number, number[]>();
  next.forEach((row, i) => row.forEach(j => {
    if (!sources.has(j)) sources.set(j, []);
    sources.get(j)!.push(i);
  }));
  const distance = new Map([[WIN, 0]]);
  const queue = [WIN];
  for (const j of queue) for (const i of sources.get(j) ?? []) {
    if (distance.has(i)) continue;
    distance.set(i, distance.get(j)! + 1);
    queue.push(i);
  }
  const left = (state: number) => distance.get(state) ?? Infinity;
  function advice(state: number, movesLeft = Infinity) {
    if (!Number.isFinite(left(state)) || state === WIN || left(state) > movesLeft) return;
    const button = next[state]?.findIndex(target => left(target) === left(state) - 1);
    if (button !== undefined && button >= 0) return button;
  }
  return { left, advice };
}

// Мягкий режим не подставляет выигрышный ход. Ошибочная кнопка
// не сбрасывает уже пройденный путь. Каждый следующий шаг делает ребёнок.
export function gentle(task: Puzzle): Puzzle {
  const { left } = guide(task.next);
  const next = task.next.map((row, i) => row.map(j => left(j) > left(i) ? i : j));
  // У ворот нет сброса прогресса. В лёгком варианте первая находка — пара.
  const bonus = task.id === 'turn-stars';
  if (bonus) next[0][0] = task.next[task.next[0][0]][0];
  // Some condition games already retain progress after a blocked attempt.
  // An extra state displays advice without weakening the requested condition.
  if (task.easyHint && next.length < 256 && JSON.stringify(next) === JSON.stringify(task.next)) {
    const button = next[0].findIndex(j => j !== WIN && next[j]);
    if (button >= 0) {
      const state = next[0][button];
      const extra = next.length;
      next.push([...next[state]]);
      next[0][button] = extra;
      return {...task, next, labels:[...task.labels,task.labels[state]+'\n'+task.easyHint],
        states:[...task.states,task.states[state]], rules:()=>turnRules(task.id,next)};
    }
  }
  return { ...task, next, rules: () => turnRules(task.id, next),
    ...(bonus ? { hint: 'Собери три звезды. За первый ход получишь сразу две!' } : {}) };
}

// Для прогноза проверяем общий ввод до первого различающегося перехода.
// Сравниваем только варианты одного уровня: один и тот же индекс = одна сцена.
export function disagreement(a: readonly number[][], b: readonly number[][]) {
  const paths = new Map<number, number[]>([[0, []]]);
  for (const [i, path] of paths) {
    if (!a[i] || !b[i]) continue;
    for (const [button, to] of a[i].entries()) {
      if (to !== b[i][button]) return [...path, button];
      if (to !== WIN && !paths.has(to)) paths.set(to, [...path, button]);
    }
  }
}

// Смотрим только на введённые ходы текущей партии. Отмена и перезапуск
// меняют историю, поэтому не нужны счётчики вне неё.
export function hintAfterStruggle(plan: ReturnType<typeof guide>, history: readonly number[], budget?: number) {
  if (!history.length) return;
  let best = plan.left(history[0]), mistakes = 0;
  for (let i = 1; i < history.length; i++) {
    const current = plan.left(history[i]);
    if (current < best) { best = current; mistakes = 0; }
    else if (current >= plan.left(history[i - 1])) mistakes++;
  }
  if (mistakes < 2) return;
  const state = history[history.length - 1];
  return plan.advice(state, budget === undefined ? Infinity : budget - history.length + 1);
}
