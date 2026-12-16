// Минимальная работа с PNG для дорисованных спрайтов (часть C), без внешних библиотек: node:zlib.
// Разбор 8-битных PNG без чересстрочности (серый, RGB, палитра, серый+альфа, RGBA), удаление однотонного
// фона заливкой от краёв, обрезка по содержимому, квадрат и уменьшение усреднением, кодирование RGBA.
import { deflateSync, inflateSync } from 'node:zlib';

export interface Rgba {
  width: number;
  height: number;
  /** RGBA, 4 байта на пиксель, строки сверху вниз. */
  data: Uint8Array;
}

export class PngError extends Error {
  override name = 'PngError';
}

const SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const MAX_SIDE = 2048;

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length > 8 && SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Размеры из IHDR без распаковки (для быстрой проверки ответа). */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isPng(bytes) || bytes.length < 33) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export function decodePng(bytes: Uint8Array): Rgba {
  if (!isPng(bytes)) throw new PngError('не PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0, height = 0, colorType = -1;
  let palette: Uint8Array | null = null, paletteAlpha: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let ended = false;
  while (pos + 12 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (pos + 12 + length > bytes.length) throw new PngError('обрезан');
    const body = bytes.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8); height = view.getUint32(pos + 12);
      const depth = body[8]; colorType = body[9];
      if (depth !== 8 || !(colorType in CHANNELS) || body[10] !== 0 || body[11] !== 0 || body[12] !== 0) {
        throw new PngError('неподдержанный формат');
      }
      if (!width || !height || width > MAX_SIDE || height > MAX_SIDE) throw new PngError('размер');
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') paletteAlpha = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') { ended = true; break; }
    pos += 12 + length;
  }
  if (!ended || !width || !idat.length) throw new PngError('неполный');
  if (colorType === 3 && !palette) throw new PngError('нет палитры');
  const channels = CHANNELS[colorType];
  const stride = width * channels;
  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height + 1 });
  } catch {
    throw new PngError('сжатие');
  }
  if (raw.length !== (stride + 1) * height) throw new PngError('длина');
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[x - channels] : 0;
      const b = prev ? prev[x] : 0;
      const c = prev && x >= channels ? prev[x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new PngError('фильтр');
      out[x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels, d = i * 4;
    if (colorType === 6) { data.set(pixels.subarray(s, s + 4), d); continue; }
    if (colorType === 2) { data[d] = pixels[s]; data[d + 1] = pixels[s + 1]; data[d + 2] = pixels[s + 2]; data[d + 3] = 255; continue; }
    if (colorType === 0 || colorType === 4) {
      data[d] = data[d + 1] = data[d + 2] = pixels[s];
      data[d + 3] = colorType === 4 ? pixels[s + 1] : 255;
      continue;
    }
    const k = pixels[s];
    if (k * 3 + 2 >= palette!.length) throw new PngError('палитра');
    data[d] = palette![k * 3]; data[d + 1] = palette![k * 3 + 1]; data[d + 2] = palette![k * 3 + 2];
    data[d + 3] = paletteAlpha && k < paletteAlpha.length ? paletteAlpha[k] : 255;
  }
  return { width, height, data };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (const b of p) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, body: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32([head.subarray(4), body]));
  return Buffer.concat([head, body, crc]);
}

export function encodePng(image: Rgba): Buffer {
  const { width, height, data } = image;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 1; // Sub: хорошо сжимает плоские заливки
    for (let x = 0; x < stride; x++) {
      const v = data[y * stride + x], left = x >= 4 ? data[y * stride + x - 4] : 0;
      raw[y * (stride + 1) + 1 + x] = (v - left) & 255;
    }
  }
  return Buffer.concat([Buffer.from(SIGNATURE), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array())]);
}

export interface SpriteStats {
  /** Доля непрозрачных пикселей после подготовки. */
  coverage: number;
  /** Был ли у исходника собственный прозрачный фон. */
  hadAlpha: boolean;
}

const dist = (d: Uint8Array, i: number, r: number, g: number, b: number) =>
  Math.max(Math.abs(d[i] - r), Math.abs(d[i + 1] - g), Math.abs(d[i + 2] - b));

