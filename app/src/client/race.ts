import type {Checkpoint} from './checkpoint.ts';
import {
  braceRace, createRaceLevel, raceLanes, raceLevelCount, raceSector, raceSectorLength, startRace, steerRace, stepRace,
  type RaceLane, type RaceLevel, type RaceState,
} from '../shared/race.ts';
import { node } from './ui.ts';
import './race.css';

const width = 560;
const height = 385;
const playerY = 289;
const objective = 'Пройди ворота и финишируй первым.';
const laneNames = ['Лево', 'Центр', 'Право'] as const;
const skies = [
  ['#34598b', '#97d3dc', '#f9e3b2'],
  ['#282d67', '#8496cb', '#eacfeb'],
  ['#48336a', '#c6677d', '#ffd29e'],
] as const;

function laneX(lane: RaceLane, y: number) {
  return width / 2 + (lane - 1) * (92 + y * .115);
}

function cloud(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, tint: string) {
  ctx.fillStyle = tint;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.bezierCurveTo(x - size * 1.03, y - size * .29, x - size * .67, y - size * .4, x - size * .49, y - size * .27);
  ctx.bezierCurveTo(x - size * .38, y - size * .73, x + size * .27, y - size * .68, x + size * .37, y - size * .28);
  ctx.bezierCurveTo(x + size * .63, y - size * .37, x + size * .94, y - size * .18, x + size, y);
  ctx.bezierCurveTo(x + size * .7, y + size * .18, x - size * .68, y + size * .19, x - size, y);
  ctx.fill();
}

function glider(ctx: CanvasRenderingContext2D, x: number, y: number, rival: boolean) {
  const scale = rival ? .84 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.shadowColor = rival ? '#864025aa' : '#17385d99';
  ctx.shadowBlur = 13;
  ctx.shadowOffsetY = 6;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(-29, 17);
  ctx.lineTo(0, 9);
  ctx.lineTo(29, 17);
  ctx.closePath();
  ctx.fillStyle = rival ? '#ffae59' : '#d7fff1';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = rival ? '#7d3940' : '#225168';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(0, 9);
  ctx.lineTo(26, 15);
  ctx.closePath();
  ctx.fillStyle = rival ? '#d6654d' : '#52baa9';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -3, 5, 9, 0, 0, Math.PI * 2);
  ctx.fillStyle = rival ? '#722f46' : '#245981';
  ctx.fill();
  ctx.restore();
}

function gate(ctx: CanvasRenderingContext2D, x: number, y: number, fast: boolean, gust: boolean, focus: boolean) {
  const color = fast ? '#ffd168' : '#b4ffed';
  const scale = .68 + Math.max(0, y) / height * .38;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = focus ? 1 : .58;
  ctx.fillStyle = fast ? '#8a532155' : '#17606b4d';
  ctx.beginPath();
  ctx.ellipse(0, 0, 31, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.globalAlpha *= .75;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 24, 15, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = focus ? 1 : .6;
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fast ? gust ? '↗' : '⇈' : '○', 0, 0);
  ctx.restore();
}

