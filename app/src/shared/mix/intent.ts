// Разбор детской фразы на замысел (OPUS.md §2) и выбор проверенной игры из каталога mix1.
// Без модели и без исполнения ответов: только словарь, отрицания и устойчивое ранжирование.
// Фраза не сохраняется; наружу уходят только отдельные слова-основания (because) для объяснения ребёнку.
import { catalogMix1 } from './data/catalog.mix1.ts';
import { ALLOWED, LAWS, MODE_TITLES, PROPERTY_INFO, type CatalogRow, type Hero, type Mode, type Property } from './rules.ts';

export type Part = 'hero' | 'action' | 'rule' | 'condition' | 'goal' | 'world' | 'detail' | 'missing' | 'unsupported';
export interface Because { word: string; part: Part; effect: string }

export interface Intent {
  hero: Hero | null;
  /** Слово героя как в фразе. */
  heroWord: string | null;
  /** Слова героя как их сказал ребёнок («ленивый дракон»), если они стоят рядом в начале. */
  heroPhrase: string | null;
  /** Деталь, важная автору (прилагательное у героя). */
  detail: string | null;
  /** Действия по убыванию силы: какие режимы названы. */
  actions: { mode: Mode; weight: number; word: string; at: number }[];
  /** Режимы, названные с отрицанием («не прыгает»). */
  denied: Mode[];
  wanted: { property: Property; word: string }[];
  deniedProps: Property[];
  /** Подсказки второго закона по режимам: [индекс закона, слово]. */
  lawHints: Partial<Record<Mode, [0 | 1, string]>>;
  goal: { kind: 'stars' | 'moon'; word: string } | null;
  unsupported: string[];
}

export interface Candidate {
  row: CatalogRow;
  index: number;
  law: 0 | 1;
  score: [number, number, number];
  covered: Property[];
  missing: Property[];
}

// ---------- нормализация ----------

/** Нормализация слова: ё→е, без ь/ъ, типовые ошибки диктовки (пчолы, тушыт). */
export function norm(word: string): string {
  return word.toLowerCase().replaceAll('ё', 'е').replace(/[ьъ]/g, '')
    .replace(/([чшщж])о/g, '$1е').replace(/([жшц])ы/g, '$1и');
}

interface Token { raw: string; n: string; negated: boolean; clause: number }

const NEGATORS = new Set(['не', 'нельзя', 'без', 'ни']);
// Слова, через которые отрицание «перешагивает» к смысловому слову.
const SKIP = new Set(['должен', 'должна', 'должно', 'должны', 'может', 'могут', 'будет', 'будут', 'хочет', 'хочу', 'надо', 'нужно',
  'меня', 'его', 'ее', 'их', 'ему', 'ей', 'им', 'мне', 'он', 'она', 'оно', 'они', 'я', 'ты', 'мы', 'вы', 'то', 'так', 'же', 'бы',
  'очень', 'совсем', 'никогда', 'уже', 'там', 'тут', 'сам', 'сама']);

export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let clause = 0;
  let pending = false;
  for (const m of text.slice(0, 280).matchAll(/[\p{L}]+|[,.!?;:—]/gu)) {
    const raw = m[0];
    if (!/\p{L}/u.test(raw)) {
      clause++;
      pending = false;
      continue;
    }
    const n = norm(raw);
    if (n === 'но' || n === 'а' || n === 'зато') {
      clause++;
      pending = false;
    }
    if (NEGATORS.has(n)) {
      pending = true;
      continue;
    }
    const negated = pending;
    if (!SKIP.has(n)) pending = false;
    tokens.push({ raw, n, negated: negated && !SKIP.has(n), clause });
  }
  return tokens;
}

// ---------- словарь ----------
// Основа «=xxx» — точное совпадение слова; иначе — префикс. exclude — префиксы-исключения.
export interface Entry { stems: string[]; exclude?: string[]; weight?: number }

