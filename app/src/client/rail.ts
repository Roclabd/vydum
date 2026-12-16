import type {Checkpoint} from './checkpoint.ts';
import {
  createRailLevel, railCargo, railGreen, railLevelCount, railSignal, railSwitch, startRail, stepRail,
  type RailControl, type RailLevel, type RailState,
} from '../shared/rail.ts';
import { node } from './ui.ts';
import './rail.css';

type Point = readonly [number, number];
const boardWidth = 600;
const boardHeight = 350;
const track = {
  depot: [38, 156],
  firstSignal: [91, 156],
  firstSwitch: [148, 156],
  secondSignal: [332, 156],
  secondSwitch: [392, 156],
  turn: [562, 156],
  return: [300, 312],
} as const;
const loop: Point[] = [track.turn, [562, 254], [533, 312], track.return, [65, 312], [38, 254], track.depot];
const town = { pickup: ['Сад', 'Пасека', 'Ферма'], delivery: ['Ярмарка', 'Школа', 'Пекарня'] };
const branchColors = ['#d34764', '#dc8a28', '#27866f'];

function station(level: RailLevel, control: RailControl, lane: number): Point {
  const rows = level.stations === 2 ? [89, 222] : [70, 156, 242];
  return [control === 'pickup' ? 238 : 477, rows[lane]];
}

function trainPosition(level: RailLevel, state: RailState): Point {
  if (state.node === 'pickup' || state.node === 'delivery') return station(level, state.node, state.lane);
  return track[state.node];
}

function movement(level: RailLevel, before: RailState, after: RailState): readonly Point[] {
  const from = trainPosition(level, before);
  const to = trainPosition(level, after);
  if (after.node === 'return') return loop.slice(0, 4);
  if (before.node === 'return') return loop.slice(3);
  if (after.node === 'pickup' || after.node === 'delivery') {
    return [from, [to[0] - 25, to[1]], to];
  }
  if (before.node === 'pickup' || before.node === 'delivery') {
    return [from, [from[0] + 25, from[1]], to];
  }
  return [from, to];
}

function line(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string, width: number, dash: number[] = []) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function disk(ctx: CanvasRenderingContext2D, [x, y]: Point, radius: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function paintBoard(ctx: CanvasRenderingContext2D, level: RailLevel, state: RailState) {
  ctx.fillStyle = '#e5f1cd';
  ctx.fillRect(0, 0, boardWidth, boardHeight);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 13; i++) {
    const x = 14 + i * 47;
    const y = 16 + (i * 13) % 18;
    disk(ctx, [x - 3, y + 6], 9, '#c4dfac');
    disk(ctx, [x + 4, y], 10, '#b8d7a0');
    disk(ctx, [x + 12, y + 6], 7, '#c4dfac');
  }
  ctx.beginPath();
  ctx.ellipse(452, 286, 43, 16, -.12, 0, Math.PI * 2);
  ctx.fillStyle = '#a4d8d6';
  ctx.fill();
  line(ctx, [[437, 289], [459, 287]], '#ddf4e3', 2);
  const drawTrack = (points: readonly Point[]) => {
    line(ctx, points, '#d6d5aa', 16);
    line(ctx, points, '#876f57', 11, [1, 7]);
    line(ctx, points, '#687b76', 6);
    line(ctx, points, '#f3e7c7', 2);
  };
  drawTrack(loop);
  drawTrack([track.depot, track.firstSwitch]);
  drawTrack([track.secondSignal, track.secondSwitch]);
  const order = level.orders[state.delivered];
  for (const control of ['pickup', 'delivery'] as const) {
    const [start, end] = control === 'pickup'
      ? [track.firstSwitch, track.secondSignal] : [track.secondSwitch, track.turn];
    for (let lane = 0; lane < level.stations; lane++) {
      const [x, y] = station(level, control, lane);
      drawTrack([start, [x - 25, y], [x + 25, y], end]);
    }
    const selected = state.switches[control];
    const [x, y] = station(level, control, selected);
    line(ctx, [start, [x - 25, y], [x + 25, y]], branchColors[selected], 5);
    for (let lane = 0; lane < level.stations; lane++) {
      const [sx, sy] = station(level, control, lane);
      const isTarget = order?.[control] === lane && (control === 'delivery' || !state.loaded);
      if (isTarget) disk(ctx, [sx, sy], 23, '#ffee9d');
      disk(ctx, [sx, sy], 15, branchColors[lane]);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 17px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(lane + 1), sx, sy + 1);
      ctx.font = 'bold 15px system-ui, sans-serif';
      ctx.fillStyle = '#234439';
      ctx.fillText(town[control][lane], sx, sy - 29);
    }
    const signal = control === 'pickup' ? track.firstSignal : track.secondSignal;
    const [sx, sy] = signal;
    line(ctx, [[sx, sy - 2], [sx, sy - 21]], '#314e49', 4);
    disk(ctx, [sx, sy - 24], 10, '#314e49');
    disk(ctx, [sx, sy - 24], 6, railGreen(state, control) ? '#a4ee8f' : '#ff8583');
    disk(ctx, start, 8, '#244841');
    disk(ctx, start, 4, '#f5e1a3');
  }
  ctx.fillStyle = '#234439';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Депо', 38, 127);
}

