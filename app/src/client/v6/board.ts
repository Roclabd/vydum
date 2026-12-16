import { TICK_MS, type GameV6, type Kind } from '../../shared/v6/contract.ts';
import { boardMove, startBoard, rendererFor, type Board } from '../../shared/v6/board.ts';
import { CLAP_WINDOW } from '../../shared/v6/claps.ts';
import { TICKS_PER_CELL } from '../../shared/v6/island.ts';
import { SHY_BASKET } from '../../shared/v6/shy.ts';
import { BEE_DAY } from '../../shared/v6/bees.ts';
import { RIVER_DITCHES } from '../../shared/v6/river.ts';
import { button, link, node } from '../ui.ts';
import './board.css';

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

function progress({ game, state, message }: Board) {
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
  if (goal.kind === 'wheel') return 'Мельницы: ' + count + ' · Осталось канав: ' + (RIVER_DITCHES - (vars.count ?? 0));
  if (goal.kind === 'bloom') return ((vars.heat ?? 0) < BEE_DAY ? 'День' : 'Ночь') + ' · Опылили: ' + count;
  if (goal.kind === 'friend') return 'Друзья: ' + count + ' · Ягоды: ' + (SHY_BASKET - (vars.count ?? 0));
  if (goal.kind === 'stone') return 'Дорога: ' + count + ' · Нажимай на подсвеченные ноты';
  if (goal.kind === 'beacon') return 'Досок: ' + (vars.count ?? 0);
  return 'Найдено: ' + count;
}

export function mountBoard(page: HTMLElement, game: GameV6) {
  const renderer = rendererFor(game);
  if (renderer !== 'island' && renderer !== 'tap') {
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
  const controls = Array.from({ length: w * h }, (_, i) => {
    const el = button('', 'v6-square', () => {
      if (board.state.won || board.state.error) return;
      if (history.length >= 100) history.shift();
      history.push(board);
      board = boardMove(board, i);
      render();
    });
    el.dataset.cell = String(i);
    grid.append(el);
    return el;
  });
  const undo = button('Отменить ход', 'quiet', () => { board = history.pop() ?? board; render(); });
  const tools = node('div', undefined, 'v6-board-tools');
  tools.append(undo, button('Сначала', 'quiet', () => { history.length = 0; board = startBoard(game); render(); }),
    link('Новая идея', '/', 'button quiet'));
  const hints = node('p', game.presentation.hints?.join('. '));
  if (game.intent.promises.includes('river-turns')) hints.append(' · Земля — точка, скала — треугольник, мельница — ✣.');
  root.append(node('h1', game.presentation.title), hints, status, grid, tools);
  page.append(root);

  function render() {
    const { state } = board;
    const hero = state.objects[state.heroIndex];
    const byCell = new Map(state.objects.filter(o => o.kind !== 'hero').map(o => [o.y * w + o.x, o]));
    root.classList.toggle('won', state.won);
    undo.disabled = !history.length;
    const summary = progress(board);
    if (status.textContent !== summary) status.textContent = summary;
    for (const [i, el] of controls.entries()) {
      const o = byCell.get(i);
      const here = state.hero === i;
      const [symbol, label] = o && cells[o.kind] || ['·', 'Свободно'];
      const lit = !!o?.vars.light && (o.kind === 'note' || o.kind === 'long') &&
        (hero.vars.heat ?? 0) < CLAP_WINDOW && !hero.vars.sound;
      const kind = o?.kind ?? 'empty';
      const glyph = here && game.world.dim === '3d' ? '🐉' : symbol;
      const key = [kind, glyph, here, lit, state.won, state.error].join(':');
      if (el.dataset.view === key) continue;
      el.dataset.view = key;
      el.dataset.kind = kind;
      el.classList.toggle('here', here);
      el.classList.toggle('lit', lit);
      el.textContent = glyph;
      el.disabled = state.won || !!state.error;
      el.setAttribute('aria-label', label + ', ряд ' + (1 + Math.floor(i / w)) + ', место ' + (1 + i % w) + (here ? ', ты здесь' : ''));
    }
  }
  render();
  const clock = game.rules.some(r => r.when.on === 'tick') ? window.setInterval(() => {
    if (document.hidden || board.state.won || board.state.error) return;
    board = boardMove(board, null);
    render();
  }, TICK_MS) : undefined;
  return () => { window.clearInterval(clock); root.remove(); };
}
