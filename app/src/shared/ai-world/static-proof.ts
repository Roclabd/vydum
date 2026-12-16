import type { CompiledWorld } from './engine.ts';

type ProofFacts = Pick<CompiledWorld, 'ground' | 'rules'> & {
  start: Pick<CompiledWorld['start'], 'obj'>;
  world: Pick<CompiledWorld['world'], 'main'>;
};

/**
 * Sufficient negative certificate for the compiled game's start, with only main disabled.
 * Unlike a search cutoff, this excludes a win at every path length. Ordinary winning
 * reachability must be proved separately. False means unknown, not "main is optional".
 */
export function disabledMainStaticallyUnwinnable(g: ProofFacts): boolean {
  const main = g.world.main;
  if (!Number.isInteger(main) || main < 0 || main >= g.rules.length) return false;

  // This overapproximates every kind that can exist: assume all non-main producers
  // can fire, even unreachable/shadowed ones and ones with an absent source.
  const possibleObjects = new Set(g.start.obj.map(([kind]) => kind));
  const terrain = new Set(g.ground);
  for (const [index, rule] of g.rules.entries()) {
    if (index === main) continue;
    for (const action of rule.do) {
      switch (action.t) {
        case 'it': possibleObjects.add(action.k); break;
        case 'all': possibleObjects.add(action.to); break;
        case 'add': case 'set': case 'rmit': case 'rm': case 'win': case 'lose': break;
        default: return false;
      }
    }
  }

  let hasVictory = false;
  for (const [index, rule] of g.rules.entries()) {
    if (!rule.do.some(action => action.t === 'win')) continue;
    hasVictory = true;
    if (index === main) continue;
    const event = rule.when;
    let impossible = false;
    switch (event.t) {
      // A bump into blocked terrain may emit touch; queued object touches can
      // retain their original kind, which is covered by the same upper bound.
      case 'touch': impossible = !possibleObjects.has(event.k) && !terrain.has(event.k); break;
      case 'enter': impossible = !terrain.has(event.k); break;
      case 'on': impossible = !possibleObjects.has(event.k) || !terrain.has(event.z); break;
      case 'auto': break;
      default: return false;
    }
    if (impossible) continue;
    if (rule.if.some(check => (check.t === 'any' && !possibleObjects.has(check.k))
      || (check.t === 'zone' && !terrain.has(check.k)))) continue;
    // Negative presence and counter predicates do not prove impossibility here.
    return false;
  }
  return hasVictory;
}
