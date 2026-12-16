// Closed, deterministic rules for an AI-proposed world. Model output is data, never code.
import { isAiWorldGlyph } from './glyph.ts'
import { disabledMainStaticallyUnwinnable } from './static-proof.ts'

export type Direction = 'U' | 'D' | 'L' | 'R'
export type WorldKind = { char?: string; name: string; emoji: string; solid?: boolean; push?: boolean }
export type WorldRule = { when: string; if: string[]; do: string[]; say?: string }
export type AiWorld = {
  title: string
  goal: string
  hero: { name: string; emoji: string }
  kinds: Record<string, WorldKind>
  ground: string[]
  things: string[]
  rules: WorldRule[]
  main: number
}
export type WorldState = { hero: number; obj: [string, number][]; vars: Record<string, number>; end: '' | 'win' | 'lose' }

type Trigger =
  | { t: 'touch' | 'enter'; k: string }
  | { t: 'on'; k: string; z: string }
  | { t: 'auto' }
type Comparator = '>=' | '<=' | '==' | '<' | '>'
type Check =
  | { t: 'zone' | 'no' | 'any'; k: string }
  | { t: 'pair'; k: string; left: string; right: string; occupied: boolean }
  | { t: 'counter'; v: string; op: Comparator; n: number }
type Action =
  | { t: 'add' | 'set'; v: string; n: number }
  | { t: 'rmit' | 'win' | 'lose' }
  | { t: 'it' | 'rm'; k: string }
  | { t: 'all'; from: string; to: string }
type CompiledRule = { when: Trigger; if: Check[]; do: Action[]; say?: string }
export type CompiledWorld = {
  w: number
  h: number
  K: Record<string, WorldKind>
  ground: (string | undefined)[]
  start: WorldState
  rules: CompiledRule[]
  world: AiWorld
  key: (state: WorldState) => string
}
export type CompileError = { err: string[] }

const ID = '[a-z][a-z0-9]{0,11}'
const idPattern = new RegExp('^' + ID + '$')
const whenPattern = new RegExp('^(?:(touch|enter) ('+ID+')|('+ID+') on ('+ID+')|(auto))$')
const ifPattern = new RegExp('^(?:('+ID+') *(>=|<=|==|<|>) *(\\d{1,2})|hero on ('+ID+')|(no|any) ('+ID+'))$')
const pairPattern = new RegExp('^pair ('+ID+') ('+ID+') ('+ID+') ([01])$')
const doPattern = new RegExp('^(?:('+ID+')([+-])(\\d)|('+ID+')=(\\d{1,2})|(remove) it|(turn) it ('+ID+')|(remove) all ('+ID+')|(turn) all ('+ID+') ('+ID+')|(win|lose))$')
const LIMITS = {
  size: 8,
  kinds: 28,
  objects: 24,
  rules: 24,
  clauses: 8,
  instructions: 64,
  states: 12_000,
  moves: 70,
  searchMs: 180,
} as const
const directions: readonly Direction[] = ['U', 'D', 'L', 'R']
const delta: Record<Direction, readonly [number, number]> = { U: [0,-1], D: [0,1], L: [-1,0], R: [1,0] }

const isId = (v: string) => idPattern.test(v) && !/[^a-z0-9]/.test(v) && v !== 'constructor' && v !== 'prototype'
const own = (value: object, key: string) => Object.hasOwn(value, key)
const label = (v: unknown, length: number, optional = false): v is string =>
  typeof v === 'string' && v.length <= length && (optional || !!v.trim()) && !/[\u0000-\u001f\u007f-\u009f]/u.test(v)