const HERO_LEX: Record<Hero, Entry> = {
  cat: { stems: ['кот', 'кош', 'киск'], exclude: ['котор', 'котл', 'кошмар', 'кошел'] },
  dragon: { stems: ['дракон', 'дракош', 'драконч'] },
  rabbit: { stems: ['зай', 'зайч', 'кролик', 'крол'], exclude: ['займ', 'зайт', 'зайд'] },
  penguin: { stems: ['пингв'] },
  ghost: { stems: ['привиден', 'призрак', 'привидешк'] },
  fox: { stems: ['лис'], exclude: ['лист', 'лиш'] },
  robot: { stems: ['робот'] },
  hamster: { stems: ['хомя', 'хомк', 'хомяч'] },
  frog: { stems: ['лягуш', 'жаб', 'квакуш'], exclude: ['жабр'] },
  unicorn: { stems: ['единорог'] },
};

const ACTION_LEX: Record<Mode, Entry[]> = {
  rain: [{ stems: ['туш', 'пожар', '=огон', 'огнем', 'огня', 'залив', 'дожд', 'ливен', 'ливн', 'брызг'], exclude: ['тушк', 'тушенк'] },
    { stems: ['полив', 'гаси', 'вод'], exclude: ['водит', 'водя'], weight: 1 }],
  slide: [{ stems: ['скольз', 'катаетс', 'катаюс', 'кататьс', 'катитс', 'катит', 'горк', 'санк', 'санях', 'лыж'] }],
  walk: [{ stems: ['прыг', 'прыж', 'скач', 'скак', 'перепрыг'] }, { stems: ['шага', 'шаг', 'идет', 'ходит'], weight: 1 }],
  duo: [{ stems: ['вдвоем', 'напарник', 'близнец', 'вместе', 'дружок', 'дуэт'] },
    { stems: ['друг', 'брат', 'сестр', '=пара', '=парой'], exclude: ['другой', 'другое', 'другая', 'других', 'другим', 'другие', 'другую'], weight: 1 }],
  echo: [{ stems: ['=тен', '=тени', '=теню', '=теней', 'тенюшк', 'эхо', 'отражени', 'повторяшк'] }],
  snake: [{ stems: ['змей', 'змея', 'змеи', 'змейк', 'змею', 'хвост', 'ползет', 'ползает', 'ползти', 'ползу', 'червяк', 'червяч', 'гусениц'] }],
  gravity: [{ stems: ['гравитац', 'потолок', 'потолк', 'переворач', 'переверн', 'невесом', 'падает', 'падают', 'падать'] }],
  crate: [{ stems: ['ящик', 'коробк', 'посылк', 'груз', 'толка', 'двигает', 'доставк', 'доставля', 'тащ', 'тянет', 'тянуть', 'тяну'] }],
  inertia: [{ stems: ['ракет', 'разгон', 'скорост', 'инерц'] }, { stems: ['лети', 'летит', 'летать', 'летает', 'полет'], weight: 1 }],
  rover: [{ stems: ['луноход', 'машин', 'руль', 'рулит', 'едет', 'ехать', 'колес'] }],
  blink: [{ stems: ['ритм', 'танц', 'черед', 'пляс'] }],
  boomerang: [{ stems: ['бумеранг', 'броса', 'кида', 'брось', 'кинь'] }],
  drill: [{ stems: ['=бур', 'бурит', 'бурав', 'бури', 'копает', 'копать', 'копа', 'землекоп', 'крот', 'тоннел', 'подзем', 'рыть', 'роет'], exclude: ['буря', 'бурн', 'бурат', 'копейк', 'копил'] }],
  wind: [{ stems: ['ветер', 'ветр', 'парус', 'сдува', 'дует', 'ураган'], exclude: ['ветрин', 'ветрян'] }],
  knight: [{ stems: ['шахмат', 'конем', '=кон', '=коня', 'буквой'] }],
  web: [{ stems: ['паук', 'паучок', 'паучк', 'паутин', 'нитк', '=нити', 'нитям', 'нитя'] }],
  lights: [{ stems: ['ламп', 'ночник', 'фонар', 'огоньк', 'выключ', 'гирлянд'] }, { stems: ['свет', 'гаси', 'темн'], exclude: ['светофор'], weight: 1 }],
  beam: [{ stems: ['луч', 'лазер', 'зеркал'], exclude: ['лучш', 'лучи'] }],
  flood: [{ stems: ['сад', 'цвет', 'растени', 'выращ', 'сажа', 'клумб', 'грядк'], exclude: ['садит', 'садя', 'сади', 'цветн'] }],
  stack: [{ stems: ['желе', 'желейк', 'стопк', 'кубик', 'складыв', 'башн', 'уклады'] }],
};

