import { safeText } from '../text-policy.ts'

export type AiWorldZoneAnchors = Readonly<{ thing: string; zone: string }>

const marker = /^(?:только|лишь)$/u
const auto = /^(?:сам|сама|само|автоматически)$/u
const result = /^(?:загорается|загорится|зажигается|зажжется|гаснет|погаснет|тает|растает|плавится|расплавится|замерзает|замерзнет|открывается|откроется|расцветает|расцветет|прорастает|прорастет)$/u
const push = /^(?:толкай|толкни|затолкай|затолкни|подтолкни|двигай|сдвинь|передвинь|подвинь|перемести|перемещай)$/u
const infinitive = /^(?:толкать|толкнуть|затолкать|затолкнуть|сдвинуть|передвинуть|двигать|переместить)$/u
const preposition = /^(?:на|в|во)$/u
const word = /^[а-я]{2,24}$/u
const reserved = /^(?:и|или|либо|но|не|ни|без|нельзя|нет|только|лишь|сначала|потом|затем|после|перед|пока|когда|если|иначе|ровно|сразу|обязательно|несколько|все|всё|всех|другой|другую|другая|второй|первый|обе|оба|еще|её|ее|его|их|ему|ней|ту|этот|эту|та|тот|тут|там|туда|этой|этом|тоже|на|в|во|под|по|при|из|от|к|через|рядом|около|над|до|за|сам|сама|само|автоматически|которая|который|которое|каждый|ой|вдруг|слева|справа|впереди|позади|сверху|снизу|ярко|близко|вдалеке|наружу|внутрь)$/u
const person = /^(?:я|ты|он|она|оно|они|мы|вы|себя|герой|героиня|игрок|персонаж|девочка|девочку|мальчик|человек|лиса|лису|лис|лисенок|кот|кошка|кошку|котенок|собака|собаку|щенок|заяц|зайчик|кролик|робот|робота|дракон|сова|сову|волк|енот|медведь|пингвин)$/u
const numberWord = /^(?:ноль|нулев|один|одно|одна|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|.*дцать|двадцать|сорок|сто|полтора|перв|втор|трет|четверт|пят|шест|седьм|восьм|девят|десят)(?:ый|ий|ой|ая|ья|яя|ое|ее|ую|юю|ом|ем|ыми|ими)?$/u

type Name = { head: string; attrs: string[]; words: string[] }
type Position = 'subject' | 'object' | 'location' | 'destination'
const endings: Record<Position, RegExp> = {
  subject: /(?:ый|ий|ой|ая|яя|ое|ее)$/u,
  object: /(?:ый|ий|ой|ую|юю|ое|ее)$/u,
  location: /(?:ом|ем|ой|ей)$/u,
  destination: /(?:ый|ий|ой|ую|юю|ое|ее)$/u,
}
function name(words: string[], pos: Position): Name | undefined {
  if (!words.length || words.length > 3 || words.some(w => !word.test(w) || reserved.test(w) || numberWord.test(w) ||
      result.test(w) || push.test(w) || infinitive.test(w))) return
  const head = words.at(-1)!
  const attrs = words.slice(0, -1)
  if (attrs.some(w => w.length < 4 || !endings[pos].test(w) ||
      /^(?:лев|прав|верхн|нижн|ближн|дальн|центральн|крайн|последн|следующ)$/u.test(w.slice(0,-2)))) return
  return { head, attrs: attrs.map(a => a.slice(0,-2)), words }
}

const nominalToObject = (subject: string, object: string) => {
  if (subject.endsWith('а')) return object === subject.slice(0, -1) + 'у'
  if (subject.endsWith('я')) return object === subject.slice(0, -1) + 'ю'
  return !/[ыи]$/u.test(subject) && object === subject
}
const sameAttrs = (a: Name, b: Name) =>
  a.attrs.length === b.attrs.length && a.attrs.every((attr, i) => attr === b.attrs[i])

// Narrow terrain vocabulary, not a list of example phrases. It prevents cases
// like "only on the cat" (an affected character, not a named area of the board).
// [location case, directional case, allowed preposition(s)]
const terrain = [
  ['площадке','площадку','на'], ['платформе','платформу','на'], ['плитке','плитку','на'],
  ['зоне','зону','в на'], ['клетке','клетку','в на'], ['клеточке','клеточку','в на'],
  ['поле','поле','на в'], ['полу','пол','на'], ['секторе','сектор','в на'],
  ['квадрате','квадрат','в на'], ['круге','круг','в на'], ['пятне','пятно','на'],
  ['ковре','ковер','на'], ['коврике','коврик','на'], ['комнате','комнату','в'],
  ['арене','арену','на'], ['дворе','двор','во в'], ['коридоре','коридор','в'],
  ['саду','сад','в'], ['болоте','болото','на в'], ['поляне','поляну','на'],
] as const
type Zone = Name & { terrain: typeof terrain[number]; prep: string }
function zone(words: string[], prep: string, mode: 'location' | 'destination'): Zone | undefined {
  const part = name(words, mode)
  if (!part) return
  const key = mode === 'location' ? 0 : 1
  const match = terrain.find(t => part.head === t[key] && t[2].split(' ').includes(prep))
  if (match) return { ...part, terrain: match, prep }
}

