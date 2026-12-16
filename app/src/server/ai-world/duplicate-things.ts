import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts'
import { safeText } from '../text-policy.ts'

type Entity = { id: string; name: string; emoji: string }
type Thing = Entity & { body: 'item' | 'solid' | 'push'; count: number }
type Condition = { check: string; name: string; op: string; n: number }
type Effect = { act: string; name: string; to: string; n: number }
type Rule = { event: string; thing: string; zone: string; if: Condition[]; then: Effect[]; say: string }
type Wire = { title: string; goal: string; hero: { name: string; emoji: string }; things: Thing[]
  zones: (Entity & { size: number })[]; forms: (Entity & { body: string })[]; rules: Rule[]; main: number }
export type DuplicateAiWorldThingsResult =
  | { raw: unknown; reason?: undefined; path?: undefined }
  | { raw: unknown; reason: 'duplicate-thing-rules'; path: string }

type R = Record<string, unknown>
const has = (v: unknown, fields: string): v is R => !!v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === fields.split(' ').length && fields.split(' ').every(k => Object.hasOwn(v, k))
const n = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= lo && v <= hi
const list = (v: unknown, max: number): v is unknown[] => Array.isArray(v) && v.length <= max
const text = (v: unknown, max: number, lo = 1): v is string =>
  typeof v === 'string' && v.length <= max && (lo === 0 || !!v.trim()) && safeText(v)
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-z][a-z0-9]{0,11}$/u.test(v) &&
  v !== 'constructor' && v !== 'prototype'
const symbol = (v: unknown): v is string => v === '' || id(v)
const kind = (v: R) => id(v.id) && text(v.name, 24) && isAiWorldGlyph(v.emoji)
const body = (v: unknown) => v === 'item' || v === 'solid' || v === 'push'

// The provider supplies JSON. Don't invoke an accessor or make an invalid
// strict-schema plan valid by dropping one of its malformed duplicate rows.
function plain(v: unknown, depth = 0, cap = { nodes: 880 }): boolean {
  if (--cap.nodes < 0 || depth > 7) return false
  if (typeof v === 'string') return v.length <= 120
  if (typeof v === 'number') return Number.isFinite(v)
  if (!v || typeof v !== 'object') return false
  const ar = Array.isArray(v), proto = Object.getPrototypeOf(v)
  const keys = Reflect.ownKeys(v)
  if (ar ? proto !== Array.prototype || v.length > 16 || keys.length !== v.length + 1
    : proto !== Object.prototype && proto !== null || keys.length > 9) return false
  return (ar ? Array.from({ length: v.length }, (_, i) => String(i)) : keys).every(k => {
    if (typeof k !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(k)) return false
    const d = Object.getOwnPropertyDescriptor(v, k)
    return !!d?.enumerable && Object.hasOwn(d, 'value') && plain(d.value, depth + 1, cap)
  })
}

const checks = ['counter', 'hero_on_zone', 'none_left', 'some_left']
const actions = ['add', 'subtract', 'set', 'remove_it', 'turn_it', 'turn_all', 'remove_all', 'win', 'lose']
const events = ['touch', 'enter', 'thing_on_zone', 'after_move']
const oneOf = (v: unknown, values: readonly string[]): v is string => typeof v === 'string' && values.includes(v)

