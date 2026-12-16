// Покрытие замысла реестром движков (TIM-STUDIO-200 §3, §3.3). Одна игра — один движок, поэтому замысел покрыт,
// если ОДИН движок выполняет все обязательные действия и названные способы движения. Сверх того ищутся глаголы,
// которых не узнал ни один разборщик («помоги ничего не перепутать», «читаю письмо»): их потеря — тоже потеря
// обязательного действия, и автоматически принять такую игру нельзя (будет подмена).
// Вывод для владельца — одни идентификаторы и причины; слова ребёнка остаются в памяти запроса.
import { ENGINES, sameMeaning, type EngineId, type MeaningId } from './engines.ts';
import { ideaFromText, type Idea } from './idea.ts';
import { tokenize } from './mix/intent.ts';
import { mechVerb } from './mechanics/phrase.ts';

/** Порядок предпочтения при равном покрытии: от узкого движка к общему. */
export const ENGINE_ORDER: readonly EngineId[] = ['activity', 'space', 'v6', 'mech', 'act', 'core', 'mix', 'world3d', 'arcade'];

export interface Coverage {
  /** Движок, который выполняет больше всего обязательного; null — ничего не узнано. */
  engine: EngineId | null;
  /** Обязательные действия и движения, которые движок выполняет. */
  covered: MeaningId[];
  /** Узнанные, но не выполнимые этим движком (другой движок их умеет, а вместе — нет). */
  lost: MeaningId[];
  /** Глаголы-действия, которых не узнал ни один разборщик: смысл неизвестен. Только для текущего запроса. */
  unknown: string[];
  /** Условие («если», «когда», «только») без узнанного правила. */
  condition: boolean;
  /** Причины пробелов для владельца (без слов ребёнка, кроме неизвестных глаголов в памяти запроса). */
  gaps: string[];
  /** Можно принять без вопроса: есть что делать, ничего не потеряно, запреты не нарушены движком. */
  full: boolean;
}

const can = (engine: EngineId, id: MeaningId) => ENGINES[engine].meanings.some((m) => sameMeaning(m, id));

// Формы глагола с высокой точностью: инфинитив, «-аю/-яю/-ею/-ою», «-ает/-ают…», возвратные, прошедшее «-ала/-или».
// Существительные на «-ать/-еть/-уть» («кровать», «сеть», «путь») отсечены списком ниже.
const VERB = /^[а-я]{2,}(?:ать|ять|еть|ить|уть|ыть|ти|чь|аю|яю|ею|ою|ает|яет|еет|ует|ают|яют|еют|уют|ится|ется|ются|ятся|утся|атся|аться|яться|еться|иться|ила|ала|яла|ела|или|али|яли|ели|ались|ились)$/;
/** Служебные и модальные глаголы, движение пешком (его умеет любой движок) и существительные с глагольным окончанием. */
const NOT_ACTION = /^(?:хоч|хотел|хоти|могу|може|мож|надо|нужн|помог|помоч|помож|сдела|дела|игра|поигра|сыгра|играт|давай|пуст|быть|буд|был|стат|стал|стан|знат|зна|дума|подума|вид|увид|смотр|посмотр|понят|поня|получ|начат|начин|начн|законч|умет|уме|люб|нрав|каза|жит|жив|ид|ход|пойт|шл|шел|бега|бежа|гуля|ехат|еха|езд|кровать|сеть|путь|суть|печать|мать|тетрад|свою|мою|твою|кто|себ|есть|ест|стоя|сид|лежа|остава|остат|остал|оказ|случа|пыта|стара|постара|учит|научи|чтоб|поня|говор|сказ|расскаж|прос|спрос|ответ|ждать|жда|подожд|прийт|приход|приш|уход|уйт|дойт|добра|успе|быва|выигра|проигра|побеж|победи|пройт|проход)/;

