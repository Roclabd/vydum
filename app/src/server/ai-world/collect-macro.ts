import { safeText } from '../text-policy.ts';

// Optional, grounded provider lane. It cannot broaden the normal AI route or
// turn a guessed role or an unverified plan into a playable world.
export type CollectMacroAnchors = Readonly<{
  hero: string
  collectible: string
  count: number | 'all'
  quantityToken: string
  effect: 'unlock' | 'transform'
  target: string
  result: string
}>
type MacroArt = { heroEmoji: string; collectibleEmoji: string; targetEmoji: string; resultEmoji: string }
type MacroReply = MacroArt & { hero: string; collectible: string; count: number; effect: 'unlock' | 'transform'; target: string; result: string }
type CollectCheck = { check: 'counter' | 'none_left' | 'some_left'; name: string; op: '=='; n: number }
type CollectAction = { act: 'add' | 'remove_it' | 'turn_all' | 'win'; name: string; to: string; n: number }
type CollectRule = { event: 'touch' | 'after_move'; thing: string; zone: ''; if: CollectCheck[]; then: CollectAction[]; say: string }
export type CollectMacroPlan = {
  title: string
  goal: string
  hero: { name: string; emoji: string }
  things: { id: string; name: string; emoji: string; count: number; body: 'item' | 'solid' }[]
  zones: []
  forms: { id: string; name: string; emoji: string; body: 'item' }[]
  rules: CollectRule[]
  main: 1
}
export type CollectMacroAudit = Readonly<{
  lane: 'collect-then-auto'
  anchors: CollectMacroAnchors
  boardCount: number
  main: 1
}>
type Expansion =
  | { ok: true; plan: CollectMacroPlan; audit: CollectMacroAudit }
  | { ok: false; reason: 'anchors' | 'schema' | 'intent' }

const quantities = new Map([
  ['1', 1], ['один', 1], ['одну', 1], ['одно', 1], ['2', 2], ['два', 2], ['две', 2],
  ['3', 3], ['три', 3], ['4', 4], ['четыре', 4], ['5', 5], ['пять', 5], ['6', 6], ['шесть', 6],
])
const allBoardCount = 3
const canon = (s: string) => s.normalize('NFC').trim().toLowerCase()
const issuedAnchors = new WeakSet<CollectMacroAnchors>()
const rawWord = /^[а-яё]{2,24}(?:-[а-яё]{2,18})?$/iu
const attribute = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ых|их|ого|его|ому|ему|ую|юю|ыми|ими)$/iu
const exclusions = /^(?:не|никогда|никак|ни|без|нельзя|только|лишь|сначала|сперва|после|перед|потом|затем|тогда|пока|когда|если|иначе|или|либо|кроме|вместо|но|а|и|на|под|по|при|из|от|в|у|все|всё|эти|там|тут|сам(?:а|о|и)?|сами|же|уже|автоматически|ровно|хотя|как|сразу|обязательно)$/u
const otherAction = /^(?:косн|касани|нажа|нажми|клик|тап|собер|подбер|откро|преврат|толкн|прыг|постро|прой|перей|принес|найд|полож|убер|вый|подожд|включ|выключ|успе|долет|добеж|переключ|счита|побед|побеж)|(?:ть|ться|чь|ите|йте|ешь|ёшь|ётся|ется|утся|ются)$/u
const ordinal = /^(?:перв|втор|трет|четв[её]рт|пят|шест|седьм|восьм|девят|десят|последн|следующ|предыдущ)(?:ый|ой|ий|ая|ья|яя|ое|ье|ее|ые|ьи|ие|ых|ьих|их|ого|ьего|его|ому|ьему|ему|ую|ью|юю|ыми|ими)$/u
const autoWord = /^(?:сам|сама|само|автоматически)$/iu
const actorReference = /^(?:я|ты|он|она|оно|они|вы|мы|герой|игрок|персонаж)$/iu

function role(s: string): string | undefined {
  if (s.length > 24) return
  const words = s.split(' ')
  if (words.length === 2 && !attribute.test(words[0])) return
  if (words.length > 2 || words.some(w => !rawWord.test(w) || canon(w).split('-').some(part => exclusions.test(part) || ordinal.test(part) || otherAction.test(part)))) return
  return s
}

