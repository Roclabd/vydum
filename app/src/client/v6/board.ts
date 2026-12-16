import type { V6Draft, V6Published } from '../../server/db.ts';
import { puzzleShare } from './puzzle-share.ts';
import { isLanternGame, lanternGrid } from '../../shared/v6/lanterns.ts';
import { generatedRuleOptions } from '../../shared/v6/generated-rule-witness.ts';
import { ruleEditor } from './rule-edit.ts';
import { TICK_MS, type Kind } from '../../shared/v6/contract.ts';
import { boardMove, startBoard, rendererFor, type Board } from '../../shared/v6/board.ts';
import { CLAP_WINDOW } from '../../shared/v6/claps.ts';
import { TICKS_PER_CELL } from '../../shared/v6/island.ts';
import { SHY_BASKET } from '../../shared/v6/shy.ts';
import { BEE_DAY } from '../../shared/v6/bees.ts';
import { RIVER_DITCHES } from '../../shared/v6/river.ts';
import { button, link, node } from '../ui.ts';
import './board.css';
import './puzzle.css';

const cells: Partial<Record<Kind, [string, string]>> = {
  soil: ['·', 'Земля'], mill: ['✣', 'Мельница'], wheel: ['✺', 'Мельница крутится'],
  rock: ['▲', 'Скала'], stream: ['≈', 'Вода'], ditch: ['╳', 'Сухая канава'],
  baby: ['🐣', 'Малыш'], lake: ['≈', 'Озеро'], tree: ['🌳', 'Дерево'], bridge: ['═', 'Мост'],
  island: ['●', 'Остров'], beacon: ['⚑', 'Цель'], shadow: ['◐', 'Тень'], star: ['★', 'Звезда'],
  flower: ['✿', 'Цветок'], hive: ['🐝', 'Улей'], bud: ['🌱', 'Росток'], bloom: ['🌸', 'Опылили'],
  burrow: ['○', 'Норка'], critter: ['🐭', 'Зверёк'], friend: ['♥', 'Друг'], berry: ['🍓', 'Ягода'],
  suspect: ['?', 'Подозреваемый'], alibi: ['✓', 'Алиби'], culprit: ['!', 'Виновник'],
  track: ['🐾', 'След'], studied: ['✓', 'След изучен'], note: ['♪', 'Один хлопок'],
  long: ['♫', 'Два хлопка'], stone: ['◆', 'Камень'], span: ['┄', 'Пролёт'], beam: ['━', 'Доска'],
  pier: ['▴', 'Место под опору'], pillar: ['▥', 'Опора'], elephant: ['🐘', 'Слон'],
};

function progress({ game, state, message }: Board, generated: boolean) {
  if (state.won) return '★ Получилось!';
  if (state.error) return 'Попробуй ещё раз. Можно начать сначала.';
  if (message) return message;
  const { goal } = game;
  const vars = state.objects[state.heroIndex].vars;
  if (goal.type === 'free') return 'Поставь мост над водой. Нажми на него ещё раз, чтобы убрать.';
  if (goal.type === 'explore') return 'Подлети к малышу 🐣. Лети по одной клетке.';
  if (goal.type === 'race') return 'Лети к флажку. До финиша тени: ' + Math.ceil((goal.rivalTicks - state.tick) / TICKS_PER_CELL.fly) + ' ходов.';
  if (goal.type !== 'count') return '';
  const count = state.objects.filter(o => o.kind === goal.kind).length + '/' + goal.atLeast;
  if (generated) return (game.presentation.names?.[goal.kind] ?? cells[goal.kind]?.[1] ?? 'Готово') + ': ' + count;
  if (goal.kind === 'wheel') return 'Мельницы: ' + count + ' · Осталось канав: ' + (RIVER_DITCHES - (vars.count ?? 0));
  if (goal.kind === 'bloom') return ((vars.heat ?? 0) < BEE_DAY ? 'День' : 'Ночь') + ' · Опылили: ' + count;
  if (goal.kind === 'friend') return 'Друзья: ' + count + ' · Ягоды: ' + (SHY_BASKET - (vars.count ?? 0));
  if (goal.kind === 'stone') return 'Дорога: ' + count + ' · Нажимай на подсвеченные ноты';
  if (goal.kind === 'beacon') return 'Досок: ' + (vars.count ?? 0);
  return 'Найдено: ' + count;
}