// Повелительное наклонение в начале предложения («Налей воду», «Собери песню», «Найди место»). Только в начале:
// внутри фразы «-и/-ей» чаще у существительных («гостей», «тени»). Частые существительные во множественном числе
// в начале фразы отсечены списком.
const IMPERATIVE = /^[а-я]{3,}(?:ай|яй|ей|уй|ери|ади|оди|еди|йди|зди|ини|яни|ени|ели|оли|ули|ыли|ави|ови|ыби|епи|упи|ути|ати|ети|ити)$/;
const PLURAL_NOUN = /^(?:дети|люди|тени|двери|сети|кости|гости|ноли|пули|мои|твои|свои|сестры|деньги|соседи|медведи|лебеди|лошади|гвозди|площади|тетради|тети|пути)$/;

/** Отрицания разборщик не считает словами (mix/intent.ts, NEGATORS): номера слов должны совпасть. */
const NEGATORS_SKIP = new Set(['не', 'нельзя', 'без', 'ни']);

/**
 * Слово само даёт смысл. Подсказка закона mix («тяни» — закон ящиков) считается, только если во всей фразе есть сам
 * режим: «натяни пружину» без ящиков — не правило, а неизвестное действие.
 */
const hasMeaning = (part: Idea, whole: Idea) =>
  part.actions.length > 0 || part.moves.length > 0 || part.forbidden.length > 0 ||
  part.rules.some((r) => !r.id.endsWith('-law') || whole.actions.some((a) => a.id === 'mix:' + r.id.slice(5, -4)));

/**
 * Глаголы-действия фразы, которых не узнал ни один разборщик. Глагол узнан, если он глагол сборщика, сам даёт смысл
 * или вместе с тремя следующими словами даёт смысл, которого без него нет.
 */
export function unknownVerbs(text: string, idea: Idea): string[] {
  const linked = new Set<number>();
  for (const a of [...idea.actions, ...idea.moves, ...idea.forbidden, ...idea.rules]) if (a.link && a.link.at >= 0) linked.add(a.link.at);
  const tokens = tokenize(text);
  // Начало предложения: первое слово фразы и слово после точки, «!», «?» или двоеточия.
  const starts = new Set<number>([0]);
  let k = 0;
  for (const m of text.slice(0, 280).matchAll(/[\p{L}]+|[.!?:]/gu)) {
    if (/\p{L}/u.test(m[0])) { if (NEGATORS_SKIP.has(m[0].toLowerCase())) continue; k++; } else starts.add(k);
  }
  const out: string[] = [];
  tokens.forEach((t, i) => {
    const w = t.raw.toLowerCase().replace(/ё/g, 'е');
    const verb = VERB.test(w) || (starts.has(i) && IMPERATIVE.test(w) && !PLURAL_NOUN.test(w));
    if (linked.has(i) || w.length < 4 || !verb || NOT_ACTION.test(w) || out.includes(w)) return;
    if (mechVerb(w) || hasMeaning(ideaFromText(t.raw), idea)) return;
    // Глагол со своими словами («переключать течения»): смысл появляется только вместе с глаголом.
    const near = tokens.slice(i + 1, i + 4).map((x) => x.raw).join(' ');
    const before = new Set(ideaFromText(near).actions.map((a) => a.id));
    if (ideaFromText(t.raw + ' ' + near).actions.some((a) => !before.has(a.id))) return;
    out.push(w);
  });
  return out;
}

const CONDITION = /(?<![а-я])(если|когда|пока|только|вместо|сначала|потом)(?![а-я])/;
/** Границы отдельных пожеланий: знаки и союзы между частями фразы. */
const CHUNKS = /[,;.!?—:]+|\s+(?:и|а|но|зато|потом|затем|ещё|еще|а ещё|а еще)\s+/i;

