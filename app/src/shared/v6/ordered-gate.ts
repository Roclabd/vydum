import { dots, task, track } from '../mechanics/turns.ts';

// These scenes opt in through orderedGateIntent, not broad independent cues.
const manual = [/(?!)/u];
const stations = ['Лесная', 'Речная', 'Депо'];
const routes = [1, 2];
const routeLabel = ['не переведена', '← налево', 'направо →'];

const trains = task('M042', manual, 'Ящики и стрелки', 'Выгрузи оба ящика на каждой станции, переведи стрелку и поезжай дальше.',
  ['Выгрузить ящик', 'Стрелка влево', 'Стрелка вправо', 'Поехать дальше'], [0, 2, 0, 0],
  ([stop, freight, rail, feedback]) => [
    stations.map((name, i) => (i === stop ? '🚂 ' : '') + name).join(' — '),
    'В вагоне: ' + freight + ' · Выгружено: ' + (2 - freight),
    'Стрелка: ' + routeLabel[rail] + '. К станции «' + stations[stop + 1] + '» путь ' + routeLabel[routes[stop]] + '.',
    ['', 'Сначала выгрузи оба ящика. Стрелка пока закрыта.', 'Выбери другую ветку.', 'Вагон пуст. Теперь можно перевести стрелку.'][feedback],
  ].filter(Boolean).join('\n'),
  ([stop, freight, rail], button) => {
    if (button === 0) return [stop, Math.max(0, freight - 1), rail, freight === 1 ? 3 : 0];
    if (freight > 0) return [stop, freight, rail, 1];
    if (button === 1 || button === 2) return [stop, freight, button, 0];
    if (rail !== routes[stop]) return [stop, freight, rail, 2];
    return stop === routes.length - 1 ? 'win' : [stop + 1, 2, 0, 0];
  });

const stamps = task('M094', manual, 'Три печати и дверь', 'Ставь печать после каждого третьего шага. Собери все три и открой дверь.',
  ['Шаг вперёд', 'Поставить печать', 'Открыть дверь'], [0, 0, 0],
  ([position, count, feedback]) => [
    track(position, 10, '◆'),
    'Шаги: ' + position + ' / 9 · Печати: ' + count + ' / 3',
    'Дверь: ' + (count === 3 ? 'можно открыть' : 'закрыта'),
    ['', 'Печать можно поставить на шаге 3, 6 или 9.', 'Поставь печать здесь, прежде чем идти дальше.', 'Для двери ещё не хватает печатей.'][feedback],
  ].filter(Boolean).join('\n'),
  ([position, count], button) => {
    const canStamp = position === (count + 1) * 3 && position <= 9;
    if (button === 1) return canStamp ? [position, count + 1, 0] : [position, count, 1];
    if (button === 2) return position === 9 && count === 3 ? 'win' : [position, count, 3];
    if (canStamp) return [position, count, 2];
    return [Math.min(position + 1, 9), count, 0];
  });

// Derive the hint from the masks instead of doubling the graph for feedback.
const all = 15;
const beaconCount = (mask: number) => [1, 2, 4, 8].filter(bit => mask & bit).length;
const beacons = task('M025 M035', manual, 'Четыре маяка и домики', 'Зажги маяк на каждом острове. После четвёртого построй по домику на каждом.',
  ['Следующий остров', 'Зажечь маяк', 'Поставить домик', 'Закончить'], [0, 0, 0],
  ([island, lit, homes]) => [
    'Остров ' + (island + 1) + ' · Маяки: ' + beaconCount(lit) + ' / 4 · Домики: ' + beaconCount(homes) + ' / 4',
    'Острова:   1    2    3    4',
    'Маяки:     ' + dots(lit, 4, '☀', '○'),
    'Домики:    ' + dots(homes, 4, '⌂', '·'),
    lit !== all ? 'Сначала зажги все четыре маяка.' : homes !== all ? 'Теперь поставь по домику на каждом острове.' : 'Все домики готовы. Нажми «Закончить».',
  ].filter(Boolean).join('\n'),
  ([island, lit, homes], button) => {
    if (button === 0) return [(island + 1) % 4, lit, homes];
    if (button === 1) return [island, lit | (1 << island), homes];
    if (button === 2) return lit === all ? [island, lit, homes | (1 << island)] : [island, lit, homes];
    return homes === all ? 'win' : [island, lit, homes];
  });

export const orderedGateTasks = {
  'unload-switch': trains,
  'third-stamp-door': stamps,
  'beacon-build': beacons,
} as const;

export type OrderedGate = keyof typeof orderedGateTasks;
export type OrderedGateId = `turn-${OrderedGate}`;