function wire(raw: unknown): Wire | undefined {
  if (!plain(raw) || !has(raw, 'title goal hero things zones forms rules main') ||
      !text(raw.title, 44) || !text(raw.goal, 120) || !has(raw.hero, 'name emoji') ||
      !text(raw.hero.name, 24) || !isAiWorldGlyph(raw.hero.emoji) ||
      !list(raw.things, 8) || !raw.things.length || !list(raw.zones, 4) ||
      !list(raw.forms, 8) || !list(raw.rules, 16) || !n(raw.main, 0, raw.rules.length - 1)) return
  const { things, zones, forms, rules } = raw
  if (!things.every(t => has(t, 'id name emoji body count') && kind(t) && body(t.body) && n(t.count, 1, 14)) ||
      !zones.every(z => has(z, 'id name emoji size') && kind(z) && n(z.size, 1, 8)) ||
      !forms.every(f => has(f, 'id name emoji body') && kind(f) && (f.body === 'item' || f.body === 'solid')) ||
      !rules.every(r => has(r, 'event thing zone if then say') && oneOf(r.event, events) && symbol(r.thing) &&
        symbol(r.zone) && list(r.if, 6) && list(r.then, 6) && text(r.say, 72, 0) &&
        r.if.every(c => has(c, 'check name op n') && oneOf(c.check, checks) && id(c.name) &&
          oneOf(c.op, ['>=', '<=', '==', '<', '>']) && n(c.n, 0, 99)) &&
        r.then.every(a => has(a, 'act name to n') && oneOf(a.act, actions) && symbol(a.name) && symbol(a.to) &&
          n(a.n, 0, 99)))) return
  const p = raw as Wire
  const instances = [...p.things, ...p.zones, ...p.forms]
  if (new Set(instances.map(x => x.id)).size !== instances.length ||
      p.things.reduce((sum, thing) => sum + thing.count, 0) > 14 ||
      p.rules.reduce((sum, r) => sum + 1 + r.if.length + r.then.length, 0) > 64 ||
      p.rules.flatMap(r => r.then).filter(a => a.act === 'win').length !== 1) return
  if (!safeText([p.title,p.goal,p.hero.name,...instances.map(x => x.name),...p.rules.map(r => r.say)]
    .filter(Boolean).join(' '))) return
  return p
}

type Group = { leader: string; members: string[]; count: number }
type Merge<T> = { value: T; path?: undefined } | { path: string }
const keyName = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/ +/gu, ' ')
const presence = (c: Condition): boolean => c.check === 'none_left' || c.check === 'some_left'
const bulk = (a: Effect): boolean => a.act === 'turn_all' || a.act === 'remove_all'
const into = (a: Effect): boolean => a.act === 'turn_all' || a.act === 'turn_it'
const signature = (r: Rule) => JSON.stringify([r.event, r.thing, r.zone,
  r.if.map(c => JSON.stringify([c.check,c.name,c.op,c.n])).sort(),
  r.then.map(a => [a.act,a.name,a.to,a.n]), r.say])

function mightRepeat(raw: unknown) {
  if (!raw || typeof raw !== 'object') return false
  const things: unknown = Object.getOwnPropertyDescriptor(raw, 'things')?.value
  if (!list(things, 8)) return false
  const seen = new Set<string>()
  for (let i = 0; i < things.length; i++) {
    const row: unknown = Object.getOwnPropertyDescriptor(things, i)?.value
    if (!row || typeof row !== 'object') return false
    const name: unknown = Object.getOwnPropertyDescriptor(row, 'name')?.value
    if (typeof name !== 'string' || name.length > 24) return false
    const key = keyName(name)
    if (seen.has(key)) return true
    seen.add(key)
  }
  return false
}

/**
 * Quotient only provably indistinguishable per-copy object IDs. For touch, the
 * engine dispatches the first matching rule for that actual piece; identical
 * ordered programs can therefore be shared. Counter IDs have their own
 * namespace and are never renamed. The caller still runs strict build/proof.
 */
