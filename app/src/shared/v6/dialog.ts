// Диалог правок v6 (§1.6 STUDIO): фраза меняет только то, что названо. Мир, герой, постройки и прежняя версия
// сохраняются; «оставь остров и мои мосты» — проверяемое обещание: если правка затронула бы названное, она отклоняется.
// Модель (когда её разрешат) только выбирает ключ из списка проверенных правок и кода не поставляет.
import { validateV6, type GameV6, type Kind } from './contract.ts';
import { CLOUD_EDITS, CLOUD_EDIT_TITLES, applyCloudEdit, cloudEditOf, type CloudEdit } from './cloud.ts';

export type DialogResult =
  | { kind: 'changed'; game: GameV6; changed: string[]; kept: string[] }
  | { kind: 'nothing'; message: string }
  | { kind: 'unknown'; options: string[] };

const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е');
export const words = (t: string) => norm(t).split(/[^\p{L}-]+/u).filter(Boolean);
export const has = (ws: string[], stems: string[]) => ws.some((w) => stems.some((s) => w.startsWith(s)));

/** Что можно назвать в «оставь …»: слово → виды объектов, которые должны остаться как были. */
const KEEP: [string[], Kind[]][] = [
  [['остров'], ['island']], [['мост'], ['bridge']], [['дом', 'домик', 'деревн', 'город'], ['house']], [['цвет', 'цветоч'], ['flower', 'bloom']],
  [['озер'], ['lake']], [['маяк'], ['beacon']], [['дерев', 'лес'], ['tree']], [['звезд'], ['star']], [['мельниц'], ['mill']], [['гряд', 'огород'], ['soil']],
  [['почт', 'облак', 'адресат'], ['post', 'mailbox', 'delivered']], [['улей', 'улья', 'ульи', 'пчел'], ['hive']],
  [['дорог', 'камн', 'камен'], ['stone']], [['опор'], ['pillar']], [['доск', 'настил'], ['beam', 'bridge']],
];

/** Части фразы: до «оставь/сохрани/не трогай» — что менять, после — что сохранить. */
export function split(text: string) {
  const ws = words(text);
  const at = ws.findIndex((w) => /^(оставь|оставить|оставим|сохрани|сохранить|не\s*трогай|пусть-останутся|останутся|останется)/.test(w) || w === 'трогай');
  return at < 0 ? { change: ws, keep: [] as string[] } : { change: ws.slice(0, at), keep: ws.slice(at + 1) };
}

export const REMOVE = ['убер', 'убра', 'удали', 'без', 'не-надо', 'выкин', 'отмен', 'выключ', 'хватит'];

/** Применить фразу. parent — id прежней версии. */
export function dialogEdit(g: GameV6, text: string, parent: string | null): DialogResult {
  const { change, keep } = split(text);
  const keptKinds = new Set(KEEP.filter(([stems]) => has(keep, stems)).flatMap(([, k]) => k));
  const removing = has(change, REMOVE) || /не\s+надо/.test(change.join(' '));
  let next: GameV6 = structuredClone(g);
  const changed: string[] = [];
  let key = 'dialog';

  if (removing && has(change, ['таймер', 'врем', 'гонк', 'гонок', 'тен', 'соперник'])) {
    // Таймер в v6 — только у гонки: без него остаётся та же цель «долететь», без соперника.
    if (next.goal.type !== 'race') return { kind: 'nothing', message: 'Таймера в этой игре нет — ничего не меняю.' };
    next.goal = { type: 'reach', kind: next.goal.kind };
    next.intent = { ...next.intent, actions: next.intent.actions.filter((a) => a !== 'race').length ? next.intent.actions.filter((a) => a !== 'race') : ['fly'], forbidden: [...new Set([...next.intent.forbidden, 'race' as const, 'timer' as const])] };
    changed.push('убрал таймер и соперника');
    key = 'no-timer';
  } else if (removing && has(change, ['цел', 'побед', 'задани'])) {
    if (next.goal.type === 'free') return { kind: 'nothing', message: 'Цели уже нет — играем свободно.' };
    next.goal = { type: 'free' };
    changed.push('убрал цель: свободная игра');
    key = 'no-goal';
  } else if (removing && has(change, ['солн', 'суш', 'жар'])) {
    if (!next.rules.some((r) => r.id === 'sun')) return { kind: 'nothing', message: 'Солнце здесь ничего не сушит.' };
    next.rules = next.rules.filter((r) => r.id !== 'sun');
    changed.push('солнце больше не сушит');
    key = 'no-sun';
  } else if (removing && has(change, ['озер'])) {
    if (!next.rules.some((r) => r.id === 'flood')) return { kind: 'nothing', message: 'Озёр здесь и так нет.' };
    next.rules = next.rules.filter((r) => r.id !== 'flood' && r.id !== 'lakes-help' && r.id !== 'refill');
    changed.push('озёра больше не получаются');
    key = 'no-lakes';
  } else {
    const edit: CloudEdit | undefined = cloudEditOf(change.join(' '));
    if (!edit || !CLOUD_EDITS[edit].applies(next)) {
      const options = (Object.keys(CLOUD_EDITS) as CloudEdit[]).filter((k) => CLOUD_EDITS[k].applies(g) && !g.rules.some((r) => r.id === k)).map((k) => CLOUD_EDIT_TITLES[k]);
      return { kind: 'unknown', options };
    }
    if (next.rules.some((r) => r.id === edit)) return { kind: 'nothing', message: 'Так уже есть.' };
    next = applyCloudEdit(next, edit, parent);
    changed.push(CLOUD_EDIT_TITLES[edit]);
    key = edit;
  }

  // Обещание «оставь …»: новые правила не имеют права превращать названные объекты.
  const fresh = next.rules.filter((r) => !g.rules.some((o) => o.id === r.id));
  const keptNow = [...keptKinds].filter((k) => g.world.objects.some((o) => o.kind === k));
  const breaks = fresh.some((r) => r.then.some((e) => e.do === 'become' && keptNow.some((k) => r.when.kinds.includes(k) || e.to.kinds?.includes(k))));
  if (breaks) return { kind: 'nothing', message: 'Эта правка изменила бы то, что ты просил оставить. Ничего не меняю.' };
  next.world = structuredClone(g.world); // мир, герой и постройки — как были
  next.presentation = structuredClone(g.presentation);
  next.revision = { ...g.revision, parent, edit: key };
  return { kind: 'changed', game: validateV6(next), changed, kept: keptNow };
}
