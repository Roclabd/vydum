import type { Game } from '../shared/game.ts';
import { course, getWidth, world, type Attempt, type Platform, type Point } from '../shared/arcade.ts';
import skyUrl from './assets/worlds.png';

const art = new Image();
art.src = skyUrl;
type Pen = CanvasRenderingContext2D;
const ink = '#161c34';
const yellow = '#ffda2e';
const blue = '#224ada';
const red = '#fa5731';
function shape(c: Pen, color: string, d: string) {
  c.fillStyle = color;
  c.fill(new Path2D(d));
}
function circle(c: Pen, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, radius, 0, Math.PI * 2);
  c.fill();
}
function stroke(c: Pen, color: string, width: number, d: string) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke(new Path2D(d));
}
function star(c: Pen, x: number, y: number, r: number, color = yellow) {
  c.save();
  c.translate(x,y);
  c.scale(r/10,r/10);
  shape(c,color,'M0 -11 L3 -4 11 -3 5 2 7 10 0 6 -7 10 -5 2 -11 -3 -3 -4 Z');
  c.restore();
}

function face(c: Pen, x: number, y: number, pale: boolean, t: number) {
  const pupil = pale ? ink : 'white';
  const inner = pale ? 'white' : ink;
  c.save();
  c.translate(x,y);
  for (const i of [-1,1]) {
    c.save();
    c.translate(i * 7,-1);
    c.scale(1, Math.sin(t*2.7) > .994 ? .18 : 1);
    circle(c,0,0,4.6,pupil);
    circle(c,1,-.4,2.4,inner);
    c.restore();
  }
  stroke(c,pupil,1.5,'M-3 5 Q0 9 3 5');
  c.restore();
}

export function paintHero(c: Pen, game: Game, w: number, t: number, lean: number, bounce: number) {
  c.save();
  c.lineJoin = c.lineCap = 'round';
  c.scale(1 + bounce * .12,1 - bounce * .16);
  if (game.theme === 'cat') {
    // The crust and the collision body share the same horizontal extent.
    c.save();
    c.scale(w / 120, 1);
    shape(c,'#cf511d','M-60 -12 Q-35 -20 60 -10 Q50 1 -47 0 Q-60 -1 -60 -12');
    shape(c,yellow,'M-59 -15 Q-20 -18 60 -11 Q48 -5 -44 -4 Z');
    stroke(c,'#ff912a',6,'M-57 -14 Q-55 -6 -48 -4');
    for (const x of [-39,-20,3,27]) circle(c,x,-10,3.8,red);
    c.restore();
    c.translate(0,-12);
    c.rotate(lean * .15);
    const fur = game.hero === 'fox' ? '#e95119' : game.hero === 'dragon' ? '#077763' : '#171724';
    stroke(c,fur,9,'M-9 -5 C-42 2 -28 -33 -44 -19');
    if (game.hero === 'fox') stroke(c,'#fff6d2',8,'M-40 -22 L-44 -19');
    if (game.hero === 'dragon') shape(c,'#13aea1','M-9 -8 Q-32 -11 -29 -35 L-19 -28 -14 -35 -6 -15');
    shape(c,fur,'M-18 0 Q-22 -28 0 -29 Q21 -25 17 0 Z');
    for (const x of [-12,11]) circle(c,x,-2,5,fur);
    c.translate(2,-28 + Math.sin(t*4)*1.3);
    c.rotate(-.08 + lean*.08);
    for (const side of [-1,1]) {
      c.save();
      c.scale(side,1);
      shape(c,fur,'M5 -12 L19 -26 L22 -2 Z');
      shape(c,'#ff9877','M12 -12 L17 -19 L18 -10 Z');
      c.restore();
    }
    if (game.heroDetail === 'third-ear') {
      c.save();
      c.rotate(Math.sin(t*6)*.12 - lean*.3);
      shape(c,fur,'M-10 -10 L-3 -31 L9 -10 Z');
      stroke(c,yellow,1.6,'M-5 -20 L1 -22 M-4 -24 L-1 -18');
      c.restore();
    }
    shape(c,fur,'M-22 -6 Q-21 -18 -3 -16 Q23 -19 22 -2 Q22 14 2 14 Q-22 14 -22 -6');
    if (game.hero === 'fox') shape(c,'#fff2d6','M-21 -2 Q-13 -2 0 5 Q13 -3 21 -3 Q20 13 0 14 Q-19 13 -21 -2');
    stroke(c,fur,1.8,'M-17 1 L-29 -2 M-17 4 L-29 5 M17 0 L29 -4 M17 4 L29 3');
    face(c,2,0,game.hero === 'fox',t);
    if (game.heroDetail === 'star') star(c,-14,-13,8);
    if (game.heroDetail === 'bow') {
      shape(c,'#ff5558','M-15 9 L-1 14 11 8 11 22 -1 16 -14 22 Z');
      circle(c,-1,15,4,yellow);
    }
  } else {
    c.scale(w/46,w/46);
    c.rotate(lean*.1);
    if (game.hero === 'ice') {
      shape(c,'#48bcef','M-21 -42 L10 -46 23 -34 21 -4 -10 0 -22 -10 Z');
      shape(c,'#bbfaff','M-21 -42 L10 -46 23 -34 -9 -30 Z');
    } else {
      shape(c,blue,'M0 -54 C-3 -43 -23 -34 -23 -21 A23 21 0 0 0 23 -21 C23 -34 7 -39 0 -54');
      shape(c,'#29c8ff','M0 -52 C-5 -39 -23 -31 -22 -19 Q-21 -2 -1 -4 Q25 -6 15 -31 Z');
    }
    if (game.heroDetail === 'stripe') stroke(c,'#fefbd1',4,'M-17 -32 Q0 -26 17 -31');
    if (game.heroDetail === 'spark') star(c,-11,-34,6,'#fffbd9');
    face(c,0,-18,true,t);
  }
  c.restore();
}