// Prose moderation lives in the plan and store. Here require a visible, single-line cue.
const visibleCaption = (v: unknown) => label(v, 72) && !/[\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(v)
  && /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(v.replace(/\p{Default_Ignorable_Code_Point}/gu, ''))

function record(v: unknown, maxKeys: number): v is Record<string, unknown> {
  if (!v || typeof v !== 'object') return false
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) return false
  const keys = Reflect.ownKeys(v)
  return keys.length <= maxKeys && keys.every(k => {
    const d = Object.getOwnPropertyDescriptor(v, k)
    return typeof k === 'string' && d?.enumerable === true && own(d, 'value')
  })
}
function hasOnly(v: unknown, required: string[], optional: string[] = []): v is Record<string, unknown> {
  return record(v, required.length + optional.length)
    && required.every(k => own(v, k))
    && Object.keys(v).every(k => required.includes(k) || optional.includes(k))
}
function dataArray(v: unknown, max: number, min = 0): v is unknown[] {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length < min || v.length > max) return false
  const keys = Reflect.ownKeys(v)
  if (keys.length !== v.length + 1) return false
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i))
    if (!d || d.enumerable !== true || !own(d, 'value')) return false
  }
  return true
}
function error(message: string): CompileError {
  return { err: [message] }
}

export function compile(input: unknown): CompiledWorld | CompileError {
  if (!hasOnly(input, ['title', 'goal', 'hero', 'kinds', 'ground', 'things', 'rules', 'main'])) {
    return error('Ожидался объект мира: title, goal, hero, kinds, ground, things, rules, main')
  }
  const { title, goal, hero, kinds, ground, things, rules, main } = input
  if (!label(title, 100) || !label(goal, 240) || !hasOnly(hero, ['name','emoji'])
    || !label(hero.name, 60) || !isAiWorldGlyph(hero.emoji)) return error('Нужны короткие title, goal и hero с name и emoji')
  if (!record(kinds, LIMITS.kinds) || !Object.keys(kinds).length) return error('Недопустимый список видов kinds')
  const K: Record<string, WorldKind> = Object.create(null)
  const chars = new Map<string, string>()
  for (const [id, kind] of Object.entries(kinds)) {
    if (!isId(id) || !hasOnly(kind, ['name','emoji'], ['char','solid','push'])
      || !label(kind.name, 60) || !isAiWorldGlyph(kind.emoji)
      || (own(kind, 'solid') && typeof kind.solid !== 'boolean') || (own(kind, 'push') && typeof kind.push !== 'boolean')) {
      return error('Недопустимый вид в kinds')
    }
    if (own(kind, 'char')) {
      if (typeof kind.char !== 'string' || kind.char.length !== 1 || !/^[!-~]$/.test(kind.char)
        || kind.char === '@' || kind.char === '.' || chars.has(kind.char)) return error('Символ вида должен быть уникальным и не совпадать с @ или .')
      chars.set(kind.char, id)
    }
    K[id] = {
      name: kind.name,
      emoji: kind.emoji,
      ...(typeof kind.char === 'string' ? { char: kind.char } : {}),
      ...(typeof kind.solid === 'boolean' ? { solid: kind.solid } : {}),
      ...(typeof kind.push === 'boolean' ? { push: kind.push } : {}),
    }
  }

  if (!dataArray(things, LIMITS.size, 1) || !dataArray(ground, LIMITS.size, things.length) || ground.length !== things.length
    || typeof things[0] !== 'string' || !things[0].length || things[0].length > LIMITS.size) return error('Карта: ground и things должны иметь одинаковые размеры до 8×8')
  const w = things[0].length, h = things.length
  const groundCells: (string | undefined)[] = new Array(w * h)
  const objects: WorldState['obj'] = []
  const groundRows: string[] = [], thingRows: string[] = []
  let heroCell: number | undefined
  for (let y = 0; y < h; y++) {
    const gr = ground[y], tr = things[y]
    if (typeof gr !== 'string' || typeof tr !== 'string' || gr.length !== w || tr.length !== w) return error('Карта: все строки должны быть одной длины')
    groundRows.push(gr)
    thingRows.push(tr)
    for (let x = 0; x < w; x++) {
      const index = y * w + x
      const floor = gr[x], thing = tr[x]
      if (floor !== '.') {
        const id = chars.get(floor)
        if (!id || K[id].push) return error('ground: неизвестный или подвижный вид')
        groundCells[index] = id
      }
      if (thing === '@') {
        if (heroCell !== undefined) return error('На карте нужен ровно один @')
        heroCell = index
      } else if (thing !== '.') {
        const id = chars.get(thing)
        if (!id) return error('things: неизвестный вид')
        if (objects.length >= LIMITS.objects) return error('На карте слишком много предметов')
        objects.push([id,index])
      }
    }
  }
  const heroFloor = heroCell === undefined ? undefined : groundCells[heroCell]
  if (heroCell === undefined || (heroFloor && K[heroFloor].solid)) {
    return error('Герой @ должен начать на проходимой клетке')
  }

  if (!dataArray(rules, LIMITS.rules, 1) || typeof main !== 'number' || !Number.isInteger(main)
    || main < 0 || main >= rules.length) return error('main должен указывать на существующее правило')
  const parsed: CompiledRule[] = [], sourceRules: WorldRule[] = []
  const observed = new Set<string>()
  const captionTriggers = new Set<string>()
  let hasVictory = false
  let instructions = 0
  for (const [i, rule] of rules.entries()) {
    const invalid = (field: string) => error('Правило ' + i + ': недопустимое ' + field)
    if (!hasOnly(rule, ['when','if','do'], ['say']) || !label(rule.when, 32)
      || !dataArray(rule.if, LIMITS.clauses) || !dataArray(rule.do, LIMITS.clauses)
      || (own(rule, 'say') && !label(rule.say, 120, true))) return invalid('описание')
    instructions += 1 + rule.if.length + rule.do.length
    if (instructions > LIMITS.instructions) return error('Слишком много условий и действий')
    const event = whenPattern.exec(rule.when)
    if (!event) return invalid('when')
    let when: Trigger
    if (event[1] === 'touch' || event[1] === 'enter') {
      if (!own(K, event[2])) return invalid('when: неизвестный вид')
      when = { t: event[1], k: event[2] }
    } else if (event[3]) {
      if (!own(K, event[3]) || !own(K, event[4])) return invalid('when: неизвестный вид')
      when = { t: 'on', k: event[3], z: event[4] }
    } else when = { t: 'auto' }

    // A caption is a fallback, never an action. Keep the original first-match
    // order, but reject anything that could mask a later effect on this event.
    // Auto/on can run without a new contact, so never allow captions alone there.
    const caption = rule.do.length === 0
    if (caption) {
      if (i === main || (when.t !== 'touch' && when.t !== 'enter') ||
          !own(rule, 'say') || !visibleCaption(rule.say) ||
          !sourceRules.some(prior => prior.when === rule.when && prior.do.length > 0)) return invalid('описание')
      captionTriggers.add(rule.when)
    } else if (captionTriggers.has(rule.when)) return invalid('действие после подсказки')

    const checks: Check[] = [], conditionText: string[] = []
    for (const c of rule.if) {
      if (!label(c, 48)) return invalid('if')
      const pair = pairPattern.exec(c)
      if (pair) {
        const [, k, left, right, value] = pair
        if (caption || !K[k]?.push || left === right || !K[left] || K[left].solid || !K[right] || K[right].solid ||
            groundCells.filter(z => z === left).length !== 1 || groundCells.filter(z => z === right).length !== 1 ||
            objects.filter(([kind]) => kind === k).length < 2) return invalid('if: нужны два разных места и два подвижных груза')
        checks.push({ t: 'pair', k, left, right, occupied: value === '1' })
        conditionText.push(c)
        continue
      }
      const m = ifPattern.exec(c)
      if (!m) return invalid('if')
      if (m[1]) {
        // Resource thresholds must belong to real effects, never to spoken hints.
        if (!isId(m[1]) || (caption && m[1] !== 'step')) return invalid('имя счётчика')
        // A fallback cannot affect reachability or turn a blocked move into progress.
        if (!caption) observed.add(m[1])
        checks.push({ t: 'counter', v: m[1], op: m[2] as Comparator, n: Number(m[3]) })
      } else {
        const k = m[4] || m[6]
        if (!own(K, k)) return invalid('if: неизвестный вид')
        checks.push({ t: m[4] ? 'zone' : m[5] === 'no' ? 'no' : 'any', k })
      }
      conditionText.push(c)
    }

    const actions: Action[] = [], actionText: string[] = []
    for (let j = 0; j < rule.do.length; j++) {
      const a = rule.do[j]
      if (!label(a, 48)) return invalid('do')
      const m = doPattern.exec(a)
      if (!m) return invalid('do')
      if (m[1] || m[4]) {
        const v = m[1] || m[4]
        if (!isId(v) || v === 'step') return invalid('имя изменяемого счётчика (step только для чтения)')
        actions.push(m[1] ? { t: 'add', v, n: Number(m[3]) * (m[2] === '+' ? 1 : -1) } : { t: 'set', v, n: Number(m[5]) })
      } else if (m[6] || m[7]) {
        if (when.t !== 'touch' && when.t !== 'on') return invalid('it без предмета события')
        if (m[7] && !own(K, m[8])) return invalid('do: неизвестный вид')
        actions.push(m[6] ? { t: 'rmit' } : { t: 'it', k: m[8] })
      } else if (m[9]) {
        if (!own(K, m[10])) return invalid('do: неизвестный вид')
        actions.push({ t: 'rm', k: m[10] })
      } else if (m[11]) {
        if (!own(K, m[12]) || !own(K, m[13])) return invalid('do: неизвестный вид')
        actions.push({ t: 'all', from: m[12], to: m[13] })
      } else if (m[14] === 'win' || m[14] === 'lose') {
        if (j !== rule.do.length - 1) return invalid('win/lose не в конце')
        hasVictory ||= m[14] === 'win'
        actions.push({ t: m[14] })
      } else return invalid('do')
      actionText.push(a)
    }
    const say = typeof rule.say === 'string' ? { say: rule.say } : {}
    parsed.push({ when, if: checks, do: actions, ...say })
    sourceRules.push({ when: rule.when, if: conditionText, do: actionText, ...say })
  }
  if (!hasVictory) return error('Нет правила с win')

  // Order of overlapping objects is observable (first blocking object and touch order).
  // Only counters read by a rule can affect future behavior; unset and 0 are identical.
  const relevant = [...observed].sort()
  const key = (s: WorldState) => s.hero + '|' + s.end + '|' + s.obj.map(([id,p]) => id+':'+p).join(',') + '|'
    + relevant.map(v => own(s.vars, v) ? s.vars[v] : 0).join(',')
  return {
    w, h, K, ground: groundCells, start: { hero: heroCell, obj: objects, vars: { step: 0 }, end: '' }, rules: parsed, key,
    world: { title, goal, hero: { name: hero.name, emoji: hero.emoji }, kinds: K, ground: groundRows, things: thingRows, rules: sourceRules, main },
  }
}