const PROP_LEX: Record<Property, Entry> = {
  moon: { stems: ['лун', 'месяц'], exclude: ['луноход', 'лунк'] },
  portal: { stems: ['портал', 'телепорт', 'воронк', 'дыр'] },
  key: { stems: ['ключ', 'замок', 'замк', 'двер'] },
  growth: { stems: ['гриб', 'выраст', 'растет', 'огромн', 'великан', 'сил'], exclude: ['силуэт'] },
  ice: { stems: ['льдин', '=лед', 'льда', 'льду', 'ледян', 'хрупк', 'ломает', 'трещ', 'тонк'] },
  spring: { stems: ['пружин', 'батут', 'отскок', 'подбрас', 'отскакив'] },
  magnet: { stems: ['магнит', 'притяг'] },
  relay: { stems: ['ведр', 'цепн', 'цепоч', 'разом', 'ленив', '=лен', 'лентя', 'ленит'] },
  armor: { stems: ['вулкан', 'дважды', 'крепк', 'упрям'] },
  safe: { stems: ['пчел', 'намоч', '=спит', 'спящ', 'разбуд', 'осторож', 'боит', 'боя', 'задень', 'задет', 'трога'] },
};

// Темы, которых нет ни в одном режиме: честно сообщаем, а не подменяем.
const UNSUPPORTED: Entry = { stems: ['стреля', 'взрыв', 'драт', 'дерет', 'убива', 'меч', 'пушк', 'оруж', 'плава', 'ныря', 'готов', 'рису', 'поет', 'петь'], exclude: ['мечт'] };

const LAW_HINTS: Partial<Record<Mode, RegExp>> = {
  walk: /через (?:одн|клет|кочк|ступ)|перепрыг|далеко|высоко/,
  slide: /коротк|две клет|понемног|медленн|чуть-чуть/,
  duo: /зеркал|наоборот|напротив/,
  rain: /наискос|диагонал|по углам|уголк/,
  echo: /наоборот|обратн|зеркал/,
  snake: /рывок|рывк|быстр/,
  gravity: /вверх|взлет|потол|взмыв/,
  crate: /тян|тащ/,
  inertia: /тормоз|медлен|останов/,
  rover: /лев|назад|задом/,
  blink: /с прыжк|сначала прыж/,
  boomerang: /влево|налево|левой/,
  drill: /веер|широк/,
  wind: /влево|запад|налево/,
  knight: /прям|ладь/,
  web: /угол|уголк|поворот/,
  lights: /угол|уголк/,
  beam: /против/,
  flood: /ввысь|высок|неба|небо|вверх/,
  stack: /слева|сбоку|ряд/,
};

function levenshtein1(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++diff > 1) return false;
  return true;
}

function matchStem(word: string, stem: string, exclude: string[] = []): boolean {
  if (exclude.some((x) => word.startsWith(norm(x)))) return false;
  if (stem.startsWith('=')) return word === norm(stem.slice(1));
  const s = norm(stem);
  if (word.startsWith(s)) return true;
  // Одна опечатка в длинной основе при совпадающем начале (сколзит/скользит, дракн нет — короче).
  return s.length >= 6 && word.length >= s.length && word.slice(0, 2) === s.slice(0, 2) && levenshtein1(word.slice(0, s.length), s);
}

export const matchEntry = (word: string, e: Entry) => e.stems.some((s) => matchStem(word, s, e.exclude));

// ---------- разбор ----------

const ADJECTIVE = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие)$/;
const NOT_DETAIL = new Set(['который', 'которая', 'такой', 'такая', 'мой', 'моя', 'свой', 'своя', 'другой', 'другая', 'какой', 'какая', 'этот']);

