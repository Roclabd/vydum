import { api } from '../api.ts';

type OwnedQuest = { id: string; title: string; currentIndex: number; completed: boolean };

export function decodeOwnedQuests(value: unknown): OwnedQuest[] {
  if (!value || typeof value !== 'object' || !('quests' in value) ||
      !Array.isArray(value.quests) || value.quests.length > 30) return [];
  const seen = new Set<string>();
  const result: OwnedQuest[] = [];
  for (const item of value.quests) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || seen.has(item.id) ||
        !/^[a-f0-9-]{36}$/i.test(item.id) || typeof item.title !== 'string' || !item.title.trim() ||
        item.title.length > 100 || !Number.isInteger(item.currentIndex) || item.currentIndex < 0 ||
        item.currentIndex > 2 || typeof item.completed !== 'boolean') continue;
    seen.add(item.id);
    result.push({ id: item.id, title: item.title, currentIndex: item.currentIndex, completed: item.completed });
  }
  return result;
}

export async function getOwnedQuests(signal: AbortSignal) {
  return decodeOwnedQuests(await api<unknown>('/quests', { method: 'GET', signal }));
}
