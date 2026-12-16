// Стенд оценки модели-планировщика (STUDIO §6A): модель только предлагает план v6 (JSON из закрытых вариантов),
// движок строит и проверяет игру. Меряем на синтетических фразах STUDIO-50 / STUDIO-V6:
//  - принят ли план с первой попытки (строгая схема и известная механика), сколько повторов;
//  - точность главного действия, уточнения и честной замены; распознаны ли запреты ребёнка;
//  - доля успешных игр (для v6 игра строится и доказывается, для каталогов act/mix — механика из проверенного каталога);
//  - задержка (p50/p95), токены и стоимость с повторами; отдельная графа «движок пока не умеет» (ждали честную замену).
// Сейчас гоняется на моках. Живая модель — только после согласия владельца (scripts/model-bench.ts --consent).
import { z } from 'zod';
import { FORBIDDEN, certifyV6 } from '../shared/v6/index.ts';
import { checkIsland } from '../shared/v6/island.ts';
import { studioIntent } from '../shared/v6/intent.ts';
import { createV6 } from './http.ts';
import { ACTS } from '../shared/act/rules.ts';
import { MODES } from '../shared/mix/rules.ts';

const forbidden = z.array(z.enum(FORBIDDEN)).max(FORBIDDEN.length);
const mechanic = z.string().regex(/^(act|mix|core|v6)-[a-z0-9-]{2,30}$/);
/** Единственный формат ответа модели. Ничего исполняемого: механика из реестра, вопрос из двух механик, замена — слово. */
export const planSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('exact'), mechanic, forbidden }).strict(),
  z.object({ outcome: z.literal('clarify'), options: z.tuple([z.string().max(40), z.string().max(40)]), forbidden }).strict(),
  z.object({ outcome: z.literal('replace'), word: z.string().min(1).max(40), forbidden }).strict(),
]);
export type Plan = z.infer<typeof planSchema>;

export interface BenchCase {
  id: number; text: string; forbidden: string[];
  expect: { outcome: 'exact'; mechanic: string } | { outcome: 'clarify'; options: string[] } | { outcome: 'replace'; word: string };
}
export interface Planner {
  name: string;
  /** Цена за 1000 токенов (₽), если известна. */
  pricePer1k?: number;
  /** attempt: 0 — первая попытка, 1 — повтор после отклонённого ответа (feedback — почему отклонён). */
  plan(text: string, attempt: number, feedback?: string): Promise<{ text: string; tokens?: number }>;
}

export interface BenchRow {
  id: number; attempts: number; firstTry: boolean; accepted: boolean; plan?: Plan;
  ok: boolean; forbiddenOk: boolean; game: 'proved' | 'catalog' | 'failed' | 'none'; engineCant: boolean;
  ms: number; tokens: number; error?: string;
}

/** Ответ модели → план или причина отказа. Разрешён JSON в ```-ограде, всё прочее — отказ. */
export function parsePlan(text: string, known: (m: string) => boolean): { plan: Plan } | { error: string } {
  const body = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1');
  let data: unknown;
  try { data = JSON.parse(body); } catch { return { error: 'не JSON' }; }
  const parsed = planSchema.safeParse(data);
  if (!parsed.success) return { error: 'не по схеме: ' + parsed.error.issues[0]?.message };
  if (parsed.data.outcome === 'exact' && !known(parsed.data.mechanic)) return { error: 'неизвестная механика ' + parsed.data.mechanic };
  return { plan: parsed.data };
}

/** Игра по принятому плану: v6 строится и доказывается; act/mix — механика из проверенного каталога. */
function gameOf(plan: Plan): BenchRow['game'] {
  if (plan.outcome !== 'exact') return 'none';
  if (!plan.mechanic.startsWith('v6-')) return 'catalog';
  const g = createV6(plan.mechanic, 0);
  if (!g) return 'failed';
  if (g.world.dim === '3d') return checkIsland(g).ok ? 'proved' : 'failed';
  return certifyV6(g) ? 'proved' : 'failed';
}

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

