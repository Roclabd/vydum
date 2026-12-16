import { safeText } from '../text-policy.ts'

export type AiWorldOrderedTouch = Readonly<{
  hero: string
  count: number
  collectible: string
  target: string
  outcome: 'touch' | 'visible-change'
  forbiddenBefore: boolean
}>

const quantities = new Map([
  ['один', 1], ['одну', 1], ['одно', 1], ['два', 2], ['две', 2], ['три', 3], ['четыре', 4], ['пять', 5],
  ['шесть', 6], ['семь', 7], ['восемь', 8], ['девять', 9], ['десять', 10], ['одиннадцать', 11],
  ['двенадцать', 12], ['тринадцать', 13],
])
const collect = /^(?:собери|подбери|забери|возьми|подними|набери|собирай|подбирай)$/u
const collectInf = /^(?:собрать|подобрать|забрать|взять|поднять|набрать)$/u
const collectFuture = /^(?:соберу|подберу|заберу|возьму|подниму|наберу|соберешь|подберешь|заберешь|возьмешь|поднимешь|наберешь)$/u
const touch = /^(?:коснись|прикоснись|дотронься|нажми|потрогай|трогай|тапни|щелкни|кликни)$/u
const touchInf = /^(?:коснуться|прикоснуться|дотронуться|нажать|потрогать|трогать|тапнуть|щелкнуть|кликнуть)$/u
const touchFuture = /^(?:коснусь|прикоснусь|дотронусь|нажму|потрогаю|тапну|коснешься|прикоснешься|дотронешься|нажмешь|потрогаешь|тапнешь)$/u
const effect = /^(?:зажечь|погасить|открыть|отпереть|закрыть|включить|выключить|активировать|запустить|разбудить)$/u
const becomes = /^(?:загорается|загорится|зажигается|зажжется|гаснет|погаснет|открывается|откроется|закрывается|закроется|включается|включится|выключается|выключится|заработает|активируется|запускается|запустится|щелкнет|щелкнул|щелкнула|щелкнуло|зазвенит|зазвенел|зазвенела|зазвенело|заиграет|заиграл|заиграла|заиграло|открылся|открылась|открылось|загорелся|загорелась|загорелось|погас|погасла|погасло|включился|включилась|включилось|закрылся|закрылась|закрылось|заработал|заработала|заработало)$/u
const pronoun = /^(?:его|ее|их)$/u
const firstWord = /^(?:сначала|сперва|для начала|вначале|первым делом) /u
const bound = /^(?:и |а )?(?:(только|лишь) )?(после этого|тогда|потом|затем|дальше) (.+)$/u
const contact = /^(?:по касанию|при касании|от касания|от нажатия|при нажатии|по нажатию|от прикосновения|при прикосновении|по прикосновению) (.+)$/u

// Both roles must be literal, short noun groups. Do not silently drop a second
// condition/action, a location, another participant or a nonexact quantity.
const reserved = /^(?:не|нельзя|никогда|нет|ни|без|однако|кроме|против|вместо|раньше|позже|сразу|заново|вместе|отдельно|быстро|медленно|после|сначала|потом|сперва|тогда|дальше|уже|еще|только|лишь|минимум|максимум|примерно|ровно|хотя|бы|около|почти|все|всех|оба|обе|каждый|некоторые|несколько|пару|полтора|полторы|раз|шага|шаг|шагов|ход|хода|ходов|секунд[а-я]*|минут[а-я]*|на|для|под|над|по|при|из|от|к|ко|в|во|у|за|до|с|со|вокруг|через|рядом|этот|тот|тут|туда|там|сюда|оттуда|да|но|а|и|или|либо|пока|когда|если|иначе|чтобы|чтоб|как|таким|сам[аои]?|сами|автоматически|одного|двух|трех|четырех|пяти|шести|семи|восьми|девяти|десяти|.*дцать|.*дцати|сорок[а]?|ста|сто|ноля|ноль|что|что-то|определенный|любые|другой|другую|другая|типа|эх|ну)$/u
const reference = /^(?:я|ты|он|она|оно|они|мы|вы|себя|его|ее|ему|ей|им|их|нее|него|этого|этой|эту|та|то|те|этим|теми|кто|кого|кем|котор[а-я]*|герой|героиня|игрок|персонаж)$/u
const ordinal = /^(?:перв|втор|трет|четверт|пят|шест|седьм|восьм|девят|десят|последн|следующ|предыдущ|лев|прав|верхн|нижн|ближн|дальн|крайн)[а-я]{2,4}$/u
const otherAction = /^(?:передвин|толкн|прыга|прыгн|постро|пройд|пройт|перейд|перейт|принес|найди|найт|полож|убери|выйди|обойди|подожд|включи|выключи|успе|долет|добеж|поверн|переключ|счита|побед|побеж)|(?:иться|аться|яться|нуться|йте|ешь|ется|утся|ются)$/u
const adjective = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ых|их|ого|его|ому|ему|ую|юю|ыми|ими|ей|ом|ем)$/u
const word = /^[а-я]{2,24}(?:-[а-я]{2,18})?$/u

