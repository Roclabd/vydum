import assert from 'node:assert/strict';
import test from 'node:test';
import { spaceGame } from '../src/shared/space-game.ts';
import { generateSpace } from '../src/shared/space-gen.ts';
import { emptyProgress, progressSchema, spaceSchema, type Avatar, type Item, type Job, type Space } from '../src/shared/space.ts';

type FixtureItem = readonly [Item['kind'], x: number, behavior?: Item['behavior']];

function fixture(jobs: Job[], items: FixtureItem[], target = 2) {
  const world = spaceSchema.parse({
    version: 1, seed: 19, theme: 'cloud', hero: 'dragon', move: 'fly', target,
    jobs, lands: [{ x: 0, z: 0, r: 26, height: 2, stretch: 1 }],
    items: items.map(([kind, x, behavior], id) => ({ id, kind, x, z: 0, land: 0, scale: 1, behavior: behavior ?? 'quest' })),
    start: { x: 0, z: 0 }, night: false, drift: false, glow: false, gravity: 8,
  });
  const hero: Avatar = { ...world.start, yaw: 0, y: 5 };
  const progress = emptyProgress();
  const game = spaceGame(world, hero, progress);
  function use(x: number) {
    hero.x = x;
    game.action();
  }
  return { world, hero, progress, game, use };
}

test('mail requires pickup, then delivery to distinct homes and skips scenic houses', () => {
  const { progress, game, use } = fixture(['deliver'], [['mail', -12], ['house', 0], ['house', 12], ['house', -22, 'still']]);
  use(0);
  assert.equal(progress.score, 0);
  use(-12);
  assert.equal(progress.cargo, 'mail');
  use(-22);
  assert.equal(progress.score, 0);
  use(0);
  assert.equal(progress.score, 1);
  use(-12);
  use(0);
  assert.equal(progress.cargo, 'mail');
  use(12);
  assert.equal(game.won, true);
  assert.deepEqual(progress.done, [1, 2]);
});

test('sugar is picked up once per piece and the goal survives serialization', () => {
  const { world, hero, progress, game, use } = fixture(['collect'], [['sugar', -12], ['sugar', 12]]);
  use(-12);
  use(-12);
  assert.equal(progress.score, 1);
  assert.equal(game.won, false);
  const restored = progressSchema.parse(JSON.parse(JSON.stringify(progress)));
  const resumed = spaceGame(world, hero, restored);
  assert.equal(resumed.prompt, '');
  hero.x = 12;
  resumed.action();
  assert.equal(resumed.won, true);
});

test('fish move as NPCs; a captured fish must be returned to a reusable home', () => {
  const { world, hero, progress, game, use } = fixture(['rescue'], [['fish', -12, 'wander'], ['nest', 0], ['fish', 12, 'wander']]);
  const [fish] = world.items;
  const initialX = fish.x;
  game.tick(.1);
  assert.notEqual(fish.x, initialX);
  hero.z = fish.z;
  use(fish.x);
  assert.equal(progress.score, 0);
  assert.equal(progress.cargo, 'fish');
  const caughtX = fish.x;
  game.tick(.1);
  assert.equal(fish.x, caughtX);
  hero.z = 0;
  use(0);
  assert.equal(progress.score, 1);
  use(world.items[2].x);
  use(0);
  assert.equal(game.won, true);
  assert.deepEqual(progress.done, [0, 2]);
});

test('watering requires collecting fresh water for each plant', () => {
  const { progress, game, use } = fixture(['grow'], [['water', 0], ['plant', -12], ['plant', 12]]);
  use(-12);
  assert.equal(progress.score, 0);
  use(0);
  use(-12);
  use(12);
  assert.equal(progress.score, 1);
  use(0);
  use(12);
  assert.equal(game.won, true);
  assert.deepEqual(progress.done, [1, 2]);
});

