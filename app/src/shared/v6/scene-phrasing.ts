import type { LightGateId } from './light-gate.ts';
import type { MotionGateId } from './motion-gate.ts';
import type { OrderedGateId } from './ordered-gate.ts';
import type { ZoneTaskId } from './zone.ts';
import type { storyGates } from './story-gate.ts';

type Scene = LightGateId | MotionGateId | OrderedGateId | ZoneTaskId | `turn-${keyof typeof storyGates}`;

// A topic isn't a rule. Account for every content word and check the direction
// of the dependency. In particular, never strip "не" as conversational filler.
const filler = /^(?:ну|вот|уж|же|ему|ей|туда|давай|сделай|пусть|пускай|хочу|хочется|игру|так|чтобы|чтоб|где|у|меня|я|мы|мне|моя|мой|сам|само|сама|могу|можем|смогу|может|можно|буду|будет|будут|надо|нужно|нужна|должен|должн[аыо]|пора|получится|разрешено|он|она|оно|они|его|ее|их|него|нее|нему|ним|ней|них|им|на|по|в|во|к|с|из|для|за|до|там|это|этот|этом|эту|тех|этих|именно|те|то|что|лишь|только|сразу|сперва|сначала|а|и|но|тогда|потом|затем|когда|если|после|пока|не|нельзя)$/u;
const build = /^(?:стро[июя]|постро[июя]|постав|став[ил])/u;
const open = /^(?:откр|отопр|отпер|отпир|отвор|распах)/u;
const island = /^остров(?:[аеу]|ок|к[аеу])?$/u;
const deliver = /^(?:нес[еути]|н[ео]су|нести|отнес|донес|принес|отно[сш]|достав|вруч|отда|переда|прин[ео]с|понес|отправ)/u;
const trip = /^(?:вез|воз[иу]|повез|увез|довез|отвез|отвоз|привез|перевез|достав)/u;
const letter = /^(?:конверт(?:ик)?(?:ом)?|письм(?:о|ом|ецо)|почт[ау])$/u;
const grow = /^(?:раст(?:ут|ет|и)|рос(?:ли|ла)|выраст|вырос|подраст|появ)/u;
const shadow = /^(?:тень|тенью|тени|тенек|теньк[аеу]|тенечк[аеу]|затененн[а-я]*|тенист[а-я]*|тенев[а-я]*)$/u;
const shine = /^(?:свет(?:е|у|а|ом)?$|светл[а-я]+|луч(?:ик)?[ау]?$|(?:по|за)?све[тч][ияу]|осве[тщ]|подсве[тч]|засия|загор)/u;
const rain = /^(?:дожд|ливен|ливн)/u;
const lamp = /^(?:фонар|ламп|светильник)/u;
const neg = /^(?:не|нельзя)$/u;
const ifWord = /^(?:когда|если)$/u;
const next = /^(?:тогда|потом|затем)$/u;