// Deliberately favor abstention where two roles may denote the same entity
// under inflection. Do not merge resource and target, or a form and its source.
function overlaps(a: string, b: string): boolean {
  const x = canon(a).split(' ').at(-1)!, y = canon(b).split(' ').at(-1)!
  const n = Math.max(3, Math.min(x.length, y.length) - 2)
  return x === y || (x.length >= n && y.length >= n && x.slice(0, n) === y.slice(0, n))
}
function prerequisite(clause: string): { hero: string; quantity: string } | undefined {
  const m = /^(?:(.*?) )?(соберу|подберу|собер[её]шь|подбер[её]шь|собер[её]т|подбер[её]т) (.+)$/iu.exec(clause)
  if (!m) return
  const [, actor = '', verb, quantity] = m
  const w = canon(verb), subject = canon(actor)
  if (w.endsWith('у')) return !subject || subject === 'я' ? { hero: '', quantity } : undefined
  if (w.endsWith('шь')) return !subject || subject === 'ты' ? { hero: '', quantity } : undefined
  if (/^(?:я|ты|он|она|оно|они|вы|мы)$/u.test(subject)) return
  const hero = role(actor)
  if (hero) return { hero, quantity }
}
function outcome(clause: string, present = false): Pick<CollectMacroAnchors, 'effect' | 'target' | 'result'> | undefined {
  // Subject-first and verb-first opening; only subject-first explicit transform.
  const allowed = (verb: string) => present || !['открывается', 'превращается'].includes(canon(verb))
  const inverted = /^(?:(сам|сама|само|автоматически) )?(откроется|открывается) (?:(сам|сама|само|автоматически) )?(.+)$/iu.exec(clause)
  if (inverted) {
    if (!allowed(inverted[2]) || (inverted[1] && inverted[3])) return
    const target = role(inverted[4])
    if (target) return { effect: 'unlock', target, result: '' }
    return
  }
  const m = /^(.+?) (?:(сам|сама|само|автоматически) )?(откроется|открывается|превратится|превращается)(?: (.+))?$/iu.exec(clause)
  if (!m) return
  const [, targetRaw, auto, verb, tail = ''] = m
  const target = role(targetRaw)
  if (!target || !allowed(verb)) return
  if (/^откр/iu.test(verb)) {
    if (!tail || (!auto && autoWord.test(tail))) return { effect: 'unlock', target, result: '' }
    return
  }
  const hit = /^(?:(сам|сама|само|автоматически) )?в (.+)$/iu.exec(tail)
  if (!hit || (auto && hit[1])) return
  const result = role(hit[2])
  if (result && !overlaps(target, result)) return { effect: 'transform', target, result }
}

export function locateCollectMacro(text: string): CollectMacroAnchors | undefined {
  if (typeof text !== 'string' || text.length > 220 || !safeText(text)) return
  let input = text.normalize('NFC').trim().replace(/ +/g, ' ')
  let hero = ''
  const named = /^(?:(?:герой|персонаж) *: *|я *[—–-] *)([^.!?;,]+)[.!] (.+)$/iu.exec(input)
  if (named) {
    const who = role(named[1].trim())
    if (!who) return
    hero = who
    input = named[2]
  }
  input = input.replace(/[.!]$/u, '')
  let quantity: string, change: string
  let present = false
  const imperative = /^(?:(?:сначала|сперва) )?(?:собери|подбери) ([^,.;!?]+)[,.;] (?:и )?(?:(?:только|лишь) )?(?:после этого|затем|потом|тогда) (.+)$/iu.exec(input)
  const indicative = /^(.+?) (?:собирает|подбирает) ([^,.;!?]+)[.;] (?:только|лишь) после этого (.+)$/iu.exec(input)
  if (imperative) {
    quantity = imperative[1]
    change = imperative[2]
  } else if (indicative) {
    const actor = role(indicative[1])
    if (!actor || actorReference.test(actor) || /^(?:кто|некто|кое-кто)/iu.test(actor)
      || (hero && canon(hero) !== canon(actor))) return
    hero = actor
    quantity = indicative[2]
    change = indicative[3]
    present = true
  } else {
    const temporal = /^(?:(?:только )?когда|как только|(?:только )?после того,? как) ([^,.;!?]+), (.+)$/iu.exec(input)
    if (!temporal) return
    const clause = prerequisite(temporal[1])
    if (!clause || (hero && clause.hero && canon(hero) !== canon(clause.hero))) return
    hero ||= clause.hero
    quantity = clause.quantity
    change = temporal[2]
  }
  const match = /^(?:(ровно) )?([^ ]+) (.+)$/iu.exec(quantity)
  if (!match) return
  const token = match[2]
  const quantityToken = match[1] ? match[1] + ' ' + token : token
  const count = canon(token) === 'все' && !match[1] ? 'all' : quantities.get(canon(token))
  const collectible = role(match[3])
  const result = outcome(change, present)
  if (count === undefined || !collectible || !result || overlaps(collectible, result.target)
    || actorReference.test(result.target) || (hero && overlaps(hero, result.target))
    || (result.result && overlaps(collectible, result.result))) return
  const anchors: CollectMacroAnchors = Object.freeze({ hero, collectible, count, quantityToken, ...result })
  issuedAnchors.add(anchors)
  return anchors
}

