import { createHash } from 'node:crypto';
import { wishes, vary, describe } from '../shared/variation.ts';
import { HttpError } from './errors.ts';
import { z } from 'zod';
import {
  generateWorld3,
  world3dIntent,
  type Theme3,
  type Generated3,
} from '../shared/v6/world3d-gen/index.ts';
import type { Plan } from '../shared/core.ts';
import { localGenerator, type Generator } from './generator.ts';
import { certify } from '../shared/core.ts';
import type { TemplateNote } from './templates.ts';

export const modes = ['economy', 'auto', 'creative'] as const;
export const settingsSchema = z.strictObject({
  mode: z.enum(modes),
  maxCalls: z.number().int().min(0).max(6).default(2),
  provider: z.enum(['configured', 'local', 'gigachat', 'openai', 'fable']),
  reserve: z.boolean(),
  reuse: z.boolean(),
  images: z.boolean(),
  candidates: z.number().int().min(2).max(10),
  timeout: z.number().int().min(500).max(14000),
  attempts: z.number().int().min(1).max(3),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  mode: 'auto',
  maxCalls: 2,
  provider: 'configured',
  reserve: false,
  reuse: true,
  images: false,
  candidates: 5,
  timeout: 6000,
  attempts: 1,
};
export type Route = ReturnType<typeof decide>;

/** На новом стенде предпочитаем модель, только когда включён разбор игровых действий. */
export function initialSettings(hasSpecModel: boolean, saved?: unknown): Settings {
  if (saved !== undefined) return settingsSchema.parse(saved);
  return { ...defaults, mode: hasSpecModel ? 'creative' : defaults.mode };
}

/**
 * Все входы создания, правки, копии и повтора (TIM-STUDIO-200 §3). model — может ли вход сейчас обратиться к модели:
 * plan — выбор плана из списка (v2/v4/v5), world — правка расстановки 3D-мира моделью, spec — разбор замысла для
 * сборщика механик, none — только локально. Таблица фактических вызовов — docs/STRATEGY-CALLS.md.
 */
export const ENTRIES = {
  generate: { engine: 'v1–v6 (/api/generate)', kind: 'create', model: 'plan' },
  compose: { engine: 'v6.1 (механики)', kind: 'create', model: 'spec' },
  'compose-edit': { engine: 'v6.1 (механики)', kind: 'edit', model: 'none' },
  'v6-edit': { engine: 'v6', kind: 'edit', model: 'none' },
  world3d: { engine: '3D world3', kind: 'create', model: 'none' },
  'world3d-edit': { engine: '3D world3', kind: 'edit', model: 'none' },
  spaces: { engine: 'пространства (робот, острова)', kind: 'create', model: 'world' },
  'spaces-edit': { engine: 'пространства (робот, острова)', kind: 'edit', model: 'none' },
  studio: { engine: 'v5 (рецепты)', kind: 'edit', model: 'plan' },
  'draft-edit': { engine: 'v1–v5', kind: 'edit', model: 'none' },
  remix: { engine: 'v5, v6', kind: 'copy', model: 'none' },
  replay: { engine: 'все', kind: 'replay', model: 'none' },
} as const;
export type Entry = keyof typeof ENTRIES;

/**
 * Путь для входа без модели (правка, копия, повтор, локальный движок): запрошенный режим сохраняется, фактический —
 * economy, причина объясняет владельцу, почему модель не вызывалась.
 */
export function localRoute(settings: Settings, entry: Entry) {
  const what = ENTRIES[entry];
  const reason = what.kind === 'replay' ? 'Повтор: прежний ответ без генерации'
    : what.kind === 'copy' ? 'Копия опубликованной игры без генерации'
    : settings.mode === 'economy' ? 'Выбор владельца'
    : what.kind === 'edit' ? 'Правка локальным словарём: структурной правки моделью для этого движка нет'
    : 'Этот движок собирается только локально';
  return { mode: settings.mode, path: 'economy' as const, reason };
}

export function decide(settings: Settings, text: string, known = false, unsupported = false) {
  const reasons: string[] = [];
  if (unsupported) reasons.push('Нет точного действия');
  if (/(?:если|когда|пока |после того|кажды[йе]|вместо|только|сначала|потом|(?:^|\s)но |чтобы)/i.test(text))
    reasons.push('Связанные условия');
  if (
    /(?:сложн|трудн|длинн|запутан|развил|коротк|попроще|легче|необыч|уникальн|меньше воздух|больше воздух|много троп|пять маяк|быстрее остыва|придумай.*рецепт|два облака|больше сахар|побольше сахар|добавь сахар)/i.test(
      text
    )
  )
    reasons.push('Особые пожелания');
  const verbs = new Set(
    text
      .toLowerCase()
      .match(
        /собир|прыга|летат|строи|спас|заж[ие]|ныря|плава|прята|корм|готов|рисова|охлад|сортир|выраст|посади|откр[ыо]|достав|провест|искать|найти/gu
      ) ?? []
  );
  if (verbs.size >= 2) reasons.push('Несколько действий');
  if (text.split(/\s+/).length >= 12) reasons.push('Подробное описание');
  if (known && settings.reuse && !reasons.length) reasons.push('Знакомая механика');
  const complex = reasons.length > 0 && reasons[0] !== 'Знакомая механика';
  const path = settings.mode === 'auto' ? (complex ? 'creative' : 'economy') : settings.mode;
  const reuse = settings.reuse && path === 'economy';
  return {
    mode: settings.mode,
    path,
    reason: settings.mode === 'auto' ? reasons.join(' · ') || 'Простая просьба' : 'Выбор владельца',
    reuse,
    maxCalls: path === 'creative' ? settings.maxCalls : 0,
    count: path === 'creative' ? settings.candidates : 1,
    timeout: settings.timeout,
    attempts: settings.attempts,
    images: settings.images && path === 'creative',
    provider: settings.provider,
    reserve: settings.reserve,
  };
}

export function providersFor(r: Route, providers: Generator[]) {
  if (!r.maxCalls || r.path === 'economy' || r.provider === 'local') return [localGenerator];
  const primary = r.provider === 'configured' ? providers[0] : providers.find((p) => p.mode === r.provider);
  if (!primary) return [localGenerator];
  return r.reserve ? [primary, ...providers.filter((p) => p !== primary)] : [primary];
}

export function profileOf(theme: Theme3, text: string) {
  const params = wishes(theme, text);
  const style = /коротк|попроще|легче|быстрее|недолг/i.test(text)
    ? 'short'
    : /длинн|сложн|трудн|подольше/i.test(text)
      ? 'long'
      : 'normal';
  return createHash('sha256')
    .update(JSON.stringify(['world-v1', theme, style, params]))
    .digest('hex');
}

// The baseline is a candidate too. Never trade a verified route for an invalid one.
export function selectWorld(theme: Theme3, seed: number, text: string, r: Route) {
  const v = wishes(theme, text);
  const short = /коротк|попроще|легче|быстрее|недолг/i.test(text);
  const long = /длинн|сложн|трудн|подольше/i.test(text);
  const score = (g: Generated3) =>
    v.branches
      ? g.world.links.length - g.world.nodes.length
      : short
        ? -g.report.length
        : long
          ? g.report.length
          : 5 * (g.world.links.length - g.world.nodes.length) +
            g.world.nodes.length +
            new Set(g.world.links.map((l) => l.via)).size;
  const start = performance.now();
  let best: Generated3 | undefined,
    checked = 0;
  for (let i = 0; i < r.count; i++) {
    if (i && performance.now() - start >= r.timeout) break;
    try {
      const g = vary(generateWorld3(theme, (seed + i) % 2147483649), v);
      if (!g?.report.ok) continue;
      checked++;
      if (!best || score(g) > score(best)) best = g;
    } catch {
      continue;
    }
  }
  if (!best)
    throw new HttpError(
      422,
      'no_world',
      'Не нашёл проходимую карту. Попробуй от одной до пяти целей или измени запас.'
    );
  return {
    world: best.world,
    report: best.report,
    checked,
    variation: v,
    detail: describe(v, theme),
    criterion: v.branches
      ? 'Больше развилок'
      : short
        ? 'Кратчайший путь'
        : long
          ? 'Длинный путь'
          : 'Разнообразие путей',
  };
}

export function compare(text: string, seed: number, s: Settings) {
  const intent = world3dIntent(text);
  if (intent.outcome !== 'theme') return { intent };
  return {
    theme: intent.theme,
    results: modes.map((mode) => {
      const route = decide({ ...s, mode }, text);
      const pick = (() => {
        try {
          return selectWorld(intent.theme, seed, text, route);
        } catch (e) {
          if (e instanceof HttpError) return;
          throw e;
        }
      })();
      if (!pick) return { route, missing: true as const };
      const { world, report, checked, criterion, variation, detail } = pick;
      return {
        route,
        checked,
        criterion,
        variation,
        detail,
        seed: world.seed,
        length: report.length,
        nodes: world.nodes,
        links: world.links,
        used: report.used,
      };
    }),
  };
}

export function refineRecipe(base: Plan, text: string) {
  const plan = structuredClone(base);
  const first = plan.program.rules[0];
  if (/не добав|без сахар|без облак/i.test(text)) return;
  if (/больше сахар|добавь сахар/i.test(text) && plan.items[1] === 'Сахар') first.take.push(1);
  else if (/два облака/i.test(text) && plan.items[0] === 'Облако') first.take.push(0);
  else if (/посложнее|сложн(ую|ое|ый|ее)/i.test(text)) first.take.push(0);
  else return;
  const proof = certify(plan);
  if (proof) return { plan, proof };
}

export function strategy(initial: Settings = defaults, save: (s: Settings) => void = () => {}) {
  let settings = settingsSchema.parse(initial);
  const rows: {
    mode: string;
    path: string;
    ms: number;
    ok: boolean;
    calls: number;
    requests: number;
    tokens: number;
    reported: number;
    blocked: number;
    checked: number;
    reuse: boolean;
    /** Вход (ENTRIES). Нет — старая запись генерации до единого учёта. */
    entry?: Entry;
    /** Почему выбран фактический путь (запрошенный — mode). */
    reason?: string;
    /** Игру собрал другой вход (главная форма → сборщик механик): его путь и причина. */
    via?: { entry: Entry; path: string; reason: string };
    /** Ответы модели, не прошедшие схему или время. */
    rejected?: number;
    /** Ответы от мока, а не от настоящей модели: в статистике отдельно. */
    mock?: boolean;
    /** Компоненты или шаблон игры — без исходной фразы ребёнка. */
    template?: string;
    /** Покрытие замысла реестром движков: движок, выполненные и потерянные смыслы (идентификаторы, без слов). */
    coverage?: { engine: string | null; covered: string[]; lost: string[]; unknown: number; condition: boolean; full: boolean };
    /** Шаблон T-ID (§6): принят сам, выбран ответом, задан вопрос или не подошёл; версия, seed и закон собранной игры. */
    pick?: TemplateNote;
    /** Общий план новой версии (plan/1): движок, проверка победы, цели, число правил; у правки — разница по id. */
    plan?: {
      engine: string; scenes: number; roles: number; goals: string[]; rules: number; finale: string; check: string;
      diff?: { source: string[]; added: string[]; removed: string[]; changed: string[] };
    };
  }[] = [];
  return {
    get: () => ({ ...settings }),
    update(next: Settings) {
      const valid = settingsSchema.parse(next);
      save(valid);
      settings = valid;
    },
    recent: () => rows.slice(-100),
    record(row: (typeof rows)[number]) {
      rows.push(row);
      if (rows.length > 100) rows.shift();
    },
  };
}
export type Strategy = ReturnType<typeof strategy>;
