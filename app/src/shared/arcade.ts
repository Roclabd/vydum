import type { Game, Obstacle } from './game.ts';
import ArcadeBody from 'phaser/src/physics/arcade/Body.js';
import ArcadeWorld from 'phaser/src/physics/arcade/World.js';

export type Point = { x: number; y: number };
export type Platform = {
  x: number;
  y: number;
  width: number;
  kind: 'roof' | 'left-pit' | 'right-pit' | 'bridge' | 'finish' | 'dew' | 'skip' | 'sun' | 'shade' | Obstacle;
  label: string;
};

export type Course = { start: Point; platforms: Platform[]; pits?: true; wind?: number; extra?: Obstacle };
export type Attempt = {
  stage: number;
  water: number;
  position: Point;
  velocity: Point | null;
  status: 'ready' | 'flying' | 'lost' | 'won';
  reason: string;
  stars: number;
  launching?: boolean;
};

export const world = { width: 360, height: 405, step: 1 / 120, gravity: 780 };
const arcade = new ArcadeWorld({ sys: { scale: world } }, { gravity: { x: 0, y: world.gravity }, useTree: false });
// The saved attempt owns the state. The scratch body lets the browser, previews and server run the same tick.
const body = new ArcadeBody(arcade);
arcade.add(body);
const start = { x: 180, y: 208 };
const pitTop = 294;
const pitBottom = 356;
const platform = (kind: Platform['kind'], x: number, width: number, label: string, y = pitTop): Platform =>
  ({ x, y, width, kind, label });

export function stageCount(game: Game) {
  return (game.theme === 'cat' ? 3 : 4) + (game.route?.length ?? 0);
}

export function checkpoint(game: Game) {
  return 1 + (game.route?.length ?? 0);
}

export function course(game: Game, index: number): Course {
  const extra = game.route?.[index - 1];
  if (extra) {
    const n = (game.layout ?? 0) + index * 31;
    const sign = n % 2 ? -1 : 1;
    const size = game.difficulty === 'hard' ? 58 : game.difficulty === 'easy' ? 110 : 84;
    const y = 257 + n * 13 % 47;
    const x = 180 + sign * (61 + n * 11 % 29);
    const target = platform(extra, x, size, {
      cloud: 'Облако', wind: 'Сквозь ветер', bounce: 'Батут', star: 'Звезда'
    }[extra], y);
    const platforms = [target];
    if (extra === 'star') platforms.push(platform('cloud', 360 - x, 96, 'Обход', y + 18));
    return { start, platforms, extra, wind: extra === 'wind' ? -sign * 106 : 0 };
  }
  const stage = index === 0 ? 0 : index - (game.route?.length ?? 0);
  const finishX = game.layout === undefined ? 222 : 85 + (game.layout * 19) % 191;
  const finishWidth = game.difficulty === 'easy' ? 144 : game.difficulty === 'hard' ? 58 : 106;
  const spread = game.layout === undefined ? 91 : 78 + game.layout % 28;
  if (game.theme === 'cat') {
    switch (stage) {
      case 0: return { start, platforms: [platform('roof', 180, 144, 'Крыша перед ямами')] };
      case 1: return {
        start,
        pits: true,
        platforms: [
          platform('left-pit', 180 - spread, 100, 'Звонки по краям'),
          platform('right-pit', 180 + spread, 100, 'Звонок на дне'),
        ],
      };
      default: return { start, platforms: [platform('finish', finishX, finishWidth, 'Крыша у Луны')] };
    }
  }
  switch (stage) {
    case 0: return { start, platforms: [platform('dew', 180, 128, 'Две капли росы')] };
    case 1: return { start, platforms: [
      platform('skip', 89, 90, 'Дальше без росы'),
      platform('dew', 271, 90, 'Ещё одна капля'),
    ] };
    case 2: return { start, platforms: [
      platform('sun', 89, 90, game.law === 'sun-one' ? 'Солнце: −1' : 'Солнце: −2'),
      platform('shade', 271, 90, 'Тень: вода останется'),
    ] };
    default: return { start, platforms: [platform('finish', finishX, finishWidth, 'Роса у цветка: +1')] };
  }
}

export function getWidth(game: Game, attempt: Attempt) {
  if (game.theme === 'drop') return 14 + attempt.water * 8;
  if (game.law === 'steady') return game.giant ? 168 : 140;
  const pivot = checkpoint(game);
  if (attempt.stage === 0 && attempt.status === 'ready') return 140;
  if (attempt.stage < pivot || (attempt.stage === pivot && attempt.status === 'ready')) return 120;
  return 80;
}

