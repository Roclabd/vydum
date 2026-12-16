import { api, ApiError } from '../api.ts';

export type QuestHero = { id: string; label: string; emoji: string };
export type QuestGoal = { id: string; label: string; heroIds?: string[] };
export type QuestTheme = { id: string; label: string; heroes: QuestHero[]; goals: QuestGoal[] };
export type QuestCatalog = { themes: QuestTheme[] };
export type QuestChoice = { themeId: string; heroId: string; goalId: string };
export type QuestInput = (QuestChoice & { text?: never }) |
  { text: string; themeId?: never; heroId?: never; goalId?: never };

export type QuestScene = { id: string; title: string; goal: string; mechanic: string };
export type QuestPublication = {
  id: string; author: string; createdAt: number; title: string; hero: { name: string; emoji: string };
  location: string; goal: string; source: 'ai' | 'template'; scenes: Omit<QuestScene,'id'>[];
};
export type QuestSnapshot = {
  id: string; title: string; hero: { name: string; emoji: string }; location: string; goal: string;
  scenes: QuestScene[]; currentIndex: number; activeDraftId: string; completed: boolean;
  source: 'ai' | 'template'; customRule: 'not-requested' | 'not-included' | 'included';
  themeId?: string;
  understanding?: string[];
  parentId?: string;
  copyCredit?: { originalAuthor: string; copyAuthor: string };
};

type ChoiceItem = { id: string; rawId: string; label: string };
export type QuestPicker = {
  themes: ChoiceItem[];
  heroes: (ChoiceItem & { themeId: string; emoji: string })[];
  goals: (ChoiceItem & { themeId: string })[];
  links: QuestChoice[];
};

const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const text = (v: unknown, max = 240): v is string =>
  typeof v === 'string' && v.length <= max && !!v.trim() && !/[\u0000-\u001f\u007f]/u.test(v);
const catalogId = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,32}$/u.test(v);

// Prevent special path segments and malformed URI input without assuming UUIDs.
function opaqueId(v: unknown): v is string {
  if (!text(v,128) || v === '.' || v === '..') return false;
  try { encodeURIComponent(v); return true; } catch { return false; }
}

export function decodeQuestCatalog(v: unknown): QuestCatalog | undefined {
  if (!record(v) || !Array.isArray(v.themes) || !v.themes.length || v.themes.length > 64) return;
  const themes: QuestTheme[] = [], themeIds = new Set<string>();
  for (const t of v.themes) {
    if (!record(t) || !catalogId(t.id) || !text(t.label) || themeIds.has(t.id) ||
        !Array.isArray(t.heroes) || !t.heroes.length || t.heroes.length > 64 ||
        !Array.isArray(t.goals) || !t.goals.length || t.goals.length > 64) return;
    const heroes: QuestHero[] = [], goals: QuestGoal[] = [];
    const heroIds = new Set<string>(), goalIds = new Set<string>();
    for (const h of t.heroes) {
      if (!record(h) || !catalogId(h.id) || !text(h.label) || !text(h.emoji,32) || heroIds.has(h.id)) return;
      heroes.push({ id:h.id, label:h.label, emoji:h.emoji });
      heroIds.add(h.id);
    }
    for (const g of t.goals) {
      if (!record(g) || !catalogId(g.id) || !text(g.label) || goalIds.has(g.id)) return;
      const allowed = g.heroIds;
      if (allowed !== undefined &&
          (!Array.isArray(allowed) || allowed.length > heroIds.size ||
            !allowed.every(id => catalogId(id) && heroIds.has(id)) || new Set(allowed).size !== allowed.length)) return;
      goals.push({ id:g.id, label:g.label, ...(allowed === undefined ? {} : { heroIds: [...allowed] }) });
      goalIds.add(g.id);
    }
    if (!goals.some(g => g.heroIds === undefined || g.heroIds.length > 0)) return;
    themes.push({ id:t.id, label:t.label, heroes, goals });
    themeIds.add(t.id);
  }
  return { themes };
}

export function toQuestPicker(catalog: QuestCatalog): QuestPicker {
  const picker: QuestPicker = { themes: [], heroes: [], goals: [], links: [] };
  for (const theme of catalog.themes) {
    const themeId = theme.id;
    picker.themes.push({ id:themeId, rawId:theme.id, label:theme.label });
    for (const hero of theme.heroes) {
      picker.heroes.push({ id:'hero:'+themeId+':'+hero.id, rawId:hero.id, label:hero.label, emoji:hero.emoji, themeId });
    }
    for (const goal of theme.goals) {
      const goalId = 'goal:'+themeId+':'+goal.id;
      picker.goals.push({ id:goalId, rawId:goal.id, label:goal.label, themeId });
      for (const id of goal.heroIds ?? theme.heroes.map(h => h.id)) {
        picker.links.push({ themeId, heroId:'hero:'+themeId+':'+id, goalId });
      }
    }
  }
  return picker;
}

