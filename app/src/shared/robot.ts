import { z } from 'zod';

const point = z.object({ x: z.number().int().min(0).max(5), y: z.number().int().min(0).max(5) }).strict();
export const robotDirections = ['up', 'right', 'down', 'left'] as const;
const direction = z.enum(robotDirections);
export const robotRepeatMin = 2;
export const robotRepeatMax = 6;
export const robotBodyMax = 2;
const cardShape = (minimum: number) => z.union([
  direction,
  z.literal('mail'),
  z.object({
    repeat: z.number().int().min(robotRepeatMin).max(robotRepeatMax),
    body: z.array(direction).min(minimum).max(robotBodyMax),
  }).strict(),
]);
const card = cardShape(1);
// An unfinished loop is allowed in the editor, never in the generated puzzle.
const attemptShape = z.object({
  stage: z.number().int().min(0).max(2),
  found: z.number().int().min(0).max(35).optional(),
  program: z.array(cardShape(0)).max(12),
  clock: z.object({
    period: z.union([z.literal(2), z.literal(3), z.literal(4)]),
    delay: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  }).strict().optional(),
}).strict();

export function readRobotAttempt(raw: string | null, stage: number, level: RobotLevel) {
  if (!raw || raw.length > 2048) return;
  try {
    const result = attemptShape.safeParse(JSON.parse(raw));
    if (!result.success || result.data.stage !== stage || (result.data.found ?? 0) >= level.paths.length) return;
    if (robotCardCost(result.data.program) > level.cardLimit) return;
    if (level.kind !== 'loop' && result.data.program.some(card => typeof card === 'object')) return;
    return result.data;
  } catch { return; }
}

const levelShape = z.object({
  title: z.string().trim().min(1).max(60),
  kind: z.enum(['route', 'loop', 'debug']),
  width: z.number().int().min(2).max(6),
  height: z.number().int().min(2).max(6),
  start: point,
  mailbox: point,
  paths: z.array(point).min(2).max(36),
  cardLimit: z.number().int().min(2).max(12),
  initialProgram: z.array(card).max(12),
}).strict();

export type RobotPoint = z.infer<typeof point>;
export type RobotDirection = z.infer<typeof direction>;
export type RobotCard = z.infer<typeof card>;
export type RobotLevel = z.infer<typeof levelShape>;
export type RobotInstruction = {
  action: RobotDirection | 'mail';
  slot: number;
  iteration?: number;
  bodyIndex?: number;
};
export type RobotState = {
  position: RobotPoint;
  cursor: number;
  event: 'ready' | 'move' | 'blocked' | 'address' | 'unfinished' | 'needLoop' | 'stamps' | 'won';
  active?: RobotInstruction;
  attempted?: RobotPoint;
  usedLoop: boolean;
};

export const robotLevelCount = 3;
const moves: Record<RobotDirection, RobotPoint> = {
  up: { x: 0, y: -1 }, right: { x: 1, y: 0 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 },
};

export function sameRobotPoint(a: RobotPoint, b: RobotPoint): boolean {
  return a.x === b.x && a.y === b.y;
}

function move(from: RobotPoint, action: RobotDirection): RobotPoint {
  return { x: from.x + moves[action].x, y: from.y + moves[action].y };
}

export function robotCardCost(program: readonly RobotCard[]): number {
  return program.reduce((sum, item) => sum + (typeof item === 'object' ? 1 + item.body.length : 1), 0);
}

export function expandRobotProgram(program: readonly RobotCard[]): RobotInstruction[] {
  return program.flatMap((item, slot): RobotInstruction[] => {
    if (typeof item === 'string') return [{ action: item, slot }];
    return Array.from({ length: item.repeat }, (_, cycle) =>
      item.body.map((action, bodyIndex) => ({ action, slot, iteration: cycle + 1, bodyIndex }))
    ).flat();
  });
}

export function startRobot(level: RobotLevel): RobotState {
  return { position: level.start, cursor: 0, event: 'ready', usedLoop: false };
}

export function robotStopped(state: RobotState): boolean {
  return state.event !== 'ready' && state.event !== 'move';
}

export function stepRobot(level: RobotLevel, instructions: readonly RobotInstruction[], state: RobotState): RobotState {
  if (robotStopped(state)) return state;
  const active = instructions[state.cursor];
  if (!active) return { ...state, event: 'unfinished' };
  const next = { ...state, active, cursor: state.cursor + 1, usedLoop: state.usedLoop || active.iteration !== undefined };
  if (active.action === 'mail') {
    if (!sameRobotPoint(state.position, level.mailbox)) return { ...next, event: 'address' };
    return { ...next, event: level.kind === 'loop' && !state.usedLoop ? 'needLoop' : 'won' };
  }
  const position = move(state.position, active.action);
  if (!level.paths.some((tile) => sameRobotPoint(tile, position))) {
    return { ...next, attempted: position, event: 'blocked' };
  }
  return { ...next, position, event: 'move' };
}

const key = (position: RobotPoint) => `${position.x},${position.y}`;