const order = /(?:^| )(?:затем|потом|после (?:этого|всех|разгрузки|выгрузки)|только тогда)(?: |$)/u;
const freight = /(?:^| )(?:(?:выгруж|выгруз|разгруж|разгруз|снима)[а-я]* *(?:все )?(?:ящик|груз|коробк|вагон)[а-я]*)/u;
const switchTrack = /(?:перев(?:ести|ед|о[дж])|меня|смен|измен|переключ)[а-я]* *(?:стрелк|маршрут|путь|ветк)[а-я]*/u;
const third = /(?:^| )(?:(?:кажд[а-я]+ )?(?:трет[а-я]+|3 й) шаг[а-я]*|каждые (?:три|3) шага)(?: |$)/u;
const applyStamp = /(?:^| )(?:(?:клад|лож|став|постав|ставл|дела|отмеч|шл[её]п)[а-я]* (?:одну )?(?:печа[тч]|штамп)[а-я]*)/u;
const afterStamps = /(?:^| )(?:после всех(?: (?:печат|штамп)[а-я]*)?|когда (?:есть|поставл[а-я]*|собр[а-я]*) все(?: (?:печат|штамп)[а-я]*)?)(?: |$)/u;
const door = /(?:откр[а-я]*|отпер[а-я]*|отпир[а-я]*) (?:эту )?двер[а-я]*|двер[а-я]* (?:только )?(?:откр|отопр)[а-я]*/u;
const beacon = /(?:^| )(?:(?:заж[еигч]|вкл)[а-я]* (?:все )?(?:четыре|4) маяк[а-я]*|(?:все )?(?:четыре|4) маяк[а-я]* (?:(?:должн|нужн)[а-я]* )?(?:заж|вкл)[а-я]*)(?: |$)/u;
const houses = /(?:^| )(?:(?:став|постав|стро|постро)[а-я]* (?:свои )?(?:домик|дом)[а-я]*)/u;
const sameIsland = /(?:^| )(?:на (?:тех же|этих же|этих|тех|тех самых) остров[а-я]*)(?: |$)/u;

/**
 * Recognise explicit composition, not co-occurring nouns. Unrecognised or
 * conflicting conditions must go back to the caller, not to an "exact" game.
 */
export function orderedGateIntent(raw: string): OrderedGateId | undefined {
  const text = raw.normalize('NFKC').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!text || /(?:^| )(?:не|нельзя|без|или|наоборот|одновременно|автоматически|случайно|пока|если|либо|вместо|тоже|еще)(?: |$)/u.test(text)) return;
  const glue = /^(?:я|у|на|для|в|мы|мне|надо|нужно|игру|хочу|сделай|сначала|сперва|кажд[а-я]*|затем|потом|и|а|через|после|этого|все|всех|только|тогда|когда|есть|свои|этих|тех|же|самых|смогу|могу|можно|должн[а-я]*|нужн[а-я]*)$/u;
  const closed = (family:RegExp) => text.split(' ').every(w=>glue.test(w) || family.test(w));
  const cargo = text.match(freight);
  if (cargo && closed(/^(?:станци|остановк|поезд|электричк|паровоз|вагон|выгруж|выгруз|разгруж|разгруз|снима|ящик|груз|коробк|перевести|перевед|перево[дж]|меня|смен|измен|переключ|стрелк|маршрут|путь|ветк)[а-я]*$/u) &&
      /станци|остановк/u.test(text) && /поезд|вагон|электричк|паровоз/u.test(text) &&
      !/двер|маяк|штамп|печать|времен|таймер|разгрузк[а-я]* кнопк|[0-9]/u.test(text)) {
    const tail = text.slice(cargo.index! + cargo[0].length);
    if (order.test(tail.slice(0,tail.search(switchTrack))) && switchTrack.test(tail) && !switchTrack.test(text.slice(0, cargo.index))) return 'turn-unload-switch';
  }
  const stamps = text.match(applyStamp);
  if (stamps && closed(/^(?:трет[а-я]*|три|3|й|одну|эту|(?:шаг|клад|лож|став|постав|дела|отмеч|шлеп|печа[тч]|штамп|собр|откр|отпер|отпир|отопр|двер)[а-я]*)$/u) &&
      third.test(text.slice(0, stamps.index)) &&
      !/поезд|вагон|маяк|домик|кнопк|таймер|пят[а-я]* шаг/u.test(text)) {
    const tail = text.slice(stamps.index! + stamps[0].length);
    if (afterStamps.test(tail) && door.test(tail)) return 'turn-third-stamp-door';
  }
  const signal = text.match(beacon);
  if (signal && closed(/^(?:четыре|4|(?:маяк|заж|вкл|став|постав|стро|постро|дом|остров)[а-я]*)$/u) &&
      sameIsland.test(text) && !/поезд|печат|мост|потуш|таймер|шесть|пять|семь/u.test(text)) {
    const tail = text.slice(signal.index! + signal[0].length);
    if (order.test(tail.slice(0,tail.search(houses))+' ') && houses.test(tail) && !houses.test(text.slice(0, signal.index))) return 'turn-beacon-build';
  }
}