// UI selectors hold scoped IDs; the server accepts only the original IDs.
export function questSelectionInput(picker: QuestPicker, choice: QuestChoice): QuestChoice | undefined {
  if (!picker.links.some(l => l.themeId === choice.themeId && l.heroId === choice.heroId && l.goalId === choice.goalId)) return;
  const theme = picker.themes.find(t => t.id === choice.themeId);
  const hero = picker.heroes.find(h => h.themeId === choice.themeId && h.id === choice.heroId);
  const goal = picker.goals.find(g => g.themeId === choice.themeId && g.id === choice.goalId);
  if (!theme || !hero || !goal) return;
  return { themeId: theme.rawId, heroId: hero.rawId, goalId: goal.rawId };
}

export function decodeQuestSnapshot(v: unknown): QuestSnapshot | undefined {
  if (!record(v) || !opaqueId(v.id) || !text(v.title) || !record(v.hero) || !text(v.hero.name) || !text(v.hero.emoji,32) ||
      !text(v.location) || !text(v.goal,480) ||
      !Array.isArray(v.scenes) || !v.scenes.length || v.scenes.length > 64 ||
      typeof v.currentIndex !== 'number' || !Number.isSafeInteger(v.currentIndex) || v.currentIndex < 0 ||
      typeof v.completed !== 'boolean' || v.currentIndex >= v.scenes.length || !opaqueId(v.activeDraftId) ||
      v.source !== 'ai' && v.source !== 'template' ||
      v.customRule !== 'not-requested' && v.customRule !== 'not-included' && v.customRule !== 'included') return;
  const scenes: QuestScene[] = [], ids = new Set<string>();
  for (const s of v.scenes) {
    if (!record(s) || !opaqueId(s.id) || !text(s.title) || !text(s.goal,480) || !text(s.mechanic) || ids.has(s.id)) return;
    scenes.push({ id:s.id, title:s.title, goal:s.goal, mechanic:s.mechanic });
    ids.add(s.id);
  }
  // Only private, authenticated snapshots may carry an owned ancestor.
  const parentId = opaqueId(v.parentId) && v.parentId !== v.id ? v.parentId : undefined;
  const lines = v.understanding;
  const understanding = Array.isArray(lines) && lines.length > 0 && lines.length <= 3 &&
    lines.every(line => text(line,200)) ? [...lines] as string[] : undefined;
  const credit = v.copyCredit;
  const copyCredit = record(credit) && text(credit.originalAuthor,80) && text(credit.copyAuthor,80)
    ? { originalAuthor: credit.originalAuthor, copyAuthor: credit.copyAuthor } : undefined;
  return {
    id: v.id, title: v.title, hero: { name: v.hero.name, emoji: v.hero.emoji }, location: v.location, goal: v.goal, scenes,
    currentIndex: v.currentIndex, activeDraftId: v.activeDraftId, completed: v.completed,
    source: v.source, customRule: v.customRule, ...(catalogId(v.themeId) ? { themeId: v.themeId } : {}),
    ...(understanding ? { understanding } : {}),
    ...(copyCredit ? { copyCredit } : {}), ...(parentId ? { parentId } : {}),
  };
}

const inputError = () => new ApiError(0,'Не удалось выбрать квест. Попробуй ещё раз.','quest_input');
const invalidReply = () => new ApiError(200,'Не удалось прочитать квест. Попробуй ещё раз.','quest_reply');
function snapshot(v: unknown, id?: string): QuestSnapshot {
  const s = decodeQuestSnapshot(v);
  if (!s || id !== undefined && s.id !== id) throw invalidReply();
  return s;
}
function questPath(id: string) {
  if (!opaqueId(id)) throw inputError();
  return '/quests/'+encodeURIComponent(id);
}

