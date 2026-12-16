import { icon, node } from '../ui.ts';
import { aiWorldKindLabel } from '../../shared/ai-world/presentation.ts';
import { createAiWorldArt, type AiWorldArtManifest, type AiWorldArtPolicy } from './ai-world-art.ts';
import './ai-world-art.css';
import './ai-world-board.css';

type Piece = { name: string; emoji: string };
type Kind = Piece & { char?: string; solid?: boolean; push?: boolean };
type Direction = 'L' | 'U' | 'D' | 'R';

export type AiBoardView = {
  world: {
    hero: Piece;
    title?: string;
    goal?: string;
    kinds: Readonly<Record<string, Kind>>;
    ground: readonly string[];
    things: readonly string[];
    rules?: readonly { when: string; do: readonly string[] }[];
  };
  state: {
    hero: number;
    obj: readonly (readonly [string, number])[];
    vars: Readonly<Record<string, number>>;
    end: '' | 'win' | 'lose';
  };
  busy?: boolean;
  message?: string;
  winLabel?: string;
};

const arrows = {
  L: ['Влево', 'ArrowLeft', -1, 0],
  U: ['Вверх', 'ArrowUp', 0, -1],
  D: ['Вниз', 'ArrowDown', 0, 1],
  R: ['Вправо', 'ArrowRight', 1, 0],
} as const;
const directions = Object.keys(arrows) as Direction[];
let boardSequence = 0;

// Карта остаётся той же при правке: оформление зависит от исходных предметов, а не от новой цели.
function scene(world: AiBoardView['world']) {
  const chars = new Set([...world.things, ...world.ground].join(''));
  const placed = Object.values(world.kinds).filter(k => k.char && chars.has(k.char));
  const names = [world.hero, ...placed].map(k => k.name).join(' ').toLowerCase();
  const themes = [
    /космо|ракет|планет|лун[аыуе]|зв[её]зд/, /кафе|пирог|булоч|повар|хлеб/, /цвет|бутон|полян|росток/,
    /снег|л[её]д|льдин|пингвин|мороз/, /замок|рыцар|ворот|башн|двер/, /озер|пруд|лягуш|кувшинк/,
    /осен|[её]жик|листок|гриб/, /краск|худож|кисточ/, /ночь|фонар|город/, /море|морск|кораб|рыб|водолаз|океан/,
    /джунгл|пальм|тигр/, /облак|небо|птиц|ветер/, /конфет|леденец|слад/, /пч[её]л|м[её]д|улей/, /лав[аы]|вулкан|огон/,
  ];
  const index = themes.findIndex(re => re.test(names));
  return index < 0 ? 2 : index;
}

function zoneTone(zone: Kind) {
  const name = zone.name.toLowerCase();
  if (/тень|тени|ночь|тьма/.test(name)) return 'shade';
  if (/огон|плам|лава/.test(name)) return 'fire';
  if (/вод|рек|море|оз[её]р|ручей|пруд|л[её]д|снег/.test(name)) return 'water';
  if (/сол|свет|песок/.test(name)) return 'sun';
  return 'field';
}

function symbol(piece: Piece) {
  // Данные никогда не интерпретируются как разметка, селектор или адрес.
  const value = piece.emoji.trim().match(/\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*/u)?.[0];
  return value && value.length <= 16 ? value : [...piece.name][0]?.toUpperCase() || '◆';
}

function direction(from: number, to: number, w: number) {
  return directions.find(d => from % w + arrows[d][2] === to % w &&
    Math.floor(from / w) + arrows[d][3] === Math.floor(to / w));
}