function advanceState(g: CompiledWorld, before: WorldState, dir: Direction, disabled: number, messages?: string[]): WorldState {
  if (before.end || !own(delta, dir)) return before
  const s: WorldState = { hero: before.hero, obj: before.obj.map(([k,p]) => [k,p]), vars: { ...before.vars }, end: '' }
  s.vars.step = Math.min(99, (s.vars.step ?? 0) + 1)

  const [dx,dy] = delta[dir]
  const move = (p: number) => {
    const x = p % g.w + dx, y = Math.floor(p / g.w) + dy
    return x < 0 || y < 0 || x >= g.w || y >= g.h ? -1 : y * g.w + x
  }
  const solidFloor = (p: number) => {
    const k = g.ground[p]
    return !!k && !!g.K[k].solid
  }
  type Piece = WorldState['obj'][number]
  const blocking = (o: Piece) => g.K[o[0]].solid || g.K[o[0]].push
  const to = move(s.hero)
  const events: { t: 'touch' | 'enter'; k: string; it?: Piece }[] = []
  // Only a physical push changes a piece's position. Transformations keep its
  // identity/cell. The edge needs no saved flag and is reproducible on replay.
  let pushed: { piece: Piece; from: number } | undefined
  if (to >= 0) {
    const here = s.obj.filter(o => o[1] === to)
    const solid = here.find(blocking)
    let go = !solidFloor(to)
    if (go && solid) {
      const afterPush = move(to)
      if (g.K[solid[0]].push && afterPush >= 0 && !solidFloor(afterPush) && !s.obj.some(o => o[1] === afterPush && blocking(o))) {
        pushed = { piece: solid, from: to }
        solid[1] = afterPush
      } else go = false
    }
    const floor = g.ground[to]
    if (go) {
      s.hero = to
      for (const o of here) events.push({ t: 'touch', k: o[0], it: o })
      if (floor) events.push({ t: 'enter', k: floor })
    } else if (solid) events.push({ t: 'touch', k: solid[0], it: solid })
    else if (floor) events.push({ t: 'touch', k: floor })
  }

  const allowed = (r: CompiledRule) => r.if.every(c => {
    if (c.t === 'zone') return g.ground[s.hero] === c.k
    if (c.t === 'pair') {
      // Read both positions now; no counter, contact edge or remembered plate flag.
      const left = s.obj.find(([k, cell]) => k === c.k && g.ground[cell] === c.left)
      const right = s.obj.find(([k, cell]) => k === c.k && g.ground[cell] === c.right)
      return (!!left && !!right && left !== right) === c.occupied
    }
    if (c.t === 'no' || c.t === 'any') return s.obj.some(o => o[0] === c.k) === (c.t === 'any')
    if (c.t !== 'counter') return false
    const v = own(s.vars, c.v) ? s.vars[c.v] : 0
    switch (c.op) {
      case '>=': return v >= c.n
      case '<=': return v <= c.n
      case '==': return v === c.n
      case '<': return v < c.n
      case '>': return v > c.n
    }
  })
  const act = (r: CompiledRule, it?: Piece, count = true) => {
    if (messages && r.say && (count || r.do.some(a => a.t !== 'add' && a.t !== 'set'))) messages.push(r.say)
    for (const a of r.do) {
      switch (a.t) {
        case 'add': if (count) s.vars[a.v] = Math.max(0, Math.min(20, (own(s.vars, a.v) ? s.vars[a.v] : 0) + a.n)); break
        case 'set': if (count) s.vars[a.v] = a.n; break
        case 'rmit': if (it) {
          const i = s.obj.indexOf(it)
          if (i !== -1) s.obj.splice(i, 1)
        } break
        case 'it': if (it && s.obj.includes(it)) it[0] = a.k; break
        case 'rm': s.obj = s.obj.filter(o => o[0] !== a.k); break
        case 'all': for (const o of s.obj) if (o[0] === a.from) o[0] = a.to; break
        case 'win': case 'lose': s.end = a.t; return
      }
    }
  }
  for (const ev of events) {
    if (s.end) break
    if (ev.it && !s.obj.includes(ev.it)) continue
    const r = g.rules.find((r,i) => i !== disabled && r.when.t === ev.t && r.when.k === ev.k
      && (ev.it || !r.do.some(a => a.t === 'rmit' || a.t === 'it')) && allowed(r))
    if (r) act(r, ev.it)
  }
  for (let i = 0; i < g.rules.length && !s.end; i++) {
    const r = g.rules[i]
    if (i === disabled || r.when.t !== 'on') continue
    const { k, z } = r.when
    for (const o of [...s.obj]) {
      if (s.end) break
      if (o[0] === k && g.ground[o[1]] === z && s.obj.includes(o) && allowed(r))
        act(r, o, pushed?.piece === o && g.ground[pushed.from] !== z)
    }
  }
  const fired = new Set<number>()
  for (let roll = 0; roll < 6 && !s.end; roll++) {
    let repeat = false
    for (let i = 0; i < g.rules.length && !s.end; i++) {
      const r = g.rules[i]
      if (i === disabled || r.when.t !== 'auto' || fired.has(i) || !allowed(r)) continue
      fired.add(i)
      act(r)
      repeat = true
    }
    if (!repeat) break
  }
  return s
}

