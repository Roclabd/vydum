import type { Avatar, Land, Point, Progress, Space } from '../shared/space.ts';

export function isOnLand(land: Land, x: number, z: number) {
  return ((x - land.x) / land.r) ** 2 + ((z - land.z) / (land.r * land.stretch)) ** 2 <= 1;
}

export function lakeIndex(world: Space) {
  return world.jobs.includes('freeze') ? world.items.find((item) => item.kind === 'water')?.land : undefined;
}

export function groundHeight(world: Space, x: number, z: number, frozen = false) {
  const lake = frozen ? undefined : lakeIndex(world);
  let height: number | undefined;
  for (const [index, land] of world.lands.entries()) {
    if (index !== lake && isOnLand(land, x, z)) height = Math.max(height ?? land.height, land.height);
  }
  for (const item of world.items) {
    if (item.kind !== 'bridge') continue;
    if (Math.abs(x - item.x) <= item.scale && Math.abs(z - item.z) <= 3.4 * item.scale) {
      const level = world.lands[item.land].height;
      height = Math.max(height ?? level, level);
    }
  }
  return height;
}

export type SpaceInput = Point & { jump: boolean; boost: boolean };

type MotionCue = 'step' | 'land' | 'obstacle' | 'splash';

export function spaceMovement(world: Space, hero: Avatar, progress: Progress,
  cue?:(event:'jump'|'extra'|'spring')=>void, motionCue?:(event:MotionCue)=>void) {
  let vertical = 0;
  let lastJump = false;
  let extra = false;
  let boosted = 0;
  let lastPad: number | undefined;
  let stride = 0, bump = false;
  const pads=world.items.filter(item=>item.kind==='spring');
  const velocity = { x: 0, z: 0 };
  const surface = (x: number, z: number) => groundHeight(world, x, z, progress.frozen);

  function step(dt: number, input: SpaceInput) {
    const boots = world.move !== 'fly' && world.move !== 'swim';
    const speed = world.move === 'drive' ? 13 : world.move === 'fly' ? 11 : world.move === 'swim' ? 8 : 6;
    const pace = speed * (input.boost || world.move === 'run' ? 1.65 : 1);
    const smoothing = 1 - Math.exp(-dt * (world.move === 'drive' ? 4 : 13));
    velocity.x += (input.x * pace - velocity.x) * smoothing;
    velocity.z += (input.z * pace - velocity.z) * smoothing;
    const oldX=hero.x, oldZ=hero.z;
    const x = Math.max(-90, Math.min(90, hero.x + velocity.x * dt));
    const z = Math.max(-90, Math.min(90, hero.z + velocity.z * dt));
    const standing = surface(hero.x, hero.z);
    const grounded=standing!==undefined && Math.abs(hero.y-standing)<.08 && vertical===0;
    const pad=pads.find(p=>Math.hypot(p.x-hero.x,p.z-hero.z)<=1.16*p.scale);
    if(!pad)lastPad=undefined;
    boosted = Math.max(0, boosted - dt);
    if (boosted < 1e-8) boosted = 0;
    if (boots && grounded && pad && pad.id !== lastPad && world.cloudJump) {
      lastPad = pad.id;
      boosted = world.cloudJump;
      cue?.('spring');
    }
    if(boots && grounded && pad && pad.id!==lastPad){
      lastPad=pad.id;cue?.('spring');
      vertical=Math.sqrt(2*world.gravity*5.2);
      extra=!!world.doubleJump;
    }else if(boots && input.jump && !lastJump && (grounded||extra)){
      cue?.(grounded?'jump':'extra');
      vertical=Math.sqrt(2*world.gravity*(boosted > 0 ? 5.2 : 2.8));
      extra=grounded && !!world.doubleJump;
    }
    lastJump = input.jump;
    const reachable = (nextX: number, nextZ: number) => {
      const ahead = surface(nextX, nextZ);
      if (ahead === undefined) return true;
      const rise = Math.max(0, vertical * dt - world.gravity * dt * dt / 2);
      // A frozen crossing can have a higher lip than ordinary island paths.
      const step = progress.frozen ? 1.25 : .65;
      return hero.y + rise + step >= ahead;
    };
    if (!boots || reachable(x, z)) {
      hero.x = x;
      hero.z = z;
    } else if (reachable(x, hero.z)) {
      hero.x = x;
    } else if (reachable(hero.x, z)) {
      hero.z = z;
    }
    const steering = Math.hypot(input.x, input.z) > 0.05;
    const clipped=boots&&steering&&((hero.x!==x&&Math.abs(x-oldX)>.01)||(hero.z!==z&&Math.abs(z-oldZ)>.01));
    if(clipped&&!bump)motionCue?.('obstacle');
    bump=clipped;
    if (steering) {
      const target = Math.atan2(input.x, input.z);
      const turn = Math.atan2(Math.sin(target - hero.yaw), Math.cos(target - hero.yaw));
      hero.yaw += turn * (1 - Math.exp(-dt * 16));
    }
    const ground = surface(hero.x, hero.z);
    if (world.move === 'fly' || world.move === 'swim') {
      const altitude = world.move === 'fly' ? (ground ?? 0) + (input.jump ? 8 : 3.5) : (ground ?? 0) + (input.jump ? 3 : 0.55);
      hero.y += (altitude - hero.y) * (1 - Math.exp(-dt * 7));
      return;
    }
    const airborne=vertical!==0||!grounded;
    const falling=vertical < -1;
    hero.y += vertical * dt - world.gravity * dt * dt / 2;
    vertical -= world.gravity * dt;
    if (ground !== undefined && hero.y <= ground && vertical <= 0) {
      hero.y = ground;
      vertical = 0;extra=false;
      if(airborne&&falling){
        stride=0;motionCue?.('land');
      }else if(!airborne&&steering){
        stride+=Math.hypot(hero.x-oldX,hero.z-oldZ);
        if(stride>=1.55){stride-=1.55;motionCue?.('step')}
      }
    } else if (hero.y < -5) {
      const lake=lakeIndex(world);
      const wet=!progress.frozen&&lake!==undefined&&isOnLand(world.lands[lake],hero.x,hero.z);
      motionCue?.(wet?'splash':'obstacle');
      hero.x = world.start.x;
      hero.z = world.start.z;
      hero.y = surface(hero.x, hero.z) ?? 0;
      vertical = 0;
      extra=false;lastPad=undefined;boosted=0;stride=0;bump=false;
      velocity.x = 0;
      velocity.z = 0;
    }
  }

  return (dt: number, input: SpaceInput) => {
    // Keep terrain and bridge crossings stable under dropped render frames.
    const steps = Math.ceil(dt * 60);
    for (let index = 0; index < steps; index++) step(dt / steps, input);
    return boosted;
  };
}
