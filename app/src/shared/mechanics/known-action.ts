import { puzzlePlan, requestIdea, type RequestIdea } from '../fidelity.ts';

/** These local games already have a checked interpreter and winning replay. */
export type KnownAction = 'turn-light' | 'turn-post' | 'turn-islandmail';

const lightEffect = /^(?:включ|заж|переключ|горе|горит|горят|загор|нажа|нажим)\p{L}*$/u;
const mailEffect = /^(?:двига|движ|плыв|плав|дрейф|перемещ|достав|развоз|развож|развез|разнош|разнос|разнес|перевоз|отвез|отнести|вез|полет|лет|жду|ждет|причал)\p{L}*$/u;
const constraint = /(?:^|[^\p{L}])(?:не|нельзя|без|никогда|кроме|только|лишь|сначала|сперва|затем|потом|после|через|секунд\p{L}*|минут\p{L}*|часов|таймер\p{L}*|один|одна|одно|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)(?!\p{L})/u;
const negativeAction = /(?:^|[^\p{L}])(?:выключ|гаси|погаси|закры|откры|собира|собер|лома|слом|стреля|прыга|добав|убир|убер|ускор|замедл)\p{L}*/u;

const islandWord = /(?:^|[^\p{L}])остров\p{L}*/u;
const letterWord = /(?:^|[^\p{L}])(?:письм|писем|конверт)\p{L}*/u;
const carryLetters = /(?:^|[^\p{L}])(?:достав|развоз|развож|развез|разнош|разнос|разнес|перевоз|отвез|отнести|вез)\p{L}*/u;
const islandMotion = /(?:^|[^\p{L}])(?:двига|движ|подвиж|плыв|плав|дрейф|перемещ)\p{L}*/u;
const winPart = /(?:^|[^\p{L}])(?:выигр\p{L}*|побед\p{L}*|(?:игра|уровень) (?:заканчива\p{L}*|заверша\p{L}*))(?=$|[^\p{L}])/u;
const allMail = '(?:(?:все(?:х)?|кажд\\p{L}*|последн\\p{L}*) (?:письм\\p{L}*|писем|конверт\\p{L}*))';
const sent = '(?:(?:достав|развез|разнес|развоз|разнос)\\p{L}*)';
const allMailGoal = new RegExp(
  '^(?:(?:будет|наступит) )?,? *(?:(?:когда|как только) (?:' +
  allMail + ' (?:буд(?:ет|ут) )?' + sent + '|' + sent + ' ' + allMail +
  '|все (?:будут )?' + sent + ')|после (?:доставки|развозки) ' + allMail +
  '|после последней (?:доставки|развозки))$', 'u');

function plainIslandMail(spoken: string) {
  const clean = spoken.replace(/[.!?…]+$/u, '').trim()
    .replace(/^чтобы (?:победить|выиграть) *, */u, '');
  const victory = winPart.exec(clean);
  if (victory && !allMailGoal.test(clean.slice(victory.index + victory[0].length).trim())) return false;
  const core = (victory ? clean.slice(0, victory.index) : clean).replace(/(?:[,;:.!?…]|\s+(?:и|а))\s*$/u, '').trim();
  if (!islandWord.test(core) || !letterWord.test(core) || !carryLetters.test(core) || islandMotion.test(core) ||
    constraint.test(core) || negativeAction.test(core) || /(?:^|[^\p{L}])(?:или|либо|кроме)(?!\p{L})/u.test(core) || /(?:^|[^\p{L}])(?:флаж|флаг|сундук|ключ|мост|трасс|шварт|шторм|погон|тайник|подвод|остав|половин|часть|частич|некотор|нескольк)\p{L}*/u.test(core)) return false;
  const req = requestIdea(core);
  return !req.coverage.condition && !req.idea.forbidden.length && !req.idea.unsupported.length &&
    !req.idea.moves.length && req.coverage.unknown.every(w => mailEffect.test(w)) &&
    req.idea.rules.length === 0 &&
    req.parts.every(roles => roles.some(role =>
      role === 'v6:deliver' || role === 'mech:serve' || role === 'family:space' || role === 'mix:crate'));
}

export function knownAction(text: string, wish?: RequestIdea): KnownAction | undefined {
  const spoken = text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е').replace(/\s+/gu, ' ').trim();
  // Quoted examples, extra quantities/timers/order and disallowed actions are
  // not covered by these fixed games, even if the topic itself is familiar.
  if (/[«»"'“”„\p{N}]/u.test(spoken)) return;
  if (plainIslandMail(spoken)) return 'turn-islandmail';
  if (constraint.test(spoken) || negativeAction.test(spoken)) return;
  const req = wish ?? requestIdea(text);
  if (req.coverage.condition || req.idea.forbidden.length || req.idea.unsupported.length) return;
  const plan = puzzlePlan(req);
  if (plan.length !== 1) return;
  const [p] = plan;
  if (p.id === 'turn-light' &&
    /(?:^|[^\p{L}])(?:все|всех|кажд\p{L}*)(?!\p{L})/u.test(spoken) &&
    /переключ|меня\p{L}* (?:свет|состояни)/u.test(spoken) && /включ|заж|гор(?:ит|ят|ел)|загор/u.test(spoken) &&
    req.coverage.unknown.every(w => lightEffect.test(w))) return p.id;
  if (p.id === 'turn-post' && /(?:письм|писем|конверт|почт)/u.test(spoken) &&
    /(?:^|[^\p{L}])(?:двига|движ|подвиж|плыв|плав|дрейф|перемещ)\p{L}*/u.test(spoken) &&
    !/(?:неподвиж|недвиж|статич|стоят на месте)/u.test(spoken) &&
    /достав|разво[зж]|развез|разно[сш]|разнес|перевоз|отвез|отнести|вез/u.test(spoken) &&
    req.coverage.unknown.every(w => mailEffect.test(w))) return p.id;
}
