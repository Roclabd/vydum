import { compile, step, type AiWorld, type CompiledWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { disabledMainStaticallyUnwinnable } from '../../shared/ai-world/static-proof.ts';
import { aiWorldKindLabel } from '../../shared/ai-world/presentation.ts';
import { safeText } from '../text-policy.ts';

type Rule = CompiledWorld['rules'][number];
const label = (name: string) => /^(?:Открыто: )?[\p{L}\p{N}][\p{L}\p{N} -]{0,59}$/u.test(name) && safeText(name);

function inspected(world: AiWorld) {
  const g = compile(world);
  if ('err' in g) return;
  const labels = [g.world.hero.name, ...Object.values(g.K).map(k => k.name)];
  if (!labels.every(label) || !safeText(labels.join(' '))) return;
  return g;
}

/** Compiled mechanics, not the model's narrative. Cell indices are row-major. */
export function describeAiWorldForCritic(world: AiWorld, solution?: string) {
  const g = inspected(world);
  if (!g) return;
  let final = g.start;
  let path = '';
  if (typeof solution === 'string' && /^[UDLR]{1,70}$/.test(solution)) {
    for (const dir of solution as Iterable<Direction>) {
      final = step(g, final, dir);
      path += dir;
      if (final.end) break;
    }
  }
  const zones = Object.entries(g.K).flatMap(([id, kind]) => {
    const cells = g.ground.flatMap((k, cell) => k === id ? [cell] : []);
    return cells.length ? [{ id, name: kind.name, cells, solid: !!kind.solid }] : [];
  });
  const objects = Object.entries(g.K).map(([id, kind]) => ({
    id, name: kind.name, emoji: kind.emoji, solid: !!kind.solid, push: !!kind.push,
    startCells: g.start.obj.flatMap(([k, cell]) => k === id ? [cell] : []),
  }));
  return {
    hero: { name: g.world.hero.name, startCell: g.start.hero },
    board: { width: g.w, height: g.h },
    objects, zones,
    rules: g.rules.map(r => ({ event: r.when, checks: r.if, effects: r.do })),
    main: g.world.main,
    phases: ['touch_or_enter_first_applicable_per_event', 'object_on_zone', 'auto_up_to_six_passes_each_rule_once'],
    ...(final.end === 'win' ? { proof: { path, final, ...(disabledMainStaticallyUnwinnable(g) ? { mainNecessary: true } : {}) } } : {}),
  };
}

function collects(r: Rule) {
  return r.when.t === 'touch' && r.if.length === 0 &&
    r.do.some(a => a.t === 'rmit') && r.do.filter(a => a.t === 'rmit').length === 1 &&
    r.do.every(a => a.t === 'rmit' || a.t === 'add' && a.n === 1);
}

/** Short literal rules, not a reconstruction of the child's intent or a promise of victory. */
export function aiWorldUnderstanding(world: AiWorld): string[] {
  const g = inspected(world);
  if (!g || Object.values(g.K).some(k => !/[а-яё]/iu.test(aiWorldKindLabel(k)))) return [];
  const n = (id: string) => '«' + aiWorldKindLabel(g.K[id]) + '»';
  const lines: string[] = [];
  const soleTouch = (id: string) => g.rules.filter(r => r.when.t === 'touch' && r.when.k === id).length === 1;
  for (const r of g.rules) {
    if (!r.do.length) continue;
    if (collects(r) && r.when.t === 'touch' && soleTouch(r.when.k)) continue;
    const event = r.when;
    if ((event.t === 'touch' || event.t === 'enter') &&
        g.rules.some((prior, i) => i < g.rules.indexOf(r) && prior.when.t === event.t && prior.when.k === event.k)) return [];
    for (const c of r.if) {
      if (c.t === 'zone') {
        if (!g.ground.includes(c.k)) return [];
      }
    }
    const checks: string[] = [];
    for (const c of r.if) {
      if (c.t === 'zone') checks.push('герой на участке ' + n(c.k));
      else if (c.t === 'no' || c.t === 'any') checks.push((c.t === 'no' ? 'на поле нет ' : 'на поле есть ') + n(c.k));
      else if (c.t === 'pair') checks.push(c.occupied
        ? 'грузы одновременно на участках ' + n(c.left) + ' и ' + n(c.right)
        : 'хотя бы один из участков ' + n(c.left) + ' и ' + n(c.right) + ' без груза');
      else if (c.t === 'counter') {
        const op = ({ '>=': 'не меньше', '>': 'больше', '<=': 'не больше', '<': 'меньше', '==': 'ровно' })[c.op];
        if (c.v === 'step') checks.push('ходов ' + op + ' ' + c.n);
        else {
          const counter = c.v;
          const writers = g.rules.flatMap(r => r.do.filter(a => (a.t === 'add' || a.t === 'set') && a.v === counter).map(a => ({ r, a })));
          const writer = writers[0]?.r;
          if (writers.length !== 1 || !writer || !collects(writer) || writer.when.t !== 'touch' || !soleTouch(writer.when.k)) return [];
          checks.push('собрано ' + op + ' ' + c.n + ' предметов ' + n(writer.when.k));
        }
      }
    }
    const actions: string[] = [];
    for (const a of r.do) {
      if (a.t === 'add' || a.t === 'set') continue; // Internal counters aren't player-facing.
      if (a.t === 'win') actions.push('победа');
      if (a.t === 'lose') actions.push('проигрыш');
      if (a.t === 'all') actions.push('все ' + n(a.from) + ' меняются на ' + n(a.to));
      if (a.t === 'rm') actions.push('все ' + n(a.k) + ' исчезают');
      if (a.t === 'rmit') actions.push('этот предмет исчезает');
      if (a.t === 'it') actions.push('этот предмет меняется на ' + n(a.k));
    }
    if (!actions.length) continue;
    const start = event.t === 'auto' ? 'После хода' :
      event.t === 'on' ? 'Когда ' + n(event.k) + ' на участке ' + n(event.z) :
      event.t === 'enter' ? 'При входе на участок ' + n(event.k) :
      'При касании ' + n(event.k);
    const line = start + (checks.length ? ', если ' + checks.join(' и ') : '') + ': ' + actions.join(', ') + '.';
    if (line.length > 200 || !safeText(line) || lines.length === 3) return [];
    lines.push(line);
  }
  return lines;
}