function label(c: Pen, text: string, x: number, y: number) {
  c.font = 'bold 12px "Montserrat Variable", Arial, sans-serif';
  c.textAlign = 'center';
  const w = Math.min(163, c.measureText(text).width + 19);
  c.fillStyle = '#fffdf1f5';
  c.beginPath();
  c.roundRect(x-w/2,y-14,w,22,10);
  c.fill();
  c.fillStyle = ink;
  c.fillText(text,x,y+1,w-10);
}

function bell(c: Pen, x: number, y: number) {
  c.save();
  c.translate(x,y);
  circle(c,0,-2,4,ink);
  const d='M-10 -4 Q-6 -10 -7 -12 Q-6 -24 0 -22 Q7 -22 7 -12 Q7 -8 11 -4 Z';
  stroke(c,ink,3,d);
  shape(c,'#ffb920',d);
  stroke(c,'#fffad3',2,'M-3 -12 L-2 -17');
  c.restore();
}

function platform(c: Pen, p: Platform, t: number, drop: boolean) {
  const {kind:k,width:w,x,y}=p;
  c.save();
  c.translate(x,y);
  const a = w / 2;
  const pit = k === 'left-pit' || k === 'right-pit';
  if (pit) {
    c.fillStyle = '#1c2975';
    for (const x of [-a-13,a]) {
      c.fillRect(x,0,13,66);
      c.fillStyle = blue;
      c.fillRect(x-2,0,17,7);
      c.fillStyle = '#1c2975';
      for (let j=0;j<3;j++) c.fillRect(x+4,10+j*17,4,9);
    }
    c.fillRect(-a,62,w,5);
    c.fillStyle = '#82b8eb';
    c.fillRect(-a,62,w,2);
    if (k==='left-pit') {bell(c,-a,0);bell(c,a,0);}
    else bell(c,0,62);
  } else if (['cloud','star','wind','bounce'].includes(k)) {
    c.fillStyle = k==='bounce' ? '#fc7d92' : '#fafcff';
    c.beginPath(); c.roundRect(-a,0,w,18,9); c.fill();
    for(let i=0;i<5;i++) circle(c, (i-2)*w*.17,11,8+Math.cos(i*3)*3, k==='bounce'?'#ff8fa3':'#fafcff');
    if (k==='star') {
      star(c,0,-24+Math.sin(t*4)*3,17,'#ea7726');
      star(c,0,-25+Math.sin(t*4)*3,14);
    }
    if (k==='bounce') stroke(c,ink,2,'M-9 12 L0 5 L9 12');
  } else {
    if(drop) {
      shape(c,'#b94420',`M${-a} 0 H${a} l-10 15 -18 4 -11 8 -20 -6 -16 3 Z`);
      shape(c,'#f99335',`M${-a} 0 H${a} l-5 9 -26 2 -12 -3 -12 4 L${-a+4} 8 Z`);
      stroke(c,'#fff3a6',3,`M${-a} 0 H${a}`);
      for(let i=-a+12;i<a-8;i+=15) circle(c,i,6,1.7,'#b55030');
    } else {
      c.fillStyle='#192760';
      c.fillRect(-a+4,0,w-8,20);
      shape(c,blue,`M${-a} 0 H${a} l5 11 H${-a-5} Z`);
      c.fillStyle=yellow;
      for(let i=-a+12;i<a-8;i+=16)c.fillRect(i,13,6,6);
    }
    if (k==='dew') for(const i of (w>100?[-10,10]:[0])) {
      circle(c,i,-14,8,blue);
      circle(c,i-2,-17,2,'#90edff');
    }
    if (k==='shade') {
      stroke(c,'#60363b',3,'M0 0 V-29');
      shape(c,'#068877','M-25 -22 Q0 -51 25 -22 Z');
    }
    if (k==='sun') {
      circle(c,0,-22,13,'#ff862b');
      for(let i=0;i<8;i++)circle(c,Math.cos(i*.785)*19,-22+Math.sin(i*.785)*19,2.4,'#ff862b');
    }
    if (k==='finish' && drop) {
      stroke(c,'#018974',4,'M0 0 V-30');
      for(let i=0;i<6;i++)circle(c,Math.cos(i*1.047)*10,-30+Math.sin(i*1.047)*10,7,red);
      circle(c,0,-30,7,yellow);
    }
    if (k==='finish' && !drop) {
      shape(c,yellow,'M-7 0 V-36 H18 L6 -27 L18 -19 H-7 Z');
      stroke(c,ink,2,'M-7 -37 V0');
    }
  }
  c.restore();
  label(c,p.label,x,pit?y+89:y+39);
}

