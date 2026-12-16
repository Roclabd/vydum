import {unlock,chime,toggleSound,isSoundOn} from './sound.ts';
import { previewJump, begin, course, getWidth, launch, pullTo, retry, step, world, type Attempt, type Point } from '../shared/arcade.ts';
import type { Game } from '../shared/game.ts';
import { atPoint, backdrop, paintHero } from './illustration.ts';

type Frame = Point & { width: number };
export type Ghost = { theme: Game['theme']; layout?: number; path: string; frames: Map<number, Frame[]>; shots: Map<number, Point> };

export function drawPortrait(canvas: HTMLCanvasElement, game: Game) {
  canvas.width = 288;
  canvas.height = 168;
  const c = canvas.getContext('2d')!;
  c.translate(144,145);
  c.scale(2,2);
  paintHero(c, game, game.theme === 'cat' ? 100 : 55,0,0,0);
}

export function play(canvas: HTMLCanvasElement, game: Game, onChange: (attempt: Attempt) => void, previousStage = 0, prior?: Ghost) {
  const c = canvas.getContext('2d')!;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = world.width * ratio;
  canvas.height = world.height * ratio;
  c.scale(ratio, ratio);
  canvas.style.touchAction = 'none';
  canvas.tabIndex = 0;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let attempt = begin(game, previousStage);
  const frames = new Map<number, Frame[]>();
  const shots = new Map<number, Point>();
  const path = game.route?.join() ?? '';
  const ghost = prior?.theme === game.theme && prior.layout === game.layout && prior.path === path ? prior : undefined;
  let drag: { id: number; start: Point; pull: Point; dots: Point[]; contact?: Point } | undefined;
  let frame = 0;
  let accumulated = 0;
  let previous = 0;
  let landing = 0;
  let burst: Point | undefined;
  let previousLanding: Attempt | undefined;
  let tick = 0;
  const events = new AbortController();
  const options = { signal: events.signal };

  function draw(now: number) {
    const t = reduced ? 0 : now/1000;
    if (previousLanding && !reduced && now - landing < 225) {
      backdrop(c,game,previousLanding,t);
      atPoint(c,game,previousLanding,previousLanding.position,t,0,Math.sin((now-landing)*Math.PI/225));
      return;
    }
    backdrop(c,game,attempt,t);
    const flying = attempt.status === 'flying';
    const old = ghost?.frames.get(attempt.stage);
    if (old?.length && attempt.status !== 'won') {
      c.save();
      c.strokeStyle = '#5844b599';
      c.setLineDash([3,5]);
      c.lineWidth=2;
      c.beginPath();
      for (const p of old) c.lineTo(p.x,p.y);
      c.stroke();
      const p=old[Math.min(flying ? tick : old.length-1,old.length-1)];
      c.globalAlpha=.31;
      c.translate(p.x,p.y);
      paintHero(c,game,p.width,0,0,0);
      c.restore();
    }
    const progress = Math.min(1,(now-landing)/480);
    if (burst && !reduced && progress < 1) {
      c.save();
      c.globalAlpha = 1-progress;
      for(let i=0;i<14;i++){
        c.fillStyle=['#ffd122','#2754de','#ff6451','#fff'][i%4];
        c.fillRect(burst.x+Math.cos(i*2.4)*progress*69,burst.y-Math.abs(Math.sin(i*2.4))*progress*100+progress*progress*80,4,6);
      }
      c.restore();
    }
    const lean = Math.max(-1,Math.min(1, (attempt.velocity?.x ?? -(drag?.pull.x ?? 0)*5)/165));
    const squash = drag ? Math.min(1,Math.hypot(drag.pull.x,drag.pull.y)/65) :
      landing && !reduced ? Math.sin(progress*Math.PI*3)*(1-progress) : 0;
    const at = attempt.status==='lost' && attempt.reason.startsWith('Мимо') ?
      { x: 180, y: 208 } : attempt.position;
    atPoint(c,game,attempt,at,t,lean,squash);
    if (drag) {
      if (drag.contact) {
        c.save();
        c.beginPath();
        c.ellipse(drag.contact.x,drag.contact.y,16,6,0,0,Math.PI*2);
        c.strokeStyle = '#09513b';
        c.lineWidth = 2;
        c.fillStyle = '#90ffd9';
        c.fill();c.stroke();c.restore();
      }
      for (const p of drag.dots) {
        c.fillStyle = '#fff';
        c.beginPath(); c.arc(p.x,p.y,3.8,0,Math.PI*2); c.fill();
        c.fillStyle = '#192965';
        c.beginPath(); c.arc(p.x,p.y,2.4,0,Math.PI*2); c.fill();
      }
    }
  }

  function update(now: number) {
    const flying = attempt.status === 'flying';
    if (flying) {
      accumulated += Math.min(Math.max(0,now-previous)/1000,.065);
      while(accumulated >= world.step && attempt.status==='flying') {
        const before = attempt;
        attempt = step(game,attempt);
        accumulated -= world.step;
        if (attempt.stage !== before.stage) {
          frames.get(before.stage)?.push({...before.position, width:getWidth(game,before)});
        } else {
          frames.get(before.stage)?.push({...attempt.position,width:getWidth(game,attempt)});
          tick++;
        }
        if (attempt.status !== 'flying') {
          previousLanding = before.stage === attempt.stage ? undefined : before;
          landing = now;
          burst = attempt.status === 'lost' ? undefined : before.position;
          chime(attempt.status==='lost' ? [260,185] : attempt.status==='won' ? [523,659,784,1046] :
            attempt.stars>before.stars ? [784,1046] : attempt.reason.startsWith('Звонки сработали') ? [830,990] : [494]);
          onChange(attempt);
        }
      }
    }
    if (flying || now-previous > 33 || drag) {
      draw(now);
      previous = now;
    }
    if (!events.signal.aborted) frame = requestAnimationFrame(update);
  }

  function send(pull: Point) {
    const next = launch(attempt, pull);
    if (next === attempt) return;
    unlock();
    chime([330]);
    previousLanding=undefined;
    tick=0;
    shots.set(attempt.stage,{...pull});
    frames.set(attempt.stage,[{...attempt.position,width:getWidth(game,attempt)}]);
    attempt=next;
    previous=performance.now();
    accumulated=0;
    onChange(attempt);
  }
  function pointer(e: PointerEvent): Point {
    const box=canvas.getBoundingClientRect();
    return {x:(e.clientX-box.left)*world.width/box.width,y:(e.clientY-box.top)*world.height/box.height};
  }
  function pull(e: PointerEvent) {
    const p=pointer(e);
    return {x:p.x-drag!.start.x,y:p.y-drag!.start.y};
  }
  canvas.addEventListener('pointerdown', e=>{
    if(drag || attempt.status!=='ready' || e.button!==0) return;
    unlock();
    const p=pointer(e);
    if(Math.abs(p.x-attempt.position.x)>Math.max(getWidth(game,attempt)/2+10,43) ||
       Math.abs(p.y-attempt.position.y+20)>48) return;
    previousLanding=undefined;
    drag={id:e.pointerId,start:p,pull:{x:0,y:0},dots:[]};
    canvas.setPointerCapture(e.pointerId);
  },options);
  canvas.addEventListener('pointermove', e=>{
    if (drag?.id!==e.pointerId) return;
    drag.pull=pull(e);
    const preview=previewJump(game,attempt,drag.pull);
    drag.dots=preview.points;
    drag.contact=preview.contact;
  },options);
  canvas.addEventListener('pointerup', e=>{
    if(drag?.id!==e.pointerId) return;
    const vector=pull(e);
    drag=undefined;
    send(vector);
  },options);
  const cancel=(e:PointerEvent)=>{if(drag?.id===e.pointerId)drag=undefined;};
  canvas.addEventListener('pointercancel',cancel,options);
  canvas.addEventListener('lostpointercapture',cancel,options);

  function jump(direction: -1 | 0 | 1) {
    const level=course(game,attempt.stage);
    const target=level.platforms.find(p=>Math.sign(p.x-level.start.x)===direction) ?? level.platforms[0];
    send(pullTo(game,attempt,target));
  }
  function reset() {
    drag=undefined;
    attempt=retry(game,attempt);
    if(attempt.stage===0) { frames.clear(); shots.clear(); }
    onChange(attempt);
    draw(performance.now());
  }

  onChange(attempt);
  draw(performance.now());
  frame=requestAnimationFrame(update);
  return {
    reset,jump,
    getGhost(): Ghost { return {theme:game.theme,layout:game.layout,path,frames,shots}; },
    canReplay() { return attempt.status === 'ready' && !!ghost?.shots.has(attempt.stage); },
    replayShot() {
      const shot = ghost?.shots.get(attempt.stage);
      if (shot && attempt.status === 'ready') send(shot);
    },
    toggleSound,isSoundOn,
    close() { events.abort(); cancelAnimationFrame(frame); },
  };
}