export function parseIntent(text: string): Intent {
  const tokens = tokenize(text);
  const normalized = tokens.map((t) => t.n).join(' ');
  const intent: Intent = { hero: null, heroWord: null, heroPhrase: null, detail: null, actions: [], denied: [], wanted: [], deniedProps: [], lawHints: {}, goal: null, unsupported: [] };

  // Герой: первый названный.
  for (const [i, t] of tokens.entries()) {
    const hero = (Object.keys(HERO_LEX) as Hero[]).find((h) => matchEntry(t.n, HERO_LEX[h]));
    if (!hero) continue;
    intent.hero = hero;
    intent.heroWord = t.raw.toLowerCase();
    const prev = tokens[i - 1];
    if (prev && i <= 3 && prev.clause === t.clause && ADJECTIVE.test(prev.n) && !NOT_DETAIL.has(prev.n) && prev.raw.length <= 16) {
      intent.detail = prev.raw.toLowerCase();
      intent.heroPhrase = prev.raw.toLowerCase() + ' ' + t.raw.toLowerCase();
    }
    break;
  }

  const actions = new Map<Mode, { weight: number; word: string; at: number }>();
  for (const [i, t] of tokens.entries()) {
    for (const mode of Object.keys(ACTION_LEX) as Mode[]) {
      const entry = ACTION_LEX[mode].find((e) => matchEntry(t.n, e));
      if (!entry) continue;
      if (t.negated) {
        if (!intent.denied.includes(mode)) intent.denied.push(mode);
        continue;
      }
      const prior = actions.get(mode);
      const weight = (entry.weight ?? 3) + (prior?.weight ?? 0);
      actions.set(mode, { weight, word: prior?.word ?? t.raw, at: prior?.at ?? i });
    }
    for (const property of Object.keys(PROP_LEX) as Property[]) {
      if (!matchEntry(t.n, PROP_LEX[property])) continue;
      // Опасение и запрет — это условие проигрыша, отрицание его не отменяет («не намочи пчёл»).
      if (t.negated && property !== 'safe') {
        if (!intent.deniedProps.includes(property)) intent.deniedProps.push(property);
      } else if (!intent.wanted.some((w) => w.property === property)) {
        intent.wanted.push({ property, word: t.raw });
      }
    }
    if (matchEntry(t.n, UNSUPPORTED) && !intent.unsupported.includes(t.raw)) intent.unsupported.push(t.raw.toLowerCase());
    if (!intent.goal && /^звезд/.test(t.n)) intent.goal = { kind: 'stars', word: t.raw };
  }
  const moon = intent.wanted.find((w) => w.property === 'moon');
  if (moon) intent.goal = { kind: 'moon', word: moon.word };
  for (const mode of intent.denied) actions.delete(mode);
  intent.actions = [...actions].map(([mode, a]) => ({ mode, ...a }))
    .sort((a, b) => b.weight - a.weight || a.at - b.at);

  // Законы. «Не повторяет / не копирует» у тени — второй закон «Наоборот», а не отказ от тени.
  for (const [mode, re] of Object.entries(LAW_HINTS) as [Mode, RegExp][]) {
    const m = normalized.match(re);
    if (!m) continue;
    // Показываем слово ребёнка, а не основу: последнее слово совпадения.
    const last = m[0].trim().split(' ').pop()!;
    const token = tokens.find((t) => t.n.includes(last));
    intent.lawHints[mode] = [1, token?.raw.toLowerCase() ?? last];
  }
  const copy = tokens.find((t) => /^(повтор|копир|следом)/.test(t.n));
  if (copy) intent.lawHints.echo = copy.negated ? [1, 'не ' + copy.raw] : intent.lawHints.echo ?? [0, copy.raw];
  if (copy?.negated && !intent.actions.some((a) => a.mode === 'echo') && intent.actions.length === 0) {
    intent.actions.push({ mode: 'echo', weight: 1, word: copy.raw, at: tokens.indexOf(copy) });
  }
  return intent;
}

// ---------- кандидаты ----------

const HERO_AFFINITY: Partial<Record<Hero, Mode>> = { dragon: 'rain', penguin: 'slide', ghost: 'duo', robot: 'rover', frog: 'walk', rabbit: 'walk', unicorn: 'flood' };

