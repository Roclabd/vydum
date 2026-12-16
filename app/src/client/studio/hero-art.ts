import { BLANK, bounds, center, isReadyHero, PALETTE, SIDE, stamps, sticker, type ReviewState } from '../../shared/hero-art.ts';
import { button, node } from '../ui.ts';
import { api } from '../api.ts';
import type { V6Draft } from '../../server/db.ts';
import './hero-art.css';

function canvas(label: string, size: number, className: string) {
  const view = node('canvas', undefined, className);
  view.width = view.height = size;
  view.setAttribute('aria-label', label);
  return view;
}

// Crop empty space for display, keeping the longer side at the square edge.
// Pixel edges are aligned to the actual raster so singleton dots do not disappear.
function paint(view: HTMLCanvasElement, pixels: string, crop = true) {
  const ctx = view.getContext('2d')!, size = view.width;
  ctx.clearRect(0, 0, size, size);
  const b = crop ? bounds(pixels) : { left: 0, top: 0, width: SIDE, height: SIDE };
  if (!b) return;
  const scale = size / Math.max(b.width, b.height);
  const x = (n: number) => Math.round(size / 2 + (n - b.left - b.width / 2) * scale);
  const y = (n: number) => Math.round(size / 2 + (n - b.top - b.height / 2) * scale);
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === '.') continue;
    const col = i % SIDE, row = Math.floor(i / SIDE);
    ctx.fillStyle = PALETTE[Number(pixels[i])];
    ctx.fillRect(x(col), y(row), x(col + 1) - x(col), y(row + 1) - y(row));
  }
}

export function paintHero(host: HTMLElement, pixels?: string) {
  host.classList.toggle('has-hero-art', !!pixels);
  host.querySelector('.hero-art-sprite')?.remove();
  if (!pixels) return;
  const sprite = canvas('Свой герой', 64, 'hero-art-sprite');
  paint(sprite, pixels);
  host.prepend(sprite);
}

