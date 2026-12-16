import { task, type State, type Task } from '../mechanics/turns.ts';

const LEFT = 0, RIGHT = 1, APPLY = 2, FINISH = 3;
const cap = (v: number, max: number) => Math.max(0, Math.min(v, max));
const maskFor = (p: number) => 1 << p;
const rainLabels = ['Облако левее', 'Облако правее', 'Пустить дождь', 'Готово'];
const paintLabels = ['Кот левее', 'Кот правее', 'Раскрасить плитку', 'Готово'];
const shade = 0b0101;
const sun = 0b1010;

function lampTask(threshold: 1 | 2): Task {
  const title = 'Дождь и фонарик';
  const hint = threshold === 1
    ? 'Направь облако на фонарик. Дождь погасит его. Потом нажми «Готово».'
    : 'Направь облако на фонарик. Дождь должен попасть на него дважды.';
  const places = ['клумба', 'фонарик', 'дорожка'];
  return task('M074 M097', [/(?!)/u], title, hint, rainLabels, [0, 0, 0, 0], ([cloud, lampHits, wet, message]) => [
    'Облако над клеткой: ' + places[cloud] + '.',
    'Фонарик: ' + (lampHits >= threshold ? 'погас.' : 'горит.') + ' Капель на фонарике: ' + lampHits + '.',
    'Клумба: ' + (wet & 1 ? 'полита' : 'сухая') + '. Дорожка: ' + (wet & 4 ? 'мокрая' : 'сухая') + '.',
    message ? 'Сначала погаси фонарик.' : '',
  ].filter(Boolean).join('\n'), ([cloud, lampHits, wet], b) => {
    if (b === LEFT || b === RIGHT) return [cap(cloud + (b === LEFT ? -1 : 1), 2), lampHits, wet, 0];
    if (b === APPLY) return [cloud, cap(lampHits + Number(cloud === 1), 2), wet | maskFor(cloud), 0];
    return b === FINISH && lampHits >= threshold ? 'win' : [cloud, lampHits, wet, 1];
  });
}

function paintTask(allowed: number): Task {
  const dark = allowed === shade;
  return task('M148', [/(?!)/u], 'Кот раскрашивает плитки',
    'Раскрась только плитки ' + (dark ? 'в тени' : 'на солнце') + '. Нажми «Готово», когда их будет две.',
    paintLabels, [0, 0, 0], ([cat, painted, message]) => [
      '🐈 Кот у плитки ' + (cat + 1) + '.',
      ...Array.from({ length: 4 }, (_, i) =>
        (i === cat ? '▶ ' : '') + (i + 1) + '. ' + (shade & maskFor(i) ? 'Тень' : 'Солнце') + ' · ' +
        (painted & maskFor(i) ? 'раскрашена.' : 'не раскрашена.')),
      message === 1 ? 'Эта плитка не подходит. Краска не нанесена.' :
        message === 2 ? 'Сначала раскрась две подходящие плитки.' : '',
    ].filter(Boolean).join('\n'), ([cat, painted], b) => {
      if (b === LEFT || b === RIGHT) return [cap(cat + (b === LEFT ? -1 : 1), 3), painted, 0];
      if (b === APPLY) return allowed & maskFor(cat) ? [cat, painted | maskFor(cat), 0] : [cat, painted, 1];
      return b === FINISH && painted === allowed ? 'win' : [cat, painted, 2];
    });
}

function flowersTask(needed: number): Task {
  const selective = needed === 1;
  const places = ['синий цветок', 'пчёлы', 'жёлтый цветок'];
  return task('M072 M074', [/(?!)/u], 'Дождь для цветов, не для пчёл',
    (selective ? 'Полей только синий цветок.' : 'Полей оба цветка.') + ' На пчёл не лей.',
    rainLabels, [0, 0, 0], ([cloud, watered, message]) => [
      'Облако над клеткой: ' + places[cloud] + '.',
      'Синий цветок: ' + (watered & 1 ? 'полит.' : 'сухой.'),
      'Пчёлы: сухие.',
      'Жёлтый цветок: ' + (watered & 4 ? 'полит.' : 'сухой.'),
      message === 1 ? 'На пчёл не льём: дождь не начался.' :
        message === 2 ? 'Этот цветок поливать не нужно.' :
          message === 3 ? 'Сначала полей нужные цветы.' : '',
    ].filter(Boolean).join('\n'), ([cloud, watered], b) => {
      if (b === LEFT || b === RIGHT) return [cap(cloud + (b === LEFT ? -1 : 1), 2), watered, 0];
      if (b === APPLY) {
        if (cloud === 1) return [cloud, watered, 1];
        return needed & maskFor(cloud) ? [cloud, watered | maskFor(cloud), 0] : [cloud, watered, 2];
      }
      return b === FINISH && watered === needed ? 'win' : [cloud, watered, 3];
    });
}

