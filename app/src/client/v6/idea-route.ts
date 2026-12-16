import { starterCardFromText } from '../../shared/v6/starter-card-list.ts';
import { ApiError } from '../api.ts';
import { puzzleMatches } from '../../shared/mechanics/puzzles.ts';
import { wantsSpace } from '../../shared/space-gen.ts';

export const aiRequestMs = 9_300;
export const ideaDeadlineMs = 11_800; // Leave 2.5 s for the template, then 200 ms to mount.

const normalize = (text: string) => text.normalize('NFC').trim().toLowerCase().replace(/ё/gu, 'е')
  .replace(/\s+/gu, ' ').replace(/[.!?…]+$/u, '').trimEnd();

// The old delivery button's full wording would otherwise ask a clarification.
export const deliveryExample = 'Дракон развозит мороженое между островами и замораживает воду, когда съедает порцию';
export const cafeRequest = (text: string) => normalize(text) === normalize(deliveryExample)
  ? { choiceId: 'action:frozen-cafe' } : { text };

// Exact aliases only: a child adding another rule must still reach the model.
const cafes = new Set([
  'Дракон развозит мороженое по островам',
  'Дракон развозит мороженое по островам и замораживает воду',
  deliveryExample,
  'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.',
].map(normalize));

// A car race is not a reskin of a collection task. Match the explicit genre, not
// a car mentioned as an object, a character chasing something, or a negation.
export function requestsCarRace(text: string) {
  return /^(?:(?:я )?хочу (?:играть в |поиграть в |участвовать в |устроить |сделать |создать )?|(?:сделай|создай|придумай)(?: мне)? |игра про )?(?:автогонки|гонк(?:и|у|ах) (?:с|на|для) (?:машин(?:ками|ках|ок|ах|ами|е)|автомобил(?:ях|ями|ей)))$/u.test(normalize(text));
}

// Narrow bridges to two existing, independently checked mechanics. They must
// not consume extra conditions, counts, or multiple actions as mere decoration.
export function provenIdeaFamily(text: string): 'lights' | 'island-mail' | undefined {
  const idea=normalize(text);
  if (!idea || /\d|(?:^| )не |(?:^| )(?:если|когда|только|сначала|потом|после|две|три|четыре|пять)(?: |$)/u.test(idea)) return;
  if (/^(?:(?:я )?хочу )?(?:(?:включ|зажг|зажеч)[\p{L}]* все (?:ламп|фонар)[\p{L}]*[.!]?\s*кнопк[\p{L}]* переключа[\p{L}]* свет(?: в разных окнах)?)$/u.test(idea)) {
    const matches=puzzleMatches(text);
    if(matches.length===1 && matches[0].id==='turn-light') return 'lights';
  }
  if (/^(?:(?:я )?хочу )?(?:достав|развоз|отвоз)[\p{L}]* (?:письм|почт)[\p{L}]* (?:на|по) (?:движущ|дрейфующ|плывущ)[\p{L}]* остров[\p{L}]*$/u.test(idea) && wantsSpace(text))
    return 'island-mail';
}

type Flags = { aiWorld?: boolean; aiWorldLibrary?: boolean; quests?: boolean; versions?: number[] };
export function ideaRoute(text: string, flags: Flags = {}) {
  if (requestsCarRace(text)) return 'unsupported-car-race';
  // Without any v3 capability, keep the old local route and its recovery controls.
  if (!flags.aiWorld && !flags.aiWorldLibrary && !flags.quests) return 'catalogue';
  if (cafes.has(normalize(text)) && flags.versions?.includes(6)) return 'cafe';
  if (starterCardFromText(text)) return 'catalogue';
  if (flags.aiWorld) return 'single';
  if ((flags.quests || flags.aiWorldLibrary) && flags.versions?.includes(6)) return 'template';
  return 'catalogue';
}

// A rejected idea, moderation block or session failure is not a request for a substitute.
export function blocksTemplate(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 ||
    (error.status === 422 && error.code !== 'ai_world_unverified'));
}

// import() cannot be aborted; never await a late chunk past the same clock as fetch.
export async function withinDeadline<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  let stop: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
  });
  try { return await Promise.race([work(), aborted]); }
  finally { signal.removeEventListener('abort', stop); }
}
