import { puzzlePlan, requestIdea, type RequestIdea } from '../fidelity.ts';

/** These local games already have a checked interpreter and winning replay. */
export type KnownAction = 'turn-light' | 'turn-post';

const lightEffect = /^(?:включ|заж|переключ|горе|горит|горят|загор|нажа|нажим)\p{L}*$/u;
const mailEffect = /^(?:двига|движ|плыв|плав|дрейф|перемещ|достав|развоз|развез|разнош|разнос|разнес|перевоз|отвез|отнести|вез|полет|лет|жду|ждет|причал)\p{L}*$/u;
const constraint = /(?:^|[^\p{L}])(?:не|нельзя|без|никогда|кроме|только|лишь|сначала|сперва|затем|потом|после|через|секунд\p{L}*|минут\p{L}*|часов|таймер\p{L}*|один|одна|одно|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)(?!\p{L})/u;
const negativeAction = /(?:^|[^\p{L}])(?:выключ|гаси|погаси|закры|откры|собира|собер|лома|слом|стреля|прыга|добав|убир|убер|ускор|замедл)\p{L}*/u;

export function knownAction(text: string, wish?: RequestIdea): KnownAction | undefined {
  const spoken = text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е');
  // Quoted examples, extra quantities/timers/order and disallowed actions are
  // not covered by these fixed games, even if the topic itself is familiar.
  if (/[«»"'“”„\p{N}]/u.test(spoken) || constraint.test(spoken) || negativeAction.test(spoken)) return;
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
