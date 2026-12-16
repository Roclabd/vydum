import { books } from './delivery/fixture.ts';
import { islands, linksFrom, original, place, start, station, step, type Move } from './delivery/model.ts';
import { button, node } from './ui.ts';

// Only for a tab that has already loaded the app. No draft, prompt, remote
// assets or persistence. This is the built-in delivery game, not a v6 editor.
export function mountOfflineGame(parent: HTMLElement, onBack: () => void, cafe = false) {
  const theme = cafe ? 'cafe' : 'post';
  const book = books[theme];
  const root = node('section', undefined, 'paper-panel');
  root.style.maxWidth = '410px';
  root.style.marginInline = 'auto';
  const title = node('h2', cafe ? 'Кафе дракона на островах' : book.title);
  const note = node('p', 'Шаблон. Игру по твоей идее собрать не получилось. Эта игра не сохранится.', 'notice');
  const board = node('div');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Острова. Нажми на соседний остров.');
  board.style.display = 'grid';
  board.style.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
  board.style.gap = '6px';
  const status = node('p');
  status.setAttribute('role', 'status');
  const action = button(book.make, 'primary', () => move({kind: nextAction()}));
  const reset = button('Сначала', 'quiet', () => {
    trip = start(original, 0);
    render();
  }, 'reset');
  const controls = node('div', undefined, 'form-actions');
  controls.append(reset, button('К идее', 'quiet', onBack, 'back'));
  root.append(note, title, node('p', cafe
    ? 'Доставь мороженое зайчику. Лети по соседним островам.'
    : 'Отнеси письмо на остров с ящиком. Лети по соседним островам.'), board, status, action, controls);

  let trip = start(original, 0);
  const nextAction = () => trip.at === original.customer ? 'deliver' :
    trip.at === original.cafe && trip.portions < 2 ? 'scoop' : 'freeze';
  const cells = islands.map(({id}) => {
    const cell = button('', 'quiet', () => move({kind: 'fly', to: id}));
    cell.style.minHeight = '58px';
    cell.style.fontSize = '1.35rem';
    cell.style.padding = '4px';
    cell.dataset.island = id;
    board.append(cell);
    return cell;
  });
  function move(input: Move) {
    const result = step(original, trip, input, theme);
    trip = result.trip;
    render(result.message);
  }
  function render(message = cafe ? 'Приготовь порцию для зайчика.' : 'Сначала возьми письмо.') {
    root.dataset.state = trip.won ? 'won' : 'ready';
    const near = linksFrom(trip.at);
    cells.forEach((cell, i) => {
      const {id} = islands[i];
      const here = id === trip.at;
      const [symbol, name] = id === original.cafe ? [cafe ? '🍦' : '✉️', book.names.source] :
        id === original.customer ? [cafe ? '🐰' : '📮', cafe ? 'Зайчик' : 'Почтовый ящик'] :
        id === station ? (trip.ice ? ['❄️', book.names.ice] : [cafe ? '🌊' : '⛈️', book.names.water]) :
        ['🏝️', place(id)];
      cell.textContent = (here ? '🐉' : '') + symbol;
      cell.setAttribute('aria-label', (here ? 'Дракон здесь: ' : '') + name);
      cell.style.backgroundColor = here ? '#ffdf76' : '#e5f4fe';
      cell.disabled = trip.won || !near.some(link => link.to === id);
    });
    status.textContent = trip.won ? 'Победа! ' + message : book.cargo + ': ' + trip.portions + '. ' + message;
    const kind = nextAction();
    action.textContent = kind === 'scoop' ? (trip.portions ? book.more : book.make) :
      kind === 'deliver' ? book.give : book.use;
    action.hidden = trip.won || (kind !== 'scoop' && !trip.portions) ||
      (kind === 'freeze' && (trip.ice || !near.some(link => link.to === station)));
    reset.lastElementChild!.textContent = trip.won ? 'Играть снова' : 'Сначала';
  }
  render();
  parent.append(root);
  return () => root.remove();
}