function ready(game: Game, stage: number, water: number, reason = '', stars = 0): Attempt {
  return { stage, water, position: course(game, stage).start, stars, velocity: null, status: 'ready', reason };
}

export function begin(game: Game, previousStage = 0): Attempt {
  if (previousStage > 0) return ready(game, checkpoint(game), game.theme === 'drop' ? 4 : 0);
  return ready(game, 0, game.theme === 'drop' ? 2 : 0);
}

export function retry(game: Game, attempt: Attempt): Attempt {
  if (attempt.status === 'won') return begin(game);
  if (attempt.status !== 'lost') return attempt;
  if (game.theme === 'drop' && attempt.stage > checkpoint(game)) {
    return ready(game, checkpoint(game), 4, 'Можно заново решить, брать ли лишнюю каплю.', attempt.stars);
  }
  return ready(game, attempt.stage, attempt.water, '', attempt.stars);
}

export function launch(attempt: Attempt, pull: Point): Attempt {
  if (attempt.status !== 'ready' || !Number.isFinite(pull.x) || !Number.isFinite(pull.y)) return attempt;
  const length = Math.hypot(pull.x, pull.y);
  if (length < 12) return attempt;
  const scale = 5 * Math.min(1, 90 / length);
  return { ...attempt, status: 'flying', launching: true,
    velocity: { x: -pull.x * scale, y: -pull.y * scale }, reason: '' };
}

function stop(attempt: Attempt, status: 'lost' | 'won', reason: string): Attempt {
  return { ...attempt, velocity: null, status, reason };
}

function land(game: Game, attempt: Attempt, target: Platform, bottom = false): Attempt {
  const stage = attempt.stage === 0 ? 0 : attempt.stage - (game.route?.length ?? 0);
  const advance = (water: number, reason = '', stars = attempt.stars) =>
    ready(game, attempt.stage + 1, water, reason, stars);
  if (attempt.stage > 0 && attempt.stage < checkpoint(game)) {
    const star = target.kind === 'star';
    return advance(attempt.water, star ? 'Звезда твоя!' : '', attempt.stars + Number(star));
  }
  if (game.theme === 'cat') {
    if (target.kind === 'roof') return advance(0);
    if (target.kind === 'finish') return stop(attempt, 'won', game.win);
    const rang = target.kind === 'left-pit' ? !bottom : bottom;
    if (rang !== (game.goal === 'wake')) {
      return stop(attempt, 'lost', rang ? 'Пицца задела звонки. Для тихой доставки нужна другая яма.' :
        'Пицца не задела звонки. Попробуй другую яму.');
    }
    return advance(0, rang ? 'Звонки сработали. Прыгай на крышу у Луны.' :
      'Звонки молчат. Прыгай на крышу у Луны.');
  }
  if (stage < 2) {
    const water = attempt.water + (target.kind === 'dew' ? 2 - stage : 0);
    return advance(water);
  }
  if (stage === 2) {
    const water = attempt.water - (target.kind === 'sun' ? (game.law === 'sun-one' ? 1 : 2) : 0);
    if (water > 3) return stop({ ...attempt, water }, 'lost', 'Капля слишком большая для щели.');
    return advance(water, 'Капля прошла щель. Осталась роса у цветка.');
  }
  const final = { ...attempt, water: attempt.water + 1 };
  return final.water === 4 ? stop(final, 'won', game.win) :
    stop(final, 'lost', 'Цветку нужно четыре капли воды. Перед солнцем попробуй взять больше росы.');
}

export function step(game: Game, attempt: Attempt): Attempt {
  if (!attempt.velocity) return attempt;
  const { platforms, pits, wind, extra } = course(game, attempt.stage);
  const width = getWidth(game, attempt);
  body.setSize(width, 20, false);
  body.reset(attempt.position.x - width / 2, attempt.position.y - 20);
  const firstTick = attempt.launching;
  const boost = firstTick ? Math.sqrt((game.jump ?? 1) * (extra === 'bounce' ? 1.6 : 1)) : 1;
  body.setAccelerationX(wind ?? 0);
  body.setVelocity(attempt.velocity.x, attempt.velocity.y * boost);
  arcade.step(world.step);
  const velocity = { x: body.velocity.x, y: body.velocity.y };
  const position = { x: body.x + width / 2, y: body.y + 20 };
  const next = { ...attempt, position, velocity, launching: false };
  const crossed = (y: number) => attempt.position.y <= y && y < position.y;
  const centerAt = (y: number) => attempt.position.x +
    (position.x - attempt.position.x) * (y - attempt.position.y) / (position.y - attempt.position.y);
  const half = getWidth(game, next) / 2;
  if (velocity.y > 0) {
    for (const target of platforms) {
      const left = target.x - target.width / 2;
      const right = target.x + target.width / 2;
      if (crossed(target.y)) {
        const x = centerAt(target.y);
        if (!pits && x >= left && x <= right) return land(game, next, target);
        if (pits && x - half <= left && x + half >= right) return land(game, next, target);
      }
      if (pits && crossed(pitBottom)) {
        const x = centerAt(pitBottom);
        if (x - half >= left && x + half <= right) return land(game, next, target, true);
      }
    }
  }
  return position.x < -80 || position.x > world.width + 80 || position.y > world.height ?
    stop(next, 'lost', 'Мимо опоры. Можно повторить прыжок.') : next;
}

