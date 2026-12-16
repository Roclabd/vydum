import {shelfHeight} from '../shared/space.ts';
import type { Avatar, Kind, Progress, Space } from '../shared/space.ts';
import { palettes } from './space-view-art.ts';
import { lakeIndex } from './space-view-physics.ts';
import { itemHidden } from './space-view-render.ts';

const symbols: Record<Kind, string> = {
  cafe: '🍦', house: '🏠', tower: '🏯', mail: '✉️', sugar: '◈', fish: '🐠',
  nest: '🪸', plant: '🌱', water: '💧', ride: '🎡', shelf: '▥', star: '✦',
  icecream: '🍦', bridge: '▥', tree: '🌳', rock: '⬟', dragon: '🐲', shop: '🏪',
  battery: '🔋', secret: '✧', lamp: '💡', seed: '🌰', gate: '🚪', spring: '⏫',
};
const heroes: Record<Space['hero'], string> = {
  dragon: '🐲', ant: '🐜', cat: '🐱', diver: '🤿', pilot: '🧑‍🚀', builder: '👷',
};
const color = (tint: number) => '#' + tint.toString(16).padStart(6, '0');

export function flatRenderer(world: Space, hero: Avatar, progress: Progress) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const g = canvas.getContext('2d');
  const p = palettes[world.theme];
  const lake = lakeIndex(world);
  const furniture:Partial<Record<Kind,string>>={shelf:'📚',house:'🪑',rock:'🧸'};
  const scenic=(item:Space['items'][number])=>item.behavior==='still'&&item.kind!=='spring';
  const layers=[...world.items].sort((a,b)=>Number(scenic(b))-Number(scenic(a)));
  let width = 1, height = 1, zoom = 9;

  function circle(x: number, y: number, rx: number, ry: number, fill: string) {
    if (!g) return;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  }

  return {
    canvas,
    resize(w: number, h: number) {
      width = w;
      height = h;
      zoom = Math.max(6, Math.min(width, height) / (world.theme==='flat'?18:30));
      const pixelRatio = Math.min(devicePixelRatio, 1.5);
      canvas.width = Math.round(w * pixelRatio);
      canvas.height = Math.round(h * pixelRatio);
      g?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    },
    draw(_dt: number, time: number, _moving: number) {
      if (!g) return;
      g.fillStyle = color(p.water);
      g.fillRect(0, 0, width, height);
      const x = (worldX: number) => (worldX - hero.x) * zoom + width / 2;
      const y = (worldZ: number) => (worldZ - hero.z) * zoom + height / 2;
      const grid = zoom * 4;
      const waveX = x(0) % grid;
      const waveY = y(0) % grid;
      g.strokeStyle = world.night ? '#dfeeff29' : '#e9f7f66b';
      for (let row = waveY - grid; row < height; row += grid) {
        for (let col = waveX - grid; col < width; col += grid) {
          const drift = Math.cos(time + row) * 2;
          g.beginPath();
          g.moveTo(col + drift, row);
          g.quadraticCurveTo(col + 5 + drift, row - 3, col + 12 + drift, row);
          g.stroke();
        }
      }
      world.lands.forEach((land, index) => {
        const cx = x(land.x), cy = y(land.z), r = land.r * zoom, rz = r * land.stretch;
        circle(cx, cy + 5, r, rz, color(p.stone));
        circle(cx, cy + 2, r, rz, color(p.rim));
        circle(cx, cy, r, rz, index === lake ? progress.frozen ? '#c5f5ff' : '#399dc6' : color(p.top));
      });
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const item of layers) {
        const done = progress.done.includes(item.id);
        if (itemHidden(item.kind, done)) continue;
        const cx = x(item.x), cy = y(item.z);
        const decor=scenic(item);
        const size = decor?Math.min(21,11+item.scale*5):13+item.scale*7;
        g.globalAlpha=decor ? .62 : 1;
        if (done || item.behavior !== 'still') circle(cx, cy, size * .7, size * .7, done ? '#7ff2a9' : '#fef1bd');
        g.font = `${size}px system-ui`;
        g.fillStyle = '#33294c';
        const lift=shelfHeight(world,item)*4;
        if(lift){
          g.strokeStyle='#452e60';g.beginPath();g.moveTo(cx,cy);g.lineTo(cx,cy-lift);g.stroke();
        }
        if(item.kind==='sugar'){
          circle(cx,cy-lift,12,12,'#643c72');
          g.fillStyle='#ffdb81';
          g.fillRect(cx-7,cy-lift-6,14,14);
          g.fillStyle='white';
          g.fillRect(cx-7,cy-lift-8,11,11);
        }else{
          const prop=world.theme==='flat'&&decor?furniture[item.kind]:undefined;
          g.fillText(world.cloudJump && item.kind==='spring' ? '☁️' : prop??symbols[item.kind],cx,cy-lift);
        }
        g.globalAlpha=1;
      }
      const hx = width / 2, hy = height / 2;
      circle(hx, hy, 15, 12, '#21345982');
      g.font = '27px system-ui';
      g.fillStyle = '#fffbe0';
      g.fillText(heroes[world.hero], hx, hy - Math.min(32, hero.y * (world.doubleJump?4:1.3)));
    },
    dispose() {
      canvas.remove();
    },
  };
}