export function step(g: CompiledWorld, state: WorldState, direction: Direction): WorldState {
  return advanceState(g, state, direction, -1)
}

export function advance(g: CompiledWorld, before: WorldState, direction: Direction): {
  state: WorldState; outcome: 'noop' | 'progress' | 'win' | 'lose'; say: string[]
} {
  const say: string[] = []
  const state = advanceState(g, before, direction, -1, say)
  if (state === before) return { state, outcome: 'noop', say }
  if (state.end) return { state, outcome: state.end, say }
  const changed = g.key(before) !== g.key(state) || Object.entries(state.vars).some(([v,n]) => v !== 'step' && n !== (before.vars[v] ?? 0))
  return { state, outcome: changed ? 'progress' : 'noop', say }
}

export function play(g: CompiledWorld, path: string): WorldState {
  if (typeof path !== 'string' || path.length > LIMITS.moves || /[^UDLR]/.test(path)) return g.start
  let s = g.start
  for (const d of path) {
    if (s.end) break
    s = step(g, s, d as Direction)
  }
  return s
}

export type SearchOptions = { maxStates?: number; maxMoves?: number; deadline?: number; disabledRule?: number }
export type SearchResult = { status: 'won'; path: string } | { status: 'unreachable' | 'exhausted' }
export type ProofResult = { ok: true; path: string } | { ok: false; reason: 'unsolvable' | 'main-not-needed' | 'exhausted' }
const bounded = (n: number | undefined, fallback: number, max: number) =>
  n === undefined ? fallback : Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0