type Name = { full: string; head: string; qualifiers: string[]; subjectPronoun?: 'он' | 'она' | 'оно' }
function name(s: string): Name | undefined {
  const tokens = s.split(' ')
  if (s.length > 24 || tokens.length > 3 || tokens.some(w => !word.test(w) || w.split('-').some(t =>
    reserved.test(t) || reference.test(t) || ordinal.test(t) || quantities.has(t) || collect.test(t) ||
    collectFuture.test(t) || touch.test(t) || touchFuture.test(t) || effect.test(t) || becomes.test(t) || otherAction.test(t)))) return
  const head = tokens.at(-1)!
  const qualifiers = tokens.slice(0, -1)
  if (qualifiers.some(w => w.length < 4 || !adjective.test(w))) return
  return { full: s, head, qualifiers }
}

const root = (w: string) => {
  if (/^(?:лед|льд(?:а|у|ом|е)?)$/u.test(w)) return 'лед'
  if (/^(?:замок|замк(?:а|у|ом|е))$/u.test(w)) return 'замк'
  return w.replace(/(?:иями|ями|ами|ого|его|ому|ему|ыми|ими|ов|ев|ей|ом|ем|ой|ью|ям|ам|ах|ях|а|я|у|ю|ы|и|е|о|ь)$/u, '')
}
const inCommon = (a: Name, b: Name) => {
  const x = root(a.head), y = root(b.head)
  return a.head === b.head || x.length >= 2 && (x === y || x.length >= 3 && y.length >= 3 &&
    x.slice(0, 3) === y.slice(0, 3) && Math.abs(x.length-y.length) <= 2)
}
const comparable = (a: Name, b: Name) => root(a.head) === root(b.head) &&
  a.qualifiers.length === b.qualifiers.length && a.qualifiers.every((w, i) => w.replace(adjective, '') === b.qualifiers[i].replace(adjective, ''))

function amount(s: string) {
  const hit = /^(?:ровно )?([^ ]+) (.+)$/u.exec(s)
  if (!hit) return
  const [, token, rest] = hit
  const n = quantities.get(token) ?? (/^(?:[1-9]|1[0-3])$/u.test(token) ? Number(token) : undefined)
  const collectible = name(rest)
  if (n && collectible) return { count: n, collectible }
}

function pickup(s: string, temporal = false) {
  const clause = s.replace(firstWord, '')
  const [, actor, leader, verb, rest] = /^(?:(я|ты) )?(?:(надо|нужно|должен|должна) )?([^ ]+) (.+)$/u.exec(clause) ?? []
  if (!verb || (temporal ? leader || !collectFuture.test(verb) ||
      actor === 'я' && !verb.endsWith('у') || actor === 'ты' && !verb.endsWith('шь') :
      leader ? !collectInf.test(verb) : !!actor || !collect.test(verb))) return
  return amount(rest)
}

function touchObject(s: string) {
  const [, actor, leader, verb, direct] =
    /^(?:(я|ты) )?(?:(надо|нужно(?: будет)?|придется|должен|должна) )?([^ ]+) (.+)$/u.exec(s) ?? []
  if (!verb) return
  const properActor = actor === 'я' ? /(?:у|усь)$/u.test(verb) :
    actor === 'ты' ? /(?:ешь|ешься)$/u.test(verb) : true
  if (leader ? !touchInf.test(verb) : !(touchFuture.test(verb) && properActor) && !(touch.test(verb) && !actor)) return
  const prep = /^(до|на|по|к|ко) (.+)$/u.exec(direct)
  const expected = /^(?:дотрон)/u.test(verb) ? ['до'] :
    /^(?:прикосн)/u.test(verb) ? ['к', 'ко'] :
    /^(?:наж)/u.test(verb) ? ['на'] :
    /^(?:тап|щелк|клик)/u.test(verb) ? ['на', 'по'] : ['']
  if (!expected.includes(prep?.[1] ?? '')) return
  const target = name(prep?.[2] ?? direct)
  if (!target) return
  const head = target.head
  const governedGenitive = !prep || prep[1] === 'до'
  if (governedGenitive) {
    // Genitive -а/-я also describes neuter; only an agreeing modifier disambiguates it.
    if (/^(?:окна|стекла|зеркала|колеса|кольца)$/u.test(head)) target.subjectPronoun = 'оно'
    else if (/^(?:кнопки|клавиши|лампы|двери|заслонки|педали|ручки)$/u.test(head)) target.subjectPronoun = 'она'
    else if (/^(?:переключателя|рычага|тумблера|замка|колокола|гонга|фонаря|маяка|звонка|светильника)$/u.test(head)) target.subjectPronoun = 'он'
  } else if (prep[1] === 'на' || prep[1] === 'по') {
    // 'по' may be dative: only infer gender for accusative 'на'.
    if (prep[1] === 'на') {
      if (/[бвгджзйклмнпрстфхцчшщ]$/u.test(head)) target.subjectPronoun = 'он'
      else if (/[ую]$/u.test(head) && !/^(?:папу|дядю|юношу|мужчину)$/u.test(head)) target.subjectPronoun = 'она'
      else if (/[ое]$/u.test(head)) target.subjectPronoun = 'оно'
    }
  }
  return target
}