type Reaction = { thing: Name; area: Zone }
function state(words: string[]): Name | undefined {
  const end = words.length - Number(auto.test(words.at(-1) ?? ''))
  if (!result.test(words[end - 1] ?? '')) return
  const prefixAuto = auto.test(words[end - 2] ?? '')
  if (prefixAuto && end !== words.length) return
  return name(words.slice(0, end - 1 - Number(prefixAuto)), 'subject')
}

function reaction(words: string[]): Reaction | undefined {
  const only = words.findIndex(w => marker.test(w))
  const prep = words[only + 1] ?? ''
  if (only < 0 || !preposition.test(prep) || words.slice(only + 1).some(w => marker.test(w))) return
  const ahead = words.slice(0, only), tail = words.slice(only + 2)
  const matches: Reaction[] = []
  const subject = state(ahead)
  const atEnd = zone(tail, prep, 'location')
  if (subject && atEnd) matches.push({ thing: subject, area: atEnd })
  for (let n = 1; n <= 3 && n < tail.length; ++n) {
    const area = zone(tail.slice(0, n), prep, 'location')
    if (!area) continue
    // "Только на площадке лампа загорается" / "Лампа только на площадке загорается".
    const thing = state([...ahead, ...tail.slice(n)])
    if (thing) matches.push({ thing, area })
  }
  return matches.length === 1 ? matches[0] : undefined
}

function movement(words: string[], r: Reaction, reactionFirst: boolean): boolean {
  const prefix = push.test(words[0] ?? '') ? 1 :
    /^(?:надо|нужно)$/u.test(words[0] ?? '') && infinitive.test(words[1] ?? '') ? 2 : 0
  if (!prefix) return false
  const body = words.slice(prefix)
  const exactThing = (pieces: string[]) => {
    const object = name(pieces, 'object')
    return !!object && nominalToObject(r.thing.head, object.head) && sameAttrs(r.thing, object)
  }
  if (reactionFirst && body[0] === 'туда') return exactThing(body.slice(1))
  if (reactionFirst && body.at(-1) === 'туда') return exactThing(body.slice(0, -1))
  const matches = (pieces: string[], prep: string) => {
    const to = zone(pieces, prep, 'destination')
    return to?.terrain === r.area.terrain && to.prep === r.area.prep && sameAttrs(r.area, to)
  }
  const prepAt = body.findIndex(w => preposition.test(w))
  if (prepAt < 0) return false
  if (prepAt > 0) return exactThing(body.slice(0, prepAt)) && matches(body.slice(prepAt + 1), body[prepAt])
  const claims = [1, 2, 3].filter(n => matches(body.slice(1, n + 1), body[0]) && exactThing(body.slice(n + 1)))
  return claims.length === 1
}

/**
 * Classifies the whole request, never just a matching substring. Abstention is
 * not a rejection of the idea. Names are for local binding only (NFC, lowercase,
 * ё→е, zone in its original location case), never interpolated into the hint.
 */
export function locateAiWorldZoneMove(text: unknown): AiWorldZoneAnchors | undefined {
  if (typeof text !== 'string' || text.length > 280 || !safeText(text)) return
  const plain = text.normalize('NFC').trim().toLowerCase().replaceAll('ё','е').replace(/ {2,}/g,' ')
  if (!/^[а-я ,;.!:—–-]+$/u.test(plain)) return
  const clauses = plain.replace(/[.!]$/u,'').split(/ *[.;!,] */u)
  let hero: Name | undefined
  if (clauses.length === 3) {
    const first = /^(?:я *[-—–:]|(?:мой )?(?:герой|игрок|персонаж) *[:—–-]) *(.+)$/u.exec(clauses[0])
    hero = first && name(first[1].split(' '), 'subject') || undefined
    if (!hero) return
    clauses.shift()
  }
  if (clauses.length !== 2) return
  const a = clauses[0].split(' '), b = clauses[1].split(' ')
  const first = reaction(a)
  const r = first ?? reaction(b)
  if (!r || person.test(r.thing.head) || hero?.head === r.thing.head ||
      nominalToObject(r.thing.head, r.area.terrain[1]) && sameAttrs(r.thing, r.area)) return
  if (!movement(first ? b : a, r, !!first)) return
  return { thing: r.thing.words.join(' '), zone: r.area.words.join(' ') }
}

const zoneMoveHint =
  '\nЯвно описан перенос предмета до названной зоны, где меняется именно этот предмет.' +
  ' Объяви этот предмет в things с body:"push", а названную площадку — в zones.' +
  ' Изменение того же предмета запиши правилом event:"thing_on_zone" с его thing и zone этой площадки;' +
  ' затем turn_it с видимым результатом to — {name,emoji,body}. Если идея заканчивается превращением, win ставь после turn_it в том же правиле.' +
  ' Не заменяй положение предмета входом героя (enter/hero_on_zone), касанием, счётчиком или репликой.' +
  ' Не добавляй других условий и сохраняй слова ребёнка для героя, предмета и зоны.'

export function aiWorldZoneHint(text: unknown): string {
  return locateAiWorldZoneMove(text) ? zoneMoveHint : ''
}
