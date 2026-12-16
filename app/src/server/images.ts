// Дорисовка недостающих героев и существ (night/ACTIONS.md, часть C).
// Основная графика лежит в репозитории заранее; здесь только спрайт существа, которого нет в библиотеке.
// Один адаптер для OpenAI-совместимого эндпоинта изображений агрегатора: основная модель (Nano Banana,
// с референсом стиля через /images/edits) и резервная (gpt-image-1, прозрачный фон через /images/generations).
// Запрос собирается только из словаря src/shared/creatures.ts — слов ребёнка в нём нет.
// Без ключа или при сбое — ближайший герой библиотеки и честное сообщение; игра не ломается.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { DETAIL_COLORS, type DetailColor } from '../shared/details.ts';
import { accessoryById, creatureById, type AccessoryEntry, type CreatureEntry } from '../shared/creatures.ts';
import type { Hero } from '../shared/mix/rules.ts';
import { PngError, decodePng, encodePng, fitSprite, isPng, pngSize, prepareSprite, removeBackground, type Rgba } from './png.ts';

export type SpriteStatus = 'approved' | 'pending' | 'rejected';

export interface SpriteRecord {
  key: string;
  creature: string;
  accessory: string | null;
  color: DetailColor | null;
  status: SpriteStatus;
  model: string;
  createdAt: number;
  png: Buffer;
  /** 'poses' — лист поз (полоса POSES.length × 256), ключ posesKey(ключ спрайта). Без поля — одиночный спрайт. */
  kind?: 'sprite' | 'poses';
}

/** Хранилище спрайтов: общий кэш для всех игроков и снимок для опубликованных игр (спрайты не удаляются). */
export interface SpriteStore {
  get(key: string): SpriteRecord | undefined;
  put(record: SpriteRecord): void;
  setStatus(key: string, status: SpriteStatus): boolean;
  list(): Omit<SpriteRecord, 'png'>[];
}

export function memorySpriteStore(): SpriteStore {
  const map = new Map<string, SpriteRecord>();
  return {
    get: (key) => map.get(key),
    put: (record) => void map.set(record.key, record),
    setStatus(key, status) {
      const r = map.get(key);
      if (!r) return false;
      map.set(key, { ...r, status });
      return true;
    },
    list: () => [...map.values()].map(({ png: _png, ...rest }) => rest),
  };
}

const KEY = /^[0-9a-f]{64}$/;
const metaFileSchema = z.strictObject({
  key: z.string().regex(KEY), creature: z.string().max(40), accessory: z.string().max(40).nullable(),
  color: z.string().max(16).nullable(), status: z.enum(['approved', 'pending', 'rejected']), model: z.string().max(80),
  createdAt: z.number().int(), kind: z.enum(['sprite', 'poses']).optional(),
});

