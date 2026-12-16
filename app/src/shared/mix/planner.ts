// Локальный подбор режима по детской фразе (без модели). Перенос mix20/planner.js.
// Подбор по ключевым словам приблизителен: при fallback/missing клиенту стоит предложить уточнение.
import { catalogMix1 } from './data/catalog.mix1.ts';
import { EXTRA_MODES, EXTRA_SPECS, HEROES, MODES, MODE_TITLES, type Hero, type Mode, type Property } from './rules.ts';

const TAGS: Partial<Record<Property, RegExp>> = {
  moon: /лун[аыуе]|месяц/, portal: /портал|воронк|телепорт/, key: /ключ|замок|замк/, growth: /гриб|вырасти|раст[её]т|огром|камн/,
  ice: /льдин|хруп|лома|трещ/, spring: /пружин|батут|отскок/, magnet: /магнит|притяг/, relay: /ведр|вёдр|цепн/, armor: /вулкан|дважды/,
  safe: /пч[её]л|не намоч/,
};
const VERBS: Partial<Record<Mode, RegExp>> = {
  rain: /туш|огон|пожар|дожд|ливень|залить/, duo: /напарник|дуэт|двое|два|пара|вместе|брат|друг|двух|зеркал|близнец/,
  walk: /прыг|прыж|шага|скач/, slide: /скольз|скольж|ката|горк|ледян|л[её]д/,
};
const HERO_WORDS: Record<Hero, RegExp> = {
  cat: /кот|кошк/, dragon: /дракон/, rabbit: /зай|крол/, penguin: /пингвин/, ghost: /привид|призрак/, fox: /лис/,
  robot: /робот/, hamster: /хом/, frog: /лягуш/, unicorn: /единорог/,
};
const RULES: Partial<Record<Mode, RegExp>> = { rain: /диагонал|наискос/, walk: /перепрыг|через клет|прыж/, slide: /две клет|коротк/, duo: /зеркал|наоборот/ };
const CUSTOM: Partial<Record<Mode, RegExp>> = {};
for (const m of EXTRA_MODES) {
  const spec = EXTRA_SPECS[m];
  CUSTOM[m] = new RegExp(spec[0].toLowerCase() + '|' + spec[6]);
  RULES[m] = new RegExp(spec[7]);
}

const matching = <K extends string>(dict: Partial<Record<K, RegExp>>, text: string) =>
  (Object.keys(dict) as K[]).filter((k) => dict[k]!.test(text));

export interface Suggestion {
  hero: Hero;
  mode: Mode;
  mods: [Property, Property];
  law: 0 | 1;
  seedIndex: number;
  /** Свойства, которые ребёнок назвал, но которых нет в выбранном сочетании. */
  missing: Property[];
  /** Нет узнанного героя или действия: показать ребёнку варианты. */
  fallback: boolean;
}

export function suggest(input: string, variant = 0): Suggestion {
  const text = input.toLowerCase().trim().slice(0, 280);
  const actors = matching(HERO_WORDS, text), wanted = matching(TAGS, text), acts = matching({ ...CUSTOM, ...VERBS }, text);
  const hero: Hero = actors[0] ?? 'cat';
  const base: Mode = MODES.find((m) => MODE_TITLES[m][0].toLowerCase() === text) ?? acts[0]
    ?? ({ dragon: 'rain', penguin: 'slide', ghost: 'duo' } as Partial<Record<Hero, Mode>>)[hero] ?? 'walk';
  const rank = catalogMix1
    .map(({ mode, mods }, recipe) => ({ recipe, score: (base === mode ? (acts.length ? 12 : 2) : 0) + mods.reduce((n, m) => n + (wanted.includes(m) ? 5 : 0), 0) }))
    .sort((a, b) => b.score - a.score);
  const pool = rank.filter((r) => r.score === rank[0].score);
  const hash = Array.from(text).reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 0);
  const row = catalogMix1[pool[(hash + variant) % pool.length].recipe];
  const law = (RULES[row.mode]!.test(text) ? 1 : 0) as 0 | 1;
  return {
    hero, mode: row.mode, mods: [...row.mods], law,
    seedIndex: (hash + variant) % row.seeds.length,
    missing: wanted.filter((m) => !row.mods.includes(m)),
    fallback: !actors.length || (!acts.length && !wanted.length),
  };
}

/** Свойства, которые названы во фразе (для честного списка «не вошло»). */
export const wantedProperties = (input: string): Property[] => matching(TAGS, input.toLowerCase().slice(0, 280));

export const knownHero = (value: unknown): value is Hero => typeof value === 'string' && (HEROES as readonly string[]).includes(value);