export function heroStudio(id: string, original: string | undefined, width: number,
  apply: (draft: V6Draft) => void, blocked: () => boolean) {
  const root = node('section', undefined, 'hero-studio');
  const board = canvas('Рисунок героя, 16 на 16 клеток', SIDE, 'hero-canvas');
  const preview = canvas('Как выглядит на поле', 64, 'hero-preview');
  preview.style.width = preview.style.height = Math.max(1, Math.round(width)) + 'px';
  const info = node('p');
  info.setAttribute('role', 'status');
  const swatches = node('div', undefined, 'hero-inks');
  let pixels = original ?? BLANK, ink = '5', lastInk = ink;
  const undo: string[] = [], redo: string[] = [];
  let pointer: number | undefined, stroke = '', last = -1;
  const back = button('Отменить', 'quiet', () => {
    if (undo.length) { redo.push(pixels); pixels = undo.pop()!; refresh(); }
  });
  const forward = button('Повторить', 'quiet', () => {
    if (redo.length) { undo.push(pixels); pixels = redo.pop()!; refresh(); }
  });
  function commit(previous: string) {
    if (previous !== pixels) {
      undo.push(previous);
      if (undo.length > 64) undo.shift();
      redo.length = 0;
    }
    refresh();
  }
  function change(next: string) { const previous = pixels; pixels = next; commit(previous); }
  async function save(next: string | null) {
    if (blocked()) { info.textContent = 'Сначала сохрани карту или отмени перемещение.'; return; }
    root.inert = true;
    info.textContent = 'Сохраняем новую версию…';
    try {
      const draft = await api<V6Draft>('/drafts/' + id + '/hero', { body: { pixels: next } });
      if (root.isConnected) apply(draft);
    } catch (e) {
      info.textContent = e instanceof Error ? e.message : 'Не получилось сохранить. Попробуй ещё раз.';
    } finally { root.inert = false; }
  }
  const saveButton = button('Применить героя', 'primary', () => void save(pixels));
  function refresh() {
    paint(board, pixels, false);
    paint(preview, pixels);
    back.disabled = !undo.length;
    forward.disabled = !redo.length;
    const blank = pixels === BLANK;
    saveButton.disabled = blank || center(pixels) === original;
    info.textContent = blank ? 'Нарисуй героя или выбери стикер.' : isReadyHero(center(pixels))
      ? 'Готовый стикер уже проверен.' : 'Сохраним рисунок в личной версии игры. Для публикации нужна проверка взрослого.';
  }
  function select(index: string) {
    ink = index;
    if (index !== '.') lastInk = index;
    for (const control of swatches.querySelectorAll('button')) control.setAttribute('aria-pressed', String(control.dataset.ink === ink));
  }
  const names = ['Тёмный', 'Кремовый', 'Коралловый', 'Жёлтый', 'Зелёный', 'Синий', 'Фиолетовый', 'Розовый'];
  PALETTE.forEach((value, i) => {
    const color = button('', 'quiet', () => select(String(i)));
    color.dataset.ink = String(i);
    color.setAttribute('aria-label', names[i]);
    color.style.backgroundColor = value;
    swatches.append(color);
  });
  const eraser = button('Ластик', 'quiet', () => select('.'));
  eraser.dataset.ink = '.';
  swatches.append(eraser, button('Кисть', 'quiet', () => select(lastInk)));
  select(ink);
  const tools = node('div', undefined, 'hero-tools');
  tools.append(back, forward, button('Очистить', 'quiet', () => change(BLANK)));
  const library = node('div', undefined, 'hero-tools');
  for (const {title, rows} of stamps) {
    const bitmap = sticker(rows);
    const choose = button(title, 'quiet', () => change(bitmap));
    const badge = canvas(title, 32, 'hero-stamp');
    badge.setAttribute('aria-hidden', 'true');
    paint(badge, bitmap);
    choose.prepend(badge);
    library.append(choose);
  }
  // Rasterize each stroke locally; fast diagonal swipes must not leave holes.
  function dab(event: PointerEvent) {
    const r = board.getBoundingClientRect();
    const cell = (n: number) => Math.min(SIDE - 1, Math.max(0, Math.floor(n * SIDE)));
    const x = cell((event.clientX - r.left) / r.width), y = cell((event.clientY - r.top) / r.height);
    const x0 = last < 0 ? x : last % SIDE, y0 = last < 0 ? y : Math.floor(last / SIDE);
    const steps = Math.max(1, Math.abs(x-x0), Math.abs(y-y0)), grid = pixels.split('');
    for (let i = 0; i <= steps; i++) {
      const col = Math.round(x0 + (x-x0) * i / steps), row = Math.round(y0 + (y-y0) * i / steps);
      grid[row * SIDE + col] = ink;
    }
    last = y * SIDE + x;
    pixels = grid.join('');
    refresh();
  }
  board.onpointerdown = e => {
    if (pointer !== undefined || !e.isPrimary || e.button !== 0) return;
    board.setPointerCapture(e.pointerId);
    pointer = e.pointerId; last = -1; stroke = pixels; dab(e);
  };
  board.onpointermove = e => { if (pointer === e.pointerId) dab(e); };
  board.onpointerup = board.onpointercancel = board.onlostpointercapture = e => {
    if (pointer === e.pointerId) { pointer = undefined; commit(stroke); }
  };
  const display = node('div', undefined, 'hero-display');
  display.append(preview, node('span', 'Размер на поле'));
  root.append(node('h2','Нарисовать героя'), node('p','Без фотографий, имён и контактов. Прозрачные клетки показаны шахматной сеткой.'),
    saveButton, board, display, swatches, tools, node('strong','Выбрать готового'), library, info);
  if (original) root.append(button('Вернуть обычного героя', 'quiet', () => void save(null)));
  refresh();
  return root;
}

export function heroStatus(id: string, pixels: string) {
  const box = node('section', undefined, 'hero-review');
  const status = node('p');
  status.setAttribute('role', 'status');
  const url = '/drafts/' + id + '/hero-review';
  const labels: Record<ReviewState,string> = {
    private: 'Пока рисунок виден только тебе. Перед публикацией его проверит взрослый.',
    pending: 'Ждём проверки. До этого можно играть у себя или выбрать готового героя.',
    approved: 'Герой проверен. Теперь игру можно опубликовать.',
    rejected: 'Оставим этот рисунок личным. Нарисуй другого героя или выбери готового.',
  };
  async function load(submit: boolean) {
    box.inert = true;
    status.textContent = 'Проверяем статус рисунка…';
    try {
      const data = await api<{status:ReviewState}>(url, submit ? {body:{submit:true}} : undefined);
      status.textContent = labels[data.status];
      box.replaceChildren(status);
      if (data.status === 'private') box.append(button('Отправить рисунок на проверку', 'quiet', () => void load(true)));
      if (data.status === 'pending') box.append(button('Обновить статус рисунка', 'quiet', () => void load(false)));
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Статус проверки неизвестен.';
      box.replaceChildren(status, button('Проверить ещё раз', 'quiet', () => void load(false)));
    } finally { box.inert = false; }
  }
  box.append(status);
  if (isReadyHero(pixels)) status.textContent = labels.approved;
  else void load(false);
  return box;
}