/** Каталог на диске: <key>.png и <key>.json; запись через временный файл и переименование. */
export function fileSpriteStore(dir: string): SpriteStore {
  mkdirSync(dir, { recursive: true });
  const write = (path: string, data: string | Buffer) => {
    const tmp = path + '.tmp';
    writeFileSync(tmp, data);
    renameSync(tmp, path);
  };
  const readMeta = (key: string) => {
    try {
      const parsed = metaFileSchema.safeParse(JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8')));
      return parsed.success ? parsed.data as Omit<SpriteRecord, 'png'> : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    get(key) {
      if (!KEY.test(key)) return undefined;
      const meta = readMeta(key);
      if (!meta) return undefined;
      try {
        return { ...meta, png: readFileSync(join(dir, key + '.png')) };
      } catch {
        return undefined;
      }
    },
    put(record) {
      if (!KEY.test(record.key)) throw new Error('ключ спрайта');
      const { png, ...meta } = record;
      write(join(dir, record.key + '.png'), png);
      write(join(dir, record.key + '.json'), JSON.stringify(meta));
    },
    setStatus(key, status) {
      const meta = KEY.test(key) ? readMeta(key) : undefined;
      if (!meta) return false;
      write(join(dir, key + '.json'), JSON.stringify({ ...meta, status }));
      return true;
    },
    list() {
      return readdirSync(dir).filter((f) => /^[0-9a-f]{64}\.json$/.test(f))
        .map((f) => readMeta(f.slice(0, 64))).filter((m): m is Omit<SpriteRecord, 'png'> => Boolean(m));
    },
  };
}

export interface SpriteSubjectIds {
  creature: string;
  accessory?: string | null;
  color?: DetailColor | null;
}

export type SpriteOutcome =
  | { status: 'ready'; key: string; cached: boolean }
  | { status: 'pending'; key: string; cached: boolean }
  | { status: 'fallback'; hero: Hero; reason: 'disabled' | 'limit' | 'busy' | 'failed' | 'rejected'; message: string };

const COLOR_EN: Record<DetailColor, string> = {
  orange: 'orange', red: 'red', yellow: 'yellow', green: 'green', blue: 'light blue', navy: 'blue', purple: 'purple', pink: 'pink',
};

export const STYLE_PROMPT = 'Children\'s picture book character in a paper cut-out style with a lively hand-drawn pencil outline, ' +
  'soft flat colours, one single character, full body, centred, facing right, friendly face, ' +
  'plain flat white background, no text, no frame, no ground, no shadow.';

/** Промпт только из словаря: существо, одна деталь, цвет из набора. */
export function spritePrompt(creature: CreatureEntry, accessory: AccessoryEntry | null, color: DetailColor | null): string {
  const what = creature.prompt + (accessory ? ' ' + accessory.prompt : '') + (color ? ', mostly ' + COLOR_EN[color] : '');
  return 'Draw ' + what + '. ' + STYLE_PROMPT;
}

/** Ключ кэша по нормализованному описанию: «жираф» рисуется один раз для всех. */
export function spriteKey(creature: string, accessory: string | null, color: DetailColor | null, style = 'v1'): string {
  return createHash('sha256').update([style, creature, accessory ?? '', color ?? ''].join('|')).digest('hex');
}

// ---------- лист поз (часть C, «Живость»): улучшение поверх одиночного спрайта ----------

/** Порядок кадров в полосе: стоит, шаг, радость, сон. Полоса — POSES.length × 256 на 256. */
export const POSES = ['stand', 'step', 'happy', 'sleep'] as const;
export type Pose = typeof POSES[number];
export const POSE_SIZE = 256;

export const POSE_PROMPT = 'Use the attached picture as the character reference. Draw exactly the same character four times ' +
  'in a 2 by 2 grid, one pose per cell, centred in its cell, not touching the other cells: top left standing, ' +
  'top right walking mid-step, bottom left jumping with joy, bottom right sleeping curled up with closed eyes. ' +
  'Same colours, same proportions, same size and the same paper cut-out style with a pencil outline in every pose. ' +
  'Plain flat white background, no text, no frame, no grid lines, no ground, no shadow.';

/** Ключ листа поз выводится из ключа спрайта: тот же жираф — тот же лист для всех. */
export function posesKey(spriteKeyHex: string, style = 'poses-v1'): string {
  return createHash('sha256').update(style + '|' + spriteKeyHex).digest('hex');
}

/** Нарезка листа: 2×2 (почти квадрат) или 4×1 (широкая полоса). Иная раскладка — PngError. */
export function splitSheet(bytes: Uint8Array): Rgba[] {
  const image = decodePng(bytes);
  const { width: w, height: h } = image;
  const ratio = w / h;
  const grid: [number, number] | null = ratio >= 0.75 && ratio <= 1.34 ? [2, 2] : ratio >= 3.2 && ratio <= 4.8 ? [4, 1] : null;
  if (!grid) throw new PngError('раскладка листа');
  const [cols, rows] = grid;
  const cw = Math.floor(w / cols), ch = Math.floor(h / rows);
  const frames: Rgba[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const data = new Uint8Array(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      const from = ((r * ch + y) * w + c * cw) * 4;
      data.set(image.data.subarray(from, from + cw * 4), y * cw * 4);
    }
    frames.push({ width: cw, height: ch, data });
  }
  return frames;
}

interface Box { x0: number; y0: number; x1: number; y1: number; area: number }

function contentBox(image: Rgba, alpha = 24): Box | null {
  const { width: w, height: h, data } = image;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, area = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] >= alpha) {
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1, area };
}