export function mountAiWorldBoard(parent: HTMLElement, initialView: AiBoardView, onMove: (dir: Direction) => void, goalId?: string) {
  const root = node('section', undefined, 'ai-world-board');
  const status = node('div', undefined, 'awb-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  // Keep the visual status unchanged while the existing live region describes a plain move.
  const position = node('span');
  Object.assign(position.style, { position: 'absolute', width: '1px', height: '1px',
    overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' });
  const sequence = ++boardSequence;
  const frame = node('div', undefined, 'awb-frame');
  const map = node('div', undefined, 'awb-map');
  map.setAttribute('role', 'group');
  map.setAttribute('aria-label', 'Игровое поле. Ходи стрелками или касайся соседних клеток.');
  if (goalId) map.setAttribute('aria-describedby', goalId);
  map.tabIndex = 0;
  const hero = node('span', undefined, 'awb-hero');
  hero.setAttribute('aria-hidden', 'true');
  const heroGlyph = node('span');
  hero.append(heroGlyph);
  const pad = node('div', undefined, 'awb-pad');
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', 'Шаг героя');
  frame.append(map);
  root.append(status, frame, pad);
  parent.append(root);

  let view = initialView;
  let cells: HTMLButtonElement[] = [];
  type Slot = { id: string; host: HTMLElement; glyph: HTMLElement };
  let slots: { zone?: Slot; thing?: Slot }[] = [];
  let decoration: ReturnType<typeof createAiWorldArt> | undefined;
  let width = 0;
  let disposed = false;

  function setArt(manifest: AiWorldArtManifest, policy: AiWorldArtPolicy) {
    if (disposed) return;
    decoration?.destroy();
    decoration = createAiWorldArt(manifest, policy);
    if (!decoration.available) return;
    decoration.bind(frame, 'background');
    decoration.bind(hero, 'hero', heroGlyph);
    for (const { zone, thing } of slots) {
      for (const slot of [zone, thing]) if (slot) decoration.bind(slot.host, { kind: slot.id }, slot.glyph);
    }
  }

  function paintSlot(pos: number, role: 'zone' | 'thing', id?: string, piece?: Kind) {
    const cell = slots[pos], previous = cell[role];
    if (previous && piece && id === previous.id) {
      const glyph = symbol(piece);
      if (previous.glyph.textContent !== glyph) previous.glyph.textContent = glyph;
      return previous;
    }
    if (previous) {
      decoration?.clear(previous.host);
      previous.host.remove();
      delete cell[role];
    }
    if (!piece || !id) return;
    const host = node('span', undefined, 'awb-' + role), glyph = node('span', symbol(piece));
    host.append(glyph);
    if (role === 'zone') cells[pos].prepend(host);
    else cells[pos].append(host);
    const slot = { id, host, glyph };
    cell[role] = slot;
    decoration?.bind(host, { kind: id }, glyph);
    return slot;
  }
  function locked() { return disposed || !!view.busy || !!view.state.end; }
  function move(dir: Direction) {
    if (!locked()) onMove(dir);
  }
  const controls = directions.map(dir => {
    const key = node('button', undefined, 'awb-move');
    key.type = 'button';
    key.dataset.dir = dir;
    key.setAttribute('aria-label', arrows[dir][0]);
    const description = node('span');
    description.id = 'ai-move-' + sequence + '-' + dir;
    description.hidden = true;
    key.append(icon('arrow'), description);
    key.onclick = () => move(dir);
    pad.append(key);
    return { dir, key, description };
  });
  // Не перехватываем стрелки у поля ввода и на других экранах.
  root.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const dir = directions.find(d => arrows[d][1] === event.key);
    if (!dir) return;
    event.preventDefault();
    if (!event.repeat) move(dir);
  };

  function createTile(pos: number) {
    const tile = node('button', undefined, 'awb-tile');
    tile.type = 'button';
    tile.tabIndex = -1;
    tile.dataset.pos = String(pos);
    tile.onclick = () => {
      if (locked()) return;
      const dir = direction(view.state.hero, pos, width);
      if (dir) move(dir);
      else {
        const name = tile.title;
        status.textContent = (name ? name + '. ' : '') + 'Шагни на соседнюю клетку.';
      }
    };
    return tile;
  }

  function update(next: AiBoardView) {
    if (disposed) return;
    const previous = view.state;
    const unchanged = view.world === next.world && view.state === next.state &&
      view.message === next.message && view.winLabel === next.winLabel;
    view = next;
    const { state, world } = next;
    const h = world.things.length;
    const w = world.things[0].length;
    const art = scene(world);
    frame.style.backgroundPosition = (art % 4) * 100 / 3 + '% ' + Math.floor(art / 4) * 100 / 3 + '%';
    if (cells.length !== w * h || width !== w) {
      width = w;
      map.style.setProperty('--cols', String(w));
      map.style.setProperty('--rows', String(h));
      for (const { zone, thing } of slots) {
        if (zone) decoration?.clear(zone.host);
        if (thing) decoration?.clear(thing.host);
      }
      cells = Array.from({ length: w * h }, (_, i) => createTile(i));
      slots = cells.map(() => ({}));
      map.replaceChildren(...cells, hero);
    }
    const finish = state.end;
    root.dataset.end = finish;
    map.setAttribute('aria-busy', String(!!view.busy));
    const disabled = String(locked());
    for (const tile of cells) tile.setAttribute('aria-disabled', disabled);
    for (const { key } of controls) key.setAttribute('aria-disabled', disabled);
    if (unchanged && hero.textContent) return;
    const terrain = new Map(Object.entries(world.kinds).filter(([, k]) => k.char).map(([id, k]) => [k.char, id]));
    // Подсветка финиша — лишь для явного правила победы на конкретном объекте/участке.
    const triggers = (end: 'win' | 'lose') =>
      new Set((world.rules ?? []).filter(r => r.do.includes(end)).map(r => r.when));
    const goals = triggers('win');
    const risks = triggers('lose');
    const at = (pos: number) => terrain.get(world.ground[Math.floor(pos / w)]?.[pos % w]);
    const objectIds = (pos: number) => state.obj.filter(([, n]) => pos === n).map(([id]) => id);

    // Label only the top object (or bare terrain) that is actually painted on the adjacent tile.
    const neighboring = new Map<Direction, string>();
    cells.forEach((tile, pos) => {
      const row = Math.floor(pos / w);
      const zoneId = at(pos);
      const zone = zoneId ? world.kinds[zoneId] : undefined;
      const objects = objectIds(pos);
      const id = objects.at(-1);
      const thing = id ? world.kinds[id] : undefined;
      const isHero = pos === state.hero;
      const dir = direction(state.hero, pos, w);
      if (dir && !finish && (thing || zone)) neighboring.set(dir, aiWorldKindLabel((thing ?? zone)!));
      const matches = (events: Set<string>) =>
        !!(id && events.has('touch ' + id) || zoneId && events.has('enter ' + zoneId));
      const goal = matches(goals);
      const risk = matches(risks);
      const names = [
        isHero && 'Ты: ' + world.hero.name,
        ...objects.map(k => aiWorldKindLabel(world.kinds[k])),
        zone && aiWorldKindLabel(zone), goal && 'Цель', risk && 'Опасность',
      ].filter(Boolean).join(' · ');
      tile.title = names;
      tile.setAttribute('aria-label', [dir && !finish && arrows[dir][0], names || 'Путь',
        'ряд ' + (row + 1) + ', место ' + (pos % w + 1)].filter(Boolean).join('. '));
      const appeared = id && tile.dataset.kind !== id && previous.vars.step < state.vars.step;
      tile.dataset.hero = String(isHero);
      tile.dataset.zone = zone ? zoneTone(zone) : '';
      tile.dataset.dir = !finish && dir || '';
      tile.dataset.kind = id ?? '';
      tile.dataset.body = !thing ? '' : thing.push ? 'push' : thing.solid ? 'solid' : 'item';
      tile.classList.toggle('awb-goal', goal);
      tile.classList.toggle('awb-risk', risk);
      // Keep a stationary glyph/image connected; only replace a changed kind and the transient cues.
      for (const cue of tile.querySelectorAll('.awb-flag, .awb-warning, .awb-cue')) cue.remove();
      paintSlot(pos, 'zone', zoneId, zone);
      paintSlot(pos, 'thing', id, thing)?.host.classList.toggle('awb-new', !!appeared);
      if (goal) tile.append(icon('flag', 'awb-flag'));
      if (risk) tile.append(node('span', '!', 'awb-warning'));
      if (dir && !finish) tile.append(icon('arrow', 'awb-cue'));
    });

    for (const { dir, key, description } of controls) {
      const name = neighboring.get(dir) ?? '';
      if (description.textContent !== name) description.textContent = name;
      if (name) key.setAttribute('aria-describedby', description.id);
      else key.removeAttribute('aria-describedby');
    }

    hero.style.transform = 'translate(' + state.hero % w * 100 + '%, ' + Math.floor(state.hero / w) * 100 + '%)';
    if (heroGlyph.textContent !== symbol(world.hero)) heroGlyph.textContent = symbol(world.hero);

    status.classList.toggle('ai-world-result', !!finish);
    let response = next.message?.trim();
    if (finish) {
      const result = finish === 'win' ? (next.winLabel ?? 'Победа!') : 'Попробуй ещё раз';
      status.replaceChildren(icon(finish === 'win' ? 'trophy' : 'reset'),
        node('strong', response && !response.includes(result) ? result + ' ' + response : response || result));
      return;
    }
    if (!response && previous.vars.step < state.vars.step) {
      // Не считаем изменение количества предметов победой и не придумываем результат.
      const here = cells[state.hero];
      const changes = state.obj.find(([k, pos]) => !previous.obj.some(([old, n]) => n === pos && old === k));
      const taken = previous.obj.find(([k, n]) => n === state.hero && !objectIds(n).includes(k));
      if (changes) response = 'Теперь на поле: ' + aiWorldKindLabel(world.kinds[changes[0]]);
      else if (taken) {
        const left = state.obj.filter(([id]) => id === taken[0]).length;
        response = aiWorldKindLabel(world.kinds[taken[0]]) + ' · осталось на поле: ' + left;
      } else if (previous.hero === state.hero) response = 'Ты на месте. Попробуй другую сторону.';
      else if (at(state.hero) || objectIds(state.hero).length) response = here.title;
    }
    const hint = response || 'Шагай по стрелкам';
    const counter = node('span', 'Ходы: ' + (state.vars.step ?? 0), 'awb-count');
    status.replaceChildren(node('span', response ? hint : world.hero.name + ' · ' + hint), counter);
    if (!response && previous.vars.step < state.vars.step && previous.hero !== state.hero) {
      position.textContent = '. Ряд ' + (Math.floor(state.hero / w) + 1) + ', место ' + (state.hero % w + 1) + '.';
      status.append(position);
    }
  }

  update(initialView);
  return {
    update,
    setArt,
    destroy() {
      disposed = true;
      decoration?.destroy();
      root.onkeydown = null;
      root.remove();
    },
  };
}

