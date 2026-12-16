// Общий диалог правок (§1.6 STUDIO) для 3D-мира: те же слова и то же обещание, что в dialog.ts для v6.
// Меняется только названное; география (участки, высоты, тропы, ходы, состояния великана) не меняется никогда —
// это проверяется после правки, а не только обещается. Прежняя версия остаётся, новая ссылается на её отпечаток.
import { REMOVE, has, split } from '../dialog.ts';
import type { Part, World3 } from './contract.ts';
import { fingerprint3, generateWorld3, reviseWorld3 } from './generate.ts';
import { verifyWorld3 } from './verify.ts';

export type Dialog3Result =
  | { kind: 'changed'; world: World3; changed: string[]; kept: string[] }
  | { kind: 'nothing'; message: string }
  | { kind: 'unknown'; options: string[] };

/** Что можно назвать в «оставь …»: слово → детали карты, которые должны остаться на месте. */
const KEEP3: Array<[string[], string, Part[]]> = [
  [['вулкан', 'кратер'], 'вулканы', ['crater', 'vent']],
  [['маяк'], 'маяки', ['beacon']],
  [['пещер', 'грот', 'ход'], 'пещеры', ['grotto', 'air-pocket', 'calf-nest']],
  [['лагун', 'мор'], 'лагуну', ['lagoon']],
  [['лес', 'дерев'], 'лес', ['forest']],
  [['великан', 'спин'], 'великана', ['forest', 'crown', 'falls', 'tickle']],
  [['водопад'], 'водопад', ['falls']],
  [['троп', 'дорог', 'карт', 'мир', 'остров'], 'карту', []],
];

const EDIT_TITLES = {
  build: 'Строить дома на этой карте',
  explore: 'Убрать задание и просто исследовать',
  restore: 'Вернуть прежнее задание',
} as const;

/** JSON с ключами по алфавиту: карта из хранилища и из генератора может отличаться только порядком полей. */
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

/** География без пометок под стройку: её правка не трогает. */
const geography = (w: World3) => stable({ nodes: w.nodes.map(({ lot: _lot, ...x }) => x), links: w.links, start: w.start, moves: w.mechanics.moves });

/** Для карт без хранилища исходное задание берём у того же генератора. */
function original(w: World3): World3 | undefined {
  try {
    return generateWorld3(w.theme, w.seed).world;
  } catch { return undefined; }
}

export function dialogEdit3(w: World3, text: string, loadOriginal = () => original(w)): Dialog3Result {
  const parts = split(text);
  let { change, keep } = parts;
  // «Оставь вулканы, но теперь хочу строить дома»: после «но/а/теперь» снова идёт то, что менять.
  const turn = keep.findIndex((x) => ['но', 'а', 'теперь', 'зато'].includes(x));
  if (turn >= 0) { change = [...change, ...keep.slice(turn + 1)]; keep = keep.slice(0, turn); }
  const kept = KEEP3.filter(([stems, , parts]) => has(keep, stems) && (!parts.length || w.nodes.some((x) => parts.includes(x.part)))).map(([, name]) => name);
  const all = change.join(' ');
  const removing = has(change, REMOVE) || /не\s+надо/.test(all);
  const free = w.quest.type === 'build' || w.quest.type === 'explore';
  const originalWorld = () => {
    const source = loadOriginal();
    return source && geography(source) === geography(w) ? source : undefined;
  };
  let next: World3, title: string;

  if (removing && has(change, ['таймер', 'врем', 'гонк', 'гонок', 'тен', 'соперник'])) {
    return { kind: 'nothing', message: 'В этом мире нет ни таймера, ни соперника — ничего не меняю.' };
  } else if (has(change, ['верни', 'вернуть', 'снова', 'опять', 'обратно'])) {
    const o = originalWorld();
    if (!o) return { kind: 'nothing', message: 'Прежнего задания для этой карты не нашёл — ничего не меняю.' };
    if (stable(o.quest) === stable(w.quest)) return { kind: 'nothing', message: 'Задание и так прежнее.' };
    // «Верни маяки, оставь дома»: прежнее задание, а участки и стройка остаются.
    const requestedHouses = has(keep, ['дом', 'домик', 'деревн', 'постро', 'стройк']);
    const keepHouses = Boolean(w.houses?.length) || (requestedHouses && w.nodes.some((node) => node.lot));
    const mechanics = structuredClone(o.mechanics);
    if (keepHouses && !mechanics.interactions.includes('build-house')) mechanics.interactions.push('build-house');
    next = {
      ...structuredClone(w), nodes: keepHouses ? structuredClone(w.nodes) : w.nodes.map(({ lot: _lot, ...x }) => x), mechanics, quest: structuredClone(o.quest),
      revision: { parent: fingerprint3(w), edit: 'restore' },
    };
    if (keepHouses) kept.push('дома');
    title = EDIT_TITLES.restore;
  } else if (has(change, ['стро', 'постро', 'дом', 'домик', 'деревн', 'посел'])) {
    if (w.quest.type === 'build') return { kind: 'nothing', message: 'Здесь уже строим.' };
    next = reviseWorld3(w, 'build');
    title = EDIT_TITLES.build;
  } else if ((removing && has(change, ['цел', 'побед', 'задани', 'малыш', 'маяк', 'китен', 'китён'])) || /просто (летать|плавать|исследовать|гулять|бегать)/.test(all)) {
    if (w.quest.type === 'explore') return { kind: 'nothing', message: 'Задания уже нет — гуляем свободно.' };
    next = reviseWorld3(w, 'explore');
    title = EDIT_TITLES.explore;
  } else {
    const options = [...(w.quest.type === 'build' ? [] : [EDIT_TITLES.build]), ...(w.quest.type === 'explore' ? [] : [EDIT_TITLES.explore]), ...(free && originalWorld() ? [EDIT_TITLES.restore] : [])];
    return { kind: 'unknown', options };
  }

  // Обещание: география на месте, мир проходим. Иначе ничего не меняем.
  if (geography(next) !== geography(w)) return { kind: 'nothing', message: 'Эта правка сдвинула бы карту. Ничего не меняю.' };
  if (!verifyWorld3(next).ok) return { kind: 'nothing', message: 'После такой правки мир не пройти. Ничего не меняю.' };
  return { kind: 'changed', world: next, changed: [title], kept };
}