/** Доля непрозрачных пикселей на рамке ячейки: персонаж разрезан границей ячейки или залез в соседнюю. */
function edgeTouch(image: Rgba): number {
  const { width: w, height: h, data } = image;
  let touched = 0, total = 0;
  const at = (x: number, y: number) => { total++; if (data[(y * w + x) * 4 + 3] >= 128) touched++; };
  for (let x = 0; x < w; x++) { at(x, 0); at(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { at(0, y); at(w - 1, y); }
  return touched / total;
}

/** Палитра: гистограмма 4×4×4 по непрозрачным пикселям, нормированная. */
function palette(image: Rgba): Float64Array {
  const bins = new Float64Array(64);
  let n = 0;
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i + 3] < 128) continue;
    bins[(image.data[i] >> 6) * 16 + (image.data[i + 1] >> 6) * 4 + (image.data[i + 2] >> 6)]++;
    n++;
  }
  if (n) for (let k = 0; k < 64; k++) bins[k] /= n;
  return bins;
}

const intersect = (a: Float64Array, b: Float64Array) => a.reduce((sum, v, k) => sum + Math.min(v, b[k]), 0);
const spread = (a: number, b: number) => Math.max(a, b) / Math.max(1e-9, Math.min(a, b));

/** Пороги согласованности. Подобраны так, чтобы тот же персонаж в другой позе проходил, а чужой — нет. */
export const POSE_LIMITS = {
  /** Пересечение палитры с исходным спрайтом. */
  palette: 0.5,
  /** Отношение сторон рамки кадра к исходному спрайту (сон лежит, ему допускается больше). */
  aspect: 2, aspectSleep: 3.5,
  /** Разброс высоты фигуры в кадрах «стоит / шаг / радость» и площади фигуры во всех кадрах. */
  height: 1.5, area: 2.5,
  /** Доля закрашенной рамки ячейки. */
  edge: 0.02,
} as const;

export interface PoseCheck {
  ok: boolean;
  reason: string | null;
  /** Кадры 256×256 в порядке POSES (только при ok). */
  frames: Rgba[];
  metrics: { palette: number[]; aspect: number[]; height: number; area: number; edge: number[] };
}

/**
 * Проверка согласованности листа поз с исходным спрайтом: фон, разрез ячеек, палитра, пропорции, размер.
 * Простая метрика по пикселям; модерация картинки — отдельно.
 */
export function checkPoseSheet(baseSprite: Uint8Array, sheet: Uint8Array): PoseCheck {
  const metrics: PoseCheck['metrics'] = { palette: [], aspect: [], height: 0, area: 0, edge: [] };
  const fail = (reason: string): PoseCheck => ({ ok: false, reason, frames: [], metrics });
  let cells: Rgba[];
  try {
    cells = splitSheet(sheet);
  } catch {
    return fail('раскладка');
  }
  const base = decodePng(baseSprite);
  const baseBox = contentBox(base);
  if (!baseBox) return fail('пустой спрайт');
  const baseAspect = (baseBox.x1 - baseBox.x0 + 1) / (baseBox.y1 - baseBox.y0 + 1);
  const basePalette = palette(base);
  const frames: Rgba[] = [];
  const heights: number[] = [], areas: number[] = [];
  for (const [i, cell] of cells.entries()) {
    let cut: Rgba;
    try {
      cut = removeBackground(cell);
    } catch {
      return fail('фон кадра ' + POSES[i]);
    }
    const edge = edgeTouch(cut);
    metrics.edge.push(edge);
    if (edge > POSE_LIMITS.edge) return fail('кадр ' + POSES[i] + ' разрезан');
    const box = contentBox(cut);
    if (!box || box.area < cell.width * cell.height * 0.02) return fail('пустой кадр ' + POSES[i]);
    const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
    const aspect = spread(bw / bh, baseAspect);
    metrics.aspect.push(aspect);
    if (aspect > (POSES[i] === 'sleep' ? POSE_LIMITS.aspectSleep : POSE_LIMITS.aspect)) return fail('пропорции ' + POSES[i]);
    if (POSES[i] !== 'sleep') heights.push(bh);
    areas.push(box.area);
    const frame = fitSprite(cut, POSE_SIZE);
    const similarity = intersect(basePalette, palette(frame));
    metrics.palette.push(similarity);
    if (similarity < POSE_LIMITS.palette) return fail('палитра ' + POSES[i]);
    frames.push(frame);
  }
  metrics.height = spread(Math.max(...heights), Math.min(...heights));
  metrics.area = spread(Math.max(...areas), Math.min(...areas));
  if (metrics.height > POSE_LIMITS.height) return fail('размер');
  if (metrics.area > POSE_LIMITS.area) return fail('площадь');
  return { ok: true, reason: null, frames, metrics };
}

