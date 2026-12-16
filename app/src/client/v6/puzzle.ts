import {sound} from '../sound/runtime.ts';
import type { V6Draft, V6Published } from '../../server/db.ts';
import { puzzleShare } from './puzzle-share.ts';
import { puzzlePicture } from './puzzle-picture.ts';
import { startState, tick, type SimState } from '../../shared/v6/sim.ts';
import { puzzleSequence, type Puzzle } from '../../shared/mechanics/puzzles.ts';
import { guide, hintAfterStruggle } from '../../shared/mechanics/guidance.ts';
import { isMemory, memoryButton } from '../../shared/mechanics/memory.ts';
import { notes } from '../../shared/mechanics/workshop.ts';
import { button, link, node } from '../ui.ts';
import { hasWindPostmark, windPostmark, windPostmarkBoard, windPostmarkHint, windPostmarkWin } from './wind-postmark.ts';
import './puzzle.css';

export function mountPuzzle(page: HTMLElement, item: V6Draft | V6Published, puzzles: Puzzle[],
  open: (draft: V6Draft) => void, signedIn: boolean, onWin?: () => void) {
  const game = item.game;
  const { states, table } = puzzleSequence(puzzles)!;
  const postmark = puzzles.length === 1 && hasWindPostmark(puzzles[0].id, puzzles[0].labels[0]);
  const plan = guide(table);
  const positionOf = (state: SimState) => state.objects[state.heroIndex].vars.count ?? 0;
  const slot = 'turn.v1.' + item.id + '.' + puzzles.map(p => p.id).join('.');
  const moves: number[] = [];
  const sceneAt = (state: SimState) => states[positionOf(state)];
  const panel = node('section', undefined, 'turn-game');
  const board = node('div', undefined, 'turn-board');
  const actions = node('div', undefined, 'turn-actions');
  const tools = node('div', undefined, 'turn-actions');
  const count = node('strong');
  const title = node('h1'), hint = node('p');
  board.setAttribute('role', 'status');
  const history: SimState[] = [startState(game)];
  sound.setWorld('puzzle:'+puzzles[0].id);
  function play(tones: number[]) {
    void sound.unlock().then(()=>sound.motif(tones.map((v,i)=>({
      hz:[523,587,659][v],at:i*.45,duration:.33,gain:.12,wave:'sine',
    }))));
  }
  function move(cell: number, restoring = false) {
    const current = history.at(-1)!;
    if (current.won || current.error) return false;
    const puzzle = sceneAt(current)?.puzzle;
    if (!puzzle || !Number.isInteger(cell) || cell < 0 || cell >= puzzle.buttons.length) return false;
    if (isMemory(puzzle.id) && !memoryButton(puzzle.id, puzzle.states[sceneAt(current).index], cell)) return false;
    if (!restoring && puzzle.id === 'turn-melody') play([cell]);
    const press = tick(game, current, { cell, down: true });
    history.push(tick(game, press.state, { cell, down: false }).state);
    moves.push(cell);
    if (!restoring) {
      const latest=history.at(-1)!;
      if (latest.won) { sound.setProgress(1); sound.cue('win'); }
      else if (latest.error) sound.cue('lose');
      render();
    }
    return true;
  }
  // Повторяем только допустимые нажатия. Состояние из хранилища не принимаем.
  try {
    const saved = sessionStorage.getItem(slot);
    if (saved && saved.length <= 2049) {
      const cells: unknown = JSON.parse(saved);
      // Число кнопок меняется от этапа к этапу: проверяем каждое нажатие по текущему состоянию.
      if (Array.isArray(cells) && cells.length <= 512 && !cells.every(cell => move(cell, true))) {
        history.length = 1;
        moves.length = 0;
      }
    }
  } catch { /* Хранилище может быть отключено. */ }
  // Не возвращаем открытый образец ни в этой сцене, ни из следующей. «Сначала» — новая попытка.
  const protectsMemory = () => history.slice(-2).some(s => isMemory((sceneAt(s)?.puzzle ?? puzzles[puzzles.length - 1]).id));
  const undo = button('Отменить ход', 'quiet', () => {
    if (protectsMemory()) return;
    if (history.length > 1) { history.pop(); moves.pop(); }
    render();
  });
  const restart = button('Сначала', 'quiet', () => { history.length = 1; moves.length = 0; render(); });
  const listen = button('Слушать', 'quiet', () => play(notes));
  const tip = node('p', undefined, 'turn-tip');
  tip.setAttribute('aria-live', 'polite');
  let suggestion: string | undefined;
  const showTip = button('Подсказка?', 'quiet', () => {
    if (suggestion === undefined) return;
    tip.textContent = 'Попробуй «' + suggestion + '».';
    showTip.hidden = true;
  });
  tools.append(listen, showTip, undo, restart, link('Новая идея', '/', 'button quiet'));
  const plate = node('div', undefined, 'plate-scene');
  plate.setAttribute('aria-hidden', 'true');
  plate.append(node('div', undefined, 'plate-pad'), node('div', undefined, 'plate-bridge'),
    node('div', undefined, 'plate-robot'), node('div', undefined, 'plate-train'));
  const share = puzzleShare(item, open, signedIn);
  // Новую публикацию открывает победа. Чужая игра или существующая публикация доступны сразу.
  share.hidden = 'parentId' in item && !item.publicationId;
  panel.append(count, title, hint, plate, board, actions, tip, tools, share);
  let shown: Puzzle | undefined;
  let picture: ReturnType<typeof puzzlePicture>;
  const notice = node('p', undefined, 'turn-notice');
  notice.setAttribute('aria-hidden', 'true');
  actions.after(notice);
  let notifiedWin = false;
  page.append(panel);
  function render() {
    const state = history.at(-1)!;
    const scene = sceneAt(state);
    const puzzle = scene?.puzzle ?? puzzles[puzzles.length - 1];
    if (shown !== puzzle) {
      shown = puzzle;
      title.textContent = puzzle.title;
      hint.textContent = puzzle.hint + (postmark ? ' ' + windPostmarkHint : '');
      picture?.element.remove();
      picture = puzzlePicture(puzzle, move);
      if (picture) board.before(picture.element);
      actions.replaceChildren(...puzzle.buttons.map((label, i) => button(label, 'primary', () => move(i))));
    }
    try {
      if (moves.length && moves.length <= 512) sessionStorage.setItem(slot, JSON.stringify(moves));
      else sessionStorage.removeItem(slot);
    } catch { /* Игра остаётся доступной в памяти. */ }
    plate.hidden = puzzle.id !== 'turn-plate';
    if (!plate.hidden) {
      const frame = scene && puzzle.states[scene.index];
      const [lit, passed] = state.won ? [0, 1] : !frame || frame === 'retry' ? [0, 0] : frame;
      plate.classList.toggle('lit', !!lit);
      plate.classList.toggle('passed', !!passed);
    }
    const maxMoves = game.limit?.by === 'moves' ? game.limit.max : undefined;
    const recall = isMemory(puzzle.id);
    if (recall && scene) actions.querySelectorAll('button').forEach((el, i) => {
      el.hidden = !memoryButton(puzzle.id, puzzle.states[scene.index], i);
    });
    const hintMove = state.error || state.won || recall ? undefined : hintAfterStruggle(plan, history.map(positionOf), maxMoves);
    // A multi-stage sequence reserves the maximum button width. Use only a
    // real button on this stage, never a padded position from the guide table.
    suggestion = hintMove === undefined ? undefined : puzzle.buttons[hintMove];
    showTip.hidden = suggestion === undefined;
    tip.textContent = '';
    count.textContent = 'Ходов ' + moves.length + (maxMoves === undefined ? '' : ' из ' + maxMoves);
    if (game.difficulty) count.textContent += game.difficulty === 'easy' ? ' · Легко' : ' · Сложно';
    listen.hidden = puzzle.id !== 'turn-melody';
    board.textContent = state.won ? '★  Получилось!' : state.error === 'limit' ? 'Ходы закончились. Попробуй ещё раз.' : scene?.label ?? '';
    if (postmark && !state.error) {
      const mark = windPostmark(history.map(position => {
        const at = sceneAt(position);
        return at?.puzzle.states[at.index];
      }), state.won);
      board.textContent = state.won ? windPostmarkWin(mark) : windPostmarkBoard(scene?.label ?? '', mark);
    }
    board.classList.toggle('won', state.won);
    // После победы показываем последний кадр игры, а не пустое начальное поле.
    const last = state.won ? history.slice(0, -1).findLast(s => sceneAt(s)?.puzzle === puzzle) : state;
    const drawn = last && sceneAt(last);
    const frame = drawn && puzzle.states[drawn.index];
    const cells = Array.isArray(frame) ? frame as number[] : undefined;
    picture?.update(cells, state.won);
    board.classList.toggle('described', !!picture && !state.won && !state.error);
    // Отказ виден и без чтения полного описания поля.
    notice.textContent = picture && !state.won && !state.error && puzzle.id !== 'turn-mirrors' && cells?.at(-1)
      ? board.textContent!.split('\n').at(-1)! : '';
    notice.hidden = !notice.textContent;
    actions.hidden = state.won || !!state.error;
    if (actions.hidden) restart.focus();
    if (state.won) share.hidden = false;
    undo.hidden = protectsMemory();
    undo.disabled = undo.hidden || history.length === 1;
    const newWin = state.won && !notifiedWin;
    notifiedWin = state.won;
    if (newWin) onWin?.();
  }
  render();
  return () => {  panel.remove(); };
}