export function previewJump(game: Game, attempt: Attempt, pull: Point) {
  let preview = launch(attempt, pull);
  const points: Point[] = [];
  let last = preview;
  for (let tick = 1; preview.status === 'flying' && tick <= 300; tick++) {
    last = preview;
    preview = step(game, preview);
    if (preview.status === 'flying' && tick % 7 === 0) points.push(preview.position);
  }
  const miss = preview.status === 'flying' || preview.reason.startsWith('Мимо');
  return { points, contact: !miss && points.length ? last.position : undefined };
}

export function aim(game: Game, attempt: Attempt, pull: Point) {
  return previewJump(game, attempt, pull).points;
}

export function replay(game: Game, pulls: Point[]): Attempt {
  let attempt = begin(game);
  for (const pull of pulls) {
    attempt = launch(attempt, pull);
    for (let i = 0; attempt.status === 'flying' && i < 360; i++) attempt = step(game, attempt);
    if (attempt.status !== 'ready') break;
  }
  return attempt;
}

// Estimate a centre shot analytically. The fixed-step simulator checks the actual hit.
export function pullTo(game: Game, attempt: Attempt, target: Platform): Point {
  const level = course(game, attempt.stage);
  const bottom = level.pits && game.theme === 'cat' && game.law === 'shrink';
  const y = bottom ? pitBottom : target.y;
  const vy = 195 * Math.sqrt((game.jump ?? 1) * (level.extra === 'bounce' ? 1.6 : 1));
  const t = (vy + Math.sqrt(vy * vy + 2 * world.gravity * (y - start.y))) / world.gravity;
  return { x: -(target.x - start.x - .5 * (level.wind ?? 0) * t * t) / (5 * t), y: 39 };
}

export function winningInputs(game: Game): Point[] {
  return Array.from({ length: stageCount(game) }, (_, index) => {
    const level = course(game, index);
    let pick = 0;
    if (level.pits && game.theme === 'cat') pick = Number((game.goal === 'wake') === (game.law === 'shrink'));
    if (game.theme === 'drop' && index === checkpoint(game)) pick = Number(game.law === 'sun-two');
    return pullTo(game, ready(game, index, 0), level.platforms[pick]);
  });
}

export function stageHint(game: Game, attempt: Attempt): string {
  if (attempt.status === 'won') return attempt.reason + (attempt.stars ? ' ★ ' + attempt.stars : '');
  if (attempt.status === 'lost') return attempt.reason;
  const level = course(game, attempt.stage);
  if (level.extra) return {
    cloud: 'Допрыгни до облака.',
    wind: level.wind! > 0 ? 'Ветер сносит вправо. Целься левее!' : 'Ветер сносит влево. Целься правее!',
    bounce: 'Батут подкинет тебя выше. Тяни чуть слабее.',
    star: 'Поймаешь звезду или пойдёшь в обход?',
  }[level.extra];
  if (attempt.stage === 0) return game.theme === 'cat' ? 'Потяни героя вниз и отпусти. Цель — крыша!' :
    'Начни с двух капель росы.';
  if (level.pits) return (game.theme === 'cat' && game.goal === 'wake' ? 'Задень звонки. ' : 'Избегай звона. ') +
    (game.law === 'shrink' ? 'Пицца пролетит на дно.' : 'Пицца ляжет на края.');
  if (attempt.stage === stageCount(game) - 1) return game.theme === 'cat' ? 'Остался прыжок на крышу у Луны!' : 'У цветка ещё одна капля. Нужно ровно четыре!';
  if (attempt.stage === checkpoint(game)) return 'Перед щелью нужно 3 капли. Солнце заберёт ' + (game.law === 'sun-one' ? 'одну.' : 'две.');
  return 'Выбери, куда прыгнуть. В щель пройдут три капли.';
}
