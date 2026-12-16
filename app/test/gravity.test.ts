import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  closeGravityCircuit, createGravityLevel, createGravityLevels, exchangeGravityProbe, gravityCanExchange,
  gravityVector, isGravitySlowed,
  startGravityRun, stepGravity, turnGravity,
} from '../src/shared/gravity.ts'
import type { GravityDirection, GravityLevel, GravityRun } from '../src/shared/gravity.ts'

const dt = 1 / 120
const directions = Object.keys(gravityVector) as GravityDirection[]

function fall(level: GravityLevel, start: GravityRun, direction: GravityDirection): GravityRun {
  let run = turnGravity(start, direction)
  for (let step = 0; step < 1000; step++) {
    run = stepGravity(level, run, dt)
    if (run.speed === 0 || run.won) return run
  }
  assert.fail('Капсула не остановилась в границах карты')
}

function solve(level: GravityLevel): GravityRun | undefined {
  const frontier = [startGravityRun(level)]
  const visited = new Set<string>()
  for (let cursor = 0; cursor < frontier.length; cursor++) {
    const run = frontier[cursor]
    if (run.won) return run
    const key = [
      Math.floor(run.position.x), Math.floor(run.position.y), run.direction,
      run.samples.join(','), run.circuits.join(','), run.probePosition?.x,
    ].join(':')
    if (visited.has(key)) continue
    visited.add(key)
    const toggled = closeGravityCircuit(level, run)
    if (toggled !== run) frontier.push(toggled)
    const exchanged = exchangeGravityProbe(level, run)
    if (exchanged !== run) frontier.push(exchanged)
    for (const direction of directions) {
      frontier.push(fall(level, run, direction))
    }
  }
}

test('seed reproduces the three sectors and options change the physical features', () => {
  const saved = createGravityLevels(407)
  assert.deepEqual(saved, createGravityLevels(407))
  assert.equal(saved.length, 3)
  assert.equal(new Set(saved.map(level => level.tiles.join(''))).size, 3)
  assert.equal(saved[0].seed, 407)
  assert.deepEqual(saved.map(level => Boolean(level.exchange)), [false, true, true])
  assert.ok(createGravityLevels(407, { exchange: false }).every(level => !level.exchange))
  assert.notDeepEqual(saved, createGravityLevels(408))

  const simple = createGravityLevel(407, { gates: 1, slowZones: false })
  const advanced = createGravityLevel(407, { gates: 2, slowZones: true })
  assert.deepEqual(simple.tiles, advanced.tiles)
  assert.equal(simple.circuits.length, 1)
  assert.equal(advanced.circuits.length, 2)
  assert.deepEqual(simple.slowZones, [])
  assert.equal(advanced.slowZones.length, 3)
})

test('M012 × M092: the closed circuit blocks falling until the capsule visits the switch', () => {
  const level = createGravityLevel(13, { gates: 1 })
  const start = startGravityRun(level)
  assert.strictEqual(closeGravityCircuit(level, start), start)
  assert.equal(fall(level, start, level.initialDirection).speed, 0)
  const vertical = level.initialDirection === 'up' ? 'down' : 'up'
  const horizontal = level.exit.x > level.start.x ? 'right' : 'left'
  const plate = fall(level, start, vertical)
  const across = fall(level, plate, horizontal)
  const closed = fall(level, across, level.initialDirection)
  assert.equal(Math.floor(closed.position.y), level.circuits[0].gate.y - gravityVector[level.initialDirection].y)
  assert.equal(closed.samples[0], false)

  const switched = closeGravityCircuit(level, plate)
  assert.deepEqual(switched.circuits, [true])
  assert.strictEqual(closeGravityCircuit(level, switched), switched)
  const passed = fall(level, fall(level, switched, horizontal), level.initialDirection)
  assert.equal(passed.samples[0], true)
})

