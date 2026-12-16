export type GravityDirection = 'down' | 'left' | 'up' | 'right'
export type GravityPoint = Readonly<{ x: number; y: number }>
export type GravityOptions = Readonly<{ gates?: 1 | 2; slowZones?: boolean; exchange?: boolean }>
export type GravityLevel = Readonly<{
  seed: number
  width: number
  height: number
  start: GravityPoint
  exit: GravityPoint
  initialDirection: GravityDirection
  tiles: readonly string[]
  samples: readonly GravityPoint[]
  circuits: readonly Readonly<{ switch: GravityPoint; gate: GravityPoint }>[]
  slowZones: readonly GravityPoint[]
  exchange?: Readonly<{ dock: GravityPoint; probe: GravityPoint; glass: GravityPoint }>
}>
export type GravityRun = Readonly<{
  position: GravityPoint
  direction: GravityDirection
  speed: number
  samples: readonly boolean[]
  circuits: readonly boolean[]
  turns: number
  won: boolean
  probePosition?: GravityPoint
}>

export const gravityVector: Readonly<Record<GravityDirection, GravityPoint>> = {
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  up: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
}

export const gravityRadius = 0.26

export function createGravityLevel(seed: number, options: GravityOptions = {}): GravityLevel {
  const width = 15
  const height = 10
  const normalizedSeed = seed >>> 0
  let randomState = (normalizedSeed ^ 0x9e3779b9) >>> 0
  const next = (count: number) => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0
    return Math.floor(randomState / 0x100000000 * count)
  }

  const x = [1, 4 + next(2), 7 + next(2), 10 + next(2), 13]
  const top = [1 + next(2), 1 + next(2)]
  const bottom = [6 + next(2), 7 + next(2), 6 + next(2)]
  const mirrorX = next(2) === 1
  const mirrorY = next(2) === 1
  const a = { x: x[0], y: bottom[0] }
  const b = { x: x[0], y: top[0] }
  const c = { x: x[1], y: top[0] }
  const d = { x: x[1], y: bottom[1] }
  const e = { x: x[2], y: bottom[1] }
  const f = { x: x[2], y: top[1] }
  const g = { x: x[3], y: top[1] }
  const h = { x: x[3], y: bottom[2] }
  const i = { x: x[4], y: bottom[2] }

  const mirror = (p: GravityPoint): GravityPoint => ({
    x: mirrorX ? width - 1 - p.x : p.x,
    y: mirrorY ? height - 1 - p.y : p.y,
  })
  const grid = Array.from({ length: height }, () => Array<string>(width).fill('#'))
  const carve = (from: GravityPoint, to: GravityPoint) => {
    for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y++) {
      for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x++) {
        const cell = mirror({ x, y })
        grid[cell.y][cell.x] = '.'
      }
    }
  }

  const path = [a, b, c, d, e, f, g, h, i]
  for (let step = 1; step < path.length; step++) carve(path[step - 1], path[step])

  const exit = options.exchange ? { x: i.x, y: i.y - 2 } : i
  const exchange = options.exchange ? {
    dock: mirror(h), probe: mirror(i), glass: mirror({ x: h.x + 1, y: h.y }),
  } : undefined
  if (exchange) {
    carve(i, exit)
    grid[exchange.glass.y][exchange.glass.x] = '#'
  }
  const circuits = [
    { switch: mirror(b), gate: mirror({ x: c.x, y: c.y + 2 }) },
  ]
  if ((options.gates ?? (next(2) + 1)) === 2) {
    circuits.push({ switch: mirror(f), gate: mirror({ x: h.x, y: g.y + 2 }) })
  }
  const slowZones = options.slowZones === false ? [] : [
    mirror({ x: e.x, y: e.y - 2 }),
    mirror({ x: e.x, y: e.y - 3 }),
    mirror({ x: g.x, y: g.y + 1 }),
  ]

  return {
    seed: normalizedSeed, width, height, start: mirror(a), exit: mirror(exit),
    initialDirection: mirrorY ? 'up' : 'down',
    tiles: grid.map(row => row.join('')), circuits, slowZones,
    samples: [mirror(d), mirror(f), mirror(h)],
    ...(exchange ? { exchange } : {}),
  }
}

export function createGravityLevels(seed: number, options?: GravityOptions): readonly GravityLevel[] {
  return [0, 1, 2].map(index => createGravityLevel(seed + Math.imul(index, 0x85ebca6b), {
    ...options,
    exchange: options?.exchange ?? index > 0,
  }))
}

