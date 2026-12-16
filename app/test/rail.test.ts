import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createRailLevel, railGreen, railLevelCount, railSignal, railSwitch, startRail, stepRail,
  type RailControl, type RailLevel, type RailState,
} from '../src/shared/rail.ts';

function choose(level: RailLevel, state: RailState, control: RailControl, lane: number) {
  for (let i = 0; i < level.stations && state.switches[control] !== lane; i++) {
    state = railSwitch(level, state, control);
  }
  return state;
}

function advanceTo(level: RailLevel, state: RailState, node: RailState['node']) {
  for (let i = 0; i < 15 && state.node !== node; i++) state = stepRail(level, state);
  assert.equal(state.node, node);
  return state;
}

test('rail seeds produce repeatable but distinct schedules', () => {
  for (let i = 0; i < railLevelCount; i++) {
    assert.deepEqual(createRailLevel(150, i), createRailLevel(150, i));
    assert.equal(createRailLevel(150, i).orders.length, i + 1);
    const schedules = new Set(Array.from({ length: 32 }, (_, seed) =>
      JSON.stringify(createRailLevel(seed, i).orders)));
    assert.ok(schedules.size > 3);
  }
});

test('wrong stations never load or deliver and the return loop allows another attempt', () => {
  const level = createRailLevel(72, 0);
  const order = level.orders[0];
  const initial = startRail(level);
  let state = advanceTo(level, initial, 'pickup');
  assert.equal(state.event, 'wrongPickup');
  assert.equal(state.loaded, false);
  state = advanceTo(level, state, 'delivery');
  assert.equal(state.event, 'empty');
  assert.equal(state.delivered, 0);
  state = advanceTo(level, state, 'depot');
  state = choose(level, state, 'pickup', order.pickup);
  state = advanceTo(level, state, 'pickup');
  assert.equal(state.event, 'load');
  state = advanceTo(level, state, 'delivery');
  assert.equal(state.event, 'wrongDelivery');
  assert.equal(state.loaded, true);
  assert.equal(state.delivered, 0);
  state = choose(level, state, 'delivery', order.delivery);
  state = advanceTo(level, stepRail(level, state), 'delivery');
  assert.equal(state.event, 'win');
  assert.equal(state.delivered, 1);
  assert.equal(state.detours, 2);
  assert.equal(stepRail(level, state), state);
  assert.equal(initial.tick, 0);
});

test('red lights stop the train, and shifting a phase advances only that signal', () => {
  const level = createRailLevel(7, 0);
  const state = stepRail(level, startRail(level));
  assert.equal(state.node, 'firstSignal');
  assert.equal(railGreen(state, 'pickup'), false);
  const stopped = stepRail(level, state);
  assert.equal(stopped.node, 'firstSignal');
  assert.equal(stopped.waited, 1);
  assert.equal(stopped.event, 'red');
  const shifted = railSignal(railSignal(state, 'pickup'), 'pickup');
  assert.equal(railGreen(state, 'pickup', 2), railGreen(shifted, 'pickup'));
  assert.equal(shifted.phases.delivery, state.phases.delivery);
  assert.equal(stepRail(level, shifted).node, 'firstSwitch');
});

test('all generated orders can be served without waiting by planning both routes and signal phases', () => {
  for (let seed = -16; seed <= 16; seed++) {
    for (let i = 0; i < railLevelCount; i++) {
      const level = createRailLevel(seed, i);
      let state = startRail(level);
      for (let tick = 0; tick < 50 && state.event !== 'win'; tick++) {
        const order = level.orders[state.delivered];
        state = choose(level, state, 'pickup', order.pickup);
        state = choose(level, state, 'delivery', order.delivery);
        for (const [node, control] of [['firstSignal', 'pickup'], ['secondSignal', 'delivery']] as const) {
          if (state.node !== node) continue;
          for (let turn = 0; turn < 3 && !railGreen(state, control); turn++) state = railSignal(state, control);
        }
        state = stepRail(level, state);
      }
      assert.equal(state.event, 'win');
      assert.equal(state.delivered, level.orders.length);
      assert.equal(state.waited, 0);
      assert.equal(state.detours, 0);
    }
  }
});