test('construction consumes a charge when the world supplies a battery', () => {
  const { progress, game, use } = fixture(['build'], [['battery', 0], ['ride', -12], ['ride', 12]]);
  use(12);
  assert.deepEqual(progress.done, []);
  use(0);
  use(12);
  assert.equal(progress.cargo, 'none');
  use(0);
  use(-12);
  assert.equal(game.won, true);
  assert.deepEqual(progress.done, [2, 1]);
});

test('exploration unlocks hidden areas by turning on a lamp', () => {
  const { progress, game, use } = fixture(['explore'], [['lamp', 0], ['secret', -12], ['secret', 12]]);
  use(-12);
  assert.equal(progress.score, 0);
  assert.match(game.goal, /фонарь/);
  use(0);
  assert.equal(progress.score, 0);
  use(-12);
  use(12);
  assert.equal(game.won, true);
  assert.deepEqual(progress.done, [0, 1, 2]);
});

test('cafe requires orders, cooking, and delivery, and retains the completed order during a world update', () => {
  const { world, hero, progress, use } = fixture(['cook', 'deliver'], [['cafe', 0], ['dragon', -12], ['dragon', 12]]);
  use(-12);
  use(0);
  assert.equal(progress.cargo, 'order');
  use(-12);
  assert.equal(progress.score, 0);
  use(0);
  assert.equal(progress.cargo, 'icecream');
  use(-12);
  assert.equal(progress.score, 1);
  const revised: Space = { ...world, night: true, glow: true, drift: true };
  const reopened = spaceGame(revised, hero, progress);
  assert.equal(reopened.prompt, '');
  hero.x = 0;
  reopened.action();
  reopened.action();
  hero.x = 12;
  reopened.action();
  assert.equal(reopened.won, true);
  assert.deepEqual(progress.done, [1, 2]);
});

test('eating ice cream unlocks frost; a frozen crossing unlocks the gate and victory', () => {
  const { progress, game, use } = fixture(['freeze'], [['icecream', -12], ['water', 0], ['gate', 12]], 1);
  use(12);
  use(0);
  assert.equal(progress.frozen, false);
  use(-12);
  assert.equal(progress.cargo, 'icecream');
  assert.equal(progress.frozen, false);
  use(0);
  assert.equal(progress.frozen, true);
  assert.equal(game.won, false);
  use(12);
  assert.equal(game.won, true);
});

test('a helper follows within the same island and offers a local hint', () => {
  const { world, hero, game } = fixture(['collect'], [['dragon', -8, 'help'], ['sugar', 12]], 1);
  const helper = world.items[0];
  for (let i = 0; i < 30; i++) game.tick(.1);
  assert.ok(helper.x > -2.2);
  assert.equal(game.prompt, 'Спросить подсказку');
  game.action();
  assert.match(game.message, /Найди кусочки сахара/);
  hero.x = 80;
  const x = helper.x;
  game.tick(.1);
  assert.equal(helper.x, x);
});

test('compass selects the nearest actionable item, changes with cargo and disappears on victory', () => {
  const { world, progress, game, use } = fixture(['deliver'], [['mail', -12], ['house', 12], ['house', 19]], 1);
  assert.equal(game.destination, world.items[0]);
  assert.equal(game.prompt, '');
  use(-12);
  assert.equal(progress.cargo, 'mail');
  assert.equal(game.destination, world.items[1]);
  assert.equal(game.prompt, '');
  use(12);
  assert.equal(game.destination, undefined);
});

test('independent author goals in the same world must all be completed', () => {
  const { progress, game, use } = fixture(['build', 'explore'], [['ride', 0], ['ride', 12], ['secret', -12]], 1);
  use(0);
  assert.equal(progress.score, 1);
  assert.equal(game.won, false);
  use(12);
  assert.equal(progress.score, 1);
  use(-12);
  assert.equal(progress.score, 2);
  assert.equal(game.won, true);
});

