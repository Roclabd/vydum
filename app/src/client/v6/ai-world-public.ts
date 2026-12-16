import { compile, advance } from '../../shared/ai-world/engine.ts';
import type { AiDirection, AiState, AiTurn, AiWorldPublication } from './ai-world-api.ts';

// A friend replays only their own inputs on an immutable publication. Never
// trust a saved victory flag or send the author's draft ID to the other player.
export function publicRun({ world, id }: AiWorldPublication, profile?: string) {
  const game = compile(world);
  if ('err' in game) throw new Error('Не удалось открыть карту.');
  const ready = game;
  const slot = profile && 'vydum.ai.public.v1.' + profile + '.' + id;
  const maxSteps = 512;
  const history: AiState[] = [ready.start];
  const state = () => history[history.length - 1];
  let path = '', excess = 0, message = '';

  function move(direction: AiDirection) {
    if (state().end) return;
    const result = advance(ready, state(), direction);
    history.push(result.state);
    message = result.say.join(' ');
    if (history.length > maxSteps + 1) history.shift();
    if (path.length < maxSteps) path += direction;
    else excess++;
  }

  if (slot) {
    try {
      const saved = sessionStorage.getItem(slot);
      if (saved && saved.length <= maxSteps && /^[UDLR]+$/.test(saved)) {
        for (const dir of saved) move(dir as AiDirection);
      }
    } catch { /* Storage is optional; the game also works in memory. */ }
  }

  return {
    get state() { return state(); },
    get canUndo() { return history.length > 1; },
    apply(input: AiTurn) {
      message = '';
      if (input.action === 'move') move(input.direction);
      else if (input.action === 'reset') {
        history.splice(0, history.length, ready.start);
        path = '';
        excess = 0;
      } else if (history.length > 1) {
        history.pop();
        if (excess) excess--;
        else path = path.slice(0, -1);
      }
      if (!slot) return message;
      try {
        if (path && !excess) sessionStorage.setItem(slot, path);
        else sessionStorage.removeItem(slot);
      } catch { /* Continue without restoring on reload. */ }
      return message;
    },
  };
}