function namedEffect(s: string, target: Name) {
  const state = /^(.+) ([^ ]+)$/u.exec(s)
  if (state && becomes.test(state[2])) {
    const subject = state[1]
    if (/^(?:он|она|оно)$/u.test(subject)) return subject === target.subjectPronoun
    const literal = name(subject)
    return !!literal && comparable(target, literal)
  }
  const [, verb, direct] = /^([^ ]+) (.+)$/u.exec(s) ?? []
  if (!verb || !effect.test(verb)) return false
  if (pronoun.test(direct)) return direct !== 'их' // one named target
  const outcome = name(direct)
  return !!outcome && comparable(target, outcome)
}

function lastStep(parts: string[], allowedAfterGate = false) {
  if (!parts.length || parts.length > 2) return
  const [whole, purpose] = parts
  const marker = / (?:чтобы|чтоб) /u.exec(whole)
  let tactile = marker ? whole.slice(0, marker.index) : whole
  if (allowedAfterGate) tactile = tactile.replace(/^можно(?: будет)? /u, 'нужно ')
  const aim = marker ? whole.slice(marker.index + marker[0].length) : purpose?.replace(/^(?:чтобы|чтоб) /u, '')
  if (marker && purpose || purpose && aim === purpose || marker && !aim) return
  const target = touchObject(tactile)
  if (target && (!aim || namedEffect(aim, target)))
    return { target, outcome: aim ? 'visible-change' as const : 'touch' as const }
  if (aim) return
  // "После этого маяк загорится только по касанию маяка": bind both
  // inflections of the same role, not a second switch or an automatic result.
  const touchCue = / (?:только|лишь) /.exec(whole)
  if (!touchCue) return
  const [, subject, reaction] = /^(.+) ([^ ]+)$/u.exec(whole.slice(0, touchCue.index)) ?? []
  const from = subject && name(subject)
  const m = contact.exec(whole.slice(touchCue.index + touchCue[0].length))
  const trigger = m && name(m[1])
  if (from && trigger && becomes.test(reaction) && comparable(from, trigger))
    return { target: trigger, outcome: 'visible-change' as const }
}

function sequenced(parts: string[]) {
  if (!parts.length) return
  const [first, second, ...tail] = parts
  const sequence = bound.exec(second ?? '')
  if (sequence && (firstWord.test(first) || sequence[1] || sequence[2] === 'после этого')) {
    const resource = pickup(first)
    const touch = lastStep([sequence[3], ...tail], !!sequence[1])
    if (resource && touch) return { ...resource, ...touch }
  }
  // Also recognize "сперва ... и затем ..." without a punctuation comma.
  const marker = / (?:(?:и|а) )?(?:(?:только|лишь) )?(?:после этого|затем|потом|тогда) /u.exec(first)
  if (!marker || !firstWord.test(first) && !/(?:только|лишь|после этого)/u.test(marker[0])) return
  const resource = pickup(first.slice(0, marker.index))
  const touch = lastStep([first.slice(marker.index + marker[0].length), ...parts.slice(1)], /(?:только|лишь)/u.test(marker[0]))
  if (resource && touch) return { ...resource, ...touch }
}

