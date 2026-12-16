import type {Checkpoint} from './checkpoint.ts';
import './city.css';
import {
  CITY_BUILDINGS, CITY_STAGES, CITY_TERRACE_COST, createCityLevel, createCityState, playCityTurn, readCity,
  type CityAction, type CityBuilding, type CityLevel, type CityState,
} from '../shared/city.ts';

const icons = { road: '▰', house: '⌂', park: '♣', bridge: '≋', workshop: '⚒' };
const groundNames = { lawn: 'Трава', water: 'Река', quarry: 'Карьер', rock: 'Валун', hall: 'Ратуша', slope: 'Крутой склон' };
type Tool = CityBuilding | 'inspect' | 'remove' | 'terrace';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, value?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (value) node.textContent = value;
  return node;
}

function button(className: string, label: string) {
  const node = element('button', className, label);
  node.type = 'button';
  return node;
}

export function mountCity(host: HTMLElement, seed: number, levels?: readonly CityLevel[], checkpoint?: Checkpoint): () => void {
  const getLevel = (stage: number) => levels?.[stage] ?? createCityLevel(seed, stage);
  let stage = checkpoint?.stage ?? 0;
  let level = getLevel(stage);
  let state = createCityState(level);
  let selected: Tool = 'road';
  let history: CityState[] = [];
  let focusedCell: number | undefined;
  let draggingSlider = false;
  const controller = new AbortController();
  const options = { signal: controller.signal };

  const root = element('section', 'giant-city');
  root.setAttribute('aria-label', 'Строительство города для великанов');
  const head = element('header', 'giant-head');
  const headText = element('div', 'giant-head-text');
  const title = element('h2', 'giant-title', 'Город великанов');
  const chapter = element('p', 'giant-chapter');
  const coins = element('output', 'giant-coins');
  headText.append(title, chapter);
  head.append(headText, coins);

  const objectives = element('div', 'giant-objectives');
  const near = element('span', 'giant-near');
  const far = element('span', 'giant-far');
  objectives.append(near, far);

  const board = element('div', 'giant-board');
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', 'Карта города');
  board.style.setProperty('--city-columns', String(level.columns));
  const plots = level.terrain.map((_, i) => {
    const plot = button('giant-plot', '');
    plot.append(element('span', 'giant-art'));
    plot.addEventListener('click', () => tap(i), options);
    board.append(plot);
    return plot;
  });

  const power = element('label', 'giant-power');
  const powerCaption = element('span', 'giant-power-caption', 'Свет из ратуши');
  const slider = element('input', 'giant-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = String(level.energy);
  slider.step = '1';
  const powerLabels = element('span', 'giant-power-labels');
  const leftPower = element('span', 'giant-near-power');
  const rightPower = element('span', 'giant-far-power');
  powerLabels.append(leftPower, rightPower);
  power.append(powerCaption, powerLabels, slider);

  const palette = element('div', 'giant-palette');
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Постройки');
  const tools = new Map<Tool, HTMLButtonElement>();
  for (const building of Object.keys(CITY_BUILDINGS) as CityBuilding[]) {
    const spec = CITY_BUILDINGS[building];
    const tool = button('giant-tool', '');
    const mark = element('span', 'giant-tool-icon', icons[building]);
    mark.setAttribute('aria-hidden', 'true');
    tool.append(mark, element('span', 'giant-tool-name', spec.name), element('span', 'giant-tool-price', String(spec.cost)));
    tool.setAttribute('aria-label', `${spec.name}, цена ${spec.cost}`);
    tool.addEventListener('click', () => choose(building), options);
    tools.set(building, tool);
    palette.append(tool);
  }

  const terrace = button('giant-tool giant-terrace-tool', '');
  const terraceIcon = element('span', 'giant-tool-icon', '◩');
  terraceIcon.setAttribute('aria-hidden', 'true');
  terrace.append(terraceIcon, element('span', 'giant-tool-name', 'Терраса'), element('span', 'giant-tool-price', String(CITY_TERRACE_COST)));
  terrace.setAttribute('aria-label', `Терраса, цена ${CITY_TERRACE_COST}`);
  terrace.addEventListener('click', () => choose('terrace'), options);
  tools.set('terrace', terrace);
  palette.append(terrace);

  const helper = element('p', 'giant-helper');
  helper.setAttribute('role', 'status');
  helper.dataset.voice = 'city';
  const actions = element('div', 'giant-actions');
  const inspect = button('giant-action', 'Осмотреть');
  const remove = button('giant-action', 'Убрать');
  const undo = button('giant-action', 'Отменить ход');
  const reset = button('giant-action', 'Заново');
  tools.set('inspect', inspect);
  tools.set('remove', remove);
  actions.append(inspect, remove, undo, reset);

  const finish = element('div', 'giant-finish');
  const finishMessage = element('strong', 'giant-finish-text');
  const onward = button('giant-onward', 'Следующий город');
  finish.append(finishMessage, onward);
  root.append(head, objectives, board, power, palette, helper, actions, finish);
  host.append(root);

  function choose(tool: Tool) {
    selected = tool;
    focusedCell = undefined;
    helper.textContent = tool === 'remove' ? 'Коснись постройки. Её монеты вернутся.'
      : tool === 'inspect' ? 'Коснись участка, чтобы узнать, как он работает.'
      : tool === 'terrace' ? 'Подведи дорогу от ратуши и коснись склона. На террасе можно строить.'
      : CITY_BUILDINGS[tool].help;
    paint();
  }

  function apply(action: CityAction, save = true) {
    const result = playCityTurn(level, state, action);
    if (result.state !== state) {
      if (save) history.push(state);
      state = result.state;
    }
    return result.error;
  }

  function tap(at: number) {
    focusedCell = at;
    const plot = state.cells[at];
    let error: string | undefined;
    if (selected === 'remove') error = apply({ kind: 'remove', at });
    else if (selected === 'terrace') error = apply({ kind: 'terrace', at });
    else if (selected !== 'inspect' && !plot.building && plot.ground !== 'hall' && plot.ground !== 'quarry') {
      error = apply({ kind: 'place', at, building: selected });
    }
    const now = state.cells[at];
    helper.textContent = error || readCity(level, state).status[at] || (now.ground === 'hall'
      ? 'От ратуши идут дороги и свет на оба берега.'
      : now.ground === 'quarry' ? 'Здесь добывают камень для балок. Поставь мастерскую рядом.'
        : now.ground === 'water' ? 'По реке можно перекинуть мост.' : now.ground === 'rock' ? 'Здесь лежит валун.'
          : 'Свободный участок. Выбери постройку.');
    paint();
  }

  function paint() {
    const result = readCity(level, state);
    chapter.textContent = `${stage + 1} / ${CITY_STAGES.length} · ${CITY_STAGES[stage].title}`;
    coins.textContent = `${state.coins} монет`;
    near.textContent = `Ближний берег ${result.homes[0]}/1`;
    far.textContent = `Дальний берег ${result.homes[1]}/${level.farHomes}`;
    near.classList.toggle('giant-done', result.homes[0] >= 1);
    far.classList.toggle('giant-done', result.homes[1] >= level.farHomes);
    terrace.hidden = !level.terrain.includes('slope');
    palette.classList.toggle('giant-has-terrace', !terrace.hidden);
    state.cells.forEach((cell, i) => {
      const plot = plots[i];
      plot.dataset.ground = cell.ground;
      plot.dataset.building = cell.building ?? '';
      plot.classList.toggle('giant-terraced', Boolean(cell.terraced));
      plot.classList.toggle('giant-lit', result.lit.has(i));
      plot.classList.toggle('giant-connected', result.connected.has(i));
      plot.classList.toggle('giant-reinforced', result.reinforced.has(i));
      plot.classList.toggle('giant-focused', focusedCell === i);
      if (cell.building === 'road') {
        const x = i % level.columns;
        const links = (at: number, alongRiver: boolean) => {
          const next = state.cells[at];
          return next?.building === 'road' || next?.ground === 'hall' || (!alongRiver && next?.building === 'bridge');
        };
        plot.dataset.connections = [
          x > 0 && links(i - 1, false) ? 'w' : '',
          x < level.columns - 1 && links(i + 1, false) ? 'e' : '',
          links(i - level.columns, true) ? 'n' : '',
          links(i + level.columns, true) ? 's' : '',
        ].join('');
      }
      const name = cell.building ? CITY_BUILDINGS[cell.building].name : cell.terraced ? 'Терраса' : groundNames[cell.ground];
      plot.setAttribute('aria-label', `${name}, ряд ${Math.floor(i / level.columns) + 1}, место ${i % level.columns + 1}. ${result.status[i]}`);
    });
    slider.value = String(state.reserve);
    slider.setAttribute('aria-valuetext', `На дальний берег ${state.reserve}, на ближний ${level.energy - state.reserve}`);
    leftPower.textContent = `Ближний ${result.usage[0]} из ${level.energy - state.reserve}`;
    rightPower.textContent = `Дальний ${result.usage[1]} из ${Math.min(state.reserve, result.bridgeCapacity)}`;
    for (const [tool, control] of tools) control.setAttribute('aria-pressed', String(tool === selected));
    undo.disabled = !history.length;
    finish.hidden = !result.won;
    const final = stage === CITY_STAGES.length - 1;
    finishMessage.textContent = final ? 'Все три города светятся!' : 'Великаны заселились!';
    onward.textContent = final ? 'Сыграть все уровни снова' : 'Следующий город';
  }

  function restart(newStage: number) {
    stage = newStage;
    checkpoint?.change(stage)
    level = getLevel(stage);
    state = createCityState(level);
    history = [];
    choose('road');
    helper.textContent = level.terrain.includes('slope')
      ? 'Крутой склон у реки. Подведи дорогу или найди обход для моста.'
      : 'Начни от ратуши. Выбери постройку и коснись клетки.';
  }

  // A range drag is one move. Keyboard changes remain individually undoable.
  let sliderStart: CityState | undefined;
  slider.addEventListener('pointerdown', () => {
    sliderStart = state;
    draggingSlider = true;
  }, options);
  function finishSlider() {
    if (sliderStart && sliderStart !== state) history.push(sliderStart);
    draggingSlider = false;
    sliderStart = undefined;
    paint();
  }
  window.addEventListener('pointerup', () => { if (draggingSlider) finishSlider(); }, options);
  window.addEventListener('pointercancel', () => { if (draggingSlider) finishSlider(); }, options);
  slider.addEventListener('input', () => {
    apply({ kind: 'reserve', amount: Number(slider.value) }, !draggingSlider);
    const capacity = readCity(level, state).bridgeCapacity;
    helper.textContent = `Дальнему берегу выделено ${state.reserve}. Мосты могут передать ${capacity}.`;
    paint();
  }, options);
  inspect.addEventListener('click', () => choose('inspect'), options);
  remove.addEventListener('click', () => choose('remove'), options);
  undo.addEventListener('click', () => {
    const previous = history.pop();
    if (!previous) return;
    state = previous;
    focusedCell = undefined;
    helper.textContent = 'Последний ход отменён.';
    paint();
  }, options);
  reset.addEventListener('click', () => restart(stage), options);
  onward.addEventListener('click', () => {
    restart((stage + 1) % CITY_STAGES.length);
    plots[level.terrain.indexOf('hall')].focus();
  }, options);

  restart(stage);
  return () => {
    controller.abort();
    root.remove();
  };
}