function paint(ctx: CanvasRenderingContext2D, level: RaceLevel, state: RaceState, stage: number) {
  const sky = skies[stage % skies.length];
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, sky[0]);
  gradient.addColorStop(.64, sky[1]);
  gradient.addColorStop(1, sky[2]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const sun = ctx.createRadialGradient(width - 107, 89, 15, width - 107, 89, 80);
  sun.addColorStop(0, '#fff3b7');
  sun.addColorStop(.33, '#ffe8ad');
  sun.addColorStop(.36, '#ffdc9d66');
  sun.addColorStop(1, '#ffe6ad00');
  ctx.fillStyle = sun;
  ctx.fillRect(width - 187, 9, 160, 160);

  for (let i = 0; i < 9; i++) {
    const x = (19 + i * 139) % width;
    const y = ((42 + i * 64 + state.distance * (.15 + i % 2 * .11)) % (height + 90)) - 20;
    cloud(ctx, x, y, 44 + (i * 13) % 80, i % 2 ? '#f6f7e965' : '#e5f6f34f');
  }
  ctx.fillStyle = '#faffff19';
  for (const lane of raceLanes) {
    ctx.beginPath();
    ctx.moveTo(laneX(lane, 0) - 25, 0);
    ctx.lineTo(laneX(lane, 0) + 25, 0);
    ctx.lineTo(laneX(lane, height) + 45, height);
    ctx.lineTo(laneX(lane, height) - 45, height);
    ctx.fill();
    ctx.beginPath();
    ctx.strokeStyle = '#eefcff40';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 14]);
    ctx.lineDashOffset = -state.distance % 20;
    ctx.moveTo(laneX(lane, 0), 0);
    ctx.lineTo(laneX(lane, height), height);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const sectorIndex = Math.floor(state.distance / raceSectorLength);
  for (let i = Math.min(level.sectors.length - 1, sectorIndex + 3); i >= Math.max(0, sectorIndex - 1); i--) {
    const sector = level.sectors[i];
    const y = playerY - ((i + 1) * raceSectorLength - state.distance) * .93;
    if (y < -25 || y > height + 24) continue;
    if (i === sectorIndex) {
      const wind = ctx.createLinearGradient(0, y, 0, playerY + 45);
      wind.addColorStop(0, '#ffe57500');
      wind.addColorStop(.76, '#ffe5755c');
      wind.addColorStop(1, '#ffe57500');
      ctx.fillStyle = wind;
      ctx.beginPath();
      ctx.moveTo(laneX(sector.fast, y) - 24, y);
      ctx.lineTo(laneX(sector.fast, y) + 24, y);
      ctx.lineTo(laneX(sector.fast, playerY + 45) + 37, playerY + 45);
      ctx.lineTo(laneX(sector.fast, playerY + 45) - 37, playerY + 45);
      ctx.fill();
    }
    const last = i === level.sectors.length - 1;
    if (last) {
      ctx.fillStyle = '#fdfbf4';
      for (let j = 0; j < 17; j++) ctx.fillRect(59 + j * 26, y - (j % 2) * 7 - 29, 14, 7);
    }
    gate(ctx, laneX(sector.safe, y), y, false, false, i === sectorIndex);
    gate(ctx, laneX(sector.fast, y), y, true, sector.air === 'crosswind', i === sectorIndex);
  }

  const rivalY = playerY - (state.rivalDistance - state.distance) * .93;
  const rivalLane = raceSector(level, state.rivalDistance)?.safe ?? 1;
  if (rivalY > -30 && rivalY < height + 30) {
    glider(ctx, laneX(rivalLane, rivalY) + (rivalLane === state.lane ? 25 : 0), rivalY - 5, true);
  }
  glider(ctx, laneX(state.lane, playerY), playerY, false);
  if (state.braced) {
    ctx.beginPath();
    ctx.strokeStyle = '#bbfff0';
    ctx.lineWidth = 2;
    ctx.ellipse(laneX(state.lane, playerY), playerY, 36, 34, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function mountRace(host: HTMLElement, seed: number, levels?: readonly RaceLevel[], checkpoint?: Checkpoint): () => void {
  const count = levels?.length || raceLevelCount;
  const levelAt = (stage: number) => levels?.[stage] ?? createRaceLevel(seed, stage);
  let stage = checkpoint?.stage ?? 0;
  let level = levelAt(stage);
  let state = startRace();
  let started = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const root = node('section', undefined, 'cloud-race');
  root.setAttribute('aria-label', 'Гонки на облаках');
  const top = node('header', undefined, 'cloud-race-top');
  const title = node('h2');
  const round = node('span', undefined, 'cloud-race-count');
  top.append(title, round);
  const scoreboard = node('div', undefined, 'cloud-race-score');
  const gates = node('strong');
  const place = node('strong');
  scoreboard.append(gates, place);
  const canvas = node('canvas', undefined, 'cloud-race-sky');
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  ctx?.scale(2, 2);
  const track = node('div', undefined, 'cloud-race-track');
  const mine = node('span', undefined, 'cloud-race-marker cloud-race-mine');
  const rival = node('span', undefined, 'cloud-race-marker cloud-race-rival');
  track.append(mine, rival);
  track.setAttribute('aria-hidden', 'true');
  const weather = node('p', undefined, 'cloud-race-weather');
  const steering = node('div', undefined, 'cloud-race-steer');
  steering.setAttribute('aria-label', 'Выбор полосы');
  const makeButton = (text: string, css: string, callback: () => void) => {
    const button = node('button', text, css);
    button.type = 'button';
    button.addEventListener('click', callback);
    return button;
  };
  const lanes = raceLanes.map(lane => makeButton(laneNames[lane], '', () => steer(lane)));
  steering.append(...lanes);
  const actions = node('div', undefined, 'cloud-race-actions');
  const play = makeButton('Старт', 'cloud-race-play', () => {
    if (timer !== undefined) pause();
    else if (!over()) {
      started = true;
      timer = setInterval(tick, 155);
      lanes[state.lane].focus();
    }
    update();
  });
  const brace = makeButton('Держать курс', 'cloud-race-brace', stabilize);
  const retry = makeButton('Заново', '', () => open(stage));
  actions.append(play, brace, retry);
  const status = node('p', objective, 'cloud-race-status');
  status.setAttribute('role', 'status');
  status.dataset.voice = 'race';
  const info = node('details', undefined, 'cloud-race-info');
  info.append(
    node('summary', 'Как обогнать соперника?'),
    node('p', 'Мятные ворота ведут по спокойной полосе. Золотые ворота ускоряют: ⇈ подхватывает, ↗ сносит в сторону. На полосе ↗ включи «Держать курс», а для ⇈ выключи его.'),
    node('p', 'Коснись полосы или выбери её стрелками ← →. Пробел включает и выключает удержание курса.'),
  );
  const finish = node('div', undefined, 'cloud-race-finish');
  const finishTitle = node('h3');
  const finishText = node('p');
  const next = makeButton('Следующая трасса', 'cloud-race-play', () => open((stage + 1) % count));
  finish.append(finishTitle, finishText, next);
  root.append(top, scoreboard, canvas, track, weather, steering, actions, status, info, finish);
  root.addEventListener('keydown', onKey);
  canvas.addEventListener('pointerdown', event => {
    const bounds = canvas.getBoundingClientRect();
    const x = (event.clientX - bounds.left) * width / bounds.width;
    steer(x < width * .38 ? 0 : x > width * .62 ? 2 : 1);
  });
  host.append(root);
  update();

  function over() { return state.event === 'won' || state.event === 'lost'; }
  function steer(lane: RaceLane) {
    state = steerRace(state, lane);
    update();
  }
  function stabilize() {
    state = braceRace(state);
    update();
  }
  function onKey(event: KeyboardEvent) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      steer(raceLanes[Math.max(0, Math.min(2, state.lane + (event.key === 'ArrowLeft' ? -1 : 1)))]);
    } else if (event.code === 'Space' && !event.repeat && event.target !== play &&
      event.target !== retry && event.target !== next && !(event.target instanceof HTMLElement && event.target.tagName === 'SUMMARY')) {
      event.preventDefault();
      stabilize();
    }
  }
  function pause() {
    clearInterval(timer);
    timer = undefined;
  }
  function open(index: number) {
    pause();
    stage = index;
    checkpoint?.change(stage)
    level = levelAt(stage);
    state = startRace();
    started = false;
    status.textContent = objective;
    update();
    play.focus();
  }
  function tick() {
    state = stepRace(level, state);
    if (over()) pause();
    if (state.event === 'gate') status.textContent = `Ворота пройдены: ${state.gates}.`;
    if (state.event === 'miss') status.textContent = 'Мимо ворот! Следующие уже видны впереди.';
    if (state.event === 'gust') status.textContent = 'Ветер сдвинул планер. Удерживай курс в боковом потоке.';
    if (state.event === 'won') status.textContent = 'Победа!';
    if (state.event === 'lost') status.textContent = 'Финиш!';
    update();
  }
  function update() {
    const ended = over();
    const sector = raceSector(level, state.distance);
    const total = level.sectors.length * raceSectorLength;
    title.textContent = level.title;
    round.textContent = `Трасса ${stage + 1} / ${count}`;
    gates.textContent = `Ворота ${state.gates} / ${level.gatesNeeded}`;
    place.textContent = ended ? 'Финиш' : state.ticks === 0 || state.rivalDistance === state.distance
      ? 'Летим рядом' : state.distance > state.rivalDistance ? 'Ты впереди' : 'Соперник впереди';
    mine.style.left = `${100 * state.distance / total}%`;
    rival.style.left = `${100 * state.rivalDistance / total}%`;
    weather.textContent = sector
      ? `${sector.air === 'tailwind' ? '⇈ Попутный' : '↗ Боковой'} ветер: ${laneNames[sector.fast].toLowerCase()} · спокойно: ${laneNames[sector.safe].toLowerCase()}`
      : 'Финишная черта пройдена';
    lanes.forEach((lane, i) => {
      lane.setAttribute('aria-pressed', String(i === state.lane));
      lane.dataset.flow = !sector ? '' : i === sector.fast ? 'fast' : i === sector.safe ? 'safe' : '';
      lane.disabled = ended;
    });
    brace.setAttribute('aria-pressed', String(state.braced));
    brace.disabled = ended;
    play.disabled = ended;
    play.textContent = timer !== undefined ? 'Пауза' : started ? 'Продолжить' : 'Старт';
    finish.hidden = !ended;
    next.hidden = state.event !== 'won';
    if (ended) {
      finishTitle.textContent = state.event === 'won' ? 'Кубок твой!' : 'Ты долетел до финиша';
      finishText.textContent = state.event === 'won' ? `Пройдено ворот: ${state.gates} из ${level.sectors.length}.`
        : state.gates < level.gatesNeeded ? `Для победы нужно ещё ворот: ${level.gatesNeeded - state.gates}.`
        : 'Соперник прилетел первым. Используй золотые ворота для обгона.';
      next.textContent = stage + 1 === count ? 'К первой трассе' : 'Следующая трасса';
    }
    if (ctx) paint(ctx, level, state, stage);
  }
  return () => {
    pause();
    root.remove();
  };
}