/** Полоса кадров POSES.length × 256 на 256 для клиента: кадр i — POSES[i]. */
export function poseStrip(frames: Rgba[]): Buffer {
  const w = POSE_SIZE * frames.length;
  const data = new Uint8Array(w * POSE_SIZE * 4);
  frames.forEach((f, i) => {
    for (let y = 0; y < POSE_SIZE; y++) data.set(f.data.subarray(y * POSE_SIZE * 4, (y + 1) * POSE_SIZE * 4), (y * w + i * POSE_SIZE) * 4);
  });
  return encodePng({ width: w, height: POSE_SIZE, data });
}

export type PoseOutcome =
  | { status: 'ready' | 'pending'; key: string; cached: boolean }
  /** Лист не получен: клиент оживляет одиночный спрайт кукольной анимацией. */
  | { status: 'single'; reason: 'disabled' | 'no-sprite' | 'limit' | 'busy' | 'failed' | 'inconsistent' | 'rejected' };

export interface ImageConfig {
  base: string;
  key: string;
  model: string;
  fallbackModel: string | null;
}

/** Настройки из окружения. null — дорисовка выключена (по умолчанию: без ключа или IMAGE_PROVIDER=off). */
export function imageConfig(env: NodeJS.ProcessEnv): ImageConfig | null {
  if ((env.IMAGE_PROVIDER ?? '').trim() !== 'openai-compatible') return null;
  const base = env.OPENAI_BASE_URL?.trim(), key = env.OPENAI_API_KEY?.trim(), model = env.IMAGE_MODEL?.trim();
  if (!base || !key || !model) return null;
  const url = new URL(base);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Для API изображений нужен HTTPS или локальный адрес.');
  }
  return { base, key, model, fallbackModel: env.IMAGE_FALLBACK_MODEL?.trim() || null };
}

class AttemptError extends Error {
  readonly retryable: boolean;
  constructor(retryable: boolean) {
    super('Сбой дорисовки');
    this.retryable = retryable;
  }
}

const MAX_RESPONSE = 12 * 1024 * 1024;
const MAX_SPRITE = 512 * 1024;

