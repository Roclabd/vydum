import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Avatar, emptyProgress, type Space } from '../src/shared/space.ts';
import { groundHeight, spaceMovement } from '../src/client/space-view-physics.ts';

const input = { x: 0, z: 0, jump: false, boost: false };
function setup(move: Space['move'] = 'walk') {
  const hero: Avatar = { x: -5, z: 0, y: 1, yaw: 0 };
  const progress = emptyProgress();
  const world: Space = {
    version: 1, seed: 2, theme: 'ice', hero: 'dragon', move,
    lands: [
      { x: -5, z: 0, r: 3, stretch: .5, height: 1 },
      { x: 0, z: 0, r: 3, stretch: 1.4, height: 0 },
      { x: 5, z: 0, r: 3, stretch: .5, height: 1.2 },
    ],
    items: [{ id: 0, kind: 'water', x: -2, z: 0, land: 1, scale: 1, behavior: 'quest' }],
    jobs: ['freeze'], target: 1, night: false, drift: false, glow: true, gravity: 10,
    start: { x: hero.x, z: hero.z },
  };
  return { hero, progress, world, move: spaceMovement(world, hero, progress) };
}

test('the terrain follows the server ellipses and the lake becomes solid only when frozen', () => {
  const { world, progress, hero, move } = setup();
  assert.equal(groundHeight(world, -5, 1.4), 1);
  assert.equal(groundHeight(world, -5, 1.6), undefined);
  assert.equal(groundHeight(world, 0, 0), undefined);
  assert.equal(groundHeight(world, 0, 0, true), 0);
  progress.frozen = true;
  for (let i = 0; i < 110; i++) move(1 / 60, { ...input, x: 1 });
  assert.ok(hero.x > 4);
  assert.equal(hero.y, 1.2);
});

test('jumping requires a surface and held jump only launches once', () => {
  const { hero, move } = setup();
  move(1 / 60, { ...input, jump: true });
  assert.ok(hero.y > 1);
  for (let i = 0; i < 100; i++) move(1 / 60, { ...input, jump: true });
  assert.equal(hero.y, 1);
});

test('a flying avatar crosses open water and can climb with the same control', () => {
  const { hero, move } = setup('fly');
  for (let i = 0; i < 30; i++) move(1 / 60, { ...input, x: 1, jump: true });
  assert.ok(hero.x > -2 && hero.x < 2);
  assert.ok(hero.y > 6);
});

test('holding the run control increases ground speed', () => {
  const walking = setup(), running = setup();
  for (let i = 0; i < 15; i++) {
    walking.move(1 / 60, { ...input, x: 1 });
    running.move(1 / 60, { ...input, x: 1, boost: true });
  }
  assert.ok(running.hero.x > walking.hero.x + 0.45);
});

test('movement and jumping advance equally in smooth and dropped frames', () => {
  const smooth = setup(), dropped = setup();
  const walkingJump = { ...input, x: 1, jump: true };
  for (let frame = 0; frame < 10; frame++) {
    dropped.move(3 / 60, walkingJump);
    for (let subframe = 0; subframe < 3; subframe++) smooth.move(1 / 60, walkingJump);
  }
  assert.deepEqual(dropped.hero, smooth.hero);
});

test('a steep terrain boundary blocks entry while allowing movement along the edge', () => {
  const { world, hero, move } = setup();
  world.lands.splice(0, 3,
    { x: -5, z: 0, r: 5, stretch: 2, height: 0.1 },
    { x: -2, z: 0, r: 2, stretch: 2, height: 2.6 });
  world.jobs = ['explore'];
  hero.x = -4.02;
  hero.y = 0.1;
  for (let i = 0; i < 12; i++) move(1 / 60, { ...input, x: .6, z: .8 });
  assert.ok(hero.z > .55);
  assert.equal(hero.y, 0.1);
  assert.ok(hero.x < -3.9);
});

test('a bridge spans open water and a fall outside the bridge respawns the avatar', () => {
  const { world, hero, move } = setup();
  world.jobs = ['explore'];
  world.lands.splice(0, 3,
    { x: -5, z: 0, r: 2.4, stretch: 1, height: 1 },
    { x: -5, z: 6, r: 2.4, stretch: 1, height: 1 });
  world.items = [{ id: 0, kind: 'bridge', x: -5, z: 3, land: 0, scale: 1, behavior: 'still' }];
  assert.equal(groundHeight(world, -5, 3), 1);
  assert.equal(groundHeight(world, -3.9, 3), undefined);
  for (let i = 0; i < 60; i++) move(1 / 60, { ...input, z: 1 });
  assert.ok(hero.z > 5);
  assert.equal(hero.y, 1);
  for (let i = 0; i < 120 && hero.z > 3; i++) move(1 / 60, { ...input, x: 1 });
  assert.deepEqual([hero.x, hero.z, hero.y], [world.start.x, world.start.z, 1]);
});

test('M001 и M007: второй импульс даётся один раз, батут запускает новый прыжок',()=>{
  function arc(pad:boolean,press:number[]){
    const {world,hero,progress}=setup();
    world.doubleJump=true;
    if(pad)world.items.push({id:1,kind:'spring',behavior:'still',scale:1,x:-5,z:0,land:0});
    const step=spaceMovement(world,hero,progress);
    let peak=0;
    for(let i=0;i<240;i++){
      step(1/60,{...input,jump:press.includes(i)});
      peak=Math.max(peak,hero.y-1);
    }
    assert.equal(hero.y,1);
    return peak;
  }
  assert.ok(arc(false,[0])<3);
  assert.ok(arc(false,[0,3])<3.5);
  assert.ok(arc(false,[0,42])>5);
  assert.equal(arc(false,[0,42,75]),arc(false,[0,42]));
  assert.ok(arc(true,[])>5);
  assert.ok(arc(true,[58])>7.5);
});

test('Звуковая обратная связь срабатывает на импульс, удержание её не повторяет',()=>{
  const {world,hero,progress}=setup();
  world.doubleJump=true;
  const cues:string[]=[];
  const move=spaceMovement(world,hero,progress,event=>cues.push(event));
  for(let i=0;i<60;i++)move(1/60,{...input,jump:i<10||i>=38});
  assert.deepEqual(cues,['jump','extra']);
});

test('Облако на три секунды усиливает прыжок, повтор нужен только после выхода', () => {
  const {world,hero,progress}=setup();
  world.cloudJump=3;
  world.items.push({id:1,kind:'spring',behavior:'still',scale:1,x:-5,z:0,land:0});
  const move=spaceMovement(world,hero,progress);
  assert.equal(move(1/60,input),3);
  assert.equal(hero.y,1);
  function jump() {
    let high=0;
    for(let i=0;i<140;i++){
      move(1/60,{...input,jump:i===0});
      high=Math.max(high,hero.y-1);
    }
    return high;
  }
  assert.ok(jump()>5);
  assert.equal(move(1,input),0);
  assert.ok(jump()<3);
  hero.x=-6.5;
  move(1/60,input);
  hero.x=-5;
  assert.equal(move(1/60,input),3);
});
