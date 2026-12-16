import {
  createRobotLevel, expandRobotProgram, readRobotAttempt, robotBodyMax, robotCardCost, robotDirections, robotLevelCount,
  robotRepeatMax, robotRepeatMin, robotStopped, sameRobotPoint, startRobot, stepRobot,
  type RobotCard, type RobotDirection, type RobotLevel, type RobotPoint,
} from '../shared/robot.ts';
import {sound} from './sound/runtime.ts';
import { trackingPanel } from './robot-tracks.ts';
import { stampPanel } from './stamp-panel.ts';
import { printSteps } from '../shared/stamp-clock.ts';
import type { Checkpoint } from './checkpoint.ts';
import { node } from './ui.ts';
import { kidUiEnabled } from './kid-ui.ts';
import './robot.css';

const commands = {
  up: { icon: '↑', label: 'Вверх' }, right: { icon: '→', label: 'Вправо' },
  down: { icon: '↓', label: 'Вниз' }, left: { icon: '←', label: 'Влево' },
  mail: { icon: '✉', label: 'Отдать' },
};
const brief: Record<RobotLevel['kind'], string> = {
  route: 'Собери маршрут по светлым плиткам. У ящика добавь карточку «Отдать».',
  loop: 'Собери два шага в повторе, выбери число повторений и положи письмо в ящик.',
  debug: 'Запускай «Шаг» и смотри, где робот остановится. Выбери ошибочную карточку и замени её.',
};

function pointLabel({ x, y }: RobotPoint): string {
  return `столбец ${x + 1}, строка ${y + 1}`;
}