// undefined means the ordinary form remains available; unexpected API/network errors are not hidden.
export async function getQuestTemplates(signal?: AbortSignal): Promise<QuestCatalog | undefined> {
  try {
    return decodeQuestCatalog(await api<unknown>('/quests/templates',{ method:'GET', signal }));
  } catch (e) {
    // The existing helper uses the response status even when a body cannot be decoded.
    if (e instanceof ApiError && (e.status === 404 || e.status >= 200 && e.status < 300)) return;
    throw e;
  }
}
function questBody(input: QuestInput): QuestInput {
  if (typeof input.text === 'string') {
    if (input.themeId !== undefined || input.heroId !== undefined || input.goalId !== undefined) throw inputError();
    return { text: input.text };
  }
  const { themeId, heroId, goalId } = input;
  if (!catalogId(themeId) || !catalogId(heroId) || !catalogId(goalId)) throw inputError();
  return { themeId, heroId, goalId };
}
export async function createQuest(input: QuestInput, signal?: AbortSignal): Promise<QuestSnapshot> {
  return snapshot(await api<unknown>('/quests',{ method:'POST', body:questBody(input), signal }));
}
export async function getQuest(id: string, signal?: AbortSignal): Promise<QuestSnapshot> {
  return snapshot(await api<unknown>(questPath(id),{ method:'GET', signal }),id);
}
export async function advanceQuest(id: string, sceneId: string, signal?: AbortSignal): Promise<QuestSnapshot> {
  if (!opaqueId(sceneId)) throw inputError();
  return snapshot(await api<unknown>(questPath(id)+'/advance',{ method:'POST', body:{sceneId}, signal }),id);
}

export async function editQuest(id: string, input: QuestInput, signal?: AbortSignal): Promise<QuestSnapshot> {
  const result = snapshot(await api<unknown>(questPath(id)+'/edit',{ method:'POST', body:questBody(input), signal }));
  if (result.id === id) throw invalidReply();
  return result;
}

export function decodeQuestPublication(v: unknown): QuestPublication | undefined {
  if (!record(v) || !opaqueId(v.id) || !text(v.author,80) ||
      typeof v.createdAt !== 'number' || !Number.isSafeInteger(v.createdAt) || v.createdAt < 0 ||
      !text(v.title) || !record(v.hero) || !text(v.hero.name) || !text(v.hero.emoji,32) ||
      !text(v.location) || !text(v.goal,480) || v.source !== 'ai' && v.source !== 'template' ||
      !Array.isArray(v.scenes) || !v.scenes.length || v.scenes.length > 64) return;
  const scenes: QuestPublication['scenes'] = [];
  for (const s of v.scenes) {
    if (!record(s) || !text(s.title) || !text(s.goal,480) || !text(s.mechanic)) return;
    scenes.push({ title:s.title, goal:s.goal, mechanic:s.mechanic });
  }
  // An allowlisted preview for an unauthenticated visitor. Never forward a draft or owner ID.
  return {
    id:v.id, author:v.author, createdAt:v.createdAt, title:v.title, hero:{ name:v.hero.name, emoji:v.hero.emoji },
    location:v.location, goal:v.goal, source:v.source, scenes,
  };
}

// Also reusable with the optional /api/feed?v=6 questGames property.
export function decodeQuestPublications(v: unknown): QuestPublication[] | undefined {
  if (!Array.isArray(v) || v.length > 128) return;
  const out: QuestPublication[] = [], ids = new Set<string>();
  for (const row of v) {
    const item = decodeQuestPublication(row);
    if (!item || ids.has(item.id)) return;
    out.push(item);
    ids.add(item.id);
  }
  return out;
}

function publication(v: unknown, id?: string): QuestPublication {
  const result = decodeQuestPublication(v);
  if (!result || id !== undefined && result.id !== id) throw invalidReply();
  return result;
}
function publicationPath(id: string) {
  if (!opaqueId(id)) throw inputError();
  return '/quest-publications/'+encodeURIComponent(id);
}
export async function publishQuest(id: string, signal?: AbortSignal): Promise<QuestPublication> {
  return publication(await api<unknown>(questPath(id)+'/publish',{ method:'POST', body:{}, signal }));
}
export async function getQuestPublications(signal?: AbortSignal): Promise<QuestPublication[]> {
  const v = await api<unknown>('/quest-publications',{ method:'GET', signal });
  const result = record(v) ? decodeQuestPublications(v.games) : undefined;
  if (!result) throw invalidReply();
  return result;
}
export async function getQuestPublication(id: string, signal?: AbortSignal): Promise<QuestPublication> {
  return publication(await api<unknown>(publicationPath(id),{ method:'GET', signal }),id);
}
export async function playQuestPublication(id: string, signal?: AbortSignal): Promise<QuestSnapshot> {
  return snapshot(await api<unknown>(publicationPath(id)+'/play',{ method:'POST', body:{}, signal }));
}
