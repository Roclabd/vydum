import { compile, step, type AiWorld, type CompiledWorld, type Direction, type WorldState } from '../../shared/ai-world/engine.ts'
import { matchCollectName } from './collect-macro.ts'
import { locateAiWorldOrderedTouch } from './ordered-touch-hint.ts'

type CompiledRule = CompiledWorld['rules'][number]
type Gate = 'condition' | 'trigger' | 'number'

// Only disambiguate from the requested effect and entire noun group, never
// from glyphs or an incidental mention elsewhere in the generated prose.
const normalized = (s: string) => s.normalize('NFC').trim().toLowerCase().replaceAll('ё', 'е').replace(/ {2,}/g, ' ')
const adjective = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ых|их|ого|его|ому|ему|ую|юю|ыми|ими|ей|ом|ем)$/u
function matches(candidate: string, requested: string) {
  const x = normalized(candidate).split(' '), y = normalized(requested).split(' ')
  return x.length === y.length && x.slice(0, -1).every((a, i) => a.replace(adjective, '') === y[i].replace(adjective, '')) &&
    matchCollectName(x.at(-1), y.at(-1)!)
}

const opens = /(?: (?:чтобы|чтоб) (?:открыть|отпереть) | (?:откроется|открывается) (?:только|лишь) )/u
const barrier = /(?:^| )(?:двер[ьи]|ворот[ао]|калитк[аиу]|решетк[аиу]|шлагбаум[а]?|люк[а]?|зам(?:ок|ка))$/u
const lightOn = /(?: (?:чтобы|чтоб) (?:зажечь|включить) | (?:загорается|загорится|зажигается|зажжется|включится) (?:только|лишь) )/u
const offOrBroken = /(?:^| )(?:разбит[а-я]*|сломан[а-я]*|потух[а-я]*|погасш[а-я]*|выключенн[а-я]*|разрушенн[а-я]*)(?: |$)/u
const lighting = /(?: (?:чтобы|чтоб) (?:зажечь|погасить) | (?:загорается|загорится|зажигается|зажжется|гаснет|погаснет) (?:только|лишь) )/u

/**
 * A solvable winner and a caption do not prove an explicit visible result.
 * Use the builder's winning trace, but require the same target to visibly
 * change by its own eligible touch, after N separate pickup steps.
 * Unbound aliases, moving/recreated originals and unsupported phrasing abstain.
 */
export function verifyExplicitOrderedTouch(
  text: unknown, evidence: { world: AiWorld; solution: string },
): Gate | undefined {
  const input = locateAiWorldOrderedTouch(text)
  if (typeof text !== 'string' || input?.outcome !== 'visible-change') return
  const g = compile(evidence.world)
  if ('err' in g) return 'condition'
  const original = (name: string) => [...new Set(g.start.obj.map(([id]) => id))]
    .filter(id => matches(g.K[id].name, name))
  const resources = original(input.collectible), targets = original(input.target)
  if (resources.length !== 1 || targets.length !== 1 || resources[0] === targets[0]) return
  const [resource] = resources, [target] = targets
  const from = g.K[target]
  const sources = g.start.obj.filter(([id]) => id === target)
  if (sources.length !== 1 || from.push || g.K[resource].push || g.ground.includes(target)) return
  const [[, targetAt]] = sources
  const resourceCells = new Set(g.start.obj.filter(([id]) => id === resource).map(([, p]) => p))
  if (resourceCells.size < input.count) return 'number'
  if (g.rules.some(r => r.do.some(a => a.t === 'it' && a.k === resource || a.t === 'all' && a.to === resource))) return

  const idea = normalized(text)
  const allowRemoval = from.solid && opens.test(idea) && barrier.test(normalized(from.name))
  const visible = (id: string) => {
    const next = g.K[id]
    if (lightOn.test(idea)) {
      const after = normalized(next.name)
      const noun = normalized(from.name).split(' ').at(-1)!
      if (offOrBroken.test(after) || !after.split(' ').some(w => matchCollectName(w,noun))) return false
    }
    // A name alone should not stand in for lighting on a small playfield.
    const differentGlyph = next.emoji.replaceAll('\uFE0F', '') !== from.emoji.replaceAll('\uFE0F', '')
    return differentGlyph || !lighting.test(idea) && from.solid !== next.solid
  }
  const eligible = (r: CompiledRule, vars: WorldState['vars'], state: WorldState, to: number) => r.if.every(c => {
    if (c.t === 'zone') return g.ground[to] === c.k
    if (c.t === 'no' || c.t === 'any') return state.obj.some(o => o[0] === c.k) === (c.t === 'any')
    if (c.t !== 'counter') return false
    const n = Object.hasOwn(vars, c.v) ? vars[c.v] : 0
    switch (c.op) {
      case '==': return n === c.n
      case '>=': return n >= c.n
      case '>': return n > c.n
      case '<=': return n <= c.n
      case '<': return n < c.n
    }
  })
  const delta = { U: -g.w, D: g.w, L: -1, R: 1 }
  const touched = (id: string, before: WorldState, after: WorldState) => {
    const nextStep = Math.min(99, (before.vars.step ?? 0) + 1)
    return g.rules.find(r => r.when.t === 'touch' && r.when.k === id &&
      eligible(r, { ...before.vars, step: nextStep }, before, after.hero))
  }
  const alters = (r: CompiledRule | undefined, id: string) => r?.do.find(a => a.t === 'it' && a.k !== id ||
    a.t === 'all' && a.from === id && a.to !== id || a.t === 'rmit' || a.t === 'rm' && a.k === id)
  const reachedCell = (s: WorldState, d: Direction) => {
    const at = s.hero + delta[d]
    if (at < 0 || at >= g.w * g.h || d === 'L' && s.hero % g.w === 0 || d === 'R' && at % g.w === 0) return
    return at
  }

  let state = g.start, count = 0, changed = false
  for (const dir of evidence.solution as Iterable<Direction>) {
    const at = reachedCell(state, dir)
    const next = step(g, state, dir)
    if (!changed && state.obj.some(([id, p]) => id === target && p === targetAt) &&
        !next.obj.some(([id, p]) => id === target && p === targetAt)) {
      if (count < input.count) return 'number'
      if (at !== targetAt) return 'trigger'
      // The target is initially alone on its cell and does not move. If
      // another piece now shares the cell, don't guess directed eligibility.
      if (state.obj.filter(([, p]) => p === targetAt).length > 1) return
      const effect = alters(touched(target, state, next), target)
      if (!effect) return 'trigger'
      const to = effect.t === 'it' ? effect.k : effect.t === 'all' ? effect.to : undefined
      if (to ? !visible(to) || !next.obj.some(([id, p]) => id === to && p === targetAt) :
        !allowRemoval || next.obj.some(([, p]) => p === targetAt)) return 'condition'
      changed = true
    }
    // Count original pieces touched and lost on a distinct step; a bulk
    // action cannot credit other pieces, and a later move can't claim them.
    if (at !== undefined && resourceCells.has(at) && state.obj.some(([id, p]) => id === resource && p === at) &&
        !next.obj.some(([id, p]) => id === resource && p === at)) {
      if (state.obj.filter(([, p]) => p === at).length > 1) return
      const pickup = alters(touched(resource, state, next), resource)
      if (pickup?.t !== 'rmit' && pickup?.t !== 'it') return 'number'
      resourceCells.delete(at)
      count++
    }
    if (next.end === 'win') return changed ? undefined : 'condition'
    state = next
  }
  return 'condition'
}
