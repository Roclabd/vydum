import type { Avatar, Item, Land, Point, Space } from './space.ts';

function onLand(point: Point, land: Land, inset = 1) {
  return Math.hypot(point.x - land.x, (point.z - land.z) / land.stretch) <= land.r * inset;
}

function moveToward(item: Item, target: Point, land: Land, distance: number) {
  const x = target.x - item.x;
  const z = target.z - item.z;
  const length = Math.hypot(x, z);
  if (length === 0) return;
  const fraction = Math.min(1, distance / length);
  const next = { x: item.x + x * fraction, z: item.z + z * fraction };
  if (onLand(next, land) && Math.abs(next.x) <= 65 && Math.abs(next.z) <= 65) {
    item.x = next.x;
    item.z = next.z;
  }
}

export function spaceActors(world: Space, hero: Avatar) {
  let seconds = 0;
  // Coordinates in world.items are also used by collision and rendering.
  const actors = world.items.filter(item => item.behavior === 'wander'
    || item.behavior === 'follow' || item.behavior === 'help');
  return (dt: number, done: readonly number[]) => {
    seconds += dt;
    for (const item of actors) {
      const land = world.lands[item.land];
      if (!land || done.includes(item.id)) continue;
      const distance = Math.hypot(item.x - hero.x, item.z - hero.z);
      if (item.behavior !== 'wander' && distance < 12 && distance > 2 && onLand(hero, land, .95)) {
        moveToward(item, hero, land, 2.4 * dt);
      } else if (item.behavior === 'wander') {
        const phase = seconds * .45 + item.id * 2.39996;
        const radius = Math.min(land.r * .58, 6);
        const target = { x: land.x + Math.cos(phase) * radius, z: land.z + Math.sin(phase) * radius * land.stretch };
        const speed = item.kind === 'fish' && distance < 3 ? .45 : 1.25;
        moveToward(item, target, land, speed * dt);
      }
    }
  };
}
