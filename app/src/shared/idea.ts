// Общий формат замысла (TIM-STUDIO-200 §3.1): один разбор фразы для всех движков.
// Обязательные действия, цель, необычные правила и запреты отделены от декораций (герой, деталь, дорисовка).
// Связи со словами ребёнка (link) живут только в памяти текущего запроса: наружу для статистики уходит
// summarizeIdea — одни идентификаторы, без слов и фраз.
import { parseActIntent } from './act/intent.ts';
import { ACT_INFO, type Act } from './act/rules.ts';
import type { ActPlan } from './act/index.ts';
import { SAME_MEANING, actPlanMeanings, type MeaningId } from './engines.ts';
import { tokenize } from './mix/intent.ts';
import { mechVerb, specFromWords } from './mechanics/phrase.ts';
import { studioIntent } from './v6/intent.ts';
import { activityForIdea } from './activity.ts';
import { wantsSpace } from './space-gen.ts';

/**
 * Миры v6 и рецепты студии по разбору студии (только точное совпадение): механика → смыслы реестра.
 * required — названо действие, а не тема: «кафе» и свободная постройка на острове — тема, их можно заменить.
 */
const STUDIO_MEANINGS: Readonly<Record<string, { ids: readonly MeaningId[]; required: boolean }>> = {
  'v6-mail': { ids: ['v6:deliver'], required: true },
  'v6-cloud-garden': { ids: ['v6:rain', 'v6:grow'], required: true },
  'v6-cloud-city': { ids: ['v6:rain', 'v6:build'], required: true },
  'v6-elephant': { ids: ['v6:build'], required: true },
  'v6-claps': { ids: ['v6:clap'], required: true },
  'v6-bees': { ids: ['v6:grow'], required: true },
  'v6-island-search': { ids: ['v6:search'], required: true },
  'v6-island-race': { ids: ['v6:race'], required: true },
  'v6-island-free': { ids: ['v6:build'], required: false },
  'v6-detective': { ids: ['v6:detect'], required: true },
  'v6-shy': { ids: ['v6:care'], required: true },
  'v6-river': { ids: ['v6:flow'], required: true },
  'core-recipe': { ids: ['core:cook'], required: false },
};

export const IDEA_FORMAT = 'idea/1' as const;

/** Слово ребёнка и его место во фразе. Только для текущей сессии: не сохраняется и не уходит в журнал. */
export interface IdeaLink { word: string; at: number }

// Идентификаторы смыслов (`act:`, `mix:`, `mech:`, `move:`, `rule:`, `goal:`) и их синонимы между движками
// описаны в реестре возможностей (engines.ts). Шаг — основа всех полей и запретом не бывает.
export type { MeaningId };
export { SAME_MEANING, actPlanMeanings };

export interface IdeaAction {
  id: MeaningId;
  /** Обязательное: названо сильным словом. Потеря обязательного действия запрещает автоматическое принятие. */
  required: boolean;
  weight: number;
  link: IdeaLink | null;
  /** Смыслы одного мира («облачко и сад» — дождь и рост) — одна часть замысла, а не два действия. */
  part?: string;
}

export interface Idea {
  format: typeof IDEA_FORMAT;
  actions: IdeaAction[];
  goal: { id: MeaningId; link: IdeaLink | null } | null;
  rules: { id: MeaningId; link: IdeaLink | null }[];
  /** Названный способ движения («прыгает по облакам», «катится с горки»): движок должен его уметь. */
  moves: { id: MeaningId; link: IdeaLink | null }[];
  /** Запреты: «не прыгает», «не скользит», «без мяча». Игра с запрещённым действием — подмена. */
  forbidden: { id: MeaningId; link: IdeaLink | null }[];
  /** Декорации: кто и какой, но не что делать. Их можно заменить без потери смысла. */
  decor: { kind: 'hero' | 'detail'; value: string; link: IdeaLink | null }[];
  unsupported: { word: string; why: string }[];
}


const JUMP = /^(?:прыг|прыж|скач|скак|перепрыг|подпрыг)/;
const SLIDE = /^(?:скольз|скольж|ката)/;
/** Названное движение — уже, чем запрет: «катер» и «каток» не просьба скатиться. */
const SLIDE_WANT = /^(?:скольз|скольж|катит|катат|катаю|катае|катим|скатыв|скати|скатя)/;

function linkAt(text: string, at: number): IdeaLink | null {
  const t = tokenize(text)[at];
  return t ? { word: t.raw.toLowerCase(), at } : null;
}