async function readLimited(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) throw new AttemptError(true);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_RESPONSE) { await reader.cancel(); throw new AttemptError(true); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const imageAnswer = z.object({ data: z.array(z.object({ b64_json: z.string().min(16) })).min(1) });

export interface ImageServiceOptions {
  config: ImageConfig | null;
  store: SpriteStore;
  fetcher?: typeof fetch;
  /** Лист-референс стиля (PNG) для основной модели; без него — обычная генерация. */
  styleReference?: Uint8Array | null;
  /** Таймаут одной попытки и общий срок, после которого — герой библиотеки. */
  attemptMs?: number;
  totalMs?: number;
  /** Лимиты настоящих вызовов (попадание в кэш не считается) за окно windowMs. */
  perUser?: number;
  perServer?: number;
  windowMs?: number;
  maxConcurrent?: number;
  /**
   * Модерация картинки. 'reject' — спрайт отклонён; 'ok' — одобрен; 'unknown' или нет функции — решает review.
   * Автоматической модерации картинок пока нет: по умолчанию review = 'manual', спрайт ждёт ручного
   * подтверждения (scripts/sprites-review.ts), а игра идёт с героем библиотеки.
   */
  moderateImage?: (png: Buffer) => Promise<'ok' | 'reject' | 'unknown'>;
  review?: 'manual' | 'trusted';
  now?: () => number;
}

export interface ImageService {
  readonly enabled: boolean;
  draw(userId: string, subject: SpriteSubjectIds, signal?: AbortSignal): Promise<SpriteOutcome>;
  /**
   * Лист поз для одобренного спрайта (в фоне, после старта игры). Принимается только после проверки
   * согласованности и модерации; иначе 'single' — клиент оживляет одиночный спрайт.
   */
  drawPoses(userId: string, spriteKey: string, signal?: AbortSignal): Promise<PoseOutcome>;
  status(key: string): SpriteStatus | undefined;
  /** PNG только одобренного спрайта или листа поз. */
  png(key: string): Buffer | undefined;
}

const MESSAGES = {
  disabled: 'Нарисуем позже, пока вот такой герой.',
  limit: 'Художник отдыхает. Нарисуем позже, пока вот такой герой.',
  busy: 'Художник занят другим рисунком. Пока вот такой герой.',
  failed: 'Не получилось нарисовать. Пока вот такой герой.',
  rejected: 'Этот рисунок не подошёл. Пока вот такой герой.',
} as const;

export function createImageService(options: ImageServiceOptions): ImageService {
  const { config, store } = options;
  const fetcher = options.fetcher ?? fetch;
  const attemptMs = options.attemptMs ?? 15_000;
  const totalMs = options.totalMs ?? 20_000;
  const perUser = options.perUser ?? 5;
  const perServer = options.perServer ?? 60;
  const windowMs = options.windowMs ?? 60 * 60_000;
  const maxConcurrent = options.maxConcurrent ?? 2;
  const review = options.review ?? 'manual';
  const now = options.now ?? Date.now;
  const calls: { user: string; at: number }[] = [];
  const inflight = new Map<string, Promise<SpriteOutcome>>();
  // Листы поз — отдельная очередь на один запрос: фоновая работа не занимает место дорисовки героя.
  const poseInflight = new Map<string, Promise<PoseOutcome>>();

  /** Учёт настоящего вызова; null — можно, иначе причина отказа. */
  const reserve = (userId: string): 'limit' | null => {
    const t = now();
    while (calls.length && calls[0].at <= t - windowMs) calls.shift();
    if (calls.length >= perServer || calls.filter((c) => c.user === userId).length >= perUser) return 'limit';
    calls.push({ user: userId, at: t });
    return null;
  };

  const verdictOf = async (png: Buffer): Promise<SpriteStatus> => {
    let verdict: 'ok' | 'reject' | 'unknown' = 'unknown';
    try {
      verdict = options.moderateImage ? await options.moderateImage(png) : 'unknown';
    } catch {
      verdict = 'unknown';
    }
    return verdict === 'reject' ? 'rejected' : verdict === 'ok' || review === 'trusted' ? 'approved' : 'pending';
  };

  const fallback = (creature: CreatureEntry | undefined, reason: keyof typeof MESSAGES): SpriteOutcome =>
    ({ status: 'fallback', hero: creature?.near ?? 'cat', reason, message: MESSAGES[reason] });

  const endpoint = (path: 'generations' | 'edits') => {
    const url = new URL(config!.base);
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/chat\/completions$/, '') + '/images/' + path;
    return url.href;
  };

  /** Один запрос к эндпоинту: проверенный PNG в допустимых размерах, без подготовки. */
  async function request(model: string, prompt: string, reference: Uint8Array | null, size: string, signal: AbortSignal): Promise<Buffer> {
    const headers = { Authorization: 'Bearer ' + config!.key };
    let response: Response;
    try {
      if (reference) {
        const form = new FormData();
        form.set('model', model);
        form.set('prompt', prompt);
        form.set('n', '1');
        form.set('size', size);
        form.append('image', new Blob([Buffer.from(reference)], { type: 'image/png' }), 'reference.png');
        response = await fetcher(endpoint('edits'), { method: 'POST', headers, body: form, signal, redirect: 'error' });
      } else {
        response = await fetcher(endpoint('generations'), {
          method: 'POST', signal, redirect: 'error',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt, n: 1, size, background: 'transparent', output_format: 'png' }),
        });
      }
    } catch {
      throw new AttemptError(true); // сеть или таймаут
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new AttemptError(response.status === 408 || response.status === 429 || response.status >= 500);
    }
    let bytes: Buffer;
    try {
      const parsed = imageAnswer.safeParse(JSON.parse(await readLimited(response)));
      if (!parsed.success) throw new AttemptError(true);
      bytes = Buffer.from(parsed.data.data[0].b64_json, 'base64');
    } catch (error) {
      if (error instanceof AttemptError) throw error;
      throw new AttemptError(true);
    }
    const dims = pngSize(bytes);
    if (!isPng(bytes) || !dims || dims.width < 256 || dims.height < 256 || dims.width > 2048 || dims.height > 2048) {
      throw new AttemptError(true);
    }
    return bytes;
  }

  async function attempt(model: string, prompt: string, withReference: boolean, signal: AbortSignal): Promise<Buffer> {
    const reference = withReference && options.styleReference ? options.styleReference : null;
    const bytes = await request(model, reference ? 'Use the attached sheet only as a style reference. ' + prompt : prompt,
      reference, '1024x1024', signal);
    try {
      const { png } = prepareSprite(bytes);
      if (png.length > MAX_SPRITE) throw new AttemptError(true);
      return png;
    } catch (error) {
      if (error instanceof PngError) throw new AttemptError(true);
      throw error;
    }
  }

  async function generate(userId: string, key: string, creature: CreatureEntry, accessory: AccessoryEntry | null,
    color: DetailColor | null, signal: AbortSignal | undefined): Promise<SpriteOutcome> {
    if (inflight.size >= maxConcurrent) return fallback(creature, 'busy');
    if (reserve(userId)) return fallback(creature, 'limit');
    const total = AbortSignal.any([AbortSignal.timeout(totalMs), ...(signal ? [signal] : [])]);
    const prompt = spritePrompt(creature, accessory, color);
    // Одна попытка основной моделью и один повтор: резервной моделью, если она задана, иначе той же.
    const plan: [string, boolean][] = [[config!.model, true], [config!.fallbackModel ?? config!.model, !config!.fallbackModel]];
    let png: Buffer | null = null, used = '';
    for (const [model, withReference] of plan) {
      if (total.aborted) break;
      try {
        png = await attempt(model, prompt, withReference, AbortSignal.any([total, AbortSignal.timeout(attemptMs)]));
        used = model;
        break;
      } catch (error) {
        if (!(error instanceof AttemptError) || !error.retryable) break;
      }
    }
    if (!png) return fallback(creature, 'failed');
    const status = await verdictOf(png);
    store.put({ key, creature: creature.id, accessory: accessory?.id ?? null, color, status, model: used, createdAt: now(), png });
    if (status === 'rejected') return fallback(creature, 'rejected');
    return { status: status === 'approved' ? 'ready' : 'pending', key, cached: false };
  }

  async function generatePoses(userId: string, key: string, base: SpriteRecord, signal: AbortSignal | undefined): Promise<PoseOutcome> {
    if (reserve(userId)) return { status: 'single', reason: 'limit' };
    const total = AbortSignal.any([AbortSignal.timeout(totalMs), ...(signal ? [signal] : [])]);
    // Обе модели получают сам спрайт как референс: лист без героя-образца не имеет смысла.
    const models = [config!.model, config!.fallbackModel ?? config!.model];
    let sheet: Buffer | null = null, used = '';
    for (const model of models) {
      if (total.aborted) break;
      try {
        sheet = await request(model, POSE_PROMPT, base.png, '1024x1024', AbortSignal.any([total, AbortSignal.timeout(attemptMs)]));
        used = model;
        break;
      } catch (error) {
        if (!(error instanceof AttemptError) || !error.retryable) break;
      }
    }
    if (!sheet) return { status: 'single', reason: 'failed' };
    const record = { key, creature: base.creature, accessory: base.accessory, color: base.color, model: used, createdAt: now(), kind: 'poses' as const };
    let check: PoseCheck;
    try {
      check = checkPoseSheet(base.png, sheet);
    } catch {
      check = { ok: false, reason: 'разбор', frames: [], metrics: { palette: [], aspect: [], height: 0, area: 0, edge: [] } };
    }
    // Несогласованный лист запоминается как отклонённый, чтобы не платить за него по кругу.
    if (!check.ok) {
      store.put({ ...record, status: 'rejected', png: Buffer.alloc(0) });
      return { status: 'single', reason: 'inconsistent' };
    }
    const strip = poseStrip(check.frames);
    const status = await verdictOf(strip);
    store.put({ ...record, status, png: status === 'rejected' ? Buffer.alloc(0) : strip });
    if (status === 'rejected') return { status: 'single', reason: 'rejected' };
    return { status: status === 'approved' ? 'ready' : 'pending', key, cached: false };
  }

  return {
    enabled: Boolean(config),
    async draw(userId, subject, signal) {
      const creature = creatureById.get(subject.creature);
      const accessory = subject.accessory ? accessoryById.get(subject.accessory) ?? null : null;
      if (!creature || (subject.accessory && !accessory) || (subject.color && !(subject.color in DETAIL_COLORS))) {
        throw new TypeError('Существо не из словаря');
      }
      const color = subject.color ?? null;
      const key = spriteKey(creature.id, accessory?.id ?? null, color);
      const known = store.get(key);
      if (known) {
        if (known.status === 'rejected') return fallback(creature, 'rejected');
        return { status: known.status === 'approved' ? 'ready' : 'pending', key, cached: true };
      }
      if (!config) return fallback(creature, 'disabled');
      const running = inflight.get(key);
      if (running) return running.then((o) => (o.status === 'fallback' ? o : { ...o, cached: true }));
      const job = generate(userId, key, creature, accessory, color, signal);
      inflight.set(key, job);
      try {
        return await job;
      } finally {
        inflight.delete(key);
      }
    },
    async drawPoses(userId, baseKey, signal) {
      if (!KEY.test(baseKey)) throw new TypeError('Ключ спрайта');
      const base = store.get(baseKey);
      if (!base || base.kind === 'poses' || base.status !== 'approved') return { status: 'single', reason: 'no-sprite' };
      const key = posesKey(baseKey);
      const known = store.get(key);
      if (known) {
        if (known.status === 'rejected') return { status: 'single', reason: 'rejected' };
        return { status: known.status === 'approved' ? 'ready' : 'pending', key, cached: true };
      }
      if (!config) return { status: 'single', reason: 'disabled' };
      const running = poseInflight.get(key);
      if (running) return running.then((o) => (o.status === 'single' ? o : { ...o, cached: true }));
      if (poseInflight.size >= 1) return { status: 'single', reason: 'busy' };
      const job = generatePoses(userId, key, base, signal);
      poseInflight.set(key, job);
      try {
        return await job;
      } finally {
        poseInflight.delete(key);
      }
    },
    status: (key) => (KEY.test(key) ? store.get(key)?.status : undefined),
    png(key) {
      const r = KEY.test(key) ? store.get(key) : undefined;
      return r?.status === 'approved' ? r.png : undefined;
    },
  };
}
