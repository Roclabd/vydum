import { isLanternGame, lanternGrid } from './lanterns.ts';
import type { GameV6 } from './contract.ts';
import { TICKS_PER_CELL, editWorld } from './island.ts';
import { startState, tick, type SimState } from './sim.ts';
import { puzzleStages } from '../mechanics/puzzles.ts';

// Готовая траектория ещё не означает, что клиент умеет её воспроизвести.
// Здесь перечислены только режимы, для которых действительно есть управление.
export function rendererFor(g: GameV6) {
  if (g.world.walk) return 'walk';
  if (puzzleStages(g).length) return 'turn';
  if (g.world.objects.some(o => o.kind === 'post')) return 'mail';
  if (g.intent.promises.some(p => p === 'flowers-grow' || p === 'city-grows')) return 'rain';
  if (g.world.dim === '3d' && g.controls.kind === 'fly' &&
      ['explore', 'race', 'free'].includes(g.goal.type)) return 'island';
  if (g.world.dim === '2d' && g.controls.kind === 'tap' && g.goal.type === 'count' &&
      !g.rules.some(r => r.then.some(e => e.do === 'turn')) &&
      (g.rules[0]?.id === 'gen-tap-0' || g.intent.promises.some(p => ['river-turns', 'garden-colors', 'road-from-claps', 'critters-trust',
        'elephant-crosses', 'culprit-found'].includes(p)))) return 'tap';
}

export interface Board {
  game: GameV6;
  state: SimState;
  message: string;
}

export function startBoard(game: GameV6): Board {
  return { game, state: startState(game), message: '' };
}

// Доска отправляет тот же жест, что и серверный сертификат: один такт
// нажатия и один отпускания. События воды не требуют дополнительных кликов.
export function boardMove(board: Board, cell: number | null): Board {
  const { game, state } = board;
  const { w, h } = game.world;
  if (state.won || state.error || cell !== null && (!Number.isInteger(cell) || cell < 0 || cell >= w * h)) return board;
  if (game.world.dim === '2d') {
    const press = cell === null ? state : tick(game, state, { cell, down: true }).state;
    const next = tick(game, press, { cell, down: false }).state;
    return { game, state: next, message: isLanternGame(game) ? lanternGrid(game,next).message : '' };
  }
  if (cell === null) return board;
  // Остров показан как карта сверху. Движение по соседним клеткам, как
  // при проверке distances(..., 'fly'), без телепорта прямо к цели.
  const x = cell % w, y = Math.floor(cell / w);
  const target = state.objects.find(o => o.kind !== 'hero' && o.x === x && o.y === y);
  const { goal } = game;
  if (goal.type === 'free') {
    if (target && target.kind !== 'bridge') return { ...board, message: 'Выбери пустую клетку над водой.' };
    const result = editWorld(game, target ? { remove: true, x, y } : { build: 'bridge', x, y }, null);
    return result.ok ? { ...startBoard(result.game), message: target ? 'Мост убран.' : 'Мост готов.' } :
      { ...board, message: 'Здесь мост соединяет острова. Попробуй другую клетку.' };
  }
  const hero = state.objects[state.heroIndex];
  if (target?.kind === 'rock' || Math.abs(hero.x - x) + Math.abs(hero.y - y) !== 1)
    return { ...board, message: 'Лети по одной клетке вверх, вниз или в сторону.' };
  const next = structuredClone(state);
  Object.assign(next.objects[next.heroIndex], { x, y });
  next.hero = cell;
  next.tick += TICKS_PER_CELL.fly;
  next.won = (goal.type === 'race' || goal.type === 'explore') && target?.kind === goal.kind;
  if (goal.type === 'race' && next.tick >= goal.rivalTicks) {
    next.error = 'limit';
    next.won = false;
  }
  return { game, state: next, message: '' };
}
