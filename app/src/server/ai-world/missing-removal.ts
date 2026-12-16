type Fields = Record<string, unknown>;
const object = (x: unknown): x is Fields => !!x && typeof x === 'object' && !Array.isArray(x);
const rows = (x: unknown): x is Fields[] => Array.isArray(x) && x.length <= 32 && x.every(object);

/**
 * Call only after a normalized plan was compiled but reported unsolvable.
 * A starting piece is invariant if nothing can remove it or change its kind.
 * Diagnose a direct win prerequisite only; an alleged writer is enough to
 * abstain, even if it is unreachable. Never repair the authored plan here.
 */
export function missingRemovalPrerequisite(plan: unknown): 'missing-removal-prerequisite' | undefined {
  if (!object(plan) || !rows(plan.rules) || !rows(plan.things)) return;
  const rules = plan.rules.flatMap(r =>
    rows(r.if) && rows(r.then) ? [{ event:r.event, thing:r.thing, checks:r.if, effects:r.then }] : []);
  if (rules.length !== plan.rules.length) return;
  const winners = rules.filter(r => r.effects.some(a => a.act === 'win'));
  if (winners.length !== 1) return;
  for (const c of winners[0].checks) {
    if (c.check !== 'none_left' || c.op !== '==' || c.n !== 0 || typeof c.name !== 'string') continue;
    const id = c.name;
    if (!plan.things.some(t => t.id === id && typeof t.count === 'number' && t.count > 0)) continue;
    const potentialWriter = rules.some(r => r.effects.some(a =>
      (a.act === 'remove_all' || a.act === 'turn_all' && a.to !== id) && a.name === id ||
      (a.act === 'remove_it' || a.act === 'turn_it' && a.to !== id) && r.thing === id &&
        (r.event === 'touch' || r.event === 'thing_on_zone'),
    ));
    if (!potentialWriter) return 'missing-removal-prerequisite';
  }
}
