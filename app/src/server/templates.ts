// Сборка принятых шаблонов (TIM-STUDIO-200 §6): карточка + seed + закон → игра движка и доказательство проходимости.
// Только сервер создаёт данные уровня; снимок игры хранит готовую карту, поэтому повтор и публикация обходятся
// без генерации. Случайный прогон доказательством не считается: решатель или проверка построения.
import { compose, replayWalk, solveWalk, type ComponentId, type Plan } from '../shared/mechanics/index.ts';
import type { GameV6 } from '../shared/v6/contract.ts';
import { generateSpace, validSpace } from '../shared/space-gen.ts';
import type { Space } from '../shared/space.ts';
import { isRobotLevel } from '../shared/robot.ts';
import { printSteps, type StampClock } from '../shared/stamp-clock.ts';
import type { Activity } from '../shared/activity.ts';
import { createActivity } from './activity.ts';
import { TEMPLATES, templateById, type TemplateCard, type TemplateId } from '../shared/templates.ts';

export type TemplateGame =
  | { engine: 'mech'; game: GameV6 }
  | { engine: 'space'; game: Space }
  | { engine: 'activity'; game: Activity };

export interface TemplateProof {
  /** Как доказано: решатель с повтором траектории, проверка доступности свободного мира или построения уровней. */
  method: 'solver' | 'free-cycle' | 'constructed-solver';
  ok: boolean;
  /** Для решателя — такт победы; для робота — число уровней; для мира — число целей. */
  measure: number;
  /** Сработавшие правила (у решателя), без слов ребёнка. */
  rules: string[];
}

export interface BuiltTemplate {
  template: TemplateId;
  version: number;
  seed: number;
  law: 0 | 1;
  built: TemplateGame;
  proof: TemplateProof;
}

export class TemplateError extends Error {
  readonly code: 'unknown' | 'candidate' | 'unprovable';
  constructor(code: TemplateError['code'], message: string) { super(message); this.code = code; }
}

/** Детерминированная вариация по seed: одна и та же для одного seed на всех машинах. */
function mix(seed: number): number {
  let v = Math.imul((seed | 0) ^ 0x5bd1e995, 0x85ebca6b);
  v ^= v >>> 13;
  v = Math.imul(v, 0xc2b2ae35);
  return (v ^ (v >>> 16)) >>> 0;
}

function mechPlan(id: TemplateId, seed: number, law: 0 | 1, flip: Plan['flip']): Plan {
  const v = mix(seed);
  switch (id) {
    case 'T006': {
      const components: ComponentId[] = ['day-night', 'cook', 'order', 'freeze', ...(law ? ['melt-in-sun' as const] : [])];
      return { map: 'islands', theme: 'cafe', goal: { type: 'serve' }, components, wants: [1], seed, flip };
    }
    case 'T022': {
      const components: ComponentId[] = ['day-night', 'carry-stock', 'freeze', ...(law ? [] : ['melt-in-sun' as const])];
      return { map: 'islands', theme: 'icebuilder', goal: { type: 'reach' }, components, stock: 3 + ((v >>> 13) & 1), seed, flip };
    }
    case 'T041': {
      const components: ComponentId[] = law ? ['day-night', 'cook', 'freeze', 'drive'] : ['drive'];
      return { map: 'meadow', theme: 'shepherd', goal: { type: 'home' }, components, seed, flip };
    }
  }
  throw new TemplateError('unknown', 'нет сборки для ' + id);
}

/** Слова для генератора пространства: служебный текст шаблона, а не просьба ребёнка. */
const SPACE_TEXT: Partial<Record<TemplateId, readonly [string, string]>> = {
  T011: ['Дракон развозит почту между облачными островами, острова движутся', 'Дракон развозит почту между облачными островами'],
};

/** Цели штампа у робота: те же часы, что ставит клиент на каждом уровне (src/client/robot.ts, resetStamp). */
export function stampClockFor(kind: 'route' | 'loop' | 'debug'): StampClock {
  return { period: kind === 'debug' ? 2 : 3, delay: kind === 'route' ? 0 : 1 };
}

/**
 * Вариант карты, в котором решения шаблона осмысленны (подбор проверенной карты): у T006 и у T041 с законом
 * «ручей можно заморозить» переправа по льду должна быть короче обхода, иначе выбор «съесть порцию ради переправы»
 * пустой; у отгона — разумная длина партии. Перебор зеркал начинается с варианта seed, поэтому seed остаётся
 * воспроизводимым.
 */
const MECH_GOOD: Partial<Record<TemplateId, (p: TemplateProof, law: 0 | 1) => boolean>> = {
  T006: (p) => p.rules.includes('freeze'),
  T041: (p, law) => (law ? p.rules.includes('freeze') : p.measure <= 200),
};

function buildMech(id: TemplateId, seed: number, law: 0 | 1): { game: GameV6; proof: TemplateProof } {
  const start = (mix(seed) >>> 11) & 3;
  let fallback: { game: GameV6; proof: TemplateProof } | undefined;
  for (let i = 0; i < 4; i++) {
    const game = compose(mechPlan(id, seed, law, ((start + i) & 3) as Plan['flip']));
    const proof = proveMech(game);
    if (!proof.ok) continue;
    if (!MECH_GOOD[id] || MECH_GOOD[id]!(proof, law)) return { game, proof };
    fallback ??= { game, proof };
  }
  if (!fallback) throw new TemplateError('unprovable', id + ': ни один вариант карты не проходим');
  return fallback;
}

function proveMech(g: GameV6): TemplateProof {
  const c = solveWalk(g);
  const ok = !!c && replayWalk(g, c).won;
  return { method: 'solver', ok, measure: c?.ticks ?? -1, rules: c?.rules ?? [] };
}