const messages: Record<RailState['event'], string> = {
  start: 'Переведи стрелки к станциям заказа и отправь поезд.',
  move: 'Поезд в пути.',
  red: 'Красный сигнал. Поезд ждёт зелёного.',
  load: 'Груз в вагоне! Проверь стрелку доставки.',
  wrongPickup: 'Груз ждёт на другой станции. Поезд вернётся в депо.',
  empty: 'Вагон пуст. На новом круге можно забрать груз.',
  wrongDelivery: 'Здесь другой адрес. Груз остался в вагоне.',
  deliver: 'Груз доставлен. Настрой путь для следующего заказа.',
  win: 'Все грузы доставлены!',
};

export function mountRail(host: HTMLElement, seed: number, levels?: readonly RailLevel[], checkpoint?: Checkpoint): () => void {
  const count = levels?.length || railLevelCount;
  const levelAt = (index: number) => levels?.[index] ?? createRailLevel(seed, index);
  let index = checkpoint?.stage ?? 0;
  let level = levelAt(index);
  let state = startRail(level);
  let timer: ReturnType<typeof setInterval> | undefined;
  let travel: Animation | undefined;
  const root = node('section', undefined, 'rail-game');
  root.setAttribute('aria-label', 'Грузовая железная дорога');
  const top = node('header', undefined, 'rail-top');
  const title = node('h2');
  const progress = node('span', undefined, 'rail-progress');
  top.append(title, progress);
  const orderCard = node('div', undefined, 'rail-order');
  const cargo = node('span', undefined, 'rail-cargo');
  cargo.setAttribute('aria-hidden', 'true');
  const orderText = node('div');
  const orderTitle = node('strong');
  const route = node('p');
  orderText.append(orderTitle, route);
  orderCard.append(cargo, orderText);

  const board = node('div', undefined, 'rail-board');
  const canvas = node('canvas');
  canvas.width = boardWidth * 2;
  canvas.height = boardHeight * 2;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx?.scale(2, 2);
  const engine = node('span', '🚂', 'rail-engine');
  engine.setAttribute('aria-hidden', 'true');
  board.append(canvas, engine);

  const controls = node('div', undefined, 'rail-controls');
  const makeButton = (text: string, className: string, action: () => void) => {
    const button = node('button', text, className);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };
  const makeControls = (control: RailControl, name: string) => {
    const panel = node('section', undefined, 'rail-control');
    const heading = node('h3', name);
    const switchButton = makeButton('', 'rail-switch', () => {
      state = railSwitch(level, state, control);
      update();
    });
    const signalButton = makeButton('Сигнал', 'rail-signal', () => {
      state = railSignal(state, control);
      update();
    });
    const forecast = node('span', undefined, 'rail-forecast');
    const lamps = Array.from({ length: 4 }, () => node('span'));
    forecast.append(...lamps);
    signalButton.append(forecast);
    panel.append(heading, switchButton, signalButton);
    controls.append(panel);
    return { switchButton, signalButton, lamps };
  };
  const pickupControls = makeControls('pickup', 'Погрузка');
  const deliveryControls = makeControls('delivery', 'Доставка');
  const actions = node('div', undefined, 'rail-actions');
  const play = makeButton('▶ Поехали', 'rail-play', () => {
    if (timer !== undefined) pause();
    else {
      advance();
      if (state.event !== 'win') timer = setInterval(advance, 950);
    }
    update();
  });
  const step = makeButton('Один ход', 'rail-secondary', advance);
  const reset = makeButton('Заново', 'rail-secondary', () => openLevel(index));
  actions.append(play, step, reset);
  const status = node('p', undefined, 'rail-status');
  status.setAttribute('role', 'status');
  status.dataset.voice = 'rail';
  const tip = node('details', undefined, 'rail-tip');
  tip.append(node('summary', 'Как работают сигналы?'), node('p',
    'Лампочки показывают текущий сигнал и три следующих. Нажми на лампочки, чтобы сдвинуть цикл. Поезд проезжает сигнал только на зелёный. Попробуй спланировать путь без остановок.'));
  const victory = node('section', undefined, 'rail-win');
  const victoryTitle = node('h3');
  const result = node('p');
  const next = makeButton('Следующий уровень', 'rail-play', () => openLevel((index + 1) % count));
  victory.append(victoryTitle, result, next);
  root.append(top, orderCard, board, controls, actions, status, tip, victory);
  host.append(root);
  update();

  function pause() {
    clearInterval(timer);
    timer = undefined;
  }
  function advance() {
    const before = state;
    state = stepRail(level, state);
    if (state.event === 'win') pause();
    update();
    if (before.node !== state.node && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      travel?.cancel();
      const positions = movement(level, before, state).map(([x, y]) => ({
        left: `${100 * x / boardWidth}%`,
        top: `${100 * y / boardHeight}%`,
      }));
      travel = engine.animate(positions, { duration: positions.length > 3 ? 720 : 360 });
    }
  }
  function openLevel(selected: number) {
    pause();
    index = selected;
    checkpoint?.change(index)
    level = levelAt(index);
    state = startRail(level);
    travel?.cancel();
    update();
  }
  function update() {
    const won = state.event === 'win';
    const order = level.orders[state.delivered];
    title.textContent = level.title;
    progress.textContent = `${index + 1} / ${count} · 📦 ${state.delivered} / ${level.orders.length}`;
    cargo.textContent = order ? railCargo[order.cargo].icon : '🏆';
    orderTitle.textContent = order
      ? `${state.loaded ? 'В вагоне' : 'Груз'} · ${railCargo[order.cargo].name}`
      : 'Смена завершена';
    route.textContent = order
      ? `${order.pickup + 1} ${town.pickup[order.pickup]} → ${order.delivery + 1} ${town.delivery[order.delivery]}`
      : 'Все станции получили заказы';

    if (ctx) paintBoard(ctx, level, state);
    const [x, y] = trainPosition(level, state);
    engine.style.left = `${100 * x / boardWidth}%`;
    engine.style.top = `${100 * y / boardHeight}%`;
    engine.classList.toggle('rail-engine-loaded', state.loaded);
    for (const [control, group] of [['pickup', pickupControls], ['delivery', deliveryControls]] as const) {
      const lane = state.switches[control];
      group.switchButton.textContent = `↗ ${lane + 1} ${town[control][lane]}`;
      group.switchButton.style.setProperty('--rail-branch', branchColors[lane]);
      group.switchButton.setAttribute('aria-label', `Стрелка: ${town[control][lane]}. Выбрать следующую станцию`);
      const cycle = group.lamps.map((lamp, i) => {
        const green = railGreen(state, control, i);
        lamp.classList.toggle('rail-green', green);
        return green ? 'зелёный' : 'красный';
      });
      group.signalButton.setAttribute('aria-label', `Сигнал: ${cycle.join(', ')}. Сдвинуть цикл`);
      group.signalButton.disabled = group.switchButton.disabled = won;
    }
    const message = messages[state.event];
    if (status.textContent !== message) status.textContent = message;
    play.textContent = timer === undefined ? '▶ Поехали' : 'Ⅱ Пауза';
    play.disabled = won;
    step.disabled = won || timer !== undefined;
    victory.hidden = !won;
    if (won) {
      victoryTitle.textContent = state.detours === 0 && state.waited === 0 ? 'Идеальный рейс!' : 'Заказы на месте!';
      result.textContent = `Ожиданий у сигнала: ${state.waited} · Заездов мимо цели: ${state.detours}`;
      next.textContent = index + 1 === count ? 'К первому уровню' : 'Следующий уровень';
    }
  }

  return () => {
    pause();
    travel?.cancel();
    root.remove();
  };
}