/** Check that an edited board still has a legal solution within its card budget. */
function canDeliver(level: RobotLevel, roads: ReadonlySet<string>): boolean {
  type Candidate = { position: RobotPoint; hasLoop: boolean };
  const remaining = level.cardLimit - 1; // Reserve a card for posting the letter.
  const queues: Candidate[][] = Array.from({ length: remaining + 1 }, () => []);
  const seen = new Set<string>();
  const bodies: RobotDirection[][] = robotDirections.flatMap((first) => [
    [first], ...robotDirections.map((second) => [first, second]),
  ]);
  queues[0].push({ position: level.start, hasLoop: false });
  for (let cost = 0; cost <= remaining; cost++) {
    for (const { position, hasLoop } of queues[cost]) {
      const id = key(position) + ':' + Number(hasLoop);
      if (seen.has(id)) continue;
      seen.add(id);
      if (sameRobotPoint(position, level.mailbox) && (hasLoop || level.kind !== 'loop')) return true;
      if (cost < remaining) {
        for (const action of robotDirections) {
          const destination = move(position, action);
          if (roads.has(key(destination))) queues[cost + 1].push({ position: destination, hasLoop });
        }
      }
      if (level.kind !== 'loop') continue;
      for (const body of bodies) {
        const loopCost = cost + 1 + body.length;
        if (loopCost > remaining) continue;
        let destination = position;
        for (let count = 1; count <= robotRepeatMax; count++) {
          const first = move(destination, body[0]);
          const last = body[1] ? move(first, body[1]) : first;
          if (!roads.has(key(first)) || !roads.has(key(last))) break;
          destination = last;
          if (count >= robotRepeatMin) queues[loopCost].push({ position: destination, hasLoop: true });
        }
      }
    }
  }
  return false;
}

export function isRobotLevel(value: unknown): value is RobotLevel {
  const parsed = levelShape.safeParse(value);
  if (!parsed.success) return false;
  const level = parsed.data;
  const roads = new Set(level.paths.map(key));
  if (roads.size !== level.paths.length || !roads.has(key(level.start)) || !roads.has(key(level.mailbox)) ||
      sameRobotPoint(level.start, level.mailbox) || level.paths.some(({ x, y }) => x >= level.width || y >= level.height) ||
      robotCardCost(level.initialProgram) > level.cardLimit) return false;
  if (level.kind === 'debug') {
    const instructions = expandRobotProgram(level.initialProgram);
    let state = startRobot(level);
    while (!robotStopped(state)) state = stepRobot(level, instructions, state);
    if (state.event !== 'blocked' && state.event !== 'address') return false;
  } else if (level.initialProgram.length > 0) return false;
  if (level.kind !== 'loop' && level.initialProgram.some((item) => typeof item === 'object')) return false;
  return canDeliver(level, roads);
}

export function createRobotLevel(seed: number, stage = 0): RobotLevel {
  const kind = stage === 1 ? 'loop' : stage === 2 ? 'debug' : 'route';
  let variant = Math.imul((seed | 0) ^ Math.imul(stage + 1, 0x9e3779b9), 0x85ebca6b);
  variant ^= variant >>> 13;
  const transform = (x: number, y: number): RobotPoint => {
    const px = variant & 1 ? 5 - x : x;
    const py = variant & 2 ? 5 - y : y;
    return variant & 4 ? { x: py, y: px } : { x: px, y: py };
  };
  const turns = kind === 'loop' ? 3 + ((variant >>> 3) & 1) : 0;
  let source: [number, number][];
  if (kind === 'loop') {
    source = [[1, 0]];
    for (let i = 0; i < turns; i++) source.push([1 + i, 1 + i], [2 + i, 1 + i]);
  } else if (kind === 'route') {
    source = variant & 8 ? [[1, 4], [1, 3], [2, 3], [3, 3], [3, 2]]
      : [[1, 4], [2, 4], [2, 3], [2, 2], [3, 2]];
  } else {
    source = [[1, 4], [1, 3], [1, 2], [2, 2], [3, 2], [3, 1]];
  }
  const paths = source.map(([x, y]) => transform(x, y));
  const initialProgram: RobotCard[] = [];
  if (kind === 'debug') {
    const badSlot = variant & 8 ? 2 : 3;
    for (let i = 0; i < paths.length - 1; i++) {
      const from = paths[i];
      const correct = robotDirections.find((action) => sameRobotPoint(move(from, action), paths[i + 1]));
      const bad = robotDirections.find((action) => !paths.some((tile) => sameRobotPoint(tile, move(from, action))));
      initialProgram.push((i === badSlot ? bad : correct) ?? 'up');
    }
    initialProgram.push('mail');
  }
  return {
    title: kind === 'route' ? 'Первое письмо' : kind === 'loop' ? 'Лестница облаков' : 'Почини маршрут',
    kind, width: 6, height: 6, start: paths[0], mailbox: paths[paths.length - 1], paths,
    cardLimit: kind === 'loop' ? 4 : paths.length,
    initialProgram,
  };
}