export function startGravityRun(level: GravityLevel): GravityRun {
  return {
    position: { x: level.start.x + 0.5, y: level.start.y + 0.5 },
    direction: level.initialDirection, speed: 0, turns: 0,
    samples: level.samples.map(() => false),
    circuits: level.circuits.map(() => false),
    won: false,
    ...(level.exchange ? { probePosition: tileCenter(level.exchange.probe) } : {}),
  }
}

export function turnGravity(run: GravityRun, direction: GravityDirection): GravityRun {
  if (run.won || direction === run.direction) return run
  return { ...run, direction, speed: 0, turns: run.turns + 1 }
}

function tileCenter(tile: GravityPoint): GravityPoint {
  return { x: tile.x + 0.5, y: tile.y + 0.5 }
}

function touchesTile(position: GravityPoint, tile: GravityPoint): boolean {
  return Math.abs(position.x - tile.x - 0.5) <= 0.44 &&
    Math.abs(position.y - tile.y - 0.5) <= 0.44
}

export function gravitySwitchInReach(level: GravityLevel, run: GravityRun): number {
  return level.circuits.findIndex((circuit, index) =>
    !run.circuits[index] && touchesTile(run.position, circuit.switch))
}

export function closeGravityCircuit(level: GravityLevel, run: GravityRun): GravityRun {
  const switchIndex = gravitySwitchInReach(level, run)
  if (run.won || switchIndex < 0) return run
  return { ...run, circuits: run.circuits.map((active, index) => active || index === switchIndex) }
}

export function gravityCanExchange(level: GravityLevel, run: GravityRun): boolean {
  const { exchange } = level
  const { probePosition, position } = run
  if (!exchange || !probePosition || run.won || run.speed > 0 || blocked(level, run, probePosition)) return false
  const { dock, probe } = exchange
  return (touchesTile(position, dock) && touchesTile(probePosition, probe)) ||
    (touchesTile(position, probe) && touchesTile(probePosition, dock))
}

export function exchangeGravityProbe(level: GravityLevel, run: GravityRun): GravityRun {
  if (!run.probePosition || !gravityCanExchange(level, run)) return run
  return { ...run, position: run.probePosition, probePosition: run.position }
}

export function isGravitySlowed(level: GravityLevel, position: GravityPoint): boolean {
  const x = Math.floor(position.x)
  const y = Math.floor(position.y)
  return level.slowZones.some(tile => tile.x === x && tile.y === y)
}

function blocked(level: GravityLevel, run: GravityRun, position: GravityPoint): boolean {
  // Ignore a shared tile edge when the capsule is already resting against that wall.
  const extent = gravityRadius - 0.000001
  for (let y = Math.floor(position.y - extent); y <= Math.floor(position.y + extent); y++) {
    for (let x = Math.floor(position.x - extent); x <= Math.floor(position.x + extent); x++) {
      if (level.tiles[y]?.[x] !== '.') return true
      if (level.circuits.some(({ gate }, index) => !run.circuits[index] && gate.x === x && gate.y === y)) {
        return true
      }
    }
  }
  return false
}

export function stepGravity(level: GravityLevel, run: GravityRun, seconds: number): GravityRun {
  if (run.won || !Number.isFinite(seconds) || seconds <= 0) return run
  const direction = gravityVector[run.direction]
  const slow = isGravitySlowed(level, run.position)
  const dt = Math.min(seconds, 1 / 30) * (slow ? 0.34 : 1)
  const speed = Math.min(7.5, run.speed + 19 * dt)
  const distance = speed * dt
  const offset = (length: number): GravityPoint => ({
    x: run.position.x + direction.x * length,
    y: run.position.y + direction.y * length,
  })
  let position = offset(distance)
  let actualSpeed = speed
  if (blocked(level, run, position)) {
    let free = 0
    let blockedAt = distance
    for (let iteration = 0; iteration < 16; iteration++) {
      const probe = (free + blockedAt) / 2
      if (blocked(level, run, offset(probe))) blockedAt = probe
      else free = probe
    }
    position = offset(free)
    actualSpeed = 0
  }
  const findsSample = level.samples.some((tile, index) => !run.samples[index] && touchesTile(position, tile))
  const samples = findsSample ? level.samples.map((tile, index) =>
    run.samples[index] || touchesTile(position, tile)) : run.samples
  const won = touchesTile(position, level.exit) && samples.every(Boolean) && run.circuits.every(Boolean)
  return { ...run, position, speed: won ? 0 : actualSpeed, samples, won }
}
