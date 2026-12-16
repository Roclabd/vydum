// «Собери мост, по которому пройдёт слон» (ТЗ, раздел 03, направление «Конструирование»: крепления, опоры, баланс,
// проверка конструкции в движении). Механика-данные v6: через реку шесть пролётов. Дракон кладёт доски настила
// и ставит опоры в речное дно — только на камни (места под опору). Опора держит доску над собой крепко, а соседние —
// слабее; дальше доска не держится. Опор две, поэтому важно, куда их поставить. Проверка в движении: слон идёт по мосту
// волной, по доске за полсекунды; доска без опоры под слоном ломается, а доску дракон вылавливает обратно.
// Проиграть нельзя: доски и опоры можно снять и переставить, слон ждёт на мосту у места поломки.
// Держание пересчитывается каждый такт (сброс → опоры → соседи), поэтому снятая опора перестаёт держать сразу.
// Правка словами «Пусть доски гнутся, а не ломаются»: доска без опоры под слоном прогибается и пропускает его —
// тот же мост без опор теперь выдерживает слона.
import { validateV6, type GameV6, type V6Rule } from './contract.ts';
import { startState, tick, type SimState } from './sim.ts';
import type { Macro } from './quality.ts';

/** Пролётов через реку. */
export const ELEPHANT_SPANS = 6;
/** Опор у дракона. */
export const ELEPHANT_PILLARS = 2;
/** Слон проходит доску за столько тактов (0,5 с). */
export const ELEPHANT_STEP = 5;
/**
 * Где на дне камни под опоры (x пролёта 1…6). В каждом наборе есть единственная пара, держащая весь мост (2 и 5),
 * остальные камни — соблазн: опора там оставит дыру.
 */
export const ELEPHANT_PIERS = [[1, 2, 5, 6], [2, 3, 5], [2, 4, 5], [1, 2, 3, 5], [2, 5, 6], [1, 2, 4, 5, 6]] as const;

const beams = ['beam', 'bridge'] as const;

/** Правила. Порядок — часть детерминизма: сначала держание, потом слон, потом касания. */
function elephantRules(): V6Rule[] {
  return [
    { id: 'unload', when: { on: 'tick', every: 1, kinds: ['beam'] }, then: [{ do: 'set', to: { rel: 'self' }, var: 'height', value: 0 }] },
    { id: 'hold', when: { on: 'tick', every: 1, kinds: ['pillar'] }, then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: ['beam'] }, var: 'height', value: 2 }] },
    { id: 'brace', when: { on: 'tick', every: 1, kinds: ['beam'] }, if: [{ of: 'self', var: 'height', op: '>=', value: 2 }], then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: ['beam'] }, var: 'height', value: 1 }] },
    // Под слоном доска без держания ломается; доску дракон вылавливает.
    {
      id: 'break', when: { on: 'tick', every: ELEPHANT_STEP, kinds: ['beam'] },
      if: [{ of: 'self', var: 'heat', op: '>=', value: 1 }, { of: 'self', var: 'height', op: '==', value: 0 }],
      then: [
        { do: 'become', to: { rel: 'self' }, kind: 'span' }, { do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 },
        { do: 'set', to: { rel: 'self' }, var: 'light', value: 0 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 },
      ],
    },
    // Шаг слона в две фазы: «подходит» (light) → «стоит на доске» (heat). Иначе правило, обходящее доски слева
    // направо в одном такте, пронесло бы слона через весь мост сразу.
    { id: 'step-on', when: { on: 'tick', every: ELEPHANT_STEP, kinds: ['elephant'] }, if: [{ of: 'self', var: 'heat', op: '>=', value: 1 }], then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: [...beams] }, var: 'light', value: 1 }] },
    {
      id: 'walk', when: { on: 'tick', every: ELEPHANT_STEP, kinds: [...beams] },
      if: [{ of: 'self', var: 'heat', op: '>=', value: 1 }, { of: 'self', var: 'height', op: '>=', value: 1 }],
      then: [{ do: 'atLeast', to: { rel: 'neighbors', kinds: [...beams] }, var: 'light', value: 1 }, { do: 'become', to: { rel: 'neighbors', kinds: ['island'] }, kind: 'beacon' }],
    },
    { id: 'arrive', when: { on: 'tick', every: ELEPHANT_STEP, kinds: [...beams] }, if: [{ of: 'self', var: 'light', op: '>=', value: 1 }], then: [{ do: 'set', to: { rel: 'self' }, var: 'heat', value: 1 }] },
    {
      id: 'lay', when: { on: 'tap', kinds: ['span'] }, if: [{ of: 'hero', var: 'count', op: '>=', value: 1 }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'beam' }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: -1 }],
    },
    {
      id: 'lift', when: { on: 'tap', kinds: ['beam'] },
      then: [
        { do: 'become', to: { rel: 'self' }, kind: 'span' }, { do: 'set', to: { rel: 'self' }, var: 'heat', value: 0 },
        { do: 'set', to: { rel: 'self' }, var: 'light', value: 0 }, { do: 'add', to: { rel: 'hero' }, var: 'count', value: 1 },
      ],
    },
    {
      id: 'post', when: { on: 'tap', kinds: ['pier'] }, if: [{ of: 'hero', var: 'grow', op: '>=', value: 1 }],
      then: [{ do: 'become', to: { rel: 'self' }, kind: 'pillar' }, { do: 'add', to: { rel: 'hero' }, var: 'grow', value: -1 }],
    },
    { id: 'unpost', when: { on: 'tap', kinds: ['pillar'] }, then: [{ do: 'become', to: { rel: 'self' }, kind: 'pier' }, { do: 'add', to: { rel: 'hero' }, var: 'grow', value: 1 }] },
    { id: 'go', when: { on: 'tap', kinds: ['elephant'] }, then: [{ do: 'set', to: { rel: 'self' }, var: 'heat', value: 1 }] },
  ];
}