const string = { type: 'string' } as const
const properties = {
  hero: string, collectible: string, count: { type: 'integer' },
  effect: { type: 'string', enum: ['unlock', 'transform'] },
  target: string, result: string,
  heroEmoji: string, collectibleEmoji: string, targetEmoji: string, resultEmoji: string,
}
export const collectMacroResponseSchema = {
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
}
export const collectMacroSystemPrompt =
  'Верни только JSON по схеме: это краткое описание уже названных ролей, не правила игры. ' +
  'Скопируй точно слова ребёнка, не склоняй иначе и не заменяй: collectible — что собирают; target — что само изменяется; ' +
  'hero — названный герой, иначе ""; effect: unlock (само откроется) или transform (само превратится); ' +
  'result — во что превратится, для unlock ""; count — явное число 1–6, для «все» ровно 0. ' +
  'Добавь по одной простой эмодзи для каждой роли; targetEmoji и resultEmoji разные (до и после). ' +
  'Если не можешь заполнить без догадки, не подменяй слова. Не пиши карту, новый текст или код.';

function read(raw: unknown): MacroReply | undefined {
  try {
    if (!raw || typeof raw !== 'object') return
    const proto = Object.getPrototypeOf(raw)
    if (proto !== Object.prototype && proto !== null) return
    const keys = Reflect.ownKeys(raw)
    if (keys.length !== Object.keys(properties).length) return
    const fields: Record<string, unknown> = Object.create(null)
    for (const key of Object.keys(properties)) {
      const d = Object.getOwnPropertyDescriptor(raw, key)
      if (!d || d.enumerable !== true || !Object.hasOwn(d, 'value')) return
      fields[key] = d.value
    }
    for (const k of ['hero', 'collectible', 'target', 'result']) {
      const s = fields[k]
      if (typeof s !== 'string' || s.length > 24 || !safeText(s)) return
    }
    for (const k of ['heroEmoji', 'collectibleEmoji', 'targetEmoji', 'resultEmoji']) {
      const s = fields[k]
      if (typeof s !== 'string' || s.length > 10 || !/^[\p{Extended_Pictographic}\p{Emoji_Presentation}]\uFE0F?$/u.test(s)) return
    }
    if (fields.effect !== 'unlock' && fields.effect !== 'transform') return
    if (typeof fields.count !== 'number' || !Number.isInteger(fields.count) || fields.count < 0 || fields.count > 6) return
    return fields as MacroReply
  } catch {
    return
  }
}