export function scenePhrasing(raw: string): Scene | undefined {
  if (raw.length > 300) return;
  const text = raw.normalize('NFKC').toLowerCase().replaceAll('ё', 'е')
    .replace(/[\s,.!?;:—–…-]+/gu, ' ').trim()
    .replace(/(?:^| )(?:как только|када|после того как)(?= |$)/gu, ' когда')
    .replace(/ после этого /gu, ' потом ')
    .replace(/(?:^| )как (?=пойд|начн|попад|заж|погас|прид|стан)/gu, ' когда ')
    .replace(/(?:^| )стан(?:ут|овятся|овились|овиться|ут уже) (?:больш|побольш)[а-я]*(?= |$)/gu, ' вырастут').trim();
  const w = text.split(' ');
  const has = (pattern: RegExp) => w.some(t => pattern.test(t));
  const index = (pattern: RegExp) => w.findIndex(t => pattern.test(t));
  const count = (pattern: RegExp) => w.filter(t => pattern.test(t)).length;
  const fits = (required: RegExp[], ...extra: RegExp[]) => required.every(has) &&
    w.every(t => filler.test(t) || required.some(r => r.test(t)) || extra.some(r => r.test(t)));
  const positive = !has(neg) && !w.includes('пока');

  // A before B: "сначала A, затем B", "B, когда A", "пока не A, B нельзя".
  // Unknown conjunctions, negative add-ons and reversed rules are not matches.
  function requires(first: RegExp, second: RegExp, implicit = false) {
    const a = index(first), b = index(second);
    if (a < 0 || b < 0 || a === b) return false;
    const between = (i: number, j: number, token: RegExp) => w.slice(i+1, j).some(t => token.test(t));
    if (!positive) {
      const u = w.indexOf('пока');
      if (u < 0 || u > a || count(neg) !== 2 || !between(u, a, /^не$/u)) return false;
      return b < u ? between(-1, u, neg) : a < b && between(a, w.length, neg);
    }
    const when = index(ifWord);
    if (when >= 0) return a < b ? when < a : when > b && when < a;
    if (a > b) return between(b, a, /^(?:после|сначала|сперва)$/u);
    return !between(a, b, /^(?:после|сначала|сперва)$/u) &&
      (implicit || between(a,b,next) || between(-1,a,/^(?:сначала|сперва|после)$/u) ||
       between(a,b,/^(?:и|чтобы|чтоб)$/u));
  }

  const beam = /^(?:луч(?:ик)?|свет)(?:а|у|ом)?$/u;
  if (has(/^маяк/u) && has(shadow) && has(beam)) {
    const source = /^маяк(?:а|у)?$/u, from = /^(?:солнечн|от$)/u;
    const block = /^(?:за(?:кр|слон|гор[оа])|перекр|перегор|прикр|спря[чт]|преград)/u;
    const touch = /^(?:ляж|попад|упад|пад[ае]|каса|косн|накр|наплыв|наполз)/u;
    const fade = /^(?:пропад|погас|гас|исче[зс]|скроет)/u;
    if (positive && !has(ifWord) && fits([block, shadow, beam, source], from) &&
        count(block)===1 && count(shadow)===1 && (index(shadow)<index(block) || w.includes('тенью')) &&
        !/тень маяка|маяк (?:за|пере)/u.test(text)) return 'turn-sun-shadow';
    if (fits([touch, shadow, beam, source, fade], from) && requires(touch, fade,true)) return 'turn-sun-shadow';
    const off = /^(?:свети|сия|гор[ие])/u;
    if (fits([touch, shadow, beam, source, off], from, /^больше$/u) && count(neg)===1 &&
        index(neg) + 1 === index(off) && index(touch)<index(neg) && index(ifWord)<index(touch)) return 'turn-sun-shadow';
  }

  if (has(/^гриб/u)) {
    const illuminate = /^(?:(?:по|за)?све[тч][ияу]|осве[тщ]|подсве[тч])/u;
    const light = has(illuminate) ? illuminate : shine;
    if (fits([/^гриб/u, light, grow], lamp, /^(?:от|под|солнц[ае]|солнечн[а-я]*|направ[а-я]*|попад[а-я]*|пада[а-я]*|упад[а-я]*|два|2|три|3)$/u) &&
        (requires(light, grow, true) || positive && !has(ifWord) && /(?:на свету|от свет|от луч|под свет)/u.test(text))) {
      if (has(/^(два|2|три|3)$/u) && !/(?:^| )(?:два|2|три|3) гриб/u.test(text)) return;
      return has(/^(два|2)$/u) ? 'turn-lamp-pair' : 'turn-lamp-mushrooms';
    }
  }

  const rotate = /^(?:кру[тч]|покру[тч]|повер|поворач|развер|развор|разворачив|настро)/u;
  const walk = /^(?:прой|прохож|дой|пой[дт]|иду|идти|идем|шаг[на]|бегу|пробе|добе)/u;
  if (has(/^зеркал/u) && fits([rotate, /^зеркал/u, shine, /^(?:маршрут|дорожк|дорог|путь|троп|проход)/u, walk],
      /^(?:фла[гж]|финиш|дойд|попад|направ|отраз|стан[еу])/u, /^(?:весь|всю|оба|два|2|дальше)$/u) &&
      (!has(/^(?:два|2)$/u) || /(?:два|2) зеркал/u.test(text))) {
    // The light and both mirrors have to precede walking, not vice versa.
    const r = index(rotate), l = index(shine), step = index(walk);
    const both = w.indexOf('пока')>=0 && w.indexOf('пока')<r && count(neg)===3 &&
      w[r-1]==='не' && w[l-1]==='не' && w.slice(l+1).some(t=>neg.test(t));
    if (r<step && l<step && (requires(shine,walk,true) || both && r<l) ||
        step < r && step < l && requires(rotate, walk)) return 'turn-mirror-path';
  }

  const approach = /^(?:подплы|приплы|приблиз|приближа|причал(?:ит|ив|ят)|подой|подход)/u;
  const waiting = /^(?:жду|ждет|дождет|дожду|жди|ждать)/u;
  const near = /^(?:берегу?|причалу|пирсу|поближе|близко|ближе|рядом|сможет)$/u;
  if (has(/^фе[яй]/u) && fits([/^фе[яй]/u, deliver, letter, island], approach, waiting, near, /^далеко$/u)) {
    const dock = index(approach), carry = index(deliver), until = w.indexOf('пока');
    if (w.includes('далеко')) {
      if (dock<0 && until>carry && index(neg)<until && count(neg)===1 && w.indexOf('далеко')>until)
        return 'turn-island-mail';
    } else if (dock>=0 && !/(?:под|при)плы[а-я]* (?:к|на) остров|(?:под|при)плы[а-я]* (?:фея|письмо|конверт)/u.test(text) &&
        // The island approaches the courier. An explicitly swimming fairy or floating letter is another game.
        (w.slice(0,dock).some(t => /^(?:остров(?:ок)?|он)$/u.test(t)) || island.test(w[dock+1])) &&
        (requires(approach, deliver) || has(waiting) && until>index(waiting) && dock>until && carry>dock &&
        count(neg)===1 && w[dock-1]==='не')) return 'turn-island-mail';
  }

  const crack = /^(?:трес|трещ|лопн|раскол|растрес)/u;
  const jump = /^(?:прыг|перепрыг|прыгн|допрыг|спрыг|запрыг|прыж)/u;
  const slide = /^(?:сколь[зж]|ед[уеи]|еха|ка[тч]|проед)/u;
  if (has(crack) && fits([/^(?:лед|льд[уае]|льдин[а-я]*)$/u, crack, jump, /^(?:берег|суш[ау])/u, slide],
      /^(?:появ|нач[ни]|сразу|быстр|успе|придет|замеч|увиж|виж|при$|дальше|пойд|подо?$|мной$)/u)) {
    // "Пока катаюсь" describes the ongoing slide; "пока не" is a prerequisite.
    const during = w.indexOf('пока')>=0 && !has(neg) && w.indexOf('пока')<index(slide) &&
      index(ifWord)<index(crack) && index(crack)<index(jump);
    if (!/по берегу|на лед(?: |$)|на льдин/u.test(text) &&
        (requires(crack,jump,true) || during)) return 'turn-ice-escape';
  }

  const unload = /^(?:выгру[зж]|разгру[зж]|сним|достан|вытащ)/u;
  const change = /^(?:перев(?:ести|ед|о[дж])|меня|смен|измен|поменя|переключ|повер|поворач|выб[ер]|сверн|сворач)/u;
  if (has(unload) && fits([unload, /^(?:вагон|поезд|электричк|паровоз)/u, /^(?:ящик|коробо?к|груз|вагон)/u,
      /^(?:станци|остановк)/u, change, /^(?:стрелк|маршрут|путь|ветк|направлени|сверн|сворач)/u], /^(?:кажд[а-я]*|все|весь|оба|2|два|дальше|другой|другую|новый)$/u) &&
      (!has(/^(?:оба|два|2)$/u) || /(?:оба|два|2) ящик/u.test(text)) &&
      requires(unload,change)) return 'turn-unload-switch';

  if (has(/^маяк/u) && fits([/^маяк/u, /^(?:четыре|4)$/u, /^остров/u, /^дом(?:ик)?(?:а|и|ов|у)?$/u, build,
      /^(?:заж|включ|заго|горят|светят)/u], /^(?:кажд[а-я]*|все|всех|свои|там|тут|таких|одному|той|только|самых|везде|здесь|всюду)$/u) &&
      /(?:четыре|4) (?:маяк|остров)/u.test(text) &&
      !/(?:заж|включ)[а-я]* (?:все )?дом|(?:став|постав|п?стро)[а-я]* (?:все )?(?:(?:четыре|4) )?маяк/u.test(text) &&
      requires(/^(?:заж|включ|заго|горят|светят)/u,build)) return 'turn-beacon-build';

  const stamp = /^(?:печат|штамп)/u, mark = /^(?:став[ил]|постав|дела|клад|шлеп|ставь|влеп|получ|собр|собер|отмеч)/u;
  const all = /^(?:все|всех|всеми)$/u;
  if (has(stamp) && fits([stamp, /^шаг/u, /^(?:трет[а-я]*|три|3)$/u, /^двер/u],
      all, mark, open, /^(?:кажд[а-я]*|через|раз|й|м|есть|собран[а-я]*|накоп[а-я]*|вместе|готов[а-я]*|нужны|мной|одну|при|заперт[а-я]*|закрыт[а-я]*|трех)$/u) &&
      /(?:кажд[а-я]* (?:трет[а-я]*|три|3(?: [йм])?) шаг|(?:раз в|через|по) (?:три|3) шаг)/u.test(text) &&
      (has(all) || /(?:три|3|трех) (?:печат|штамп)/u.test(text))) {
    const done = index(all), door = index(open), until = w.indexOf('пока');
    // The cadence belongs to stamping, not to repeated door opening.
    const step = index(/^шаг(?:а|е|и|ов)?$/u);
    if (step < 0 || /все[х]? шаг/u.test(text) || index(stamp)<step &&
        w.slice(index(stamp)+1,step).some(t=>next.test(t)) && w.slice(step+1).some(t=>open.test(t))) return;
    if (positive && door>=0) {
      // The completed set is a precondition for the door, not a reward.
      const last = done < 0 ? index(stamp) : done;
      const prereq = last<door ? index(ifWord)<0 || index(ifWord)<last :
        /(?:собрав|когда|после|если)/u.test(w.slice(door,last).join(' '));
      if (prereq) return 'turn-third-stamp-door';
    }
    if (until>=0 && done>until && index(neg)>until && has(mark) &&
        (has(/^(?:заперт|закрыт)/u) && count(neg)===1 || door>done && count(neg)===2)) return 'turn-third-stamp-door';
  }

  if (has(island) && fits([island, /^дом(?:ик)?$/u, /^ворот[а-я]*$/u, open, build],
      /^(?:участ[а-я]*|островной|себе|свой|новый|приступ[а-я]*|разрешат|начать|начну|получится)$/u) &&
      count(/^дом(?:ик)?$/u)===1 && requires(open, build)) return 'turn-islandgate';

  const wet = /^(?:мокр|влажн|промок|намок)/u;
  const dry = /^(?:суш|высуш|просуш|посуш|подсуш)/u;
  if (has(wet) && fits([letter, wet, dry, /^сух/u, deliver],
      /^(?:адресат|получател|хозяин|хозяев|уже$|сперва$|вруч|сразу$)/u)) {
    const wetFirst = index(wet)<index(/^сух/u);
    if (!positive && requires(dry,deliver) && index(wet)<index(dry) && index(/^сух/u)>index(dry)) return 'turn-dryletter';
    if (positive && (wetFirst ? index(dry)<index(/^сух/u) && index(deliver)>index(dry) && index(deliver)>index(wet)
                 : index(deliver)<index(wet) && index(dry)>index(deliver) && index(dry)>index(/^сух/u))) return 'turn-dryletter';
  }

  const bake = /^(?:пек|испек|испеч|печь|приготов|готов[ил]|сдела)/u;
  const melt = /^(?:раста|таял|тает|тают|таять)/u, hot = /^(?:горяч|раскален|жарк|огнен)/u;
  const stones = /^(?:кам(?:н|ень)|валун|булыжник)/u;
  if (has(bake) && fits([bake, /^(?:десерт|сладост|пирожн|торт)/u, trip, hot, stones, melt],
      /^(?:через|мимо|вдоль|рядом|возле|около|так|бы|объе[дх][а-я]*|пути|тени|тень|стороне)$/u) &&
      index(trip)<index(stones) && index(stones)<index(melt) && Math.abs(index(hot)-index(stones))===1 &&
      !w.includes('пока')) {
    if (index(bake)<index(trip) && count(neg)===1 && !has(ifWord) && w[index(melt)-1]==='не') return 'turn-dessertheat';
    if (positive && index(ifWord)>=0 && index(ifWord)<index(trip) &&
        (index(bake)<index(trip) || w.indexOf('сначала')>index(melt) && w.indexOf('сначала')<index(bake))) return 'turn-dessertheat';
  }

  const putOut = /^(?:гас|погас|тух|потух|выключ|потуш|туш|затух)/u;
  const drops = /^(?:капл|капел|капн|накап|попад|пада|упад|поль|пойд|начн|пошел|идет|льет|проль|намок|промок|попал|пройдет)/u;
  if (has(lamp) && fits([rain, lamp, putOut], drops, /^(?:свет|от|под|сверху|уже|прямо|даже|со|две|2|два|второй|двух|раз|1|одна|одной|первой|дважды|раза|добавь)$/u)) {
    const two = has(/^(?:2|два|две|двух|второй|дважды)$/u);
    if (has(/^(?:2|два|две|двух|второй|1|одна|одной|первой)$/u) &&
        !/(?:1|2|одна|одной|первой|два|две|второй|двух) (?:кап|раз)/u.test(text)) return;
    if (requires(has(drops) ? drops : rain, putOut, true) ||
        positive && !has(ifWord) && / (?:от|под) (?:дожд|лив|кап)/u.test(text))
      return two ? 'turn-zone-rain-lamp2' : 'turn-zone-rain-lamp';
  }

  const paint = /^(?:краси|крашу|крась|покра[сш]|раскра[сш]|закра[сш]|окра[сш]|красим)/u;
  const sun = /^(?:солнц|освещенн|солнечн)/u;
  const shade = shadow;
  const tile = /^(?:плит(?:к|очк)|клет(?:к|очк)|квадрат)/u;
  const cat = /^(?:кот(?:ик|енок|енк[ау]|у|а)?|кошк[ае]|котейк[ае])$/u;
  // A forbidden surface and an explicitly allowed alternative, not two targets.
  if (has(paint) && fits([paint,tile,sun,shade],cat,/^(?:свети|пада|леж)/u) &&
      count(neg)===1 && index(neg)===index(paint)-1 && w.indexOf('можно')>index(paint)) {
    if (index(sun)<index(paint) && index(shade)>index(paint)) return 'turn-zone-shade-paint';
    if (index(shade)<index(paint) && index(sun)>index(paint)) return 'turn-zone-sun-paint';
  }
  if (has(paint) && positive && has(shade)!==has(sun) && fits([paint, tile,
      has(sun) ? sun : shade], cat, /^(?:разреши|которые|которых|лежат|падает|попад[а-я]*|все|разрешается|наход[а-я]*|исключительно|остались)$/u) &&
      !/(?:тень|солнце) на (?:плит|клет|квадрат)/u.test(text) &&
      (has(ifWord) ? requires(has(sun) ? sun : shade, paint) :
        w.slice(0,index(has(sun) ? sun : shade)).some(t=>/^(?:только|лишь|исключительно|которые)$/u.test(t))))
    return has(sun) ? 'turn-zone-sun-paint' : 'turn-zone-shade-paint';

  const bees = /^(?:пчел|шмел)/u, flowers = /^(?:цветок|цветк|цветы|цветов|цветам|цветоч|растен|клумб)/u;
  const water = /^(?:полива|поли[йвт]|поле[йь]|полил|лей|лить|льет|лью|намоч|мочи|мокн|капа|капн|пуска|пролив)/u;
  if (has(bees) && fits([bees, flowers, water], rain, /^(?:облак|облач|туч|задев|трога|попад|остав|остать|остал|сух|намок|мокр|достал)/u,
      /^(?:оба|все|синий|синего|синему|дождем|над|разрешаю|ни|капли|совсем)$/u)) {
    const clauses = raw.toLowerCase().replaceAll('ё', 'е').split(/[,;.!?]+|\s+(?:но|а|и)\s+/u)
      .map(s => s.trim().split(/\s+/u));
    const blooms = clauses.find(p => p.some(t => flowers.test(t)));
    const hive = clauses.find(p => p.some(t => bees.test(t)));
    if (!blooms || !hive || blooms===hive || count(bees)!==1 || count(flowers)!==1 ||
        blooms.some(t=>neg.test(t)) || !blooms.some(t=>water.test(t)) || count(neg)!==hive.filter(t=>neg.test(t)).length) return;
    // A bee as a subject ('пчёлы не поливают') is not a forbidden target.
    const dryBees = hive.some(t=>/^сух/u.test(t));
    if (dryBees ? has(neg) : count(neg)!==1 || hive.some(t=>/^(?:пчелы|пчелки|шмели)$/u.test(t))) return;
    if (has(/^син/u) && !/(?:только|лишь) син[а-я]* цвет/u.test(text)) return;
    return has(/^син/u) ? 'turn-zone-rain-blue' : 'turn-zone-rain-flowers';
  }
}