/**
 * Правка «Пусть доски гнутся, а не ломаются»: доска без держания под слоном прогибается (вид bridge) и держит
 * его. Срабатывает каждый такт, а слон ступает раз в полсекунды и раньше проверки поломки — доска успевает прогнуться.
 */
export const PLANKS_BEND_RULE: V6Rule = {
  id: 'planks-bend', when: { on: 'tick', every: 1, kinds: ['beam'] },
  if: [{ of: 'self', var: 'heat', op: '>=', value: 1 }, { of: 'self', var: 'height', op: '==', value: 0 }],
  then: [{ do: 'become', to: { rel: 'self' }, kind: 'bridge' }, { do: 'set', to: { rel: 'self' }, var: 'height', value: 1 }],
};

export function elephantBridge(seed = 1): GameV6 {
  const piers = ELEPHANT_PIERS[seed % ELEPHANT_PIERS.length];
  const objects: GameV6['world']['objects'] = [
    { id: 'dragon', kind: 'hero', x: 0, y: 0, vars: { count: ELEPHANT_SPANS, grow: ELEPHANT_PILLARS } },
    { id: 'elephant', kind: 'elephant', x: 0, y: 1 },
  ];
  for (let x = 1; x <= ELEPHANT_SPANS; x++) objects.push({ id: 'span' + x, kind: 'span', x, y: 1 });
  objects.push({ id: 'shore', kind: 'island', x: ELEPHANT_SPANS + 1, y: 1 });
  for (const x of piers) objects.push({ id: 'pier' + x, kind: 'pier', x, y: 2 });
  return validateV6({
    version: 6,
    intent: { role: 'dragon', actions: ['build'], forbidden: [], promises: ['elephant-crosses'] },
    controls: { kind: 'tap' },
    world: { dim: '2d', w: ELEPHANT_SPANS + 2, h: 3, objects },
    rules: elephantRules(),
    goal: { type: 'count', kind: 'beacon', atLeast: 1 },
    presentation: {
      hero: 'dragon',
      title: 'Мост для слона',
      camera: 'side',
      hints: ['Коснись пролёта — положишь доску', 'Коснись камня на дне — поставишь опору', 'Опора держит доску над собой и соседние', 'Коснись слона — он пойдёт', 'Доска без опоры под слоном сломается'],
      sound: true,
    },
    revision: { parent: null, engine: 'v6.0', seed, edit: null },
  });
}

/** Игра устроена как мост для слона: доски на пролёты, опоры на камни, слон проверяет мост в движении. */
function elephantShape(g: GameV6) {
  const lay = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('span'));
  const go = g.rules.some((r) => r.when.on === 'tap' && r.when.kinds.includes('elephant'));
  return lay && go && g.goal.type === 'count' && g.goal.kind === 'beacon';
}

/**
 * Кандидат решения «как строитель»: настелить доски слева направо; если доски не гнутся — закрыть опорами все
 * пролёты жадно (самый левый непрочный пролёт — самый правый камень, который до него достаёт); если опор не хватило,
 * снять поставленные и расставить заново;
 * затем отправить слона и ждать. Ход строится по прогону симуляции, поэтому годится из середины игры.
 */
export function planElephant(g: GameV6, from: SimState = startState(g)): Macro[] | undefined {
  if (!elephantShape(g)) return undefined;
  const { w } = g.world;
  const cellOf = (o: { x: number; y: number }) => o.y * w + o.x;
  const bends = g.rules.some((r) => r.then.some((e) => e.do === 'become' && e.kind === 'bridge'));
  const out: Macro[] = [];
  let s = from;
  const step = (m: Macro) => {
    out.push(m);
    if (m.ticks < 0) {
      s = tick(g, s, { cell: m.cell, down: true }).state;
      if (!s.won && !s.error) s = tick(g, s, { cell: m.cell, down: false }).state;
    } else s = tick(g, s, { cell: m.cell, down: false }).state;
  };
  const sky = 1; // клетка (1, 0) — небо над мостом, там дракон ждёт
  for (let n = 0; n < 400 && !s.won && !s.error; n++) {
    const hero = s.objects[s.heroIndex].vars;
    const span = s.objects.filter((o) => o.kind === 'span').sort((a, b) => a.x - b.x)[0];
    const pillars = s.objects.filter((o) => o.kind === 'pillar');
    const covered = (x: number) => pillars.some((p) => Math.abs(p.x - x) <= 1);
    const deck = s.objects.filter((o) => o.kind === 'beam' || o.kind === 'span' || o.kind === 'bridge').map((o) => o.x);
    const weak = deck.filter((x) => !covered(x)).sort((a, b) => a - b)[0];
    const elephant = s.objects.find((o) => o.kind === 'elephant');
    if (span && (hero.count ?? 0) > 0) { step({ cell: cellOf(span), ticks: -1 }); continue; }
    if (!bends && weak !== undefined) {
      const pier = s.objects.filter((o) => o.kind === 'pier' && Math.abs(o.x - weak) <= 1).sort((a, b) => b.x - a.x)[0];
      if (pier && (hero.grow ?? 0) > 0) { step({ cell: cellOf(pier), ticks: -1 }); continue; }
      // Опор не осталось (или камень не достаёт): снять опоры и расставить заново жадно слева.
      if (!pillars.length) return undefined;
      step({ cell: cellOf(pillars[0]), ticks: -1 });
      continue;
    }
    if (elephant && !(elephant.vars.heat ?? 0)) { step({ cell: cellOf(elephant), ticks: -1 }); continue; }
    step({ cell: sky, ticks: 0 });
  }
  return s.won ? out : undefined;
}