export function normalizeDuplicateAiWorldThings(raw: unknown): DuplicateAiWorldThingsResult {
  try {
    if (!mightRepeat(raw)) return { raw }
    const p = wire(raw)
    if (!p) return { raw }
    const fail = (path: string): DuplicateAiWorldThingsResult => ({ raw, reason: 'duplicate-thing-rules', path })
    const byName = new Map<string, { first: Thing; members: string[]; count: number }>()
    for (const [i, t] of p.things.entries()) {
      const key = keyName(t.name), before = byName.get(key)
      if (!before) { byName.set(key, { first: t, members: [t.id], count: t.count }); continue }
      for (const field of ['name', 'emoji', 'body'] as const) {
        if (t[field] !== before.first[field]) return fail('/things/' + i + '/' + field)
      }
      before.members.push(t.id)
      before.count += t.count
    }
    const links = new Map<string, Group>()
    for (const { first, members, count } of byName.values()) {
      if (members.length > 1) {
        const group = { leader: first.id, members, count }
        for (const member of members) links.set(member, group)
      }
    }
    if (!links.size) return { raw }

    function mergeChecks(r: Rule, i: number): Merge<Condition[]> {
      const scoped = new Map<Group, { set: Set<string>; first: number }>()
      for (const [pos, at] of r.if.entries()) {
        const group = presence(at) && links.get(at.name)
        if (!group) continue
        if (at.check !== 'none_left' || at.op !== '==' || at.n !== 0) return { path: '/rules/' + i + '/if/' + pos }
        if (!scoped.has(group)) scoped.set(group, { set: new Set(), first: pos })
        scoped.get(group)!.set.add(at.name)
      }
      for (const [group, { set, first }] of scoped) {
        if (set.size !== group.members.length) return { path: '/rules/' + i + '/if/' + first }
      }
      // "No A AND no B" is exactly "no merged". "Some A AND some B" is
      // weaker after merging and was refused, as was "no A" by itself.
      return { value: r.if.flatMap((c, pos) => {
        const group = presence(c) && links.get(c.name)
        return !group ? [c] : scoped.get(group)?.first === pos ? [{ ...c, name: group.leader }] : []
      }) }
    }

    function mergeEffects(r: Rule, i: number): Merge<Effect[]> {
      const value: Effect[] = []
      for (let j = 0; j < r.then.length; j++) {
        const a = r.then[j], at = '/rules/' + i + '/then/' + j
        if (into(a) && links.has(a.to)) return { path: at + '/to' }
        const group = bulk(a) && links.get(a.name)
        if (!group) { value.push(a); continue }
        // Only a contiguous block over the full old kind union may become a
        // bulk operation. Each target remains unchanged; no interleaved effects.
        const block = r.then.slice(j, j + group.members.length)
        if (block.length !== group.members.length || new Set(block.map(b => b.name)).size !== block.length ||
            block.some(b => b.act !== a.act || b.to !== a.to || b.n !== 0 || links.get(b.name) !== group))
          return { path: at }
        value.push({ ...a, name: group.leader })
        j += block.length - 1
      }
      return { value }
    }

    const transformed: Rule[] = []
    const ordered = new Map<string, { i: number; rule: Rule }[]>()
    for (const [i, r] of p.rules.entries()) {
      const group = links.get(r.thing)
      // On-zone dispatch iterates all objects per rule in global phase order.
      // Even matching aliases could reorder two pieces' effects. Likewise
      // disabled-main on one old ID isn't disabled-main on the whole union.
      if (group && r.event === 'thing_on_zone') return fail('/rules/' + i + '/event')
      if (group && r.event !== 'touch') return fail('/rules/' + i + '/thing')
      if (group && i === p.main) return fail('/main')
      const c = mergeChecks(r, i)
      if (c.path !== undefined) return fail(c.path)
      const a = mergeEffects(r, i)
      if (a.path !== undefined) return fail(a.path)
      const rule = { ...r, thing: group?.leader ?? r.thing, if: c.value, then: a.value }
      transformed.push(rule)
      if (group) {
        if (!ordered.has(r.thing)) ordered.set(r.thing, [])
        ordered.get(r.thing)!.push({ i, rule })
      }
    }

    const dropped = new Set<number>()
    for (const group of new Set(links.values())) {
      const first = ordered.get(group.leader) ?? []
      for (const peer of group.members.slice(1)) {
        const other = ordered.get(peer) ?? []
        const differs = other.findIndex(({ rule }, i) => !first[i] || signature(first[i].rule) !== signature(rule))
        if (differs >= 0 || other.length !== first.length) {
          const index = other[differs]?.i ?? first[other.length]?.i
          return fail(index === undefined ? '/things/' + p.things.findIndex(t => t.id === peer) : '/rules/' + index)
        }
        for (const { i } of other) dropped.add(i)
      }
    }

    const things = p.things.flatMap(t => {
      const group = links.get(t.id)
      return !group ? [t] : group.leader === t.id ? [{ ...t, count: group.count }] : []
    })
    const rules = transformed.filter((_, i) => !dropped.has(i))
    const main = p.main - [...dropped].filter(i => i < p.main).length
    return { raw: structuredClone({ ...p, things, rules, main }) }
  } catch {
    return { raw } // Invalid data is the original schema validator's job.
  }
}
