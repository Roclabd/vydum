import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createJourneyMotion, type MotionPassage } from '../src/client/journey-motion.ts';

const east = { x: 1, y: 0 },
  west = { x: -1, y: 0 },
  north = { x: 0, y: 1 };
const right: MotionPassage = { to: 'right', direction: east, length: 5 };
const up: MotionPassage = { to: 'up', direction: north, length: 6 };

test('movement is continuous locally and commits only at the end of a passage', () => {
  const motion = createJourneyMotion();
  assert.equal(motion.advance(north, 0.5, [right, up]), undefined);
  assert.deepEqual(motion.position, { offset: { x: 0, y: 0.5 } });
  assert.equal(motion.advance(north, 1, [right, up]), undefined);
  assert.deepEqual(motion.position, { passage: up, progress: 0 });
  assert.equal(motion.advance(north, 2, [right, up]), undefined);
  assert.equal(motion.advance({ x: 0, y: 0 }, 6, [right, up]), undefined);
  assert.deepEqual(motion.position, { passage: up, progress: 1 / 3 });
  assert.equal(motion.advance(north, 4, [right, up]), 'up');
  assert.deepEqual(motion.position, { offset: { x: 0, y: 0 } });
});

test('closed passages cannot be entered and leaving a passage in reverse costs no move', () => {
  const motion = createJourneyMotion();
  assert.equal(motion.advance(east, 3, []), undefined);
  assert.deepEqual(motion.position, { offset: { x: 1.25, y: 0 } });
  motion.advance(east, 2, [right]);
  motion.advance(east, 2, [right]);
  assert.deepEqual(motion.position, { passage: right, progress: 0.4 });
  assert.equal(motion.advance(west, 3, [right]), undefined);
  assert.deepEqual(motion.position, { offset: { x: 0, y: 0 } });
  motion.advance(east, 2, [right]);
  assert.equal(motion.advance(east, 10, []), undefined);
  assert.deepEqual(motion.position, { offset: { x: 0, y: 0 } });
});

test('rotating the map changes the controls on the current passage', () => {
  const motion = createJourneyMotion();
  const rotated = { ...right, direction: north };
  motion.advance(east, 2, [right]);
  assert.equal(motion.advance(east, 5, [rotated]), undefined);
  assert.equal(motion.advance(north, 5, [rotated]), 'right');
});