export const zoneTasks = {
  'zone-rain-lamp': lampTask(1),
  'zone-rain-lamp2': lampTask(2),
  'zone-shade-paint': paintTask(shade),
  'zone-sun-paint': paintTask(sun),
  'zone-rain-flowers': flowersTask(5),
  'zone-rain-blue': flowersTask(1),
} satisfies Record<string, Task>;

export type ZoneTaskId = `turn-${keyof typeof zoneTasks}`;
type IntentResult = { kind: 'match'; id: ZoneTaskId } | { kind: 'clarify' };

const rain = /^(?:дожд|ливен|ливн)[а-я]*$/u;
const lamp = /^(?:фонар|ламп|светильник)[а-я]*$/u;
const extinguish = /^(?:гас|погас|тух|потух|выключ)[а-я]*$/u;
const tile = /^(?:плитк|клетк)[а-я]*$/u;
const draw = /^(?:краси|крашу|покра[сш]|раскра[сш]|закра[сш]|окра[сш]|красим)[а-я]*$/u;
const shadow = /^(?:тен(?:ь|и|ью|ях|ей)?|тенев[а-я]*)$/u;
const sunlight = /^(?:солнц[а-я]*|освещенн[а-я]*|солнечн[а-я]*)$/u;
const cat = /^(?:кот(?:а|у|ом|е)?|котик[а-я]*|кошк[а-я]*)$/u;
const cloud = /^(?:облак|облач|туч)[а-я]*$/u;
const flower = /^(?:цветок|цветк|цветы|цветов|цветам|цветоч|растен)[а-я]*$/u;
const bee = /^(?:пчел|пчелк|шмел)[а-я]*$/u;
const water = /^(?:полива|поли[йвт]|поле[йь]|полить|лей|лить|льет|лью|лить|намоч|мочи|мокн)[а-я]*$/u;
const glue = /^(?:я|кот|мы|мне|он|они|его|него|их|них|те|то|что|где|когда|если|как|только|лишь|исключительно|в|во|от|на|для|с|из|за|над|до|после|чтобы|пускай|пусть|надо|нужно|хочу|игру|добавь|добавить|сделай|сделать|а|и|но|не|нельзя|можно|будет|долж[а-я]*|которые|которых|падает|падал|падать|идет|пройдет|коснет[а-я]*|попада[а-я]*|попад[а-я]*|пойдет)$/u;
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? [];
const has = (ts: string[], word: RegExp) => ts.some(x => word.test(x));
const closed = (ts: string[], ...vocabulary: RegExp[]) => ts.every(t => [glue, ...vocabulary].some(r => r.test(t)));
const countWord = /^(?:1|2|перв[а-я]*|втор[а-я]*|один|одна|одной|два|две|двух|капл[а-я]*|капел[а-я]*|раз)$/u;
const scopedCount = /(?:^| )(?:1|2|перв[а-я]*|втор[а-я]*|один|одна|одной|два|две|двух) (?:капл[а-я]*|капел[а-я]*|дожд[а-я]*|раз)(?= |$)/u;
const two = /(?:^| )(?:2|втор[а-я]*|два|две|двух)(?: |$)/u;
const color = /^(?:син[а-я]*|желт[а-я]*)$/u;

// В паре «можно тут, а там нельзя» отрицание относится только ко второй
// зоне. Разбираем предложение целиком: лишнее действие или число не теряем.
const paintContrast = new RegExp(
  '^(?:(?:кот|котик|котенок|кошка) (?:красит|раскрашивает|закрашивает)|крась|покрась|раскрась|закрась|красить|раскрашивать|закрашивать) ' +
  '(?:клетки|плитки|клеточки|плиточки) (?:(?:только|лишь) )?(в тени|на солнце)(?:,|,? (?:а|но)) (в тени|на солнце) нельзя$', 'u');

// Условие может стоять до или после результата. Номер относится к капле,
// а не к фонарям; местоимение обязано указывать на единственный светильник.
const when = '(?:если|когда|как только) на';
const drop = '(?:упадет|попадет|капнет|падает|попадает) (первая|вторая) капля дождя';
const goesOut = '(?:гаснет|погаснет|тухнет|потухнет|выключится)';
const light = '(?:фонарь|фонарик|светильник)';
const lampConditions = [
  [light, light, 'он', 'него'],
  ['ламп(?:очк)?а', 'ламп(?:очк)?у', 'она', 'нее'],
].flatMap(([subject, target, it, ontoIt]) => [
  new RegExp(`^${subject} ${goesOut},? ${when} ${ontoIt} ${drop}$`, 'u'),
  new RegExp(`^${when} ${target} ${drop},? ${it} ${goesOut}$`, 'u'),
]);