/** Разбор фразы в общий формат. Разборщики движков те же, что выбирают игру: формат их не заменяет, а сводит. */
export function ideaFromText(text: string): Idea {
  const ai = parseActIntent(text);
  const mix = ai.mix;
  const tokens = tokenize(text);
  const actions: IdeaAction[] = [];
  for (const h of ai.hits) actions.push({ id: 'act:' + h.act, required: h.weight >= 3, weight: h.weight, link: { word: h.word, at: h.at } });
  for (const a of mix.actions) {
    if (a.mode === 'walk' || a.mode === 'slide') continue;
    actions.push({ id: 'mix:' + a.mode, required: a.weight >= 3, weight: a.weight, link: { word: a.word.toLowerCase(), at: a.at } });
  }
  const spec = specFromWords(text);
  // Обязательно, если названо глаголом («готовлю», «веду», «строю»); «кафе», «мост через речку» — тема с ролью.
  if (spec) {
    const verb = tokens.some((t) => mechVerb(t.raw)) || /за (?:мной|собой)/i.test(text);
    actions.push({ id: 'mech:' + spec.action, required: verb, weight: verb ? 3 : 2, link: null });
  }
  const studio = studioIntent(text);
  if (studio.outcome === 'exact' && STUDIO_MEANINGS[studio.mechanic]) {
    const { ids, required } = STUDIO_MEANINGS[studio.mechanic];
    for (const id of ids) if (!actions.some((a) => a.id === id)) actions.push({ id, required, weight: required ? 3 : 2, link: null, part: studio.mechanic });
  }
  const family = activityForIdea(text);
  if (family) actions.push({ id: 'family:' + family, required: true, weight: 3, link: null });
  if (wantsSpace(text)) actions.push({ id: 'family:space', required: true, weight: 3, link: null });

  const moves: Idea['moves'] = [];
  tokens.forEach((t, i) => {
    if (t.negated) return;
    const id = JUMP.test(t.n) ? 'move:jump' : SLIDE_WANT.test(t.n) ? 'move:slide' : null;
    if (id && !moves.some((m) => m.id === id)) moves.push({ id, link: linkAt(text, i) });
  });
  const forbidden: Idea['forbidden'] = [];
  const forbid = (id: MeaningId, i: number) => { if (!forbidden.some((f) => f.id === id)) forbidden.push({ id, link: linkAt(text, i) }); };
  tokens.forEach((t, i) => {
    if (!t.negated) return;
    if (JUMP.test(t.n)) forbid('move:jump', i);
    else if (SLIDE.test(t.n)) forbid('move:slide', i);
  });
  for (const act of ai.denied) forbid('act:' + act, tokens.findIndex((t) => t.negated));
  for (const mode of mix.denied) if (mode !== 'walk' && mode !== 'slide') forbid('mix:' + mode, tokens.findIndex((t) => t.negated));

  const rules: Idea['rules'] = [];
  for (const [mode, hint] of Object.entries(mix.lawHints)) if (hint && hint[0] === 1) rules.push({ id: 'rule:' + mode + '-law', link: { word: hint[1].split(' ').pop()!, at: -1 } });
  for (const r of spec?.rules ?? []) rules.push({ id: 'rule:' + r, link: null });

  const top = actions.find((a) => a.required && a.id.startsWith('act:'));
  const goal = top ? { id: 'goal:' + ACT_INFO[top.id.slice(4) as Act][2], link: null } : null;

  const decor: Idea['decor'] = [];
  if (mix.hero && mix.heroWord) decor.push({ kind: 'hero', value: mix.hero, link: { word: mix.heroWord.toLowerCase(), at: tokens.findIndex((t) => t.raw.toLowerCase() === mix.heroWord!.toLowerCase()) } });
  if (mix.detail) decor.push({ kind: 'detail', value: mix.detail, link: null });

  return { format: IDEA_FORMAT, actions, goal, rules, moves, forbidden, decor, unsupported: mix.unsupported.map((u) => ({ word: u, why: 'нет в играх' })) };
}


export interface IdeaCheck {
  /** Обязательные действия, которые план выполняет. */
  covered: MeaningId[];
  /** Обязательные действия, которых в плане нет. */
  lost: MeaningId[];
  /** Запреты, которые план нарушает. */
  violated: MeaningId[];
  /** Принять без вопроса можно, только если ничего обязательного не потеряно и запреты целы. */
  autoAccept: boolean;
}

const covers = (offered: readonly MeaningId[], id: MeaningId) =>
  offered.includes(id) || (SAME_MEANING[id] ?? []).some((x) => offered.includes(x)) || offered.some((o) => (SAME_MEANING[o] ?? []).includes(id));

/**
 * Сверка замысла с планом. absorbed — смыслы, которые план поглощает как часть своей игры (лампы у «Свет и тень»).
 * Одно обязательное действие из нескольких считается выполненным, если остальные — тот же смысл в другом движке.
 */
export function checkIdea(idea: Idea, offered: { actions: readonly MeaningId[]; moves: readonly MeaningId[]; absorbed?: readonly MeaningId[] }): IdeaCheck {
  const all = [...offered.actions, ...(offered.absorbed ?? [])];
  const required = idea.actions.filter((a) => a.required).map((a) => a.id);
  const covered = required.filter((id) => covers(all, id));
  // Один смысл в двух движках («бросает» — и «Снежки», и бумеранг mix) теряется один раз.
  const lost = required.filter((id) => !covers(all, id)).filter((id, i, list) => !list.slice(0, i).some((x) => covers([x], id)));
  const violated = idea.forbidden.map((f) => f.id).filter((id) => offered.moves.includes(id) || offered.actions.includes(id));
  return { covered, lost, violated, autoAccept: lost.length === 0 && violated.length === 0 };
}

/** Для журнала и статистики: только идентификаторы, без слов ребёнка. */
export function summarizeIdea(idea: Idea) {
  return {
    format: idea.format,
    actions: idea.actions.filter((a) => a.required).map((a) => a.id),
    goal: idea.goal?.id ?? null,
    rules: idea.rules.map((r) => r.id),
    moves: idea.moves.map((m) => m.id),
    forbidden: idea.forbidden.map((f) => f.id),
    decor: idea.decor.map((d) => d.kind + ':' + d.value),
    unsupported: idea.unsupported.length,
  };
}

/** Короткий путь для act1: замысел, план и их сверка (для подбора шаблонов и отчёта владельцу). */
export function checkActPlan(text: string, plan: ActPlan): IdeaCheck {
  return checkIdea(ideaFromText(text), actPlanMeanings(plan));
}