export function backdrop(c: Pen, game: Game, attempt: Attempt, t: number) {
  c.save();
  c.lineJoin='round';
  const drop=game.theme==='drop';
  const drift = Math.max(-4,Math.min(4,(attempt.position.x - 180)*.03));
  c.fillStyle=drop?'#ffedb9':'#cfeaff';
  c.fillRect(0,0,world.width,world.height);
  if(art.naturalWidth) {
    const half=art.naturalWidth/2;
    c.drawImage(art,(drop?half:0)+2,0,half-4,art.naturalHeight,-6-drift,0,372,405);
  }
  if(game.sky==='dusk' || game.sky==='space') {
    const space=game.sky==='space';
    const wash=c.createLinearGradient(0,0,0,360);
    wash.addColorStop(0,space?'#18105add':'#e3395d80');
    wash.addColorStop(1,space?'#34269346':'#ffaf2711');
    c.fillStyle=wash;c.fillRect(0,0,360,405);
    for(let i=0;i<17;i++) star(c,11+i*97%335,14+i*53%110,2+i%4,'#fff6bd');
  }
  const level=course(game,attempt.stage);
  if(level.wind) {
    const dir=Math.sign(level.wind);
    for(let i=0;i<3;i++) {
      const x=180+dir*(Math.sin(t*4+i)*18-10);
      c.save();c.translate(x,82+i*13);c.scale(dir,1);
      stroke(c,blue,3,'M-24 0 H20 M12 -5 L21 0 L12 5');c.restore();
    }
  }
  if(attempt.status !== 'won') {
    c.fillStyle='#fffcf3';c.beginPath();c.roundRect(133,208,94,10,5);c.fill();
    c.fillStyle='#4765ad';c.fillRect(142,216,76,3);
  }
  for(const p of level.platforms) platform(c,p,t,drop);
  if(attempt.stars) label(c,'★ '+attempt.stars,31,32);
  if(attempt.status==='won') star(c,world.width / 2,86+Math.sin(t*3)*4,23);
  c.restore();
}

export function atPoint(c: Pen, game: Game, attempt: Attempt, at: Point, t: number, lean: number, squash: number) {
  c.save();
  c.translate(at.x,at.y);
  paintHero(c,game,getWidth(game,attempt),t,lean,squash);
  c.restore();
}
