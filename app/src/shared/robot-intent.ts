// A robot can be the hero of a game without the player programming it.
// Keep this boundary identical at the form and the typed space endpoint.
export const robotProgramCard = 'Программирую почтового робота карточками, чтобы он доставил письмо';
export const robotProgramAlternative = 'Открыть готовую игру «Программируй почтового робота»';

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е');
const unquoted = (text: string) => normalize(text)
  .replace(/«[^»]*»|“[^”]*”|"[^"\n]*"/gu, ' ')
  .replace(/(?<!\p{L})(?:назови|называется|название|заголов\p{L}*)[^.!?;\n]*/gu, ' ');
const robot = /(?<!\p{L})робот\p{L}*/u;
const mail = /(?<!\p{L})(?:письм\p{L}*|писем|почт\p{L}*|конверт\p{L}*)(?!\p{L})/u;
const delivery = /(?<!\p{L})(?:достав\p{L}*|разнос\p{L}*|разнош\p{L}*|разнес\p{L}*|разве[зс]\p{L}*|разво[зж]\p{L}*|прив[ео][зсж]\p{L}*|отвез\p{L}*|отнес\p{L}*|относ\p{L}*|отвоз\p{L}*|вруч\p{L}*|(?:раз|от)да(?:ет|ют|вать|ю|ть|м|ст)|нес(?:у|ет|ут|ти)|вез(?:у|ет|ут|ти))(?!\p{L})/u;
const walksToAddresses = /(?<!\p{L})(?:ходит|хожу|идет|иду|обход\p{L}*|езд\p{L}*|едет)\s+(?:от дома к дому|по (?:разным )?(?:домам|адресам|ящикам))(?!\p{L})/u;
const coding = [
  /(?<!\p{L})(?:(?:за)?программир(?:овать|ую|уешь|ует|уем|уете|уют|уйте|уй|овани\p{L}*)|отлад(?:ить|ил|ка|ку|кой)|отлаж(?:ива\p{L}*|у))(?!\p{L})/gu,
  /(?<!\p{L})(?:состав\p{L}*|соб\p{L}*|выбира\p{L}*|выб\p{L}*|зада\p{L}*|ввод\p{L}*|введ\p{L}*|расстав\p{L}*|добав\p{L}*|да(?:й|ю|вать|ет)|управля\p{L}*)\s+(?:(?:робот\p{L}*|порядок|цепочк\p{L}*|последовательност\p{L}*|набор|карточк\p{L}*|сво\p{L}*|его|ему)\s+){0,4}(?:команд\p{L}*|алгоритм\p{L}*|программ\p{L}*)(?!\p{L})/gu,
  /(?<!\p{L})(?:по|с помощью)\s+(?:карточк(?:ам|ами|ек|и)(?:[-\s]+команд\p{L}*)?|(?:моим|заданным)\s+командам)(?!\p{L})(?!\s+(?:адрес|дом|получател|отправител)\p{L}*)/gu,
];
const negated = /(?<!\p{L})(?:не|нельзя|без)\s+(?:(?:хочу|надо|нужно|нужна|буду|будет|нужны|надоело|давай|игра|для|робот\p{L}*)\s+){0,5}$/u;

// These are shorthands for existing, playable catalogue controls. Requiring
// the whole feature phrase prevents a decorative stamp, track or error elsewhere
// in a delivery story from being mistaken for a request to program.
const authoredFeature = /^(?:почтовый\s+)?робот(?:-почтальон)?(?:\s+(?:со штампами|с печатью|со счетчиком|с ошибкой|с циклом|идет по следам|ставит штамп(?:ы)?|повторяет команды)){1,3}$/u;
const showTracks = /^(?:покажи|показать)\s+(?:почтовому\s+)?роботу\s+следы$/u;
const trailAndStamp = /^(?:(?:хочу|буду)\s+(?:быть\s+)?(?:роботом-почтальоном|почтовым роботом)[.!?,]\s+)(?:иду|двигаюсь)\s+по следам\s+и\s+(?:ставлю|ставить)\s+штамп(?:ы)?(?:\s+на (?:нужном|каждом) шаге)?$/u;