export function zoneIntent(raw: string): IntentResult | undefined {
  const text = normalize(raw);
  const ts = words(text);
  const joined = ts.join(' ');
  const match = (id: ZoneTaskId): IntentResult => ({ kind: 'match', id });
  const phrase = text.trim().replace(/[.!?…]+$/u, '').replace(/\s+/gu, ' ').replace(/ *, */gu, ', ');
  const paint = paintContrast.exec(phrase);
  if (paint && paint[1] !== paint[2])
    return match(paint[1] === 'в тени' ? 'turn-zone-shade-paint' : 'turn-zone-sun-paint');
  if (has(ts, rain) && has(ts, lamp) && has(ts, extinguish)) {
    for (const condition of lampConditions) {
      const hit = condition.exec(phrase);
      if (hit) return match(hit[1] === 'вторая' ? 'turn-zone-rain-lamp2' : 'turn-zone-rain-lamp');
    }
    if (has(ts, cat) || !closed(ts, rain, lamp, extinguish, countWord) ||
        /(?:^| )(?:не|нельзя|и|затем|потом)(?= |$)/u.test(joined) ||
        (has(ts, countWord) && !scopedCount.test(joined))) return { kind: 'clarify' };
    const effectOfRain =
      /(?:^| )(?:от|после) (?:[а-я0-9]+ ){0,3}(?:дожд|ливен|ливн)[а-я]*(?= |$)/u.test(joined) ||
      /(?:^| )(?:дожд|ливен|ливн)[а-я]* (?:гасит|погасит|потушит|выключает|выключит) (?:фонар|ламп|светильник)[а-я]*(?= |$)/u.test(joined) ||
      /(?:^| )(?:если|когда|как только) (?:[а-я0-9]+ ){0,4}(?:дожд|ливен|ливн)[а-я]* (?:попад[а-я]*|пада[а-я]*|ид[а-я]*|косне[а-я]*)/u.test(joined) ||
      /(?:^| )(?:если|когда|как только) (?:на [а-я]+ )?(?:попад[а-я]*|пада[а-я]*|ид[а-я]*) (?:дожд|ливен|ливн)[а-я]*(?= |$)/u.test(joined);
    return effectOfRain ? match(two.test(joined) ? 'turn-zone-rain-lamp2' : 'turn-zone-rain-lamp') : { kind: 'clarify' };
  }
  if (has(ts, tile) && has(ts, draw) && (has(ts, shadow) || has(ts, sunlight))) {
    if (!closed(ts, tile, draw, shadow, sunlight, cat) ||
        has(ts, shadow) === has(ts, sunlight) ||
        /(?:^| )(?:не|нельзя|и|затем|потом)(?= |$)/u.test(joined) ||
        !/(?:^| )(?:только|лишь|исключительно|если|которые)(?= |$)/u.test(joined)) return { kind: 'clarify' };
    // Красить тень на плитке ≠ красить плитку в тени.
    if (/(?:тень|солнце) на (?:плит|клет)/u.test(joined)) return { kind: 'clarify' };
    const shadeOrSun = has(ts, shadow) ? shadow : sunlight;
    const sourceThenCondition = [...joined.matchAll(/ (?:только|лишь|исключительно|если|которые) /gu)].some(m =>
      has(words(joined.slice(0, m.index)), draw) &&
      has(words(joined.slice(m.index + m[0].length)), shadeOrSun) &&
      !has(words(joined.slice(m.index + m[0].length)), draw));
    const conditionFirst = /^(?:только|лишь|исключительно) (?:в (?:тени|тенью)|на солнце|тенев[а-я]*|солнечн[а-я]*)(?= |$)/u.test(joined);
    return sourceThenCondition || conditionFirst
      ? match(has(ts, shadow) ? 'turn-zone-shade-paint' : 'turn-zone-sun-paint') : { kind: 'clarify' };
  }
  if (has(ts, flower) && has(ts, bee) && has(ts, water)) {
    if (has(ts, cat) || !closed(ts, cloud, flower, bee, water, rain, color) || /(?:^| )желт[а-я]*(?= |$)/u.test(joined)) return { kind: 'clarify' };
    const chunks = text.split(/[,;.!?]+|\s+(?:но|а)\s+/u).map(words).filter(s => s.length);
    const prohibition = /(?:^| )(?:не|нельзя) (?:(?:надо|нужно) )?(?:лить|лей|намоч[а-я]*|мочи|полива[а-я]*)(?= |$)/u;
    if (chunks.some(s => has(s, flower) && prohibition.test(s.join(' ')) ||
        has(s, bee) && !prohibition.test(s.join(' ')))) return { kind: 'clarify' };
    // «Пчёлы не поливают» задаёт исполнителя, а не запрет мочить пчёл.
    if (has(ts, /^(?:пчелы|пчелки|шмели)$/u)) return { kind: 'clarify' };
    const skipBees = chunks.some(s => has(s, bee) && prohibition.test(s.join(' ')));
    const waterFlowers = chunks.some(s => has(s, flower) && has(s, water) && !has(s, /^(?:не|нельзя)$/u));
    const blue = has(ts, /^син[а-я]*$/u);
    const setsColor = !blue || /(?:^| )(?:только|лишь|исключительно) син[а-я]* (?=цвет|растен)/u.test(joined);
    return skipBees && waterFlowers && setsColor ? match(blue ? 'turn-zone-rain-blue' : 'turn-zone-rain-flowers') : { kind: 'clarify' };
  }
}