export async function runBench(planner: Planner, cases: BenchCase[], opts: { known: (m: string) => boolean; retries?: number; clock?: () => number }) {
  const clock = opts.clock ?? (() => performance.now());
  const rows: BenchRow[] = [];
  for (const c of cases) {
    let attempts = 0, tokens = 0, feedback: string | undefined, plan: Plan | undefined, error: string | undefined;
    const t0 = clock();
    for (; attempts <= (opts.retries ?? 1) && !plan; attempts++) {
      try {
        const answer = await planner.plan(c.text, attempts, feedback);
        tokens += answer.tokens ?? 0;
        const r = parsePlan(answer.text, opts.known);
        if ('plan' in r) plan = r.plan; else feedback = error = r.error;
      } catch (e) {
        feedback = error = 'сбой поставщика: ' + (e instanceof Error ? e.name : 'unknown');
      }
    }
    const ms = clock() - t0;
    const e = c.expect;
    const ok = !!plan && (e.outcome === 'exact' ? plan.outcome === 'exact' && plan.mechanic === e.mechanic : plan.outcome === e.outcome);
    const forbiddenOk = !!plan && [...c.forbidden].sort().join() === plan.forbidden.filter((f) => f !== 'darkness' && f !== 'falling').sort().join();
    rows.push({
      id: c.id, attempts, firstTry: !!plan && attempts === 1, accepted: !!plan, plan, ok, forbiddenOk,
      game: plan ? gameOf(plan) : 'none', engineCant: e.outcome === 'replace', ms, tokens, error: plan ? undefined : error,
    });
  }
  const n = rows.length || 1;
  const pct = (k: number) => Math.round((k / n) * 1000) / 10;
  const exactCases = rows.filter((r) => cases.find((c) => c.id === r.id)!.expect.outcome === 'exact');
  const tokens = rows.reduce((s, r) => s + r.tokens, 0);
  return {
    planner: planner.name, total: rows.length, rows,
    summary: {
      firstTry: pct(rows.filter((r) => r.firstTry).length),
      accepted: pct(rows.filter((r) => r.accepted).length),
      correct: pct(rows.filter((r) => r.ok).length),
      mainAction: exactCases.length ? Math.round((exactCases.filter((r) => r.ok).length / exactCases.length) * 1000) / 10 : 0,
      wrongSubstitution: rows.filter((r) => r.plan?.outcome === 'exact' && !r.ok).length,
      forbidden: { found: rows.filter((r) => cases.find((c) => c.id === r.id)!.forbidden.length && r.forbiddenOk).length, of: cases.filter((c) => c.forbidden.length).length },
      gamesOk: pct(rows.filter((r) => r.ok && (r.game === 'proved' || r.game === 'catalog' || r.game === 'none')).length),
      gamesFailed: rows.filter((r) => r.game === 'failed').length,
      engineCant: { cases: rows.filter((r) => r.engineCant).length, honest: rows.filter((r) => r.engineCant && r.plan?.outcome === 'replace').length },
      retries: rows.reduce((s, r) => s + Math.max(0, r.attempts - 1), 0),
      p50ms: Math.round(quantile(rows.map((r) => r.ms), 0.5)),
      p95ms: Math.round(quantile(rows.map((r) => r.ms), 0.95)),
      tokens,
      cost: planner.pricePer1k === undefined ? null : Math.round((tokens / 1000) * planner.pricePer1k * 100) / 100,
    },
  };
}

/** Мок 1: локальный разбор без модели (нижняя планка, которую модель должна превзойти). */
export const localPlanner: Planner = {
  name: 'local',
  async plan(text) {
    const i = studioIntent(text);
    const plan = i.outcome === 'exact' ? { outcome: 'exact', mechanic: i.mechanic, forbidden: i.forbidden }
      : i.outcome === 'clarify' ? { outcome: 'clarify', options: i.options.map((o) => o.key), forbidden: i.forbidden }
      : { outcome: 'replace', word: i.word, forbidden: i.forbidden };
    return { text: JSON.stringify(plan), tokens: 0 };
  },
};

/** Мок 2: «шумная модель» — детерминированно портит часть ответов (не JSON, чужая механика, лишние поля,
 * потерянный запрет), чтобы стенд доказуемо ловил каждую ошибку и считал повторы. */
