import { play, search, type CompiledWorld } from '../../shared/ai-world/engine.ts';
import { disabledMainStaticallyUnwinnable } from '../../shared/ai-world/static-proof.ts';

export type PlacementCausality = 'required' | 'effect-optional' | 'effect-unproven';

/** For an already solved and grounded placement idea with a later finish. */
export function checkPlacementCausality(
  g: CompiledWorld, affectedId: string, deadline: number, winningPath?: string,
): PlacementCausality {
  if (!Number.isFinite(deadline) || Date.now() >= deadline || !g.start.obj.some(([id]) => id === affectedId))
    return 'effect-unproven';
  let changed = false;
  const rules = g.rules.map(rule => {
    const subject = rule.when.t === 'on' || rule.when.t === 'touch' ? rule.when.k : undefined;
    const actions = rule.do.map(action => {
      // Keep the dispatched event, eligibility, order, and any counter or other
      // co-effects. In particular removing turn_it would permit a bare terrain
      // touch to select a rule which originally required the object.
      if (action.t === 'it' && subject === affectedId && action.k !== affectedId) {
        changed = true;
        return { ...action, k: affectedId };
      }
      if (action.t === 'all' && action.from === affectedId && action.to !== affectedId) {
        changed = true;
        return { ...action, to: affectedId };
      }
      return action;
    });
    return { ...rule, do: actions };
  });
  if (!changed) return 'effect-unproven';
  const altered = { ...g, rules };
  if (winningPath && play(altered, winningPath).end === 'win') return 'effect-optional';
  if (Date.now() >= deadline) return 'effect-unproven';

  // Static absence certificate with a sentinel "disabled" rule that does
  // nothing. This asks it about the whole altered game without disabling main
  // a second time; notably it can prove absence of a required mutated kind.
  if (disabledMainStaticallyUnwinnable({
    ...altered, rules: [...rules, { when: { t: 'auto' }, if: [], do: [] }],
    world: { ...g.world, main: rules.length },
  })) return 'required';
  const proof = search(altered, { deadline });
  return proof.status === 'won' ? 'effect-optional'
    : proof.status === 'unreachable' ? 'required' : 'effect-unproven';
}
