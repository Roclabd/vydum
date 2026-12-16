import { api, ApiError } from '../api.ts';

export type AiDirection = 'U' | 'D' | 'L' | 'R';
export type AiWorld = {
  title: string; goal: string; hero: { name: string; emoji: string };
  kinds: Record<string, { name: string; emoji: string; char?: string; solid?: boolean; push?: boolean }>;
  ground: string[]; things: string[];
  rules: { when: string; if: string[]; do: string[]; say?: string }[]; main: number;
};
export type AiState = {
  hero: number; obj: [string, number][]; vars: Record<string, number>; end: '' | 'win' | 'lose';
};
type AiItem = {
  kind: 'ai-world'; id: string; world: AiWorld; source?: 'ai' | 'template';
  copyCredit?: { originalAuthor: string; copyAuthor: string };
};
export type AiWorldDraft = AiItem & {
  parentId: string | null; state: AiState; turn: number; canUndo: boolean;
  publicationId?: string; replayDirection?: AiDirection; say?: string[];
};
export type AiWorldListing = { id: string; title: string; author: string; publishedAt: number | string; kind: 'ai-world' };
export type AiWorldPublication = AiItem & Omit<AiWorldListing, 'title'> & { allowCopy: boolean };

export const aiDraftPath = (id: string) => '/lab?aiDraft=' + encodeURIComponent(id);
export const aiPublicPath = (id: string) => '/lab?aiPublic=' + encodeURIComponent(id);
const draftApi = (id: string) => '/ai-worlds/' + encodeURIComponent(id);
const publicApi = (id: string) => '/ai-world-publications/' + encodeURIComponent(id);

function checked<T extends AiItem>(item: T, id?: string): T {
  if (item?.kind !== 'ai-world' || !item.id || (id && item.id !== id) || !item.world?.hero ||
    !item.world.things?.length || !item.world.ground?.length || !item.world.kinds) {
    throw new ApiError(502, 'Не удалось открыть игру.');
  }
  return item;
}

export async function requestAiWorld(text: string, signal?: AbortSignal) {
  const draft = checked(await api<AiWorldDraft>('/ai-worlds', { body: { text }, signal }));
  // A library item, an old unlabelled reply or a partial body is not proof of AI generation.
  // Reuse the board's lazy decoder; do not solve the game again in the browser.
  const { compile } = await import('../../shared/ai-world/engine.ts');
  const map = compile(draft.world);
  const { state } = draft;
  const cell = (position: number) => !('err' in map) && Number.isSafeInteger(position) &&
    position >= 0 && position < map.w * map.h;
  if (draft.source !== 'ai' || typeof draft.id !== 'string' || !draft.id.trim() || draft.parentId !== null ||
      !Number.isSafeInteger(draft.turn) || draft.turn < 0 || typeof draft.canUndo !== 'boolean' ||
      !state || !cell(state.hero) || !Array.isArray(state.obj) || !state.vars ||
      typeof state.vars !== 'object' || Array.isArray(state.vars) || !Object.values(state.vars).every(Number.isSafeInteger) ||
      !['', 'lose', 'win'].includes(state.end) || state.obj.some(piece =>
        !Array.isArray(piece) || piece.length !== 2 || typeof piece[0] !== 'string' ||
        !Object.hasOwn(draft.world.kinds, piece[0]) || !cell(piece[1]))) {
    throw new ApiError(502, 'Не удалось подтвердить игру.');
  }
  return draft;
}
export async function getAiWorld(id: string, published = false, signal?: AbortSignal) {
  const options = { method: 'GET' as const, signal };
  return published
    ? checked(await api<AiWorldPublication>(publicApi(id), options), id)
    : checked(await api<AiWorldDraft>(draftApi(id), options), id);
}
export async function getAiDrafts(signal?: AbortSignal) {
  return (await api<{ drafts: AiWorldDraft[] }>('/ai-worlds', { method: 'GET', signal })).drafts;
}
export async function getAiFeed(signal?: AbortSignal) {
  return (await api<{ games: AiWorldListing[] }>('/ai-world-publications', { method: 'GET', signal })).games;
}

export type AiTurn = { action: 'move'; direction: AiDirection } | { action: 'undo' | 'reset' };
export async function changeAiTurn({ id, turn }: AiWorldDraft, input: AiTurn, signal: AbortSignal) {
  const body = input.action === 'move' ? { turn, direction: input.direction } : { turn };
  const draft = checked(await api<AiWorldDraft>(draftApi(id) + '/' + input.action, { body, signal }), id);
  if (!draft.state || draft.turn <= turn) throw new ApiError(409, 'Проверь сохранённый ход.');
  return draft;
}
// Identical letters on two grids do not imply identical objects. A form created
// by the new rule may differ; it is not part of the opening position.
export function sameAiMap(before: AiWorld, after: AiWorld) {
  const sameRows = (a: string[], b: string[]) => a.length === b.length && a.every((r, i) => r === b[i]);
  if (before.hero.name !== after.hero.name || before.hero.emoji !== after.hero.emoji ||
    !sameRows(before.things, after.things) || !sameRows(before.ground, after.ground)) return false;
  const chars = new Set([...before.things, ...before.ground].join(''));
  chars.delete('@');
  chars.delete('.');
  const legend = (world: AiWorld, char: string) => Object.entries(world.kinds).filter(([, k]) => k.char === char);
  for (const char of chars) {
    const a = legend(before, char), b = legend(after, char);
    if (a.length !== 1 || b.length !== 1 || a[0][0] !== b[0][0]) return false;
    const left = a[0][1], right = b[0][1];
    if (left.name !== right.name || left.emoji !== right.emoji || !!left.push !== !!right.push ||
      !!left.solid !== !!right.solid) return false;
  }
  return true;
}

const logic = (world: AiWorld) => JSON.stringify(world.rules.map(rule => [rule.when, rule.if, rule.do]));

export async function editAiWorld({ id, turn, world }: AiWorldDraft, text: string, signal: AbortSignal) {
  const draft = checked(await api<AiWorldDraft>(draftApi(id) + '/edit', { body: { text, turn }, signal }));
  if (draft.parentId !== id || draft.id === id || !sameAiMap(world, draft.world)) {
    throw new ApiError(422, 'Карта изменилась.', 'different_map');
  }
  if (logic(draft.world) === logic(world)) throw new ApiError(422, 'Правило осталось прежним.', 'same_rule');
  return draft;
}
export async function copyAiWorld(id: string, signal: AbortSignal) {
  return checked(await api<AiWorldDraft>(publicApi(id) + '/copy', { body: {}, signal }));
}
export async function publishAiWorld(id: string, signal: AbortSignal) {
  const receipt = await api<{ id: string }>(draftApi(id) + '/publish', { body: {}, signal });
  if (!receipt.id) throw new ApiError(502, 'Нет подтверждения публикации.');
  return receipt.id;
}
export async function withdrawAiWorld(id: string, signal: AbortSignal) {
  await api(publicApi(id), { method: 'DELETE', signal });
}
