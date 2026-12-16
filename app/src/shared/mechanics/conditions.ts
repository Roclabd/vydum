// Closed grammar: unsupported attachments to an exact condition do not vanish.
export type GateFamily = 'keys' | 'crate' | 'toys' | 'train';
export type GateId = 'turn-keygate0' | 'turn-keygate1' | 'turn-keygate2' | 'turn-keygate3' |
  'turn-crateplate' | 'turn-cratefree' | 'turn-toylamp' | 'turn-toyfree' |
  'turn-trainfix' | 'turn-trainfree';
export type GateIntent = { mode: 'play'; id: GateId } | { mode: 'choose'; family: GateFamily; missing?: 'count' };
export const gateText = (text: string) => text.normalize('NFKC').toLowerCase()
  .replaceAll('ё', 'е').replace(/[,;.!?]+/gu, ' ').replace(/\s+/gu, ' ').trim();

const count = new Map<string, 1|2|3>([['один',1],['1',1],['два',2],['2',2],['три',3],['3',3],['одного',1],['двух',2],['трех',3]]);
// Recognise bounded clauses, not bags of keywords: extra predicates and
// negation can change the rule, so every accepted token must be accounted for.
const door = '(?:дверь|двери|ворота|воротца|проход|дверца)';
const opens = '(?:откроется|откроются|открывается|открываются|открыть|открою|открываю|отпереть|отопрется|распахнется|распахнутся|открылась|открылись|распахнулась|распахнулись|разблокируется)';
const gather = '(?:соберу|собрать|возьму|взять|найду|найти|отыщу|отыскать|подберу|подобрать|подниму|поднять|соберет|собираю)';
const key = '(ключ|ключа|ключи|ключей|ключик|ключика|ключики|ключиков)';
const number = '(один|два|три|[123])';
const first = '(?:сначала |сперва |для начала |первым делом )?';
const then = '(?:(?:и |а )?(?:уж )?(?:только |лишь )?(?:потом|затем|тогда|после этого))';
const when = '(?:если|когда|как только|едва|после того как)';
const by = '(?:только |лишь )?' + when;
const actor = '(?:я |мы |герой |игрок )?';
const result = '(?:то |тогда |то тогда )?';
const modal = '(?:могу |можно |можно будет |смогу |буду |будет )?';
const either = (a: string, b: string) => '(?:' + a + ' ' + b + '|' + b + ' ' + a + ')';
const clauses = (trigger: string, outcome: string) => [
  outcome + ' ' + by + ' ' + trigger,
  by + ' ' + trigger + ' ' + result + outcome,
  first + trigger + ' ' + then + ' ' + result + outcome,
];