test('M012 × M103: local time changes displacement and keeps the selected gravity direction', () => {
  const slow = createGravityLevel(13)
  const fast = createGravityLevel(13, { slowZones: false })
  const cell = slow.slowZones[0]
  const position = { x: cell.x + 0.5, y: cell.y + 0.5 }
  assert.equal(isGravitySlowed(slow, position), true)
  assert.equal(isGravitySlowed(fast, position), false)
  const run = { ...startGravityRun(slow), position, speed: 4 }
  const inField = stepGravity(slow, run, dt)
  const outsideField = stepGravity(fast, run, dt)
  assert.equal(inField.direction, run.direction)
  assert.ok(Math.abs(inField.position.y - position.y) < Math.abs(outsideField.position.y - position.y) / 2)
})

test('only all samples and completed circuits let the capsule exit', () => {
  const level = createGravityLevel(7, { gates: 2 })
  const initial = startGravityRun(level)
  const position = { x: level.exit.x + 0.5, y: level.exit.y + 0.5 }
  const atExit = { ...initial, position }
  assert.equal(stepGravity(level, atExit, dt).won, false)
  assert.equal(stepGravity(level, { ...atExit, samples: [true, true, true] }, dt).won, false)
  const winning = stepGravity(level, { ...atExit, samples: [true, true, true], circuits: [true, true] }, dt)
  assert.equal(winning.won, true)
  assert.strictEqual(turnGravity(winning, 'left'), winning)
  assert.strictEqual(stepGravity(level, winning, dt), winning)
})

test('movement and switch actions can reach a valid ending on boards from 32 seeds', () => {
  for (let seed = 0; seed < 32; seed++) {
    const level = createGravityLevel(Math.imul(seed, 0xc2b2ae35), {
      slowZones: seed % 3 !== 0,
      exchange: seed % 2 === 0,
    })
    const solution = solve(level)
    assert.ok(solution?.won, `Сектор с seed ${level.seed} недостижим`)
    assert.ok(solution.samples.every(Boolean))
    assert.ok(solution.circuits.every(Boolean))
  }
})

test('M012 × M106: physically blocked at the glass, swap to the probe and fall to the exit', () => {
  const level = createGravityLevel(407, { exchange: true, gates: 2 })
  assert.ok(level.exchange)
  const { dock, probe, glass } = level.exchange
  const start = startGravityRun(level)
  assert.strictEqual(exchangeGravityProbe(level, start), start)
  const across = probe.x > dock.x ? 'right' : 'left'
  const vertical = level.initialDirection === 'up' ? 'down' : 'up'
  const docked = {
    ...start,
    position: { x: dock.x + 0.5, y: dock.y + 0.5 },
    samples: [true, true, true],
    circuits: [true, true],
  }
  assert.equal(gravityCanExchange(level, { ...docked, speed: 1 }), false)
  const blocked = fall(level, docked, across)
  assert.equal(Math.floor(blocked.position.x), glass.x - gravityVector[across].x)
  assert.equal(blocked.won, false)
  assert.equal(gravityCanExchange(level, blocked), true)

  const swapped = exchangeGravityProbe(level, blocked)
  assert.deepEqual(swapped.position, start.probePosition)
  assert.deepEqual(swapped.probePosition, blocked.position)
  assert.equal(swapped.direction, across)
  assert.deepEqual(swapped.samples, docked.samples)
  assert.deepEqual(swapped.circuits, docked.circuits)
  assert.deepEqual(exchangeGravityProbe(level, swapped), blocked)
  const escaped = fall(level, swapped, vertical)
  assert.equal(escaped.won, true)
})

test('old snapshots without probe data keep their geometry and can still be completed', () => {
  const oldSnapshot = JSON.parse(JSON.stringify(createGravityLevel(407))) as GravityLevel
  assert.equal(Object.hasOwn(oldSnapshot, 'exchange'), false)
  const initial = startGravityRun(oldSnapshot)
  assert.equal(Object.hasOwn(initial, 'probePosition'), false)
  assert.strictEqual(exchangeGravityProbe(oldSnapshot, initial), initial)
  assert.ok(solve(oldSnapshot)?.won)
})