/**
 * Однотонный фон → прозрачность: цвет фона — по рамке картинки, заливка связной области от краёв.
 * Если рамка не однотонная (фото, сцена), бросает PngError — такой спрайт не годится.
 * Пиксели на границе допуска получают частичную прозрачность (мягкий край).
 */
export function removeBackground(image: Rgba, tolerance = 28): Rgba {
  const { width: w, height: h } = image;
  const data = Uint8Array.from(image.data);
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const transparentBorder = border.filter((p) => data[p * 4 + 3] < 16).length;
  if (transparentBorder / border.length > 0.9) return { width: w, height: h, data };
  const channel = (k: number) => {
    const values = border.map((p) => data[p * 4 + k]).sort((a, b) => a - b);
    return values[values.length >> 1];
  };
  const [r, g, b] = [channel(0), channel(1), channel(2)];
  const near = border.filter((p) => dist(data, p * 4, r, g, b) <= tolerance).length;
  if (near / border.length < 0.85) throw new PngError('фон не однотонный');
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const p of border) if (!seen[p] && dist(data, p * 4, r, g, b) <= tolerance * 1.5) { seen[p] = 1; stack.push(p); }
  while (stack.length) {
    const p = stack.pop()!;
    const i = p * 4;
    const d = dist(data, i, r, g, b);
    data[i + 3] = d <= tolerance ? 0 : Math.min(data[i + 3], Math.round(255 * (d - tolerance) / (tolerance * 0.5)));
    if (d > tolerance) continue; // мягкий край: дальше не идём
    const x = p % w, y = (p - x) / w;
    for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
      if (q >= 0 && !seen[q] && dist(data, q * 4, r, g, b) <= tolerance * 1.5) { seen[q] = 1; stack.push(q); }
    }
  }
  return { width: w, height: h, data };
}

/** Обрезка по непрозрачному содержимому, квадрат с полем 6 %, уменьшение усреднением до size×size. */
export function fitSprite(image: Rgba, size = 256): Rgba {
  const { width: w, height: h, data } = image;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] >= 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw new PngError('пусто');
  const side = Math.ceil(Math.max(x1 - x0 + 1, y1 - y0 + 1) * 1.12);
  const ox = Math.round((x0 + x1 + 1) / 2 - side / 2), oy = Math.round((y0 + y1 + 1) / 2 - side / 2);
  const out = new Uint8Array(size * size * 4);
  const scale = side / size;
  for (let ty = 0; ty < size; ty++) for (let tx = 0; tx < size; tx++) {
    const sx0 = ox + tx * scale, sy0 = oy + ty * scale;
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let sy = Math.floor(sy0); sy < Math.max(Math.floor(sy0) + 1, Math.ceil(sy0 + scale)); sy++) {
      for (let sx = Math.floor(sx0); sx < Math.max(Math.floor(sx0) + 1, Math.ceil(sx0 + scale)); sx++) {
        n++;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const i = (sy * w + sx) * 4, al = data[i + 3];
        r += data[i] * al; g += data[i + 1] * al; b += data[i + 2] * al; a += al;
      }
    }
    const o = (ty * size + tx) * 4;
    if (a > 0) { out[o] = Math.round(r / a); out[o + 1] = Math.round(g / a); out[o + 2] = Math.round(b / a); }
    out[o + 3] = Math.round(a / n);
  }
  return { width: size, height: size, data: out };
}

/** Полная подготовка спрайта: разбор, фон, обрезка, размер клетки. Бросает PngError на негодном исходнике. */
export function prepareSprite(bytes: Uint8Array, size = 256): { png: Buffer; stats: SpriteStats } {
  const source = decodePng(bytes);
  let hadAlpha = false;
  for (let i = 3; i < source.data.length; i += 4) if (source.data[i] < 250) { hadAlpha = true; break; }
  const sprite = fitSprite(removeBackground(source), size);
  let opaque = 0;
  for (let i = 3; i < sprite.data.length; i += 4) if (sprite.data[i] >= 128) opaque++;
  const coverage = opaque / (size * size);
  if (coverage < 0.04) throw new PngError('почти пусто');
  if (coverage > 0.9) throw new PngError('фон не убран');
  return { png: encodePng(sprite), stats: { coverage, hadAlpha } };
}