export function mountRobot(host: HTMLElement, seed: number, levels?: readonly RobotLevel[], checkpoint?: Checkpoint,
  stamps = false, tracks = false, final?: { author?: string; edit?: () => void }): () => void {
  const kid = kidUiEnabled();
  const count = levels?.length || robotLevelCount;
  const levelAt = (stage: number) => levels?.[stage] ?? createRobotLevel(seed, stage);
  let index = Math.max(0, Math.min(count - 1, checkpoint?.stage ?? 0));
  let level = levelAt(index);
  const key = checkpoint?.draftId ? 'vydum:robot:1:' + checkpoint.draftId : undefined;
  const saved = (() => {
    if (!key) return;
    try { return readRobotAttempt(localStorage.getItem(key), index, level); }
    catch { return; }
  })();
  let found = saved?.found ?? 0;
  let program: RobotCard[] = saved?.program ?? [...level.initialProgram];
  let instructions = expandRobotProgram(program);
  let state = startRobot(level);
  let visited: RobotPoint[] = [state.position];
  const emptySlot = program.findIndex(card => typeof card === 'object' && !card.body.length);
  let selection: number | undefined = emptySlot < 0 ? undefined : emptySlot;
  let timer: ReturnType<typeof setInterval> | undefined;
  let tiles: HTMLElement[] = [];
  let slots: HTMLButtonElement[] = [];
  let firstMove = !saved;

  const root = node('section', undefined, 'robot-game');
  root.classList.toggle('kid-robot', kid);
  root.setAttribute('aria-label', 'Почтовый робот');
  const top = node('header', undefined, 'robot-top');
  const titleGroup = node('div');
  const service = node('span', 'Облачная почта', 'robot-service');
  const title = node('h2');
  const stage = node('span', undefined, 'robot-stage');
  titleGroup.append(service, title);
  top.append(titleGroup, stage);
  const goal = node('p', undefined, 'robot-goal');
  if (kid) titleGroup.append(goal);

  const workbench = node('div', undefined, 'robot-workbench');
  const scenic = node('div', undefined, 'robot-scenic');
  const board = node('div', undefined, 'robot-board');
  const grid = node('div', undefined, 'robot-grid');
  const agent = node('div', undefined, 'robot-agent');
  const shell = node('div', undefined, 'robot-agent-shell');
  const face = node('span', undefined, 'robot-agent-face');
  const letter = node('span', undefined, 'robot-agent-letter');
  shell.append(face, letter);
  agent.append(shell);
  board.setAttribute('aria-hidden', 'true');
  board.append(grid, agent);
  const legend = node('div', undefined, 'robot-legend');
  legend.append(node('span', 'Старт', 'robot-legend-start'), node('span', 'Дорожка', 'robot-legend-path'),
    node('span', 'Почтовый ящик', 'robot-legend-target'));
  const description = node('details', undefined, 'robot-description');
  const mapText = node('p');
  description.append(node('summary', 'Карта словами'), mapText);
  scenic.append(board, legend, description);

  const panel = node('div', undefined, 'robot-panel');
  const instruction = node('p', undefined, 'robot-brief');
  instruction.dataset.voice = 'robot';
  const programHeader = node('div', undefined, 'robot-panel-heading');
  const meter = node('span', undefined, 'robot-meter');
  programHeader.append(node('h3', 'Программа'), meter);
  const programStrip = node('ol', undefined, 'robot-program');
  const empty = node('p', 'Выбери первую карточку.', 'robot-empty');
  const selectionHint = node('p', undefined, 'robot-selection');
  const palette = node('div', undefined, 'robot-palette');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Карточки команд');

  const makeButton = (text: string, css: string, action: () => void) => {
    const button = node('button', text, css);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };

  const paletteButtons = ([...robotDirections, 'mail'] as const).map((command) => {
    const button = makeButton('', 'robot-key', () => addCommand(command));
    const symbol = node('strong', commands[command].icon);
    symbol.setAttribute('aria-hidden', 'true');
    button.append(symbol, node('span', commands[command].label));
    if (command === 'mail') button.classList.add('robot-key-mail');
    palette.append(button);
    return { command, button };
  });
  const edit = node('div', undefined, 'robot-edit');
  const addLoop = makeButton('↻ Повтор', 'robot-loop-button', () => {
    const candidate: RobotCard[] = [...program, { repeat: robotRepeatMin, body: [] }];
    selection = program.length;
    commit(candidate);
    plus.focus();
  });
  const remove = makeButton('Удалить', '', () => {
    const slot = selection ?? program.length - 1;
    const candidate = program.filter((_, position) => position !== slot);
    selection = undefined;
    commit(candidate);
    paletteButtons[0].button.focus();
  });
  const done = makeButton('Готово', '', () => {
    selection = undefined;
    render();
    paletteButtons[0].button.focus();
  });
  edit.append(addLoop, remove, done);

  const repeat = node('div', undefined, 'robot-repeat');
  const repeatTitle = node('strong', 'Сколько раз?');
  const counter = node('span', undefined, 'robot-repeat-counter');
  const minus = makeButton('−', 'robot-count-key', () => adjust(-1));
  const plus = makeButton('+', 'robot-count-key', () => adjust(1));
  minus.setAttribute('aria-label', 'Повторять на один раз меньше');
  plus.setAttribute('aria-label', 'Повторять на один раз больше');
  const undoBody = makeButton('Убрать шаг', 'robot-body-undo', () => {
    const cycle = editingLoop();
    if (!cycle) return;
    replace({ ...cycle, body: cycle.body.slice(0, -1) });
    if (!undoBody.disabled) return;
    paletteButtons[0].button.focus({ preventScroll: true });
  });
  repeat.append(repeatTitle, minus, counter, plus, undoBody);

  const actions = node('div', undefined, 'robot-actions');
  const play = makeButton('▶ Пуск', '', () => {
    if (timer !== undefined) stop();
    else {
      timer = setInterval(advance, 520);
      advance();
    }
    render();
  });
  const step = makeButton('Шаг →', '', advance);
  const reset = makeButton('К старту', '', () => {
    restart();
    render();
  });
  actions.append(play, step, reset);

  const status = node('p', undefined, 'robot-status');
  status.setAttribute('role', 'status');
  const victory = node('section', undefined, 'robot-victory');
  const next = makeButton('Следующее задание', '', () => openLevel((index + 1) % count));
  victory.append(node('strong', 'Письмо доставлено!'));
  if (kid) {
    const credits = node('div', undefined, 'robot-credits');
    if (final?.author) credits.append(node('strong', final.author));
    credits.append(node('p', stamps ? 'Штамп срабатывает на нужном шаге по интервалу и задержке.' :
      'Робот исполняет карточки по порядку и отдаёт письмо у ящика.'));
    victory.append(credits);
    if (final?.edit) victory.append(makeButton('Редактор', '', final.edit));
  }
  victory.append(next);
  panel.append(instruction, programHeader, empty, programStrip, selectionHint, palette, edit, repeat, actions, status, victory);
  const trail = tracks ? trackingPanel() : undefined;
  if (trail) scenic.append(trail.element);
  const stamp = stamps ? stampPanel(() => { restart(); remember(); render(); }, saved?.clock) : undefined;
  function remember() {
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify({stage: index, program, found, clock: stamp?.clock()}));
    } catch { /* Storage can be disabled. Play still works. */ }
  }
  function resetStamp() {
    stamp?.reset(printSteps({
      period: level.kind === 'debug' ? 2 : 3,
      delay: level.kind === 'route' ? 0 : 1,
    }, level.paths.length - 1));
  }
  if (stamp) scenic.append(stamp.element);
  resetStamp();
  workbench.append(scenic, panel);
  root.append(top, workbench);
  host.append(root);
  sound.setWorld('robot');
  sound.setProgress(0);
  drawBoard();
  drawCards();
  render();

  function stop() {
    clearInterval(timer);
    timer = undefined;
  }

  function restart() {
    resetStamp();
    stop();
    state = startRobot(level);
    sound.setProgress(0);
    visited = [state.position];
    agent.classList.add('robot-agent-snap');
    placeAgent();
    agent.getBoundingClientRect();
    agent.classList.remove('robot-agent-snap');
  }

  function editingLoop() {
    const selected = selection === undefined ? undefined : program[selection];
    return typeof selected === 'object' ? selected : undefined;
  }

  function commit(candidate: RobotCard[]) {
    if (robotCardCost(candidate) > level.cardLimit) return;
    firstMove = false;
    program = candidate;
    remember();
    instructions = expandRobotProgram(program);
    restart();
    drawCards();
    render();
  }

  function replace(item: RobotCard) {
    if (selection === undefined) return;
    const result = [...program];
    result[selection] = item;
    commit(result);
  }

  function addCommand(command: RobotDirection | 'mail') {
    const cycle = editingLoop();
    if (cycle) {
      if (command !== 'mail') {
        replace({ ...cycle, body: [...cycle.body, command] });
        if (paletteButtons[0].button.disabled) done.focus({ preventScroll: true });
      }
    } else if (selection === undefined) commit([...program, command]);
    else {
      const slot = selection;
      selection = undefined;
      const result = [...program];
      result[slot] = command;
      commit(result);
      if (paletteButtons[0].button.disabled) step.focus({ preventScroll: true });
    }
  }

  function adjust(change: number) {
    const cycle = editingLoop();
    if (!cycle) return;
    const repeat = cycle.repeat + change;
    if (repeat >= robotRepeatMin && repeat <= robotRepeatMax) replace({ ...cycle, repeat });
    if (repeat === robotRepeatMin) plus.focus();
    if (repeat === robotRepeatMax) minus.focus();
  }

  function advance() {
    if (robotStopped(state)) return;
    firstMove = false;
    selection = undefined;
    state = stepRobot(level, instructions, state);
    const pan = (p: RobotPoint) => .8 * ((p.x + .5) * 2 / level.width - 1);
    const at = {world: 'robot' as const, pan: pan(state.position)};
    if (state.event === 'move') {
      sound.cue('step', at);
      if (stamp?.step()) sound.cue('stamp', at);
    }
    if (state.event === 'won' && stamp && !stamp.correct) state = { ...state, event: 'stamps' };
    if (state.event === 'won') {
      sound.setProgress(1);
      sound.cue('letter', at);
      sound.cue('win', {world: 'robot'});
    } else if (state.event === 'blocked' || state.event === 'address') {
      sound.cue('obstacle', {world: 'robot', pan: pan(state.attempted ?? state.position)});
    } else if (robotStopped(state)) sound.cue('lose', {world: 'robot'});
    if (!visited.some((tile) => sameRobotPoint(tile, state.position))) {
      visited.push(state.position);
      sound.setProgress(Math.min(.9, (visited.length - 1) / Math.max(1,level.paths.length - 1) * .9));
    }
    if (robotStopped(state)) stop();
    render();
    if (state.event === 'won' && (document.activeElement === document.body || document.activeElement === step ||
      document.activeElement === play)) next.focus();
    if ((state.event === 'blocked' || state.event === 'address') && state.active) slots[state.active.slot]?.focus();
  }

  function openLevel(selected: number) {
    index = selected;
    found = 0;
    firstMove = true;
    checkpoint?.change(index);
    level = levelAt(index);
    program = [...level.initialProgram];
    remember();
    instructions = expandRobotProgram(program);
    selection = undefined;
    restart();
    drawBoard();
    drawCards();
    render();
    title.tabIndex = -1;
    title.focus();
  }

  function drawBoard() {
    board.style.setProperty('--robot-width', String(level.width));
    board.style.setProperty('--robot-height', String(level.height));
    const searching = tracks && found < level.paths.length - 1;
    const visible = searching ? level.paths.slice(0, found + 1) : level.paths;
    panel.hidden = legend.hidden = description.hidden = searching;
    if (stamp) stamp.element.hidden = searching;
    tiles = Array.from({ length: level.width * level.height }, (_, i) => {
      const position = { x: i % level.width, y: Math.floor(i / level.width) };
      const path = visible.some((tile) => sameRobotPoint(tile, position));
      const tile = node('div', undefined, path ? 'robot-tile robot-road' : 'robot-tile robot-cloud');
      if (sameRobotPoint(position, level.start)) tile.classList.add('robot-start');
      if (searching && sameRobotPoint(position, level.paths[found])) tile.classList.add('robot-trail-tip');
      if (!searching && sameRobotPoint(position, level.mailbox)) tile.append(node('span', undefined, 'robot-mailbox'));
      return tile;
    });
    grid.replaceChildren(...tiles);
    trail?.show(level, found, tiles, () => {
      firstMove = false;
      found++;
      remember();
      drawBoard();
      render();
      if (panel.hidden) trail?.focus();
      else {
        instruction.tabIndex = -1;
        instruction.focus();
      }
    });
    const rows = Array.from({ length: level.height }, (_, y) => {
      const columns = level.paths.filter((tile) => tile.y === y).map((tile) => tile.x + 1).sort((a, b) => a - b);
      return columns.length ? `Строка ${y + 1}: ${columns.join(', ')}.` : '';
    });
    mapText.textContent = `Старт: ${pointLabel(level.start)}. Ящик: ${pointLabel(level.mailbox)}. Дорожки по строкам слева направо. ${rows.join(' ')}`;
  }

  function drawCards() {
    slots = program.map((item, position) => {
      const card = makeButton('', 'robot-card', () => {
        selection = selection === position ? undefined : position;
        render();
      });
      const ordinal = node('span', String(position + 1), 'robot-card-index');
      ordinal.setAttribute('aria-hidden', 'true');
      card.append(ordinal);
      if (typeof item === 'object') {
        card.classList.add('robot-card-loop');
        card.append(node('strong', `↻ ×${item.repeat}`));
        const body = node('span', undefined, 'robot-card-body');
        for (const action of item.body) body.append(node('span', commands[action].icon));
        if (!item.body.length) body.append(node('span', 'Пусто'));
        card.append(body);
        card.setAttribute('aria-label',
          `Карточка ${position + 1}. Повтор: ${item.repeat} раза. ${item.body.map((action) => commands[action].label).join(', ') || 'Пусто'}`);
      } else {
        card.append(node('strong', commands[item].icon), node('span', commands[item].label, 'robot-card-label'));
        if (item === 'mail') card.classList.add('robot-card-mail');
        card.setAttribute('aria-label', `Карточка ${position + 1}. ${commands[item].label}`);
      }
      return card;
    });
    programStrip.replaceChildren(...slots.map((card) => {
      const item = node('li');
      item.append(card);
      return item;
    }));
  }

  function placeAgent() {
    agent.style.left = `${100 * (state.position.x + .5) / level.width}%`;
    agent.style.top = `${100 * (state.position.y + .5) / level.height}%`;
  }

  function describeState() {
    const active = state.active;
    const slot = active ? `Карточка ${active.slot + 1}` : '';
    if (state.event === 'blocked') return `${slot} ведёт за дорожку. Выбери её и поменяй направление.`;
    if (state.event === 'address') return `${slot}: здесь нет ящика. Довези письмо по дорожке.`;
    if (state.event === 'unfinished') return 'Команды закончились. Добавь путь до ящика и карточку «Отдать».';
    if (state.event === 'stamps') return 'Проверь интервалы печати. Настрой штамп и снова запусти программу.';
    if (state.event === 'needLoop') return 'Используй карточку «Повтор», чтобы добраться до ящика.';
    if (state.event === 'won') return 'Робот положил письмо в почтовый ящик.';
    if (state.event === 'move' && active) {
      const cycle = active.iteration ? `, повтор ${active.iteration}` : '';
      return `${slot}${cycle}: ${commands[active.action].label}. Робот: ${pointLabel(state.position)}.`;
    }
    return level.kind === 'debug' ? 'Нажми «Шаг», чтобы проверить первую карточку.' : 'Робот ждёт на стартовой плитке.';
  }

  function render() {
    const running = timer !== undefined;
    const won = state.event === 'won';
    const locked = running || won;
    stamp?.render(level.paths.length - 1, locked);
    const cycle = editingLoop();
    const cost = robotCardCost(program);
    const full = cost >= level.cardLimit;
    const emptyCycle = program.some((item) => typeof item === 'object' && item.body.length === 0);
    const ready = program.length > 0 && !emptyCycle && !robotStopped(state);
    title.textContent = level.title;
    stage.textContent = `${index + 1} из ${count}`;
    if (kid) {
      goal.textContent = 'Робот · доставить письмо · '+(stamps?'штамп по шагам':tracks?'сначала найти следы, потом собрать команды':'движение по карточкам');
      instruction.hidden = !firstMove;
      instruction.textContent = brief[level.kind];
      board.classList.toggle('robot-first-move', firstMove);
      palette.classList.toggle('robot-first-move', firstMove && !ready);
      actions.classList.toggle('robot-first-move', firstMove && ready);
    } else instruction.textContent = brief[level.kind];
    meter.textContent = `${cost} / ${level.cardLimit} карточек`;
    meter.classList.toggle('robot-meter-full', full);
    empty.hidden = program.length > 0;
    programStrip.hidden = program.length === 0;
    selectionHint.textContent = cycle
      ? 'Добавь стрелки внутрь повтора. Нажми «Готово», чтобы вернуться к программе.'
      : selection !== undefined ? 'Выбери новую команду для выделенной карточки.'
        : full ? 'Выбери карточку, чтобы поменять её.' : '';
    selectionHint.hidden = !selectionHint.textContent;
    for (const [position, card] of slots.entries()) {
      const selected = position === selection;
      const active = state.active?.slot === position;
      card.disabled = locked;
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('robot-card-active', active);
      card.classList.toggle('robot-card-error', active && (state.event === 'blocked' || state.event === 'address'));
      const body = card.querySelector('.robot-card-body');
      Array.from(body?.children ?? []).forEach((item, i) => {
        item.classList.toggle('robot-loop-step', active && state.active?.bodyIndex === i);
      });
    }
    for (const { command, button } of paletteButtons) {
      button.disabled = locked || (cycle
        ? full || cycle.body.length >= robotBodyMax || command === 'mail'
        : full && selection === undefined);
    }
    addLoop.hidden = level.kind !== 'loop';
    addLoop.disabled = locked || full || cycle !== undefined;
    remove.disabled = locked || program.length === 0;
    remove.textContent = selection === undefined ? 'Убрать последнюю' : 'Убрать карточку';
    done.hidden = selection === undefined;
    done.disabled = locked || cycle?.body.length === 0;
    repeat.hidden = !cycle;
    if (cycle) {
      counter.textContent = `×${cycle.repeat}`;
      minus.disabled = cycle.repeat <= robotRepeatMin;
      plus.disabled = cycle.repeat >= robotRepeatMax;
      undoBody.disabled = cycle.body.length === 0;
    }
    play.textContent = running ? 'Ⅱ Пауза' : '▶ Пуск';
    play.disabled = !running && !ready;
    step.disabled = running || !ready;
    step.classList.toggle('robot-primary', level.kind === 'debug');
    play.classList.toggle('robot-primary', level.kind !== 'debug');
    reset.disabled = won || (state.event === 'ready' && !running);
    const line = describeState();
    if (status.textContent !== line) status.textContent = line;
    status.classList.toggle('robot-status-error', robotStopped(state) && !won);
    placeAgent();
    agent.classList.toggle('robot-agent-error', state.event === 'blocked' || state.event === 'address');
    agent.classList.toggle('robot-agent-delivered', won);
    board.classList.toggle('robot-board-won', won);
    tiles.forEach((tile, position) => {
      const coords = { x: position % level.width, y: Math.floor(position / level.width) };
      tile.classList.toggle('robot-tile-visited', visited.some((cell) => sameRobotPoint(cell, coords)));
      tile.classList.toggle('robot-tile-error', !!state.attempted && sameRobotPoint(state.attempted, coords));
    });
    victory.hidden = !won;
    next.textContent = index + 1 === count ? 'К первому заданию' : 'Следующее задание';
  }

  return () => {
    stop();
    root.remove();
  };
}