export function requestsRobotProgram(text: string): boolean {
  if (/^сыграть (?:в )?«почтовый робот»[.!?]?$/u.test(normalize(text).trim())) return true;
  const words = unquoted(text);
  if (!robot.test(words)) return false;
  const brief = words.trim().replace(/[.!?…]+$/u, '').replace(/\s+/gu, ' ');
  if (authoredFeature.test(brief) || showTracks.test(brief) || trailAndStamp.test(brief)) return true;
  return coding.some(pattern => [...words.matchAll(pattern)].some(match => {
    const before = words.slice(0, match.index);
    const after = words.slice(match.index + match[0].length);
    return !negated.test(before) && !/^\s+не\s+(?:надо|нужно|хочу|буду|нужна|нужны)/u.test(after);
  }));
}

// A number attached to letters is not a number of addresses. Conversely,
// "three houses" already means distinct destinations without the adjective.
const addressCount = /(?<![\p{L}\p{N}])(?:[1-9]\d*|один|одного|одну|одной|два|две|двух|двум|три|трех|трем|четыре|четырех|четырем|пят(?:ь|и)|шест(?:ь|и)|сем(?:ь|и)|восемь|восьми|девят(?:ь|и)|десят(?:ь|и)|\p{L}*надцат(?:ь|и)|двадцат(?:ь|и)|тридцат(?:ь|и)|сорок[а]?)\s+(?:(?:разн|отдельн|соседн|почтов|нов|уникальн|жил)\p{L}*\s+){0,2}(?:дом(?:а|ов|ам|ами|е|у|ом|ах)?|адрес\p{L}*|подъезд\p{L}*|ящик\p{L}*)(?!\p{L})/u;

// Programming can deliver a letter in its own scenario, but cannot promise
// independent routes to the specific real-world destinations in a new idea.
const houseDestinations = /(?<!\p{L})(?:от дома к дому|по (?:разным )?(?:домам|адресам|квартирам|подъездам)|по нескольким (?:домам|адресам)|жильцам|соседям)(?!\p{L})/u;

export function robotMailRefinement(text: string): string | undefined {
  const words = unquoted(text);
  if (!robot.test(words) || !mail.test(words) || !(delivery.test(words) || walksToAddresses.test(words))) return;
  if (requestsRobotProgram(text) && !addressCount.test(words) && !houseDestinations.test(words)) return;
  return 'Такую доставку писем пока не умеем собирать. Твоя идея осталась в поле.';
}


// A named, single 2D destination is a different request from running the
// authored programming game or delivering to multiple real-world addresses.
const definiteDelivery = /(?<!\p{L})(?:достав(?:ь|ить|им|лю|ишь|ит|ите|ят|ля\p{L}*)|принес(?:ти|и|у|ет|ут)|донес(?:ти|и|у|ет|ут)|относ(?:ить|и|ит|ят)|отнес(?:ти|и|у|ет|ут)|отвез(?:ти|и|у|ет|ут))(?!\p{L})/gu;
const oneMailTarget = /(?<!\p{L})(?:в|на|к|до)\s+(?:(?:почтов|желт|син|красн|зелен|бел|черн|оранжев|фиолетов)\p{L}*\s+){0,2}(?:ящик(?:у|а)?|корзин(?:у|е|ы)|площадк(?:у|е|и)|зон(?:у|е|ы)|приемник(?:у|а)?)(?!\p{L})/gu;

export function requestsRobotMailAi(text: string): boolean {
  const words = unquoted(text);
  if (!robotMailRefinement(text) || requestsRobotProgram(text) || addressCount.test(words) || houseDestinations.test(words)) return false;
  return words.split(/[.!?;\n]/u).some(clause => mail.test(clause) && [...clause.matchAll(oneMailTarget)].length === 1 &&
    [...clause.matchAll(definiteDelivery)].some(match => !negated.test(clause.slice(0, match.index))));
}