/** Кандидаты из каталога: жёсткий отсев несовместимых, затем порядок «действие и цель → необычное условие → деталь», при равенстве — порядок каталога. */
export function rankCandidates(intent: Intent): Candidate[] {
  const wanted = intent.wanted.map((w) => w.property);
  const out: Candidate[] = [];
  catalogMix1.forEach((row, index) => {
    if (intent.denied.includes(row.mode)) return;
    if (row.mods.some((m) => intent.deniedProps.includes(m))) return;
    const action = intent.actions.find((a) => a.mode === row.mode);
    const covered = row.mods.filter((m) => wanted.includes(m));
    const hint = intent.lawHints[row.mode];
    const law = hint ? hint[0] : 0;
    const tier1 = action ? action.weight * 10 - action.at * 0.01 : 0;
    const tier2 = covered.reduce((n, m) => n + (m === 'safe' || m === 'moon' ? 2 : 1), 0) + (hint ? 0.5 : 0);
    const tier3 = (intent.hero && HERO_AFFINITY[intent.hero] === row.mode ? 1 : 0);
    out.push({ row, index, law, score: [tier1, tier2, tier3], covered, missing: wanted.filter((p) => !row.mods.includes(p)) });
  });
  return out.sort((a, b) => b.score[0] - a.score[0] || b.score[1] - a.score[1] || b.score[2] - a.score[2] || a.index - b.index);
}

/** «Придумай иначе»: тот же герой и замысел (то же сильнейшее действие), другое решение, если оно есть. */
export function pickCandidate(candidates: Candidate[], variant: number): { candidate: Candidate; alternatives: number } {
  const best = candidates[0];
  const sameIntent = candidates.filter((c) => c.score[0] === best.score[0] && (best.score[0] > 0 || c.score[1] === best.score[1]));
  const pool = sameIntent.length > 1 ? sameIntent : candidates.slice(0, Math.min(4, candidates.length));
  return { candidate: pool[variant % pool.length], alternatives: pool.length };
}

/** Объяснение: какое слово что изменило в игре. */
export function explain(intent: Intent, candidate: Candidate): Because[] {
  const out: Because[] = [];
  const mode = candidate.row.mode;
  if (intent.hero && intent.heroWord) out.push({ word: intent.heroWord, part: 'hero', effect: 'герой игры' });
  if (intent.detail) out.push({ word: intent.detail, part: 'detail', effect: 'деталь автора в названии' });
  const action = intent.actions.find((a) => a.mode === mode);
  if (action) out.push({ word: action.word, part: 'action', effect: 'режим «' + MODE_TITLES[mode][0] + '»' });
  const hint = intent.lawHints[mode];
  if (hint && hint[0] === candidate.law) out.push({ word: hint[1].split(' ').pop()!, part: 'rule', effect: 'закон «' + MODE_TITLES[mode][1 + hint[0]] + '»' });
  for (const p of candidate.covered) {
    const w = intent.wanted.find((x) => x.property === p)!;
    const effect = p === 'relay' && /^лен/.test(norm(w.word)) ? 'лень → цепная реакция вёдер экономит ходы' :
      p === 'safe' ? (/^(пчел|намоч)/.test(norm(w.word)) ? 'условие проигрыша: не намочи пчёлку 🐝' : 'условие проигрыша: пчёлку 🐝 задевать нельзя') :
        PROPERTY_INFO[p][1];
    out.push({ word: w.word.toLowerCase(), part: p === 'safe' ? 'condition' : p === 'moon' ? 'goal' : 'world', effect });
  }
  for (const p of candidate.missing) {
    const w = intent.wanted.find((x) => x.property === p)!;
    out.push({ word: w.word, part: 'missing', effect: ALLOWED[mode].includes(p) ? 'не вошло в это сочетание' : 'в режиме «' + MODE_TITLES[mode][0] + '» такого нет' });
  }
  for (const word of intent.unsupported) out.push({ word, part: 'unsupported', effect: 'такого действия в играх пока нет' });
  return out.filter((b) => b.word.length <= 24).slice(0, 6);
}

export const lawId = (mode: Mode, law: 0 | 1) => LAWS[mode][law];