// Count captures are kept in the same order in every branch.
const keyClause = '(?:' + number + ' )?' + key;
const keyTrigger = actor + gather + ' ' + keyClause;
const keyReverse = actor + keyClause + ' ' + gather;
const keyOutcome = actor + either(door,modal+opens);
const keyNegative = door + ' не ' + opens;
const noKey = actor + either('не ' + gather,keyClause);
const keyPatterns = [
  ...[keyTrigger,keyReverse].flatMap(trigger => [
    ...clauses(trigger,keyOutcome),
    'чтобы ' + keyOutcome + ' (?:надо|нужно) ' + trigger,
    '(?:нужно|надо) ' + trigger + ' чтобы ' + keyOutcome,
  ]),
  keyNegative + ' пока ' + noKey,
  'пока ' + noKey + ' ' + keyNegative,
  keyOutcome + ' (?:только |лишь )?после (?:сбора )?(одного|двух|трех|[123]) ' + key,
];
const crate = '(?:ящик|ящичек|коробк[ау])';
const push = '(?:толкну|толкать|толкнуть|двинется|движется|двигается|двигать|двигаться|покатится|сдвинется|сдвинуть|поедет|передвинется|переместится)';
const pad = '(?:кнопку|плиту|плитку|нажимную плиту|напольную кнопку|кнопку на полу|педаль|платформу|нажимную платформу)';
const physicalPad = '(?:наступил|наступлю|наступить|встану|встал|встать|шагну|шагнуть) на ' + pad;
const pressPad = '(?:нажму|нажал|нажать) на (?:напольную кнопку|кнопку на полу|педаль|нажимную плиту)';
const crateTrigger = actor + '(?:' + physicalPad + '|' + pressPad + ')';
const cratePatterns = [
  ...clauses(crateTrigger,actor+either(crate,modal+push)),
  crate + ' не ' + push + ' пока ' + actor + 'не (?:' + physicalPad + '|' + pressPad + ')',
  actor + '(?:не могу|не смогу|нельзя|не получится) ' + either(crate,push) + ' пока ' +
    actor + 'не (?:' + physicalPad + '|' + pressPad + ')',
  'пока ' + actor + 'не (?:' + physicalPad + '|' + pressPad + ') ' + crate + ' не ' + push,
];
const lightAction = '(?:зажгу|зажжешь|зажечь|включу|включишь|включаю|включить|включится|загорится)';
const lamp = '(?:лампу|лампа|лампочку|лампочка|фонарь|фонарик|свет)';
const room = '(?: в (?:комнате|темной комнате))?';
const light = actor + either(lightAction,lamp) + room;
const toyObjects = '(?:игрушки|игрушек|игрушечки)';
const pick = '(?:' + gather + '|собирать|подбирать|брать|собираю|беру)';
const toys = actor + either(modal+pick,toyObjects) + room;
const toyRoom = '(?:в темной комнате |в комнате темно |в темноте )?';
const toysPatterns = [
  ...clauses(light,toys).map(p=>toyRoom+p),
  toyRoom + toys + ' (?:только |лишь )?после (?:включения|зажигания) (?:света|лампы|фонарика)',
  toyRoom + actor + '(?:не могу |не смогу )' + pick + ' ' + toyObjects + ' пока ' + actor + 'не ' + either(lightAction,lamp) + room,
  toyRoom + toyObjects + ' (?:нельзя |не получится )' + pick + ' пока ' + actor + 'не ' + either(lightAction,lamp) + room,
  toyRoom + 'пока ' + actor + 'не ' + either(lightAction,lamp) + room + ' ' +
    '(?:' + actor + '(?:не могу|не смогу|нельзя|не получится) ' + either(pick,toyObjects) +
    '|' + either(pick,toyObjects) + ' (?:нельзя|не получится))',
];
const fixing = '(?:починю|починить|чиню|починятся|отремонтирую|отремонтировать|ремонтирую|восстановлю|восстановить|поправлю|поправить)';
const rails = '(?:железную дорогу|рельсы|путь|дорогу|пути|сломанные рельсы)';
const repair = actor + either(fixing,rails);
const moving = '(?:запускаю|запущу|запустить|пускаю|пущу|поедет|поехал|тронется|поеду|отправлю|отправить)';
const train = '(?:поезд|паровоз|паровозик|электричка|электричку)';
const start = actor + either(modal+moving,train);
const noRepair = actor + either('не ' + fixing,rails);
const trainPatterns = [
  ...clauses(repair,start),
  repair + ' (?:и |а )?' + start + ' (?:только |лишь )?после ремонта',
  start + ' (?:только |лишь )?после ремонта (?:пути|рельсов|дороги|железной дороги)',
  train + ' не ' + moving + ' пока ' + noRepair,
  'пока ' + noRepair + ' ' + train + ' не ' + moving,
];
const compile = (patterns: string[]) => patterns.map(p => new RegExp('^' + p + '$', 'u'));
const keys = compile(keyPatterns);
const crates = compile(cratePatterns);
const toyRooms = compile(toysPatterns);
const trains = compile(trainPatterns);