export function noisyPlanner(seed = 1): Planner {
  const h = (s: string) => { let x = seed >>> 0; for (const ch of s) x = Math.imul(x ^ ch.charCodeAt(0), 0x01000193) >>> 0; return x % 100; };
  return {
    name: 'noisy-mock', pricePer1k: 1,
    async plan(text, attempt) {
      const base = JSON.parse((await localPlanner.plan(text, attempt)).text);
      const r = h(text);
      const tokens = 300 + text.length * 2;
      if (attempt === 0 && r < 12) return { text: 'Конечно! Вот план: ' + JSON.stringify(base), tokens };
      if (attempt === 0 && r < 20) return { text: JSON.stringify({ ...base, code: 'alert(1)' }), tokens };
      if (r >= 20 && r < 26 && base.outcome === 'exact') return { text: JSON.stringify({ ...base, mechanic: 'v6-teleport' }), tokens };
      if (r >= 26 && r < 34 && base.outcome === 'exact') return { text: JSON.stringify({ ...base, mechanic: base.mechanic === 'act-fly' ? 'act-swim' : 'act-fly' }), tokens };
      if (r >= 34 && r < 42) return { text: '```json\n' + JSON.stringify({ ...base, forbidden: [] }) + '\n```', tokens };
      return { text: JSON.stringify(base), tokens };
    },
  };
}

/** Механики, которые движок умеет строить: v6 — те, что собирает createV6; каталоги act (14) и mix (20); кафе v5. */
export function knownMechanic(m: string): boolean {
  if (m.startsWith('v6-')) return createV6(m, 0) !== undefined;
  if (m.startsWith('act-')) return (ACTS as readonly string[]).includes(m.slice(4));
  if (m.startsWith('mix-')) return (MODES as readonly string[]).includes(m.slice(4));
  return m === 'core-recipe';
}

const V6_MECHANICS = ['v6-cloud-garden', 'v6-cloud-city', 'v6-island-search', 'v6-island-race', 'v6-island-free', 'v6-river', 'v6-shy', 'v6-detective', 'v6-mail', 'v6-bees', 'v6-claps', 'v6-elephant'];
/** Все механики реестра для подсказки модели: она выбирает, а не придумывает. */
export const MECHANIC_LIST = [...V6_MECHANICS, ...ACTS.map((a) => 'act-' + a), ...MODES.map((m) => 'mix-' + m), 'core-recipe'];

const SYSTEM = [
  'Ты разбираешь детскую фразу для конструктора игр. Ты не пишешь код и не придумываешь новые механики.',
  'Верни строго один JSON без пояснений, один из трёх видов:',
  '{"outcome":"exact","mechanic":"<id из списка>","forbidden":[...]} — если фраза однозначно про одну механику;',
  '{"outcome":"clarify","options":["<id>","<id>"],"forbidden":[...]} — если честно подходят две разные, один вопрос ребёнку;',
  '{"outcome":"replace","word":"<что движок не умеет>","forbidden":[...]} — если главного действия нет в списке (оружие, война и т. п.).',
  `forbidden — явные запреты ребёнка из списка ${JSON.stringify(FORBIDDEN)} («без таймера» → timer, «никто не догонял» → chase).`,
  'Механики: ' + MECHANIC_LIST.join(', ') + '.',
].join('\n');

/** Планировщик на GigaChat (модель из GIGACHAT_MODEL). Фразы — только синтетические наборы STUDIO; детские запросы
 * другому провайдеру автоматически не пересылаются. Повтор получает причину отказа. */
export function gigaPlanner(chat: (m: Array<{ role: 'system' | 'user'; content: string }>, s: AbortSignal, max?: number) => Promise<{ text: string; tokens: number }>, name = 'gigachat', pricePer1k?: number): Planner {
  return {
    name, pricePer1k,
    async plan(text, attempt, feedback) {
      const messages: Array<{ role: 'system' | 'user'; content: string }> = [{ role: 'system', content: SYSTEM }, { role: 'user', content: text }];
      if (attempt > 0 && feedback) messages.push({ role: 'user', content: `Прошлый ответ отклонён (${feedback}). Верни только JSON по формату.` });
      return chat(messages, AbortSignal.timeout(30_000), 300);
    },
  };
}
