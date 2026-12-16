import { compile, step, type AiWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { matchCollectName } from './collect-macro.ts';

const name = '[а-я]{2,24}(?: [а-я]{2,24}){0,2}';
const cardinal = 'одного|одной|двух|трех|четырех|пяти|[1-5]';
const ordinal = 'первого|первой|второго|второй|третьего|третьей|четвертого|четвертой|пятого|пятой';
const cue = new RegExp('^(?:пусть |сделай,? чтобы )?(' + name +
  ') (?:(?:должен|должна|должно) быть|будет|был|была|было) готов[ао]? (?:сразу )?после (' +
  cardinal + '|' + ordinal + ') (' + name + ')(?:,? а не (?:после )?(' + cardinal + '))?[.!]?$', 'u');
const amounts = ['одного одной первого первой', 'двух второго второй', 'трех третьего третьей',
  'четырех четвертого четвертой', 'пяти пятого пятой'];
const countOf = (word: string) => /^[1-5]$/u.test(word) ? Number(word) : amounts.findIndex(x=>x.split(' ').includes(word))+1;
const directions = ['U','D','L','R'] as const;
// In the demonstrated edit, the neuter noun "яблоко" becomes "яблок" after
// the cardinal and "яблока" after the ordinal; the count matcher omits -о.
const countedName = (s: string) => s.trim().replace(/(^| )яблок(?:а|о|и)?$/iu,'$1яблоко');

/** Edits of a named, already-defined product made by collecting pieces.
 * Bind real kinds from the old board and check play rather than JSON counters.
 * No cue (or no grounded identity in the underlying game) means abstain. */
export function verifyExplicitReadyCountEdit(text: string, base: AiWorld,
  evidence: { world: AiWorld; solution: string }, deadline: number): 'edit-ready' | undefined {
  if (text.length > 280) return;
  const parsed = cue.exec(text.normalize('NFKC').toLowerCase().replaceAll('ё','е').trim().replace(/\s+/gu,' '));
  if (!parsed) return;
  const [, product, quantity, pieces, excluded] = parsed;
  const count = countOf(quantity);
  if (!count || excluded && countOf(excluded) === count) return;
  const old = compile(base);
  if ('err' in old) return;
  const products = Object.entries(old.K).filter(([,k])=>matchCollectName(k.name,product));
  const resources = Object.entries(old.K).filter(([,k])=>matchCollectName(countedName(k.name),countedName(pieces)));
  if (products.length !== 1 || resources.length !== 1) return;
  const [[ready]] = products, [[piece]] = resources;
  const locations = old.start.obj.filter(([id])=>id===piece);
  if (!locations.length || old.K[piece].push || old.K[piece].solid || old.start.obj.some(([id])=>id===ready)) return;
  // The change asks for a new count, not to make a previously manual recipe
  // automatic. Ground only a uniquely sourced old automatic transformation.
  const sources = old.rules.flatMap(r=>r.do.flatMap(a=>
    a.t==='all' && a.to===ready ? [r.when.t==='auto' ? a.from : ''] : a.t==='it' && a.k===ready ? [''] : []));
  const source = sources[0];
  if (!source || sources.some(id=>id!==source) || old.K[source].push) return;
  const origin = old.start.obj.filter(([id])=>id===source);
  if (origin.length!==1 || source===piece) return;
  const isPickupCounter = (v: string) => {
    const writes = old.rules.flatMap(r=>r.do.flatMap(a=> (a.t==='add'||a.t==='set') && a.v===v ? [{r,a}] : []));
    return writes.length && writes.every(({r,a})=>r.when.t==='touch' && r.when.k===piece &&
      a.t==='add' && a.n===1 && r.do.some(action=>action.t==='rmit' || action.t==='it' && action.k!==piece));
  };
  // Do not turn a separate prerequisite (a room, timer or other task) into
  // an automatic on-pickup recipe just because the old event was auto.
  for (const r of old.rules.filter(r=>r.do.some(a=>a.t==='all' && a.to===ready))) {
    const gates = r.if.filter(c=>c.t!=='any' || c.k!==source);
    if (gates.length!==1 || !(gates[0].t==='no' && gates[0].k===piece ||
      gates[0].t==='counter' && isPickupCounter(gates[0].v))) return;
  }
  const cell = origin[0][1];
  const g = compile(evidence.world);
  if ('err' in g || locations.length < count || g.rules.some(r=>r.do.some(a=>
    a.t==='it' && a.k===piece || a.t==='all' && a.to===piece))) return 'edit-ready';

  type State = { s: typeof g.start; picked: number };
  const has = (s: typeof g.start, id: string, at: number) => s.obj.some(([k,p])=>k===id && p===at);
  const make = ({s,picked}: State, d: Direction): State => {
    const after = step(g,s,d), at = after.hero;
    // At most the piece on the entered square was collected on this move.
    // Disappearing other pieces cannot be credited to a single touch.
    if (at!==s.hero && has(s,piece,at) && !has(after,piece,at)) picked++;
    return {s:after,picked};
  };
  const isReady = (s: State) => has(s.s,ready,cell);
  const invalid = (before: State, after: State) => {
    if (isReady(after)) return after.picked!==count || before.picked!==count-1;
    return after.s.end==='win' || after.s.end!=='lose' && after.picked>=count;
  };

  // Verify a winning path actually cooks the named product on its old square.
  const start = {s:g.start,picked:0};
  let state = start, proven = false;
  for (const dir of evidence.solution as Iterable<Direction>) {
    const next = make(state,dir);
    if (invalid(state,next)) return 'edit-ready';
    if (isReady(next)) { proven = true; break; }
    state = next;
  }
  if (!proven) return 'edit-ready';

  // Another route may reveal an early result or a delay hidden by that path.
  // States after a correct first readiness need no further checking.
  const limit = Math.min(deadline, Date.now()+110);
  const key = ({s,picked}: State) => g.key(s)+'|'+picked;
  const queue = [start], seen = new Set([key(start)]);
  for (let i=0;i<queue.length;i++) {
    if (seen.size>1800 || Date.now()>=limit) return 'edit-ready';
    for (const d of directions) {
      const after = make(queue[i],d);
      if (invalid(queue[i],after)) return 'edit-ready';
      if (after.s.end || isReady(after)) continue;
      const k = key(after);
      if (!seen.has(k)) { seen.add(k); queue.push(after); }
    }
  }
}
