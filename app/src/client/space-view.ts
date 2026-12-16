import {sound} from './sound/runtime.ts';
import type { Avatar, Progress, Space } from '../shared/space.ts';
import { spaceControls } from './space-view-controls.ts';
import { flatRenderer } from './space-view-flat.ts';
import { groundHeight, spaceMovement } from './space-view-physics.ts';
import { spatialRenderer } from './space-view-render.ts';
import './space-view.css';

export function spaceView(host: HTMLElement, world: Space, hero: Avatar, progress: Progress, frame: (dt: number) => void): () => void {
  host.classList.add('space-world-view');
  hero.y = groundHeight(world, hero.x, hero.z, progress.frozen) ?? hero.y;
  const controls = spaceControls(host, world.move,world.doubleJump);
  const nearHero={position:{x:0,y:0,z:-1}};
  const move = spaceMovement(world, hero, progress, event=>{
    sound.cue(event==='extra'?'double-jump':event==='spring'&&world.cloudJump?'pickup':'jump',nearHero);
  },event=>sound.cue(event,nearHero));
  const height=document.createElement('span');
  height.className='space-altitude';
  if(world.doubleJump||world.items.some(i=>i.kind==='spring'))host.append(height);
  let renderer: ReturnType<typeof spatialRenderer> | ReturnType<typeof flatRenderer>;
  function resize() {
    renderer.resize(Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
  }
  function fallback() {
    renderer?.dispose();
    renderer = flatRenderer(world, hero, progress);
    host.prepend(renderer.canvas);
    resize();
  }

  try {
    renderer = spatialRenderer(world, hero, progress, fallback);
    host.prepend(renderer.canvas);
    resize();
  } catch {
    fallback();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let request = 0;
  let previous = 0;
  let time = 0;
  let active = true;
  function step(now: number) {
    const dt = previous ? Math.min(0.06, (now - previous) / 1000) : 1 / 60;
    previous = now;
    time += dt;
    const input = controls.read();
    const seconds = move(dt, input);
    if(height.isConnected){
      const meters=Math.max(0,hero.y-(groundHeight(world,hero.x,hero.z,progress.frozen)??0));
      const label='↑ '+meters.toFixed(1)+' м' + (world.cloudJump ?
        (seconds ? ' · Прыжок выше ещё ' + Math.ceil(seconds) + ' с' : ' · Коснись облака') : '');
      if(height.textContent!==label)height.textContent=label;
    }
    frame(dt);
    if (!active) return;
    renderer.draw(dt, reducedMotion.matches ? 0 : time, Math.hypot(input.x, input.z));
    request = requestAnimationFrame(step);
  }
  request = requestAnimationFrame(step);
  return () => {
    active = false;
    cancelAnimationFrame(request);
    observer.disconnect();
    height.remove();
    controls.dispose();
    renderer.dispose();
    host.classList.remove('space-world-view');
  };
}