export function mountBoard(page: HTMLElement, item: V6Draft | V6Published,
  open: (draft: V6Draft) => void, signedIn: boolean, saveProfile?: string) {
  const { game } = item;
  const renderer = rendererFor(game);
  const lantern = isLanternGame(game);
  // У сгенерированных досок нет обязательного обещания из каталога.
  // В копии revision.edit становится 'copy', а правила остаются прежними.
  const generated = (renderer === undefined || renderer === 'tap') &&
    game.world.dim === '2d' && game.controls.kind === 'tap' && game.goal.type === 'count' &&
    game.rules.some(r => r.id.startsWith('gen-tap-') && r.when.on === 'tap') &&
    !game.rules.some(r => r.then.some(e => e.do === 'turn'));
  if (!lantern && !generated && renderer !== 'island' && renderer !== 'tap') {
    const fallback = node('section');
    fallback.append(node('h1', game.presentation.title), node('p', 'Для этой старой версии нет игрового поля.'),
      link('Новая идея', '/', 'button quiet'));
    page.append(fallback);
    return () => fallback.remove();
  }
  const { w, h } = game.world;
  const root = node('section', undefined, 'v6-board');
  const grid = node('div', undefined, 'v6-cells');
  const status = node('strong');
  status.setAttribute('role', 'status');
  grid.style.gridTemplateColumns = 'repeat(' + w + ', minmax(0, 1fr))';
  let board = startBoard(game);
  const history: Board[] = [];
  // В «Фонарях» состояние зависит только от нажатий. Для игр с таймером это неверно.
  const profile = signedIn ? saveProfile : 'guest';
  const slot = lantern && profile && ['board', 'v1', 'lantern', 'parentId' in item ? 'draft' : 'public', profile, item.id].join('.');
  const taps: number[] = [];
  const maxTaps = 512;
  let excess = 0;
  function persist() {
    if (!slot) return;
    try {
      if (taps.length && !excess) sessionStorage.setItem(slot, JSON.stringify(taps));
      else sessionStorage.removeItem(slot);
    } catch { /* Без хранилища можно продолжать игру в памяти. */ }
  }
  function reset() {
    history.length = taps.length = excess = 0;
    board = startBoard(game);
    persist();
  }
  function move(cell: number) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= w * h || board.state.won || board.state.error) return false;
    if (history.length >= 100) history.shift();
    history.push(board);
    board = boardMove(board, cell);
    if (slot) {
      if (taps.length < maxTaps) taps.push(cell);
      else excess++;
    }
    return true;
  }
  // Переигрываем только допустимые ходы, а не сохранённый результат.
  if (slot) {
    try {
      const raw = sessionStorage.getItem(slot);
      if (raw !== null) {
        const saved: unknown = raw.length <= 1 + 4 * maxTaps ? JSON.parse(raw) : null;
        if (!Array.isArray(saved) || saved.length > maxTaps || !saved.every(move)) reset();
      }
    } catch { reset(); }
  }
  let share: HTMLElement | undefined;
  const controls = Array.from({ length: w * h }, (_, i) => {
    const el = button('', 'v6-square', () => {
      if (!move(i)) return;
      persist();
      render();
    });
    el.dataset.cell = String(i);
    grid.append(el);
    return el;
  });
  const undo = button('Отменить ход', 'quiet', () => {
    const previous = history.pop();
    if (!previous) return;
    board = previous;
    if (excess) excess--;
    else taps.pop();
    persist();
    render();
  });
  const tools = node('div', undefined, 'v6-board-tools');
  tools.append(undo, button('Сначала', 'quiet', () => { reset(); render(); }),
    link('Новая идея', '/', 'button quiet'));
  const hints = node('p', game.presentation.hints?.join('. '));
  if (game.intent.promises.includes('river-turns')) hints.append(' · Земля — точка, скала — треугольник, мельница — ✣.');
  const moth = lantern ? node('span', '🦋', 'lantern-moth') : undefined;
  if (moth) {
    moth.setAttribute('aria-hidden','true');
    grid.classList.add('lantern-grid');
    grid.append(moth);
  }
  const avatar = generated && game.presentation.names?.hero;
  const heroGlyph = { cloud:'☁', dragon:'🐉', cat:'🐱', train:'🚆', robot:'🤖', fox:'🦊' }[game.presentation.hero as 'cloud'|'dragon'|'cat'|'train'|'robot'|'fox'];
  const heroName = avatar && (heroGlyph ? heroGlyph+' ' : '') + avatar;
  root.append(node('h1', game.presentation.title));
  if (heroName) root.append(node('p','Герой: '+heroName,'v6-board-hero'));
  root.append(hints, status, grid, tools);
  page.append(root);

  // Одни ворота — это тоже редактируемое правило: меняем условие, а не число ворот.
  let editor: HTMLDetailsElement | undefined;
  const options = generated && signedIn && 'parentId' in item ? generatedRuleOptions(game) : [];
  if ((lantern || options.length > 0) && signedIn && 'parentId' in item) {
    editor = node('details', undefined, 'turn-editor');
    editor.append(node('summary', 'Изменить правило'), ruleEditor(item, open, lantern ? undefined : options));
    page.append(editor);
  } else if (generated && signedIn && 'parentId' in item && game.goal.type === 'count' && game.goal.atLeast > 1) {
    const target = game.goal.atLeast - 1;
    editor = node('details', undefined, 'turn-editor');
    editor.append(node('summary', 'Изменить правило'),
      node('p', `Можно снизить цель с ${game.goal.atLeast} до ${target}. Сравни один и тот же ход в обеих версиях.`),
      ruleEditor(item, open, ['Для победы нужно ' + target]));
    page.append(editor);
  }

  function render() {
    const { state } = board;
    const hero = state.objects[state.heroIndex];
    const byCell = new Map(state.objects.filter(o => o.kind !== 'hero').map(o => [o.y * w + o.x, o]));
    root.classList.toggle('won', state.won);
    undo.disabled = !history.length;
    if ((generated || lantern) && state.won && history.length) {
      share ??= puzzleShare(item, open, signedIn);
      if (!share.parentElement) root.insertBefore(share, tools);
    } else {
      share?.remove();
    }
    const lights = lantern ? lanternGrid(game,state) : undefined;
    if (moth) moth.classList.toggle('home', !!lights?.flight.length);
    const summary = lights?.message ?? progress(board, generated);
    if (status.textContent !== summary) status.textContent = summary;
    for (const [i, el] of controls.entries()) {
      const o = byCell.get(i);
      const here = state.hero === i;
      const name = generated && o ? game.presentation.names?.[o.kind] : undefined;
      const [symbol, label] = o && cells[o.kind] || [name?.[0] ?? '·', 'Свободно'];
      const lit = !!o?.vars.light && (o.kind === 'note' || o.kind === 'long') &&
        (hero.vars.heat ?? 0) < CLAP_WINDOW && !hero.vars.sound;
      const kind = o?.kind ?? 'empty';
      const glyph = lantern && o ? o.kind === 'star' ? '✦' : '○' : here && game.world.dim === '3d' ? '🐉' : symbol;
      const key = [kind, glyph, here, lit, state.won, state.error].join(':');
      if (el.dataset.view === key) continue;
      el.dataset.view = key;
      el.dataset.kind = kind;
      el.classList.toggle('here', here);
      el.classList.toggle('lit', lit);
      el.textContent = glyph;
      el.disabled = state.won || !!state.error;
      el.setAttribute('aria-label', (lantern && o ? (o.kind === 'star' ? 'Фонарь горит' : 'Фонарь не горит') : name ?? label) + ', ряд ' + (1 + Math.floor(i / w)) + ', место ' + (1 + i % w) + (here ? ', ты здесь' : ''));
    }
  }
  render();
  const clock = game.rules.some(r => r.when.on === 'tick') ? window.setInterval(() => {
    if (document.hidden || board.state.won || board.state.error) return;
    board = boardMove(board, null);
    render();
  }, TICK_MS) : undefined;
  return () => {
    // Обновление сохраняет экран победы. После выхода в меню игра запускается заново.
    if (slot && board.state.won) { taps.length = 0; persist(); }
    window.clearInterval(clock);
    editor?.remove();
    root.remove();
  };
}