const examples = [
  ['Хочу город на облаках, где я работаю почтальоном и летаю на драконе', ['mail', 'house']],
  ['Я маленький муравей в огромной квартире, мне нужно найти сахар', ['sugar', 'sugar']],
  ['Хочу подводный город, где я спасаю потерявшихся рыбок', ['fish', 'nest']],
  ['Я управляю космической станцией и выращиваю инопланетные растения', ['water', 'plant']],
  ['Хочу парк аттракционов, который я сам строю', ['battery', 'ride']],
  ['Я кот, который ночью исследует огромный супермаркет', ['lamp', 'secret']],
  ['Хочу быть маленьким драконом, который открывает кафе на летающих островах и доставляет мороженое другим драконам', ['cafe', 'cafe', 'dragon']],
  ['Когда мой дракон ест мороженое, он замораживает воду, и по ней можно ходить', ['icecream', 'water', 'gate']],
] as const;

test('the eight generated missions have distinct actionable chains and reach victory in every mode', () => {
  for (const [idea, opening] of examples) {
    for (const mode of ['economy', 'auto', 'creative'] as const) {
      for (const seed of [1, 7, 27]) {
        const world = generateSpace(idea, seed, mode);
        const sample = idea + ' / ' + mode + ' / ' + seed;
        assert.ok(world, sample);
        const hero = { ...world.start, y: 0, yaw: 0 };
        const progress = emptyProgress();
        const game = spaceGame(world, hero, progress);
        const order: Item['kind'][] = [];
        for (let attempt = 0; !game.won && attempt < world.target * 6; attempt++) {
          const next = game.destination;
          assert.ok(next, sample + ' / ' + game.goal);
          hero.x = next.x;
          hero.z = next.z;
          assert.ok(game.prompt, sample);
          order.push(next.kind);
          game.action();
        }
        assert.equal(game.won, true, sample + ' / ' + order.join(', '));
        assert.deepEqual(order.slice(0, opening.length), opening, sample);
      }
    }
  }
});

test('building and gardening can alternate without consuming a different job’s cargo', () => {
  const { progress, game, use } = fixture(['build', 'grow'], [['battery', -20], ['ride', -10], ['water', 0], ['plant', 10]], 1);
  use(0);
  assert.equal(progress.cargo, 'water');
  use(-10);
  assert.equal(progress.cargo, 'water');
  assert.equal(progress.score, 0);
  use(10);
  assert.equal(progress.score, 1);
  use(-20);
  use(-10);
  assert.equal(progress.cargo, 'none');
  assert.equal(game.won, true);
});

test('stale cargo from a different draft can be set down to resume a mixed mission', () => {
  const { progress, game, use } = fixture(['build', 'grow', 'collect'],
    [['battery', -20], ['ride', -10], ['water', 0], ['plant', 10], ['sugar', 20]], 1);
  progress.cargo = 'mail';
  assert.equal(game.prompt, 'Убрать груз');
  game.action();
  assert.equal(progress.cargo, 'none');
  use(0);
  use(10);
  use(-20);
  use(-10);
  use(20);
  assert.equal(game.won, true);
});

test('После заморозки компас ведёт к воротам, даже если кафе ближе',()=>{
  const {game,use,progress}=fixture(['cook','freeze'],[['cafe',0],['water',6],['gate',18]],1);
  use(0);
  use(0);
  use(3);
  assert.ok(progress.frozen);
  assert.equal(game.destination?.kind,'gate');
  assert.equal(game.prompt,'');
  use(18);
  assert.ok(game.won);
});

test('Сахар на полке требует высоты, исходные карты остаются наземными',()=>{
  const text='Муравей в квартире ищет сахар';
  const world=generateSpace(text+' с двойным прыжком и батутом',42,'auto')!;
  assert.ok(world.doubleJump && world.items.some(o=>o.kind==='spring'));
  const hero={...world.start,y:0,yaw:0};
  const game=spaceGame(world,hero,emptyProgress());
  const sugar=game.destination!;
  hero.x=sugar.x;hero.z=sugar.z;
  hero.y=world.lands[sugar.land].height+2.8;
  assert.equal(game.prompt,'');
  hero.y+=1.5;
  assert.equal(game.prompt,'Подобрать сахар');
  assert.equal(generateSpace(text,42,'auto')!.doubleJump,undefined);
});
