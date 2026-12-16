import type { Space } from './space.ts';

// A place or object with a 3D/flight theme is not itself a request for a
// spatial game. These are positive requirements, not a general intent parser.
const quoted = /«[^»]*»|“[^”]*”|„[^“”]*[“”]|"[^"\n]*"|'[^'\n]*'/gu;
const naming = /(?:^|[^\p{L}])(?:назови|назван\p{L}*|название|называется|заголов\p{L}*)[^.!?;\n]*/gu;
const clauses = (text: string) => text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е')
  .replace(quoted, ' ').replace(naming, ' ').split(/[.!?;\n]/u);
const negated = (before: string, after: string) =>
  /(?:^|[^\p{L}])(?:не|нельзя|без)\s+(?:(?:хочу|хочется|надо|нужно|нужна|нужен|делай|делать|сделай|игр\p{L}*|мир|мне|показывай|чтобы|была|был|будет|в|формате)[\s,]+){0,7}$/u.test(before) ||
  /^\s*(?:не\s+(?:надо|нужно|нужен|нужна|нужно|хочу|используй)|исключен)/u.test(after);

const dimension = /(?<![\p{L}\p{N}])(?:3\s*[-‐‑–]?\s*[dд]|трехмерн\p{L}*)(?![\p{L}\p{N}])/gu;
const formatBefore = /(?:^|[^\p{L}])(?:в(?:\s+(?:формате|режиме))?|формат|режим)\s*$/u;
const gameBefore = /(?:^|[^\p{L}])(?:игр\p{L}*|мир\p{L}*|сцен\p{L}*)\s+(?:был[аио]?\s+|будет\s+)?$/u;
const requestBefore = /(?:^|[^\p{L}])(?:хочу|хочется|давай|сделай|создай|придумай|сгенерируй|нужно|нужна|нужен)(?:\s+мне)?\s+$/u;
const sceneAfter = /^(?:\s*[-‐‑–]\s*|\s+)(?:игр\p{L}*|мир\p{L}*|сцен\p{L}*|песочниц\p{L}*|лабиринт\p{L}*|доставк\p{L}*|гонк\p{L}*|приключени\p{L}*)(?!\p{L})/u;

export function requestsThreeDimensions(text: string): boolean {
  return clauses(text).some(clause => [...clause.matchAll(dimension)].some(match => {
    const before = clause.slice(0, match.index), after = clause.slice(match.index + match[0].length);
    if (negated(before, after)) return false;
    return formatBefore.test(before) || gameBefore.test(before) || sceneAfter.test(after) ||
      ((!before.trim() || requestBefore.test(before)) && /^(?:\s*(?:,|$)|\s+(?:с|про|где|чтобы|на)(?!\p{L}))/u.test(after));
  }));
}

const fly = /(?<!\p{L})(?:лет(?:ать|аю|аешь|ает|аем|ают|ай|еть|и|ит|им|ят)|леч(?:у|ешь|ет|ем|ете)|полеч(?:у|ишь|ит|им|ите)|полет(?:еть|и|им|ят)|перелет(?:ать|еть|аю|ает|и|им)|перелеч(?:у|ешь|ет|им)|взлет(?:ать|еть|аю|ает|и|им)|облет(?:ать|еть|аю|ает|и|им)|облечу|в\s+полете)(?!\p{L})/gu;
const deliver = /(?<!\p{L})(?:достав(?:ить|лять|ляю|ляет|ляй|лю|ь|им|ите|ит|ят|лены)|разво[зж](?:ить|у|ит|ят|и|им)|развез(?:ти|у|ет|ем|и|ут)|разнос(?:ить|ит|ят|и)|разнош(?:у|ют)|разнес(?:ти|у|и|ет)|отве[зс](?:ти|у|и|ет)|отнес(?:ти|у|и|ет)|отвожу|несу|везу)(?!\p{L})/gu;
const hasPositive = (input: string[], rule: RegExp) => input.some(clause =>
  [...clause.matchAll(rule)].some(m => !negated(clause.slice(0, m.index), clause.slice(m.index + m[0].length))));

export function requestsFlightDelivery(text: string): boolean {
  const input = clauses(text);
  return hasPositive(input, fly) && hasPositive(input, deliver);
}

export type SpatialMismatch = 'three-dimensions' | 'flight-delivery';

// A passed flat proof, or a label such as `world.dim: '3d'` on a legacy
// tile board, does not render a spatial scene. Only a parsed Space passed by
// the caller represents this app's spatial execution path.
export function spatialMismatch(text: string, space?: Space): SpatialMismatch | undefined {
  if (requestsFlightDelivery(text) && (!space || space.move !== 'fly' || !space.jobs.includes('deliver')))
    return 'flight-delivery';
  if (requestsThreeDimensions(text) && !space) return 'three-dimensions';
}