export function search(g: CompiledWorld, options: SearchOptions = {}): SearchResult {
  const maxStates = bounded(options.maxStates, 9_000, LIMITS.states)
  const maxMoves = bounded(options.maxMoves, LIMITS.moves, LIMITS.moves)
  const disabled = options.disabledRule ?? -1
  const remaining = options.deadline === undefined ? LIMITS.searchMs : Math.min(LIMITS.searchMs, options.deadline - Date.now())
  if (maxStates < 1 || !(remaining > 0) || !Number.isInteger(disabled) || disabled < -1 || disabled >= g.rules.length) return { status: 'exhausted' }
  const until = performance.now() + remaining
  const queue: { state: WorldState; path: string }[] = [{ state: g.start, path: '' }]
  const seen = new Set([g.key(g.start)])
  // Nodes beyond the depth limit may later be found at the limit from another
  // parent. Do not equate clipping a frontier with exhausting the full graph.
  const clipped = new Set<string>()
  let clippedWin = false
  for (let i = 0; i < queue.length; i++) {
    if (performance.now() >= until) return { status: 'exhausted' }
    const { state, path } = queue[i]
    for (const d of directions) {
      const next = advanceState(g, state, d, disabled)
      if (next.end === 'win') {
        if (path.length < maxMoves) return { status: 'won', path: path + d }
        clippedWin = true
        continue
      }
      if (next.end) continue
      const k = g.key(next)
      if (seen.has(k)) continue
      if (path.length >= maxMoves) {
        if (clipped.size >= maxStates) return { status: 'exhausted' }
        clipped.add(k)
      } else {
        if (seen.size >= maxStates) return { status: 'exhausted' }
        seen.add(k)
        queue.push({ state: next, path: path + d })
      }
    }
  }
  return clippedWin || [...clipped].some(k => !seen.has(k)) ? { status: 'exhausted' } : { status: 'unreachable' }
}

export function solve(g: CompiledWorld, max?: number): string | undefined {
  const result = search(g, { maxStates: max })
  return result.status === 'won' ? result.path : undefined
}

/** A winning trace is not enough. Exhaust the reachable graph with only main disabled. */
export function prove(g: CompiledWorld, options: Omit<SearchOptions, 'disabledRule'> = {}): ProofResult {
  const ordinary = search(g, { ...options, disabledRule: -1 })
  if (ordinary.status !== 'won') return { ok: false, reason: ordinary.status === 'unreachable' ? 'unsolvable' : 'exhausted' }
  if (play(g, ordinary.path).end !== 'win') return { ok: false, reason: 'unsolvable' }
  if (disabledMainStaticallyUnwinnable(g)) return { ok: true, path: ordinary.path }
  const alternate = search(g, { ...options, disabledRule: g.world.main })
  if (alternate.status === 'won') return { ok: false, reason: 'main-not-needed' }
  if (alternate.status !== 'unreachable') return { ok: false, reason: 'exhausted' }
  return { ok: true, path: ordinary.path }
}