export function expandCollectMacro(raw: unknown, anchors: CollectMacroAnchors): Expansion {
  if (!issuedAnchors.has(anchors)) return { ok: false, reason: 'anchors' }
  const reply = read(raw)
  if (!reply) return { ok: false, reason: 'schema' }
  if (reply.count !== (anchors.count === 'all' ? 0 : anchors.count) || reply.effect !== anchors.effect
    || canon(reply.hero) !== canon(anchors.hero) || canon(reply.collectible) !== canon(anchors.collectible)
    || canon(reply.target) !== canon(anchors.target) || canon(reply.result) !== canon(anchors.result)
    || reply.targetEmoji.replace(/\uFE0F/g, '') === reply.resultEmoji.replace(/\uFE0F/g, '')) {
    return { ok: false, reason: 'intent' }
  }

  const boardCount = anchors.count === 'all' ? allBoardCount : anchors.count
  const unlock = anchors.effect === 'unlock'
  const resultName = unlock ? anchors.target : anchors.result
  const say = unlock ? 'Открыто: ' + anchors.target : 'Превращение: ' + anchors.target + ' → ' + anchors.result
  const goal = 'Собери ' + anchors.quantityToken.toLowerCase() + ' ' + anchors.collectible + '. Затем ' + anchors.target +
    (unlock ? ' откроется.' : ' превратится в ' + anchors.result + '.')
  const countAction: CollectAction[] = anchors.count === 'all' ? [] : [{ act: 'add', name: 'collected', to: '', n: 1 }]
  const countCheck: CollectCheck[] = anchors.count === 'all' ? [] : [{ check: 'counter', name: 'collected', op: '==', n: boardCount }]
  const main = 1 as const
  const plan: CollectMacroPlan = {
    title: 'После сбора: ' + anchors.target, goal,
    hero: { name: anchors.hero || 'игрок', emoji: reply.heroEmoji },
    things: [
      { id: 'resource', name: anchors.collectible, emoji: reply.collectibleEmoji, count: boardCount, body: 'item' },
      { id: 'target', name: anchors.target, emoji: reply.targetEmoji, count: 1, body: unlock ? 'solid' : 'item' },
    ],
    zones: [],
    forms: [{ id: 'result', name: resultName, emoji: reply.resultEmoji, body: 'item' }],
    rules: [
      { event: 'touch', thing: 'resource', zone: '', if: [], then: [...countAction, { act: 'remove_it', name: '', to: '', n: 0 }], say: '' },
      {
        event: 'after_move', thing: '', zone: '',
        if: [{ check: 'none_left', name: 'resource', op: '==', n: 0 }, { check: 'some_left', name: 'target', op: '==', n: 0 }, ...countCheck],
        then: [{ act: 'turn_all', name: 'target', to: 'result', n: 0 }, { act: 'win', name: '', to: '', n: 0 }],
        say,
      },
    ],
    main,
  }
  return { ok: true, plan, audit: { lane: 'collect-then-auto', anchors, boardCount, main } }
}


type Data = Record<string, unknown>
const object = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v)
const rows = (v: unknown, min: number, max: number): v is Data[] =>
  Array.isArray(v) && v.length >= min && v.length <= max && v.every(object)
const id = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z][a-z0-9]{0,11}$/.test(v) && v !== 'constructor' && v !== 'prototype'

// Check data descriptors before traversing the raw HTTP reply. Non-JSON
// values, extra enumerable keys on arrays, and accessors do not reach the repair.
function planData(v: unknown, depth = 0, budget = { left: 200 }): boolean {
  if (--budget.left < 0 || depth > 6) return false
  if (typeof v === 'string') return v.length <= 120
  if (typeof v === 'number') return Number.isFinite(v)
  if (!v || typeof v !== 'object') return false
  const array = Array.isArray(v), proto = Object.getPrototypeOf(v)
  if (array ? proto !== Array.prototype || v.length > 8 : proto !== Object.prototype && proto !== null) return false
  const keys = Reflect.ownKeys(v)
  if (array ? keys.length !== v.length + 1 : keys.length > 8) return false
  return (array ? Array.from({ length: v.length }, (_, i) => String(i)) : keys).every(k => {
    if (typeof k !== 'string' || ['constructor', 'prototype', '__proto__'].includes(k)) return false
    const d = Object.getOwnPropertyDescriptor(v, k)
    return !!d && d.enumerable === true && Object.hasOwn(d, 'value') && planData(d.value, depth + 1, budget)
  })
}

export function matchCollectName(name: unknown, anchored: string): boolean {
  if (typeof name !== 'string') return false
  const a = canon(anchored), b = canon(name)
  if (a === b) return true
  const aw = a.split(' '), bw = b.split(' ')
  if (aw.length !== bw.length || aw.slice(0, -1).join(' ') !== bw.slice(0, -1).join(' ')) return false
  // Only short, attested count inflections on the same noun (орех/ореха,
  // монета/монеты); no fuzzy stem or ID prefix guessing.
  const stems = (w: string) => [w, ...['а', 'я', 'ов', 'ев', 'ей', 'ы', 'и', 'у', 'ю']
    .filter(suffix => w.endsWith(suffix) && w.length - suffix.length >= 3).map(suffix => w.slice(0, -suffix.length))]
  return stems(aw.at(-1)!).some(stem => stems(bw.at(-1)!).includes(stem))
}