function proveRobot(a: Extract<Activity, { theme: 'robot' }>): TemplateProof {
  // Каждый уровень проходим (isRobotLevel решает доставку поиском); штамп можно настроить: цели не пусты и
  // достижимы одной из 9 настроек часов.
  const ok = a.levels.every((level) => {
    if (!isRobotLevel(level)) return false;
    if (!a.stamps) return true;
    const length = level.paths.length - 1;
    const targets = printSteps(stampClockFor(level.kind), length);
    if (!targets.length) return false;
    return ([2, 3, 4] as const).some((period) => ([0, 1, 2] as const).some((delay) => printSteps({ period, delay }, length).join() === targets.join()));
  });
  return { method: 'constructed-solver', ok, measure: a.levels.length, rules: [a.tracks ? 'tracks' : 'open-map', a.stamps ? 'stamps' : 'no-stamps'] };
}

/** Готовые партии по (шаблон, версия, seed, закон): сборка детерминирована, повтор не тратит время решателя. */
const built = new Map<string, BuiltTemplate>();

/**
 * Собрать игру принятого шаблона и доказать проходимость. Недоказанная игра не возвращается.
 * cache: false — собрать заново (проверка повторяемости).
 */
export function buildTemplate(id: TemplateId, seed: number, law: 0 | 1 = 0, opts: { cache?: boolean } = {}): BuiltTemplate {
  const card = templateById(id);
  const key = [id, card?.version, Number.isFinite(seed) ? Math.trunc(seed) & 0x7fffffff : 1, law].join('|');
  const hit = opts.cache === false ? undefined : built.get(key);
  if (hit) return structuredClone(hit);
  const out = buildFresh(id, seed, law);
  if (built.size >= 64) built.delete(built.keys().next().value!);
  built.set(key, out);
  return structuredClone(out);
}

function buildFresh(id: TemplateId, seed: number, law: 0 | 1): BuiltTemplate {
  const card: TemplateCard | undefined = templateById(id);
  if (!card) throw new TemplateError('unknown', 'нет шаблона ' + id);
  if (card.status !== 'accepted') throw new TemplateError('candidate', id + ' ещё не принят: ' + (card.missing ?? ''));
  const s = Number.isFinite(seed) ? Math.trunc(seed) & 0x7fffffff : 1;
  let made: TemplateGame;
  let proof: TemplateProof;
  if (card.engine === 'mech') {
    const r = buildMech(id, s, law);
    made = { engine: 'mech', game: r.game };
    proof = r.proof;
  } else if (card.engine === 'space') {
    const text = SPACE_TEXT[id]?.[law];
    const game = text ? generateSpace(text, s, 'economy') : undefined;
    if (!game) throw new TemplateError('unprovable', id + ': мир не построен');
    made = { engine: 'space', game };
    proof = { method: 'free-cycle', ok: validSpace(game), measure: game.target, rules: [game.drift ? 'drift' : 'still', ...game.jobs] };
  } else if (card.engine === 'activity' && id === 'T031') {
    const base = createActivity('robot', s, 'робот по следам со штампами');
    if (base.theme !== 'robot') throw new TemplateError('unknown', 'не робот');
    const game = { ...base, stamps: true, tracks: law === 0 };
    made = { engine: 'activity', game };
    proof = proveRobot(game);
  } else {
    throw new TemplateError('unknown', 'нет сборки для ' + id);
  }
  if (!proof.ok) throw new TemplateError('unprovable', id + ' seed ' + s + ' закон ' + law + ': проходимость не доказана');
  return { template: id, version: card.version, seed: s, law, built: made, proof };
}

// ---------- Единый выбор стратегии: шаблон на входе создания (TIM-STUDIO-200 §3, §6) ----------

const n = (t: string) => t.toLowerCase().replace(/ё/g, 'е');
/** Признаки закона 1 по шаблону. Без признака — закон 0 (первый в карточке). */
const LAW1: Partial<Record<TemplateId, (t: string) => boolean>> = {
  T006: (t) => /(?<![а-я])(та[еюяи]т|раста)/.test(t) && !/не\s+(та|раста)/.test(t),
  T011: (t) => /(?<![а-я])(сто[яи]т|неподвиж)|не\s+(дви|плыв)/.test(t),
  T022: (t) => /не\s+(та|раста)/.test(t),
  T031: (t) => /(?<![а-я])открыт|без\s+след/.test(t),
  T041: (t) => /замор|замерз|(?<![а-я])(лед|льд)/.test(t),
};
export function lawOf(id: TemplateId, text: string): 0 | 1 {
  return LAW1[id]?.(n(text)) ? 1 : 0;
}

/**
 * Ответ на вопрос шаблона: клиент присылает текст варианта (название шаблона), иногда с приставкой
 * («Дракон хочет …»). Узнаётся только точное название принятого шаблона, а не похожие слова.
 */
export function answeredTemplate(text: string, options: readonly TemplateId[] | null = null): TemplateId | null {
  const t = n(text).replace(/[«»"!?.]/g, '').trim();
  for (const card of TEMPLATES) {
    if (card.status !== 'accepted' || (options && !options.includes(card.id))) continue;
    const title = n(card.title);
    if (t.replace(/^(?:[а-я-]+ хочет |хочу |давай )/, '') === title) return card.id;
  }
  return null;
}

/** Строка журнала владельца о шаблоне: только id, версия, seed, закон и причины (без слов ребёнка). */
export interface TemplateNote {
  template: TemplateId | null;
  version?: number;
  seed?: number;
  law?: 0 | 1;
  /** auto — принят без вопроса; answer — выбран ответом на вопрос; asked — задан вопрос; skipped — путь без шаблона. */
  how: 'auto' | 'answer' | 'asked' | 'skipped';
  options?: TemplateId[];
  reasons: string[];
}
