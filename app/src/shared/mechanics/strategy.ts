// Три стратегии выбора механик по фразе (TIM-150, «Генерация и модели») для игр из общих компонентов.
// - economy: только словарь библиотеки, без обращений к модели;
// - creative: замысел разбирает модель (через общий интерфейс провайдера), ответ проверяется схемой, при браке —
//   повтор в пределах лимита, затем резерв из библиотеки (если владелец его включил);
// - auto: сначала библиотека и оценка покрытия; если по признакам фразы ключевое действие или правило потеряно —
//   расширенное планирование моделью. Причина выбора сохраняется для владельца.
// Модель никогда не присылает компоненты, правила или код: только значения из закрытых списков (Spec). План
// строит общий planFor, а игру — compose и проверка сервера. Поэтому стратегии отличаются только разбором фразы.
import { z } from 'zod';
import { coverIdea, summarizeCoverage, type Coverage } from '../coverage.ts';
import type { Plan } from './compose.ts';
import {
  ACTIONS, AVAILABLE, ICE_WORDS, OTHER_ACTIVITY, MELT_WORDS, RULE_WISHES, SERVE_THEMES, SUN_WORDS, FREEZE_WORDS, norm, planFor, specFromWords,
  type ActionId, type RuleWish, type Spec,
} from './phrase.ts';

export const STRATEGIES = ['economy', 'auto', 'creative'] as const;
export type StrategyId = (typeof STRATEGIES)[number];

/** Ответ модели: только закрытые списки. action null — модель честно не нашла действия в библиотеке. */
export const modelSpecSchema = z.strictObject({
  action: z.enum(ACTIONS as [ActionId, ...ActionId[]]).nullable(),
  theme: z.enum(SERVE_THEMES as [Spec['theme'] & string, ...(Spec['theme'] & string)[]]).optional(),
  rules: z.array(z.enum(RULE_WISHES as [RuleWish, ...RuleWish[]])).max(RULE_WISHES.length),
});
export type ModelSpec = z.infer<typeof modelSpecSchema>;

/** Что получает модель: фраза и описание библиотеки (без кода и без данных ребёнка, кроме самой фразы). */
export interface SpecRequest {
  text: string;
  actions: readonly { id: ActionId; offer: string }[];
  rules: readonly RuleWish[];
}

/** Общий интерфейс провайдера (GigaChat, Claude, мок). Возвращает сырой текст: проверка — на нашей стороне. */
export interface SpecProvider {
  id: string;
  /** true — ответы не от настоящей модели: результаты так и помечаются. */
  mock: boolean;
  complete(req: SpecRequest, signal: AbortSignal): Promise<string>;
}

export interface StrategySettings {
  /** Сколько обращений к модели на одну просьбу (включая повторы). */
  maxCalls: number;
  /** Сколько ждать один ответ, мс. */
  timeout: number;
  /** При браке ответов модели — собрать по библиотеке, если она что-то узнала. */
  reserve: boolean;
}
export const STRATEGY_DEFAULTS: StrategySettings = { maxCalls: 2, timeout: 6000, reserve: true };

export type Choice =
  | { ok: true; spec: Spec; plan: Plan; dropped: RuleWish[] }
  | { ok: false; offers: string[] };

export interface Decision {
  strategy: StrategyId;
  /** Кто в итоге разобрал фразу. */
  path: 'library' | 'model' | 'reserve';
  /** Почему выбран путь (для владельца). */
  reason: string;
  calls: number;
  /** Ответы модели, не прошедшие схему или время. */
  rejected: number;
  mock: boolean;
  choice: Choice;
  /** Покрытие замысла реестром всех движков (без слов ребёнка): какой движок выполняет просьбу целиком. */
  coverage?: ReturnType<typeof summarizeCoverage>;
}

/**
 * Оценка покрытия запроса библиотекой: признаки фразы, которые разбор словарём мог потерять. Пустой список —
 * библиотеки хватает. Признаки — слова, а не перечень разрешённых фраз: неизвестная фраза с узнанным действием
 * и без признаков потери остаётся в библиотеке.
 */
export function coverageGaps(text: string, lib: Spec | undefined): string[] {
  const t = norm(text);
  const gaps: string[] = [];
  if (!lib) gaps.push('Нет действия в библиотеке');
  const wantsMelt = MELT_WORDS.test(t) && SUN_WORDS.test(t);
  const wantsIce = FREEZE_WORDS.test(t) || ICE_WORDS.test(t);
  if (lib && wantsMelt && !lib.rules.includes('melt-in-sun')) gaps.push('Правило таяния не узнано');
  if (lib && wantsIce && !lib.rules.includes('freeze')) gaps.push('Правило льда не узнано');
  // Связанные условия: «если», «когда», «только» — библиотека разбирает их только для льда и солнца.
  // «Только ночью», «сначала днём» — окно заказа библиотека разбирает сама.
  const windows = !!lib?.rules.includes('night-guests');
  if (/(?<![а-я])(если|когда|пока|только|чтобы|вместо|сначала|потом)(?![а-я])/.test(t) && !(wantsMelt || wantsIce || windows)) gaps.push('Связанные условия');
  // Второе действие, которого нет среди узнанного: «готовлю и прыгаю».
  // Гнать стаю — уже узнанный отгон, а не второе действие.
  const drive = !!lib?.rules.includes('drive');
  const verbs = (t.match(/(прыга|прыгн|летат|лета|ныря|плава|прята|рисова|сортир|выращ|посади|собира|искать|ищ|найти|гоня|стреля|лаза|кида|броса|катат|танцу|поет|пою)/g) ?? []).filter((v) => !(drive && v === 'гоня'));
  if (lib && verbs.length) gaps.push('Ещё действие: ' + [...new Set(verbs)].join(', '));
  // Другое занятие рядом с узнанным действием («несу письмо и читаю его»): библиотека могла понять не то.
  else if (lib && OTHER_ACTIVITY.test(t)) gaps.push('Другое занятие с предметом');
  return gaps;
}