const editPairs = {
  'turn-zone-rain-lamp': { target: 'turn-zone-rain-lamp2', suggestion: 'Фонарик гаснет только со второй капли дождя' },
  'turn-zone-rain-lamp2': { target: 'turn-zone-rain-lamp', suggestion: 'Фонарик гаснет уже от первой капли дождя' },
  'turn-zone-shade-paint': { target: 'turn-zone-sun-paint', suggestion: 'Раскрашивать плитки только на солнце' },
  'turn-zone-sun-paint': { target: 'turn-zone-shade-paint', suggestion: 'Раскрашивать плитки только в тени' },
  'turn-zone-rain-flowers': { target: 'turn-zone-rain-blue', suggestion: 'Поливай только синий цветок, пчёл не мочи' },
  'turn-zone-rain-blue': { target: 'turn-zone-rain-flowers', suggestion: 'Поливай оба цветка, пчёл не мочи' },
} satisfies Record<ZoneTaskId, { target: ZoneTaskId; suggestion: string }>;
const known = (id: string): id is ZoneTaskId => Object.hasOwn(editPairs, id);

export function zoneRole(id: string): 'cat' | 'cloud' | undefined {
  if (!known(id)) return;
  return id === 'turn-zone-shade-paint' || id === 'turn-zone-sun-paint' ? 'cat' : 'cloud';
}
export function zoneRuleOptions(id: string): string[] {
  return known(id) ? [editPairs[id].suggestion] : [];
}
export function zoneRuleTarget(id: string, text: string): ZoneTaskId | undefined {
  if (!known(id)) return;
  const pair = editPairs[id];
  const clean = (x: string) => words(normalize(x)).join(' ');
  if (clean(text) === clean(pair.suggestion)) return pair.target;
  const result = zoneIntent(text);
  return result?.kind === 'match' && pair.target === result.id ? result.id : undefined;
}

export type ZoneProbe = { buttons: number[]; before: number | boolean; after: number | boolean; metric: 'lampOn' | 'paintedTiles' | 'wateredFlowers' };
export function zoneProbe(from: string, to: string): ZoneProbe | undefined {
  if (!known(from) || editPairs[from].target !== to) return;
  if (from === 'turn-zone-rain-lamp' || from === 'turn-zone-rain-lamp2')
    return { buttons: [RIGHT, APPLY], before: from.endsWith('2'), after: to.endsWith('2'), metric: 'lampOn' };
  if (from === 'turn-zone-shade-paint' || from === 'turn-zone-sun-paint')
    return { buttons: [APPLY], before: from === 'turn-zone-shade-paint' ? 1 : 0,
      after: to === 'turn-zone-shade-paint' ? 1 : 0, metric: 'paintedTiles' };
  return { buttons: [RIGHT, RIGHT, APPLY], before: from === 'turn-zone-rain-flowers' ? 4 : 0,
    after: to === 'turn-zone-rain-flowers' ? 4 : 0, metric: 'wateredFlowers' };
}
export function zoneProjection(id: string, state: State | 'retry' | undefined): number | boolean | undefined {
  if (!known(id) || !state || state === 'retry') return;
  if (id === 'turn-zone-rain-lamp' || id === 'turn-zone-rain-lamp2') return state[1] < (id.endsWith('2') ? 2 : 1);
  return state[1];
}
