import { spaceSchema, type Avatar, type Progress, type Space } from './space.ts';

import { starterCardFromText } from './v6/starter-card-list.ts';

const words = (s: string) => s.toLowerCase().replaceAll('ё', 'е').replace(/[^а-я0-9]+/gu, ' ').trim();

export function asksCloudTrail(text: string) {
  // A named starter, not a catch-all for every request involving clouds.
  return starterCardFromText(text)?.id === 'cloud-trail';
}

export function cloudDelay(text: string): 0 | 1000 | undefined {
  const s = words(text);
  if (!/(?:плитк|платформ|облак|облач)/u.test(s) ||
      !/(?:исчез|раствор|пропад|пропаст|таю|тает|раста)/u.test(s) || /(?:^| )не /u.test(s)) return;
  const now = /(?:^| )(?:сразу|мгновенно|тут же|без задержки|через 0 секунд)(?: |$)/u.test(s);
  const later = /(?:^| )через (?:секунду|(?:одну|1) секунд[уы]?)(?: |$)/u.test(s);
  if (now !== later) return now ? 0 : 1000;
}

// At 9.9 m/s and g=30 the ant covers ~8.55 m in one jump.
// The long gap after the second cloud calls for the second impulse.
const distances = [0, 9, 18, 27, 41, 50, 59];
const height = 5;
export function createCloudTrail(seed: number, delayMs: 0 | 1000 = 1000): Space {
  const lands = distances.map((d, i) => ({x: 0, z: 28 - d, height, r: i % 2 ? 2.4 : 2.9, stretch: 1}));
  const last = lands.length - 1;
  return {
    version: 1, seed, theme: 'cloud', hero: 'ant', move: 'run', doubleJump: true, gravity: 30,
    night: false, drift: false, glow: true, jobs: ['explore'], target: 1, lands,
    start: { x: 0, z: lands[0].z }, cloudTrail: { clouds: [1, 3, 5], delayMs, flag: last },
    items: [
      // Lamp post and a raised coloured banner compose the flag in the existing renderer.
      { id: 0, land: last, x: 0, z: lands[last].z, kind: 'lamp', scale: 1.65, behavior: 'quest' },
      { id: 1, land: last, x: .84, z: lands[last].z, kind: 'mail', scale: 1.7, behavior: 'still' },
      ...[0, 2, 4].map(land => ({
        id: land + 2, land, x: -1.85, z: lands[land].z, kind: 'lamp' as const, scale: .85, behavior: 'still' as const,
      })),
    ],
  };
}

// Only the proved layout is accepted. A changed gap, finish or movement profile
// must not inherit the proof just by setting a flag on an ordinary Space world.
export function validCloudTrail(world: Space) {
  if (!world.cloudTrail) return false;
  const reference = createCloudTrail(world.seed, world.cloudTrail.delayMs);
  return JSON.stringify(spaceSchema.parse(world)) === JSON.stringify(spaceSchema.parse(reference));
}

/** space-play clones the editor's world before each run. Only that live copy
 * changes: the two renderers and spaceMovement read the same land positions.
 * Reading the real avatar after a frame avoids a second, drifting integrator. */
export function cloudTrailGame(world: Space, hero: Avatar, progress: Progress) {
  const rule = world.cloudTrail!;
  const flag = world.items.find(i => i.land === rule.flag && i.behavior === 'quest')!;
  const clouds = new Set(rule.clouds);
  const timers = new Map<number, number>();
  const layout = world.lands.map(l => l.x);
  const home = world.lands[0];
  Object.assign(hero, {x: home.x, z: home.z, y: home.height});
  // A new run, including a friend's copy, never inherits the author's victory.
  progress.score = 0;
  progress.done = [];
  let standing = 0;
  let checkpoint = 0;
  let lastY = hero.y;
  let message = '';
  let clock = 0;

  function tick(dt: number) {
    if (progress.score || !(dt > 0) || !Number.isFinite(dt)) return;
    if (clouds.has(standing) && hero.y > lastY && !timers.has(standing)) {
      // Only a ground jump starts decay. A second impulse, walking off an
      // edge, standing still or landing on a cloud must not start/reset it.
      timers.set(standing, clock + rule.delayMs);
      message = rule.delayMs ? 'Через секунду эта плитка исчезнет!' : 'Плитка исчезла! Не задерживайся.';
    }
    clock += dt * 1000;
    for (const [index, deadline] of timers) {
      // Off-camera and beyond the movement bounds. Keep indexes and mesh
      // references stable, including in the top-down fallback.
      if (clock + 1e-6 >= deadline) world.lands[index].x = 320;
    }
    standing = world.lands.findIndex(l => Math.abs(hero.y - l.height) < 1e-6 &&
      Math.hypot((hero.x - l.x) / l.r, (hero.z - l.z) / (l.r * l.stretch)) <= 1);
    if (standing >= 0 && !clouds.has(standing)) {
      const tile = world.lands[standing];
      if (standing === checkpoint && lastY < tile.height - 1) {
        for (const index of timers.keys()) world.lands[index].x = layout[index];
        timers.clear();
        message = 'Снова у фонаря. Попробуй ещё раз!';
      }
      checkpoint = standing;
      world.start.x = tile.x;
      world.start.z = tile.z;
      if (standing === rule.flag && Math.hypot(hero.x - flag.x, hero.z - flag.z) <= 1.6) {
        progress.score = 1;
        progress.done = [flag.id];
        message = 'Ты добрался до флажка!';
      }
    }
    lastY = hero.y;
  }

  return {
    tick,
    action() { /* Reaching the flag is automatic. */ },
    onShelf: false,
    get destination() { return progress.score ? undefined : flag; },
    prompt: '',
    get goal() {
      if (progress.score) return '🏁 Тропа пройдена!';
      return '🏁 К флажку! Через широкий разрыв прыгни дважды. Плитки без фонаря исчезают ' +
        (rule.delayMs ? 'через секунду после прыжка.' : 'сразу после прыжка.');
    },
    get message() { return message; },
    get won() { return progress.score === 1; },
  };
}