export function conditionIntent(text: string): GateIntent | undefined {
  const t = gateText(text).replace(/^(?:(?:ну|короче|слушай|в общем) )+/u, '')
    .replace(/^(?:хочу (?:чтобы|чтоб|что бы|штобы|што бы)|сделай так (?:чтобы|чтоб|что бы)|пусть|хочу) /u, '')
    .replace(/(?:^| )(?:када|кода)(?= |$)/gu, ' когда')
    .replace(/^ +/u, '');
  // The board contains exactly three keys. Keep the rest of the clause intact.
  const keyText = t.replace(/ все (?:ключи|ключики)(?= |$)/u, ' три ключа');
  for (const re of keys) {
    const m = keyText.match(re);
    if (m) {
      // If the phrase says “keys” without an amount, offer a closed choice.
      if (!m[1] && m[2] !== 'ключ' && m[2] !== 'ключик') return {mode:'choose',family:'keys',missing:'count'};
      const n = count.get(m[1]) ?? 1;
      return {mode:'play', id: ('turn-keygate' + n) as GateId};
    }
  }
  if (crates.some(re => re.test(t))) return {mode:'play', id:'turn-crateplate'};
  if (toyRooms.some(re => re.test(t))) return {mode:'play', id:'turn-toylamp'};
  if (trains.some(re => re.test(t))) return {mode:'play', id:'turn-trainfix'};

  if (!/(?:^| )(?:если|когда|как только|после|пока|только|сначала|затем|потом|чтобы)(?: |$)/u.test(t)) return;
  // «Включу фонарик» does not ask for a key.
  if (/(?:^| )(?:двер|ворот|проход)/u.test(t) && /(?:^| )ключ(?:а|у|ом|е|и|ей|ам|ами|ах|ик[а-я]*)?(?: |$)/u.test(t)
      && /(?:^| )(?:откр|распах|разблок|отпер|отопр)/u.test(t)) return {mode:'choose',family:'keys'};
  if (/(?:ящик|коробк)/u.test(t) && /(?:плит|кноп|педал)/u.test(t) && /(?:толк|двиг|движ|сдвин|поед)/u.test(t)) return {mode:'choose',family:'crate'};
  if (/игрушк/u.test(t) && /(?:ламп|фонар|свет)/u.test(t) && /(?:включ|заж|загор|свет)/u.test(t)) return {mode:'choose',family:'toys'};
  if (/(?:поезд|паровоз|электричк)/u.test(t) && /(?:почин|ремонт|чиню|восстанов|поправ)/u.test(t) && /(?:рельс|пут[ьи]|железн|дорог)/u.test(t)) return {mode:'choose',family:'train'};
}

const keyEdit = new RegExp('^(?:теперь )?(?:(?:нужно|надо|хватит) ' + number + ' ' + key +
  '|(?:для двери|для ворот|для прохода) (?:нужен|нужно|хватит) ' + number + ' ' + key + ')$', 'u');
export function gateEditTarget(current: string, raw: string): GateId | undefined {
  const t = gateText(raw);
  if (/^turn-keygate[0123]$/.test(current)) {
    const m = t.match(keyEdit);
    const n = m && count.get(m[1] ?? m[3]);
    if (n && current !== 'turn-keygate' + n) return ('turn-keygate' + n) as GateId;
  }
  if (current === 'turn-crateplate' && /^(?:теперь )?(?:(?:ящик|коробка) (?:движется|двигается|двинется) без (?:кнопки|плиты|плитки)|можно толкать ящик без плиты)$/u.test(t)) return 'turn-cratefree';
  if (current === 'turn-cratefree' && /^(?:теперь )?ящик двигается только после шага на плиту$/u.test(t)) return 'turn-crateplate';
  if (current === 'turn-toylamp' && /^(?:теперь )?игрушки можно (?:собрать|брать) без (?:лампы|света)$/u.test(t)) return 'turn-toyfree';
  if (current === 'turn-toyfree' && /^(?:теперь )?игрушки можно собрать только при свете$/u.test(t)) return 'turn-toylamp';
  if (current === 'turn-trainfix' && /^(?:теперь )?поезд можно запустить без ремонта$/u.test(t)) return 'turn-trainfree';
  if (current === 'turn-trainfree' && /^(?:теперь )?поезд можно запустить только после ремонта$/u.test(t)) return 'turn-trainfix';
}