function conditional(parts: string[]) {
  if (parts.length < 2) return
  const [first, second, ...tail] = parts
  let m = /^(?:только|лишь) (?:когда|после того как) (.+)$/u.exec(first)
  if (!m && /^(?:только|лишь) после того$/u.test(first)) {
    m = /^как (.+)$/u.exec(second)
    if (m) return boundedOutcome(m[1], tail)
  }
  if (m) return boundedOutcome(m[1], [second, ...tail])
  // "Когда ... , только тогда ..." gates a separate contact, while a
  // plain incidental "когда" is not strong enough for this hint.
  const sub = /^(?:когда|после того как) (.+)$/u.exec(first)
  const resume = /^(?:только|лишь) (?:тогда|после этого) (.+)$/u.exec(second)
  if (sub && resume) return boundedOutcome(sub[1], [resume[1], ...tail])
  const prior = /^(?:не (?:касайся|дотрагивайся до|трогай|нажимай на)|нельзя (?:касаться|дотрагиваться до|трогать|нажимать на)) (.+)$/u.exec(first)
  const until = /^пока (я |ты )?не (.+)$/u.exec(second)
  if (prior && until && parts.length === 2) {
    const gate = pickup((until[1] ?? '') + until[2], true)
    const target = name(prior[1])
    if (gate && target) return { ...gate, target, outcome: 'touch' as const, forbiddenBefore: true }
  }
}
function boundedOutcome(before: string, tail: string[]) {
  const resource = pickup(before, true)
  const touch = lastStep(tail, true)
  if (resource && touch) return { ...resource, ...touch }
}

/**
 * Whole-request, fail-open classification for one exact-count prerequisite
 * and one manual event. An unsupported phrase receives no guidance, never
 * a rejection. The captured words are for local binding/debugging only.
 */
export function locateAiWorldOrderedTouch(text: unknown): AiWorldOrderedTouch | undefined {
  if (typeof text !== 'string' || text.length > 280 || !safeText(text)) return
  const plain = text.normalize('NFC').trim().toLowerCase().replaceAll('ё', 'е').replace(/ {2,}/g, ' ')
  if (!/^[а-я0-9 ,.;!:—–-]+$/u.test(plain)) return
  const clauses = plain.replace(/[.!]$/u, '').split(/ *[.;!,] */u)
  let hero: Name | undefined
  const named = /^(?:я *[-—–:]|(?:мой )?(?:герой|игрок|персонаж) *[:—–-]) *(.+)$/u.exec(clauses[0])
  if (named) {
    hero = name(named[1])
    if (!hero) return
    clauses.shift()
  } else if (/^я /u.test(clauses[0])) {
    const bare = name(clauses[0].slice(2))
    if (bare && /^(?:сова|совенок|кот|котенок|кошка|лиса|лис|лисенок|еж|ежик|барсук|енот|выдра|бобр|заяц|зайчик|кролик|собака|щенок|робот|пингвин|дракон|дракончик|мышь|ворона|медведь|волк|белка|лягушка|улитка|пчела|фея|рыцарь)$/u.test(bare.head)) {
      hero = bare
      clauses.shift()
    }
  }
  if (!clauses.length || clauses.length > 4 || clauses.some(clause => !clause)) return
  const ordered = sequenced(clauses) ?? conditional(clauses)
  if (!ordered || inCommon(ordered.collectible, ordered.target) ||
      hero && (inCommon(hero, ordered.target) || inCommon(hero, ordered.collectible))) return
  return Object.freeze({ hero: hero?.full ?? '', count: ordered.count, collectible: ordered.collectible.full,
    target: ordered.target.full, outcome: ordered.outcome,
    forbiddenBefore: 'forbiddenBefore' in ordered && ordered.forbiddenBefore === true })
}

const orderedTouchHint =
  '\nЯвно задан порядок: собрать N разных предметов одного названного вида, только потом коснуться другого названного предмета.' +
  ' Объяви один вид для сбора в things с count:N из исходной фразы; touch этого вида удаляет ровно один предмет через remove_it.' +
  ' Для цели используй отдельное правило event:"touch" с thing цели, а в if — {check:"none_left",name:"piece",op:"==",n:0}; замени name на реальный латинский id вида для сбора.' +
  ' Если по исходной идее на поле есть лишние экземпляры, вместо none_left проверь counter >= N, который растёт на 1 только при удалении одной собранной вещи.' +
  ' Не проверяй число ходов, не убирай все предметы разом и не запускай результат через after_move или enter.' +
  ' Если касание завершает идею, поставь win в конце этого же правила и укажи его индекс в main.' +
  ' Сохрани слова ребёнка для героя, предметов и действий; не добавляй условия или лишний контакт.'

export function aiWorldOrderedTouchHint(text: unknown): string {
  const grounded = locateAiWorldOrderedTouch(text)
  if (!grounded) return ''
  return orderedTouchHint + (grounded.outcome === 'visible-change'
    ? ' Запрошенное видимое изменение делай в touch цели через turn_it с inline-результатом to:{name,emoji,body}, а не только через say.'
    : grounded.forbiddenBefore
      ? ' Сохрани явный запрет раньше срока: цель не меняется и не даёт победу до выполнения условия. Не добавляй новый штраф или проигрыш, если его не просили.'
      : ' Если требуется лишь коснуться цели, не выдумывай её превращение.')
}
