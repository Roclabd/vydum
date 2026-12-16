// Indexed raster only. A dot is transparent; the other symbols are palette indices.
// No uploaded URLs, text, photo metadata, drawing commands or external renderer.
import { z } from 'zod';

export const SIDE = 16;
export const BLANK = '.'.repeat(SIDE * SIDE);
export const PALETTE = ['#18254b', '#fcf6dc', '#fa8263', '#f1bf3c', '#21ab80', '#3b68e2', '#a653be', '#fda4cb'];
export const heroRaster = z.string().length(SIDE * SIDE).regex(/^[.0-7]+$/).refine(p => p !== BLANK);
export type ReviewState = 'private' | 'pending' | 'approved' | 'rejected';

export function bounds(pixels: string) {
  let left = SIDE, top = SIDE, right = -1, bottom = -1;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === '.') continue;
    const x = i % SIDE, y = Math.floor(i / SIDE);
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  return right < 0 ? undefined : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// Canonicalize on the server as well as in previews. Keep the 16 × 16 grid
// and actual aspect ratio. Scale the nonempty box only when displaying.
export function center(pixels: string): string {
  const box = bounds(pixels);
  if (!box) return BLANK;
  const rows = BLANK.split('');
  const x = Math.floor((SIDE - box.width) / 2), y = Math.floor((SIDE - box.height) / 2);
  for (let j = 0; j < box.height; j++) for (let i = 0; i < box.width; i++) {
    rows[(y + j) * SIDE + x + i] = pixels[(j + box.top) * SIDE + i + box.left];
  }
  return rows.join('');
}

export const stamps = [
  { title: 'Кот', rows: [
    '00......00', '070....070', '0770000770', '0222222220', '0201221020', '0201221020',
    '0222772220', '.02200220.', '..000000..', '..022220..', '.00222200.', '.000..000.',
  ] },
  { title: 'Робот', rows: [
    '....33....', '....00....', '.00000000.', '0555555550', '0511551150', '0500550050',
    '0551111550', '.00000000.', '..044440..', '.00433400.', '..044440..', '..00..00..',
  ] },
  { title: 'Дух леса', rows: [
    '.....44...', '..4404....', '...440....', '..000000..', '.04444440.', '0441441440',
    '0440440440', '0444774440', '0434444340', '.04444440.', '..00..00..',
  ] },
] as const;

export function sticker(rows: readonly string[], ink = '') {
  const grid = BLANK.split('');
  rows.forEach((row, y) => [...row].forEach((value, x) => {
    grid[y * SIDE + x] = ink && value !== '.' && value !== '0' && value !== '1' ? ink : value;
  }));
  return center(grid.join(''));
}

// Only exact server-known sticker pixels (also single-colour coats) bypass manual review.
const ready = new Set(stamps.flatMap(s => [sticker(s.rows), ...['2','3','4','5','6','7'].map(i => sticker(s.rows, i))]));
export function isReadyHero(pixels: string) { return ready.has(pixels); }
