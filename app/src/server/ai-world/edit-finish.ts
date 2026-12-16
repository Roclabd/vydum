import { compile, step, type AiWorld, type CompiledWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { matchCollectName } from './collect-macro.ts';
import { winsBeforeOriginalContacts } from './semantics.ts';

const name = '[а-я]{2,24}(?: [а-я]{2,24}){0,2}';
const phrase = new RegExp('^(?:теперь )?(?:(?:я )?(?:побеждаю|выигрываю)|победа) при касании (' + name +
  '),? а не (?:при касании )?(' + name + ')[.!]?$', 'u');
const directions = ['U','D','L','R'] as const;
const touches = (r: CompiledWorld['rules'][number], id: string) => r.when.t === 'touch' && r.when.k === id;
const wins = (r: CompiledWorld['rules'][number]) => r.do.at(-1)?.t === 'win';

function originalNamedObject(g: CompiledWorld, name: string) {
  const hits = Object.entries(g.K).filter(([,k]) => matchCollectName(k.name,name));
  if (hits.length !== 1) return;
  const [[id]] = hits;
  if (!g.ground.includes(id) && g.start.obj.some(([k]) => k === id)) return id;
}

type FinishCondition = CompiledWorld['rules'][number]['if'][number];

function countedPickup(g: CompiledWorld, condition: Extract<FinishCondition, {t:'counter'}>): {id:string;count:number}|undefined {
  const {v,op,n} = condition;
  const count = op === '==' || op === '>=' ? n : op === '>' ? n+1 : 0;
  if (!count || v === 'step') return;
  const writers = g.rules.flatMap(r=>r.do.flatMap(a=>('v' in a && a.v===v) ? [{r,a}] : []));
  if (writers.length!==1) return;
  const [{r,a}] = writers;
  // Do not infer a pickup requirement from scores, timers, reusable switches,
  // or counters which can be set/increased elsewhere.
  if (a.t!=='add' || a.n!==1 || r.when.t!=='touch' || !r.do.some(effect=>effect.t==='rmit')) return;
  if (g.K[r.when.k]?.solid) return;
  return {id:r.when.k,count};
}

/**
 * The requested replacement is the contact that WINS, not a caption, a
 * different practical edit, or a switch which can win on another move.
 */
export function verifyExplicitTouchFinishEdit(text: string, base: AiWorld,
  evidence: { world: AiWorld; solution: string }, deadline: number): 'edit-finish' | undefined {
  if (text.length > 280) return;
  const cue = phrase.exec(text.normalize('NFKC').toLowerCase().replaceAll('ё','е').trim().replace(/\s+/gu,' '));
  if (!cue || [cue[1],cue[2]].some(n => /(?:^| )(?:и|или|либо|кроме|его|ее|их|него|нее|этих|любого|каждого|всех)(?: |$)/u.test(n))) return;
  const before = compile(base), after = compile(evidence.world);
  if ('err' in before || 'err' in after) return;
  const to = originalNamedObject(before,cue[1]), from = originalNamedObject(before,cue[2]);
  if (!to || !from || to === from) return;
  const finish = after.rules.find(wins);
  if (!finish || touches(finish,from)) return 'edit-finish';

  if (!touches(finish,to)) {
    // Keep dispatch/priority intact; suppress effects only for this one
    // contact. This permits contact -> immediate automatic win, without
    // trusting a delayed latch or a timer as the finishing contact.
    const silent = { ...after, rules: after.rules.map(r => touches(r,to) ? { ...r, do: [] } : r) };
    const independentWin = (s: CompiledWorld['start'], d: Direction) => step(silent,s,d).end === 'win';
    let s = after.start;
    for (const d of evidence.solution as Iterable<Direction>) {
      const next = step(after,s,d);
      if (next.end === 'win' && independentWin(s,d)) return 'edit-finish';
      s = next;
    }
    // A valid demo path is not a certificate for other winning paths.
    // The local budget is independent of the model/app's global timeout.
    const limit = Math.min(deadline,Date.now()+100);
    const pending = [after.start], seen = new Set([after.key(after.start)]);
    for (let i=0;i<pending.length;i++) {
      if (seen.size>1800 || Date.now()>=limit) return 'edit-finish';
      for (const d of directions) {
        const next = step(after,pending[i],d);
        if (next.end === 'win' && independentWin(pending[i],d)) return 'edit-finish';
        if (next.end) continue;
        const key = after.key(next);
        if (!seen.has(key)) { seen.add(key); pending.push(next); }
      }
    }
  }

  const prior = before.rules.find(wins);
  if (!prior || !touches(prior,from)) return;
  const budget = {left:1400};
  for (const condition of prior.if) {
    // Retain distinct pickups only if that's what the old independent guard
    // meant. Equivalent conditions and different representations are fine.
    const numeric: ReturnType<typeof countedPickup> = condition.t==='counter' ? countedPickup(before,condition) : undefined;
    const k = condition.t==='no' ? condition.k : numeric?.id;
    if (!k || k===from || k===to) continue;
    const startingCount = before.start.obj.filter(([kind])=>kind===k).length;
    const count = numeric?.count ?? startingCount;
    if (!count || count>startingCount || before.K[k]?.push || before.ground.includes(k) || before.rules.some(r=>
      r.when.t==='on' && r.when.k===k || r.do.some(a=>
        a.t==='rm' && a.k===k || a.t==='all' && (a.from===k || a.to===k) || a.t==='it' && a.k===k))) continue;
    if (winsBeforeOriginalContacts(after,evidence.solution,{id:k,count,startingCount,pickupOnly:!!numeric},budget))
      return 'edit-finish';
  }
}