const offers = () => AVAILABLE.map((a) => a.offer);

function fromSpec(spec: Spec, seed: number): Choice {
  const { plan, dropped } = planFor(spec, seed);
  return { ok: true, spec, plan, dropped };
}

/** Один запрос к модели с ограничением времени и проверкой схемы. undefined — брак или таймаут. */
async function askModel(provider: SpecProvider, text: string, timeout: number): Promise<ModelSpec | undefined> {
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const raw = await Promise.race([
      provider.complete({ text, actions: AVAILABLE.map((a) => ({ id: a.action, offer: a.offer })), rules: RULE_WISHES }, ctl.signal),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, timeout); }),
    ]);
    if (typeof raw !== 'string' || raw.length > 2000) return undefined;
    const parsed = modelSpecSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return undefined;
    // Тема — только у доставки; у остальных молча не подставляем, а убираем.
    const s = parsed.data;
    return s.action === 'serve' ? s : { action: s.action, rules: s.rules };
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function viaModel(
  strategy: StrategyId, text: string, seed: number, provider: SpecProvider | undefined, settings: StrategySettings, reason: string, lib: Spec | undefined,
): Promise<Decision> {
  // Модель не подключена (нет ключа, владелец выбрал «только локально», живые вызовы не разрешены): рабочая игра
  // собирается по библиотеке, путь честно помечен как резервный.
  if (!provider) {
    return {
      strategy, path: 'reserve', reason: reason + ' · модель не подключена, собрано по библиотеке',
      calls: 0, rejected: 0, mock: false, choice: lib ? fromSpec(lib, seed) : { ok: false, offers: offers() },
    };
  }
  let calls = 0, rejected = 0;
  while (calls < settings.maxCalls) {
    calls++;
    const m = await askModel(provider, text, settings.timeout);
    if (!m) { rejected++; continue; }
    // Модель не узнала действие, а словарь библиотеки узнал его по глаголу: просьбу не выбрасываем — резерв по
    // библиотеке с честной пометкой (ответ модели корректен по схеме, поэтому в брак не идёт).
    if (!m.action && lib && settings.reserve) {
      return { strategy, path: 'reserve', reason: reason + ' · модель не узнала действие, собрано по библиотеке', calls, rejected, mock: provider.mock, choice: fromSpec(lib, seed) };
    }
    const choice: Choice = m.action
      ? fromSpec({ action: m.action, rules: [...new Set(m.rules)], ...(m.theme ? { theme: m.theme } : m.action === 'serve' ? { theme: 'cafe' as const } : {}) }, seed)
      : { ok: false, offers: offers() };
    return { strategy, path: 'model', reason, calls, rejected, mock: provider.mock, choice };
  }
  const fallback: Choice = settings.reserve && lib ? fromSpec(lib, seed) : { ok: false, offers: offers() };
  return {
    strategy, path: 'reserve', reason: reason + ' · ответы модели не прошли проверку' + (settings.reserve ? ', собрано по библиотеке' : ''),
    calls, rejected, mock: provider.mock, choice: fallback,
  };
}

export async function choose(
  strategy: StrategyId, text: string, provider: SpecProvider | undefined, settings: StrategySettings = STRATEGY_DEFAULTS, seed = 1,
  knownCoverage?: Coverage,
): Promise<Decision> {
  const lib = specFromWords(text);
  const library = (reason: string): Decision => ({
    strategy, path: 'library', reason, calls: 0, rejected: 0, mock: false, choice: lib ? fromSpec(lib, seed) : { ok: false, offers: offers() },
  });
  if (strategy === 'economy') return library('Выбор владельца: только библиотека');
  if (strategy === 'creative') return viaModel(strategy, text, seed, provider, settings, 'Выбор владельца: модель', lib);
  // Покрытие считается по реестру всех движков, а не только по трём действиям сборщика: просьбу, которую целиком
  // выполняет другой движок (act1, mix, миры v6, занятия), модель не дополнит — её не зовём.
  const cov = knownCoverage ?? coverIdea(text);
  const coverage = summarizeCoverage(cov);
  if (cov.full && !cov.condition && cov.engine !== 'mech') return { ...library('Замысел покрыт движком ' + cov.engine), coverage };
  // Сборщик или пробел: признаки потери у сборщика и глаголы, которых не знает ни один движок.
  const gaps = [...new Set([...coverageGaps(text, lib), ...cov.gaps.filter((g) => g.startsWith('Другое занятие') || g.startsWith('Ещё действие'))])];
  if (!gaps.length) return { ...library('Библиотека покрывает просьбу'), coverage };
  if (settings.maxCalls === 0) return { ...library(gaps.join(' · ') + ' · модель отключена владельцем'), coverage };
  return { ...(await viaModel(strategy, text, seed, provider, settings, gaps.join(' · '), lib)), coverage };
}
