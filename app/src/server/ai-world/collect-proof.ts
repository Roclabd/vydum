import { compile, step, type AiWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { matchCollectName, type CollectMacroAnchors } from './collect-macro.ts';

type Gate = 'hero' | 'number' | 'condition' | 'trigger';
export function verifyExplicitAutoCollect(
  input: CollectMacroAnchors,
  result: { world: AiWorld; solution: string },
): Gate | undefined {
  const g = compile(result.world);
  if ('err' in g) return 'condition';
  if (input.hero && !matchCollectName(g.world.hero.name,input.hero)) return 'hero';
  const kinds = Object.entries(g.K);
  const initial = (id: string) => g.start.obj.filter(o=>o[0]===id);
  const resources = kinds.filter(([id,v])=>initial(id).length && matchCollectName(v.name,input.collectible));
  const originals = kinds.filter(([id,v])=>initial(id).length && matchCollectName(v.name,input.target));
  if (resources.length!==1 || originals.length!==1) return 'condition';
  const [[resource]] = resources, [[target,from]] = originals;
  if (resource===target) return 'condition';
  const pickups = g.rules.filter(r=>r.do.some(a=>a.t==='all'&&a.from===resource || a.t==='rm'&&a.k===resource ||
    (a.t==='rmit'||a.t==='it')&&(r.when.t==='touch'||r.when.t==='on')&&r.when.k===resource));
  if (!pickups.length || pickups.some(r=>r.when.t!=='touch'||r.when.k!==resource||
      r.do.some(a=>a.t==='rm'&&a.k===resource||a.t==='all'&&a.from===resource))) return 'condition';
  const originalCount = initial(resource).length;
  const amount = input.count==='all' ? originalCount : input.count;
  if (originalCount<amount) return 'number';
  const legalOutcome = (to: string) => {
    const next = g.K[to];
    if (!next) return false;
    if (input.effect==='transform') return matchCollectName(next.name,input.result);
    // Opening retains the named object and actually opens it or depicts it
    // as open. Removing the object proves passage only for a named barrier.
    return (matchCollectName(next.name,input.target) ||
      matchCollectName(next.name.replace(/^открыт[а-яё]* +| +открыт[а-яё]*$/giu,''),input.target)) &&
      (from.solid && !next.solid || /(?:^| )открыт[а-яё]*(?: |$)/iu.test(next.name));
  };
  const removalsAllowed = input.effect==='unlock' && from.solid &&
    /(?:^| )(?:дверь|двери|ворота|калитка|реш[её]тка|шлагбаум)$/iu.test(input.target);
  const alters = g.rules.flatMap(r=>r.do.flatMap(a=> a.t==='all'&&a.from===target ? [{r,to:a.to}] :
    a.t==='rm'&&a.k===target || (a.t==='rmit'||a.t==='it')&&
      (r.when.t==='touch'||r.when.t==='on')&&r.when.k===target ? [{r,to:''}] : []));
  if (!alters.length || alters.some(({to})=>to ? !legalOutcome(to) : !removalsAllowed)) return 'condition';
  if (alters.some(({r})=>r.when.t!=='auto')) return 'trigger';
  // With the ordinary proof's path, observe the old object change, not just
  // a win or a caption that says the action occurred.
  const closedCount=initial(target).length;
  let state=g.start, opened=false;
  for (const d of result.solution) {
    const next=step(g,state,d as Direction);
    if (!opened && next.obj.filter(o=>o[0]===target).length < closedCount) {
      const remaining=next.obj.filter(o=>o[0]===resource).length;
      if (originalCount-remaining!==amount) return 'number';
      opened=true;
    }
    if (next.end==='win') return opened ? undefined : 'condition';
    state=next;
  }
  return 'condition';
}
