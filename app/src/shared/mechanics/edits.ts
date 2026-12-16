// Правки словами для игр из компонентов. Правка — добавить или убрать компонент; карта, объекты и прогресс
// не меняются, поэтому идущая игра продолжается с того же состояния (меняются только правила). Новая версия
// хранит родителя: отмена — вернуться к родителю, состояние снова то же самое.
import { validateV6, type GameV6, type V6Rule } from '../v6/contract.ts';
import { tick, type SimState } from '../v6/sim.ts';
import { COMPONENTS, ORDER, type ComponentId } from './components.ts';
import { checkComponents, componentsOf } from './compose.ts';
import { MELT_WORDS, SUN_WORDS, norm } from './phrase.ts';

export const EDITS = {
  'ice-melts': { add: 'melt-in-sun', title: 'Лёд тает, как только на него попадает солнце' },
} as const satisfies Record<string, { add: ComponentId; title: string }>;
export type EditId = keyof typeof EDITS;

/**
 * Правка по словам ребёнка: таяние («тает», «плавится», «растопит», «исчезает») вместе с солнцем, светом, днём или
 * жарой. Те же словари, что у разбора первой фразы. undefined — правку не узнали (спросить, а не угадывать).
 */
export function editOf(text: string): EditId | undefined {
  const t = norm(text);
  if (MELT_WORDS.test(t) && SUN_WORDS.test(t)) return 'ice-melts';
  return undefined;
}

/** Карта игры строкой из объектов: по ней проверяется, что правка не трогает мир. */
const mapOf = (g: GameV6) => g.world.objects.map((o) => o.id + ':' + o.kind + '@' + o.x + ',' + o.y).join('|');

export function applyEdit(g: GameV6, edit: EditId, parent: string | null): GameV6 {
  const want = new Set<ComponentId>([...componentsOf(g), EDITS[edit].add]);
  checkComponents([...want], new Set(g.world.objects.filter((o) => o.kind !== 'hero').map((o) => o.kind)));
  const rules: V6Rule[] = ORDER.filter((id) => want.has(id)).flatMap((id) => COMPONENTS[id].rules());
  rules.push(...g.rules.filter(r => r.id === 'author-event'));
  const next = validateV6({ ...g, rules, revision: { ...g.revision, parent, edit } });
  if (mapOf(next) !== mapOf(g)) throw new Error('правка изменила карту');
  return next;
}

/**
 * Показ правки до применения: один и тот же ход из текущего состояния в старой и новой версии. Возвращает, что
 * стало с объектом хода через ticks тактов в обеих версиях.
 */
export function previewEdit(before: GameV6, after: GameV6, s: SimState, cell: number, ticks = 12): { before: string; after: string } {
  const play = (g: GameV6) => {
    let st = tick(g, s, { cell, down: true }).state;
    st = tick(g, st, { cell, down: false }).state;
    for (let n = 0; n < ticks; n++) st = tick(g, st, { cell: null, down: false }).state;
    const o = st.objects.find((p) => p.y * g.world.w + p.x === cell && p.kind !== 'hero');
    return o ? o.kind : 'empty';
  };
  return { before: play(before), after: play(after) };
}

/** Relocate the service point without changing the order of simulation objects. */
export function moveSource(g:GameV6,cell:number,parent:string):GameV6|undefined {
  const {w,h,objects}=g.world;
  const source=objects.find(o=>o.kind==='source');
  if(!g.world.walk || !source || !Number.isInteger(cell) || cell<0 || cell>=w*h ||
      objects.some(o=>o.y*w+o.x===cell))return;
  const world={...g.world,objects:objects.map(o=>o===source?{...o,x:cell%w,y:Math.floor(cell/w)}:o)};
  return validateV6({...g,world,revision:{...g.revision,parent,edit:'move-source'}});
}