const slots = (a: Data, act: string, name = '', to = '', n = 0) =>
  a.act === act && a.name === name && a.to === to && a.n === n

/**
 * Complete a missing form declaration only. The model must already have
 * authored the exact pickup, auto effect and win. Caller still runs the
 * ordinary full schema, safety, reachability and disabled-main proof.
 */
export function completeAnchoredCollectPlan(raw: unknown, anchors: CollectMacroAnchors): unknown {
  if (!issuedAnchors.has(anchors) || anchors.count === 'all') return raw
  try {
    if (!object(raw) || !planData(raw)) return raw
  } catch { return raw }
  const { hero, things, zones, forms, rules, main } = raw
  if (!object(hero) || typeof hero.name !== 'string' || typeof hero.emoji !== 'string'
    || !rows(things, 2, 2) || !rows(zones, 0, 0) || !rows(forms, 0, 0) || !rows(rules, 2, 3)
    || typeof main !== 'number' || !Number.isInteger(main) || !rules[main]) return raw
  const renameHero = !!anchors.hero && /^(?:hero|игрок)$/u.test(canon(hero.name))
  if (anchors.hero && !renameHero && canon(hero.name) !== canon(anchors.hero)) return raw

  const resources = things.filter(t => matchCollectName(t.name, anchors.collectible))
  const targets = things.filter(t => typeof t.name === 'string' && canon(t.name) === canon(anchors.target))
  if (resources.length !== 1 || targets.length !== 1) return raw
  const [resource] = resources, [target] = targets
  if (resource === target || !id(resource.id) || !id(target.id) || resource.id === target.id
    || resource.count !== anchors.count || resource.body !== 'item'
    || target.count !== 1 || (target.body !== 'item' && target.body !== 'solid')
    || (anchors.effect === 'unlock' && target.body !== 'solid')) return raw

  if (rules.some(r => r.zone !== '' || typeof r.say !== 'string' || !rows(r.if, 0, 2) || !rows(r.then, 1, 2))) return raw
  const automatic = rules[main]
  if (automatic.event !== 'after_move' || automatic.thing !== '' || !rows(automatic.if, 1, 2)
    || !rows(automatic.then, 1, 2)) return raw
  const checks = automatic.if
  if (!checks.some(c => c.check === 'none_left' && c.name === resource.id)
    || checks.some(c => c.op !== '==' || c.n !== 0 || !(c.check === 'none_left' && c.name === resource.id
      || c.check === 'some_left' && c.name === target.id))
    || (checks.length === 2 && !checks.some(c => c.check === 'some_left'))) return raw
  const [change, autoWin] = automatic.then
  const nextId = change.to
  if (!id(nextId) || nextId === resource.id || nextId === target.id || !slots(change, 'turn_all', target.id, nextId)) return raw

  const pickups = rules.filter(r => r.event === 'touch' && r.thing === resource.id)
  if (pickups.length !== 1) return raw
  const [pickup] = pickups
  if (!rows(pickup.if, 0, 0) || !rows(pickup.then, 1, 2) || !slots(pickup.then.at(-1)!, 'remove_it')) return raw
  if (pickup.then.length === 2) {
    const add = pickup.then[0]
    if (!id(add.name) || add.name === 'step' || !slots(add, 'add', add.name, '', 1)) return raw
  }
  if (autoWin) {
    if (rules.length !== 2 || !slots(autoWin, 'win')) return raw
  } else {
    const end = rules.find(r => r !== automatic && r !== pickup)
    if (rules.length !== 3 || !end || end.event !== 'touch' || end.thing !== nextId
      || !rows(end.if, 0, 0) || !rows(end.then, 1, 1) || !slots(end.then[0], 'win')) return raw
  }

  const unlock = anchors.effect === 'unlock'
  const preferred = unlock ? '🔓' : '✨'
  const emoji = target.emoji === preferred ? (unlock ? '🔑' : '🌟') : preferred
  return {
    ...raw,
    ...(renameHero ? { hero: { ...hero, name: anchors.hero } } : {}),
    forms: [{ id: nextId, name: unlock ? anchors.target : anchors.result, emoji, body: unlock ? 'item' : target.body }],
  }
}
