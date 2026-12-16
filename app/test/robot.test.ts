import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRobotLevel, expandRobotProgram, readRobotAttempt, isRobotLevel, robotCardCost, robotStopped, startRobot, stepRobot,
  type RobotCard, type RobotDirection, type RobotLevel,
} from '../src/shared/robot.ts';

function route(level: RobotLevel): RobotDirection[] {
  return level.paths.slice(1).map((position, index) => {
    const previous = level.paths[index];
    if (previous.x < position.x) return 'right';
    if (previous.x > position.x) return 'left';
    return previous.y < position.y ? 'down' : 'up';
  });
}

function run(level: RobotLevel, program: RobotCard[]) {
  const commands = expandRobotProgram(program);
  let state = startRobot(level);
  for (let i = 0; i <= commands.length && !robotStopped(state); i++) state = stepRobot(level, commands, state);
  return state;
}

test('seeded missions round-trip to JSON and generate different navigable routes', () => {
  for (const stage of [0, 1, 2]) {
    const variants = new Set<string>();
    for (let seed = -48; seed < 80; seed++) {
      const first = createRobotLevel(seed, stage);
      const encoded = JSON.stringify(first);
      assert.equal(encoded, JSON.stringify(createRobotLevel(seed, stage)));
      assert(isRobotLevel(JSON.parse(encoded)));
      variants.add(JSON.stringify(first.paths));
    }
    assert(variants.size >= 8);
  }
});

test('M131 requires a sequence of direction cards and delivery at the correct address', () => {
  const level = createRobotLevel(19);
  const steps = route(level);
  assert.equal(steps.length + 1, level.cardLimit);
  assert.equal(run(level, ['mail']).event, 'address');
  assert.equal(run(level, steps).event, 'unfinished');
  assert.equal(run(level, [...steps, 'mail']).event, 'won');
  assert(!isRobotLevel({ ...level, cardLimit: level.cardLimit - 1 }));
});

test('M132 compresses a two-command pattern under a four-card budget', () => {
  for (const seed of Array.from({ length: 30 }, (_, i) => i)) {
    const level = createRobotLevel(seed, 1);
    const steps = route(level);
    const count = steps.length / 2;
    const body = steps.slice(0, 2);
    const plain: RobotCard[] = [...steps, 'mail'];
    const repeated: RobotCard[] = [{ repeat: count, body }, 'mail'];
    assert.equal(run(level, plain).event, 'needLoop');
    assert(robotCardCost(plain) > level.cardLimit);
    assert.equal(robotCardCost(repeated), level.cardLimit);
    assert.equal(run(level, repeated).event, 'won');
    assert.equal(run(level, [{ repeat: count - 1, body }, 'mail']).event, 'address');
    assert.equal(run(level, [{ repeat: count + 1, body }, 'mail']).event, 'blocked');
    assert(!isRobotLevel({ ...level, cardLimit: level.cardLimit - 1 }));
    const trace = expandRobotProgram(repeated);
    assert.deepEqual(trace[2], { action: body[0], slot: 0, iteration: 2, bodyIndex: 0 });
  }
});

test('M136 reports the exact failed card, stops there, and accepts a one-card repair', () => {
  for (const seed of [0, 1, 2, 3, 10, 20, -723, 2026]) {
    const level = createRobotLevel(seed, 2);
    const broken = run(level, level.initialProgram);
    assert.equal(broken.event, 'blocked');
    const badSlot = broken.active?.slot;
    assert(badSlot === 2 || badSlot === 3);
    assert.deepEqual(broken.position, level.paths[badSlot]);
    assert(broken.attempted);
    assert.equal(stepRobot(level, expandRobotProgram(level.initialProgram), broken), broken);
    const fixed = [...level.initialProgram];
    fixed[badSlot] = route(level)[badSlot];
    assert.equal(robotCardCost(fixed), level.cardLimit);
    assert.equal(run(level, fixed).event, 'won');
    assert(!isRobotLevel({ ...level, initialProgram: fixed }));
  }
});

test('robot level validation rejects malformed geometry and permits valid editor changes', () => {
  const level = createRobotLevel(8, 1);
  assert(isRobotLevel({ ...level, title: 'Почта над морем', cardLimit: 5 }));
  assert(!isRobotLevel({ ...level, mailbox: level.start }));
  assert(!isRobotLevel({ ...level, paths: [level.start, level.mailbox] }));
  assert(!isRobotLevel({ ...level, paths: [...level.paths, level.start] }));
  assert(!isRobotLevel({ ...level, cardLimit: 40 }));
  assert(!isRobotLevel({ ...level, initialProgram: [{ repeat: 100, body: ['right'] }] }));
});

test('Восстановление программы принимает незавершённый цикл только в его задании', () => {
  const level = createRobotLevel(55, 1);
  const attempt = {stage: 1, program: [{repeat: 3, body: []}], clock: {period: 3, delay: 1}};
  const raw = JSON.stringify(attempt);
  assert.deepEqual(readRobotAttempt(raw, 1, level), attempt);
  assert.equal(readRobotAttempt(raw, 0, createRobotLevel(55, 0)), undefined);
  for (const invalid of ['{', null, JSON.stringify({...attempt, clock: {period: 0, delay: 7}}),
    JSON.stringify({...attempt, program: ['up','up','up','up','mail']}),
    JSON.stringify({...attempt, program: [{repeat: 100, body: ['up']}]})]) {
    assert.equal(readRobotAttempt(invalid, 1, level), undefined);
  }
  assert.equal(readRobotAttempt(JSON.stringify({...attempt, stage: 0}), 0, createRobotLevel(55, 0)), undefined);
});

test('M022: каждый отпечаток лапы открывает ровно один шаг программы', async () => {
  const {trackClues} = await import('../src/shared/robot-tracks.ts');
  for (let seed=0;seed<64;seed++) for (let stage=0;stage<3;stage++) {
    const level = createRobotLevel(seed,stage);
    const program = route(level);
    for(let i=0;i<level.paths.length-1;i++){
      const clues = trackClues(level,i);
      const paw = clues.filter(clue=>clue.mail);
      assert.equal(paw.length,1);
      assert.equal(paw[0].direction,program[i]);
      assert.deepEqual(paw[0].point,level.paths[i+1]);
      assert.ok(clues.some(clue=>!clue.mail));
    }
    assert.deepEqual(trackClues(level,level.paths.length-1),[]);
  }
});
