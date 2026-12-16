// «Сделай почту между облаками» (ТЗ, раздел 03, направление «Управление»: очереди, производство, маршруты,
// ограниченный запас). Механика-данные v6: почтовое облако печатает по письму в секунду, но держит в очереди
// не больше трёх и бумаги у него ровно на все письма. В сумке дракона помещается два письма. Облака-адресаты ждут
// разное число писем; получив все, облако загорается. Цель — чтобы загорелись все четыре облака.
// Тупика нет: бумага не тратится впустую (загоревшееся облако писем больше не берёт), очередь только ждёт дракона.
// Правка словами «Пусть облака передают письма дальше»: загоревшееся облако отдаёт по письму соседям — тот же
// путь дракона даёт другой итог (соседнее облако загорается раньше, а последнее письмо остаётся лишним).
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import { startState, tick, type SimState } from './sim.ts';
import type { Macro } from './quality.ts';

/** Писем в сумке дракона. */
export const MAIL_BAG = 2;
/** Сколько писем почтовое облако держит в очереди. */
export const MAIL_QUEUE = 3;
/** Печатает письмо раз в столько тактов (1 с). */
export const MAIL_EVERY = 10;
/**
 * Порог «облако получило всё». Разные облака ждут разное число писем: у облака, которое ждёт n писем,
 * в начале light = MAIL_FULL − n. Так порог один на всех, а просьбы разные.
 */
export const MAIL_FULL = 3;
/** Сколько писем ждут адресаты (порядок по облакам зависит от seed). */
export const MAIL_NEEDS = [1, 2, 2, 3] as const;

/** Карта: P — почтовое облако, M — облако-адресат, «.» — небо. Адресаты стоят парами: соседей связывает правка. */
export const MAIL_MAP = ['.MM....', '.......', 'P......', '.......', '....MM.'] as const;

/** Правила. Порядок — часть детерминизма: сначала печать, потом касания, потом «загорелось». */
function mailRules(): V6Rule[] {
  return [
    {
      id: 'print', when: { on: 'tick', every: MAIL_EVERY, kinds: ['post'] },
      if: [{ of: 'self', var: 'water', op: '>', value: 0 }, { of: 'self', var: 'count', op: '<', value: MAIL_QUEUE }],
      then: [{ do: 'add', to: { rel: 'self' }, var: 'count', value: 1 }, { do: 'add', to: { rel: 'self' }, var: 'water', value: -1 }],
    },
    {
      id: 'take', when: { on: 'tap', kinds: ['post'] },
      if: [{ of: 'self', var: 'count', op: '>=', value: 1 }, { of: 'hero', var: 'count', op: '<', value: MAIL_BAG }],
      then: [{ do: 'add', to: { rel: 'self' }, var: 'count', value: -1 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 }],
    },
    {
      id: 'give', when: { on: 'tap', kinds: ['mailbox'] },
      if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }, { of: 'self', var: 'light', op: '<', value: MAIL_FULL }],
      then: [{ do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }, { do: 'add', to: { rel: 'self' }, var: 'light', value: 1 }],
    },
    // «Загорелось» — по такту, а не по переходу порога: так правка-передача не замыкает цепочку на себя.
    {
      id: 'glow', when: { on: 'tick', every: 1, kinds: ['mailbox'] }, if: [{ of: 'self', var: 'light', op: '>=', value: MAIL_FULL }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'delivered' }],
    },
  ];
}

/** Правка «Пусть облака передают письма дальше»: загоревшееся облако отдаёт по письму соседям-адресатам. */
export const MAIL_RELAY_RULE: V6Rule = {
  id: 'mail-relay', when: { on: 'become', kinds: ['delivered'] },
  then: [{ do: 'add', to: { rel: 'neighbors', kinds: ['mailbox'] }, var: 'light', value: 1 }],
};

/** Перестановка просьб адресатов из seed (24 варианта). */
function needsOf(seed: number): number[] {
  const rest = [...MAIL_NEEDS];
  const out: number[] = [];
  let k = seed % 24;
  for (let n = rest.length; n > 0; n--) {
    const f = [1, 1, 2, 6][n - 1];
    out.push(rest.splice(Math.floor(k / f), 1)[0]);
    k %= f;
  }
  return out;
}