/**
 * Части замысла — отдельные пожелания. Разборщики движков читают одно пожелание по-своему (дождь у облачка — и
 * «Ливень» mix, и мир v6): это варианты одной части. Отдельные части дают разные куски фразы («готовлю мороженое
 * и строю мост»). Одна игра выполняет одну часть и все названные способы движения.
 */
export function ideaParts(text: string, idea: Idea): MeaningId[][] {
  const required = idea.actions.filter((a) => a.required).map((a) => a.id);
  if (!required.length) return [];
  const chunks = text.split(CHUNKS).map((c) => c.trim()).filter(Boolean);
  const parts: MeaningId[][] = [];
  if (chunks.length > 1) {
    for (const chunk of chunks) {
      const ids = ideaFromText(chunk).actions.filter((a) => a.required).map((a) => a.id);
      if (ids.length) parts.push([...new Set(ids)]);
    }
  }
  // Склеить части с общим смыслом (тот же смысл или синоним другого движка).
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (parts[i].some((a) => parts[j].some((b) => sameMeaning(a, b)))) { parts[i] = [...new Set([...parts[i], ...parts[j]])]; parts.splice(j, 1); j = i; }
    }
  }
  // Смыслы, узнанные только по всей фразе (нужен контекст из соседней части), — варианты первой части.
  const rest = required.filter((id) => !parts.some((p) => p.includes(id)));
  if (rest.length) { if (parts.length) parts[0].push(...rest); else parts.push(rest); }
  return parts;
}

/** Покрытие замысла одним движком реестра. */
export function coverIdea(text: string, idea: Idea = ideaFromText(text), parts = ideaParts(text, idea)): Coverage {
  const moves = idea.moves.map((m) => m.id);
  const named = idea.actions.map((a) => a.id);
  let engine: EngineId | null = null;
  let best: readonly number[] = [-1, -1, -1];
  let pick: MeaningId[] | null = null;
  for (const e of ENGINE_ORDER) {
    // Лучшая часть для движка: сначала точное совпадение смысла, затем синоним.
    const options = parts.filter((p) => p.some((id) => can(e, id)));
    const exact = options.find((p) => p.some((id) => ENGINES[e].meanings.includes(id)));
    const part = exact ?? options[0] ?? null;
    const score = [(part ? 1 : 0) + moves.filter((m) => can(e, m)).length, exact ? 1 : 0, named.filter((id) => can(e, id)).length];
    if (score[0] > best[0] || (score[0] === best[0] && (score[1] > best[1] || (score[1] === best[1] && score[2] > best[2])))) {
      engine = e; best = score; pick = part;
    }
  }
  if (best[0] <= 0 && best[2] <= 0) { engine = null; pick = null; }
  const covered = [...(pick ?? []).filter((id) => can(engine!, id)), ...(engine ? moves.filter((m) => can(engine!, m)) : [])];
  const lost = [...parts.filter((p) => p !== pick).map((p) => p[0]), ...moves.filter((m) => !covered.includes(m))];
  const unknown = unknownVerbs(text, idea);
  const t = text.toLowerCase().replace(/ё/g, 'е');
  const condition = CONDITION.test(t) && idea.rules.length === 0;
  const gaps: string[] = [];
  if (!engine) gaps.push('Нет действия ни в одном движке');
  if (lost.length) gaps.push('Ещё действие: ' + lost.join(', '));
  if (unknown.length) gaps.push('Другое занятие: ' + unknown.join(', '));
  if (condition) gaps.push('Связанные условия');
  // Принять без вопроса можно, только если выполнена хоть одна обязательная часть: тема без действия («кафе») —
  // не замысел, а декорация.
  return { engine, covered, lost, unknown, condition, gaps, full: !!engine && !!pick && !lost.length && !unknown.length };
}

/** Для журнала владельца: без слов ребёнка. */
export function summarizeCoverage(c: Coverage) {
  return { engine: c.engine, covered: c.covered, lost: c.lost, unknown: c.unknown.length, condition: c.condition, full: c.full };
}