export function cloudMail(seed = 1): GameV6 {
  const needs = needsOf(seed);
  const total = needs.reduce((a, b) => a + b, 0);
  const objects: GameV6['world']['objects'] = [{ id: 'dragon', kind: 'hero', x: 3, y: 2, vars: { count: 0 } }];
  let m = 0;
  MAIL_MAP.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === 'P') objects.push({ id: 'post', kind: 'post', x, y, vars: { water: total, count: 0 } });
    else if (c === 'M') {
      const need = needs[m++];
      objects.push({ id: 'cloud' + m, kind: 'mailbox', x, y, vars: { light: MAIL_FULL - need } });
    }
  }));
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['deliver'], forbidden: [], promises: ['mail-delivered'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: MAIL_MAP[0].length, h: MAIL_MAP.length, objects },
    rules: mailRules(),
    goal: { type: 'count', kind: 'delivered', atLeast: needs.length },
    presentation: {
      hero: 'dragon',
      title: 'Почта между облаками',
      camera: 'top',
      hints: ['Почтовое облако печатает письмо каждую секунду', 'Коснись его — возьмёшь письмо, в сумке два', 'Коснись облака — отдашь письмо', 'Облако загорится, когда получит все письма'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как почта: облако печатает письма, их берут касанием и отдают адресатам до цели «все загорелись». */
function mailShape(g: GameV6) {
  const take = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('post'));
  const give = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('mailbox'));
  return take && give && g.goal.type === 'count' && g.goal.kind === 'delivered';
}

/**
 * Кандидат решения «как почтальон»: письма в сумке и почта пуста (или сумка полна) — нести облаку, которому
 * осталось меньше всех; иначе взять письмо; если взять нечего — подождать такт на пустом небе. Ход строится
 * по прогону симуляции, поэтому годится из середины игры. Доказательство — обычный прогон (certifyV6).
 */
export function planMail(g: GameV6, from: SimState = startState(g)): Macro[] | undefined {
  if (!mailShape(g)) return undefined;
  const { w, h } = g.world;
  const cellOf = (o: { x: number; y: number }) => o.y * w + o.x;
  const out: Macro[] = [];
  let s = from;
  const step = (m: Macro) => {
    out.push(m);
    if (m.ticks < 0) {
      s = tick(g, s, { cell: m.cell, down: true }).state;
      if (!s.won && !s.error) s = tick(g, s, { cell: m.cell, down: false }).state;
    } else s = tick(g, s, { cell: m.cell, down: false }).state;
  };
  const occupied = new Set(s.objects.filter((_, i) => i !== s.heroIndex).map(cellOf));
  const sky = Array.from({ length: w * h }, (_, c) => c).find((c) => !occupied.has(c));
  if (sky === undefined) return undefined;
  for (let n = 0; n < 600 && !s.won && !s.error; n++) {
    const post = s.objects.find((o) => o.kind === 'post');
    if (!post) return undefined;
    const bag = s.objects[s.heroIndex].vars.count ?? 0;
    const queue = post.vars.count ?? 0;
    const waiting = s.objects
      .filter((o) => o.kind === 'mailbox' && (o.vars.light ?? 0) < MAIL_FULL)
      .sort((a, b) => (b.vars.light ?? 0) - (a.vars.light ?? 0));
    if (bag > 0 && waiting.length && (bag >= MAIL_BAG || queue === 0)) step({ cell: cellOf(waiting[0]), ticks: -1 });
    else if (queue > 0 && bag < MAIL_BAG) step({ cell: cellOf(post), ticks: -1 });
    else if (!waiting.length || (post.vars.water ?? 0) > 0) step({ cell: sky, ticks: 0 });
    else return undefined; // бумага кончилась, сумка пуста, а адресаты ещё ждут — решения нет
  }
  return s.won ? out : undefined;
}
