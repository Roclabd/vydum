/** Closed spoken contracts for local games with a checked winning replay.
 *  None of these matches is a fallback for an idea outside the contracts. */
export type KnownAction = 'turn-light' | 'turn-post' | 'turn-islandmail';

const words = (s: string): string[] => s.match(/\p{L}+/gu) ?? [];
const common = /^(?:а|бы|в|во|все|всех|давай|для|до|за|и|игра|игру|игре|из|их|к|ко|мне|мы|на|надо|нужно|она|они|от|по|при|про|пусть|с|со|сделай|сделать|так|там|тут|у|хочу|это|я|сам|само|сама)$/u;
const luminaire = /^(?:ламп|фонар|огон|огнь|огоньк|светильник)\p{L}*$/u;
const illuminate = /^(?:включ|зажиг|зажеч|зажг|зажж|загор|горит|горят|горел)\p{L}*$/u;
const toggle = /^переключ\p{L}*$/u;
const control = /^(?:кноп|переключател|выключател)\p{L}*$/u;
const press = /^(?:наж|щелк|клика|кликн)\p{L}*$/u;
const lightScene = /^(?:окн\p{L}*|разны\p{L}*|свет|света|светом|состояни\p{L}*|меня\p{L}*|кажд\p{L}*|чтоб|чтобы|одновременно|цель|задача)$/u;
const numeral = /^(?:полтор[аы]|один|одна|одно|одну|одного|одной|одному|дв[ае]|двух|двумя|три|трех|тремя|четыр[еь]\p{L}*|(?:пят|шест|семь|восем|девят|десят)(?:ь|и|ью)?|сотн\p{L}*|тысяч\p{L}*)$/u;
const forbid = /^(?:не|нельзя|без|никогда|кроме|только|лишь|или|либо|сначала|сперва|затем|потом|часть|половин\p{L}*|нескольк\p{L}*|каждые|ровно)$/u;
const win = /(?:^|[^\p{L}])(?:выигр\p{L}*|побед\p{L}*|(?:игра|уровень) (?:заканчива\p{L}*|заверш\p{L}*))(?=$|[^\p{L}])/u;

const island = /^остров\p{L}*$/u;
const letter = /^(?:письм|писем|конверт)\p{L}*$/u;
const carry = /^(?:достав|развоз|развож|развез|разнош|разнос|разнес|перевоз|перевез|отвоз|отвож|отвез|отнес|отнест|разнест|принес|принос|принош|вруч)\p{L}*$/u;
const motion = /^(?:двига|движ|подвиж|плыв|плав|дрейф|перемещ)\p{L}*$/u;
const fixed = /^(?:неподвиж|недвиж|стационарн|статич)\p{L}*$/u;
const dock = /^причал\p{L}*$/u;
const route = /^(?:на|по|к|между)$/u;
const waitOrFly = /^(?:жду|ждет|жди|ждать|ожида|дожда|подожд|перелет|перелета)\p{L}*$/u;
const spatialFiller = /^(?:котор\p{L}*|постоянно|время|сами)$/u;
const mailScene = /^(?:между|почтальон\p{L}*|всем|кажд\p{L}*)$/u;
const all = /^(?:все|всех|кажд\p{L}*)$/u;

function splitGoal(text: string) {
  const clean = text.replace(/[.!?…]+$/u, '').trim()
    .replace(/^чтобы (?:победить|выиграть) *, */u, '')
    .replace(/ *,? *чтобы (?:победить|выиграть)$/u, '');
  const match = win.exec(clean);
  if (!match) return { core: clean };
  return {
    core: clean.slice(0, match.index).replace(/[\s,;:.!?…]+$/u, '').replace(/\s+(?:и|а)$/u, ''),
    goal: clean.slice(match.index + match[0].length).trim().replace(/^[:,] *|^(?:будет|наступит) *,? */u, ''),
  };
}

function allLights(list: string[]) {
  return list.some((w, i) => all.test(w) && luminaire.test(list[i + 1] ?? '')) ||
    (list.some(w => luminaire.test(w) || w === 'свет') && list.some((w,i) =>
      illuminate.test(w) && list[i + 1] === 'все' && (!list[i + 2] || luminaire.test(list[i + 2]))));
}

function lightContract(core: string, goal: string | undefined) {
  const list = words(core);
  const controlAction = list.some(w => toggle.test(w)) ||
    list.some(w => control.test(w)) && list.some(w => press.test(w)) ||
    list.some(w => /^(?:кнопками|кнопкой|выключателем|выключателями|переключателем|переключателями)$/u.test(w));
  const effect = (items: string[]) => allLights(items) && items.some(w => illuminate.test(w));
  const ending = goal && /^(?:когда|как только) /u.test(goal) ? words(goal.replace(/^(?:когда|как только) /u, '')) : undefined;
  const vocabulary = (w: string) => common.test(w) || luminaire.test(w) || illuminate.test(w) ||
    toggle.test(w) || control.test(w) || press.test(w) || lightScene.test(w);
  return list.every(vocabulary) && controlAction &&
    (goal === undefined ? effect(list) : !!ending && ending.every(w => vocabulary(w) && w !== 'и' && !toggle.test(w) && !press.test(w) && !control.test(w)) && effect(ending));
}

function islandMoves(list: string[], at: number) {
  if (motion.test(list[at - 1] ?? '')) return true;
  let i = at + 1;
  while (spatialFiller.test(list[i] ?? '') || list[i] === 'все') i++;
  return motion.test(list[i] ?? '');
}

function mailVictory(goal: string) {
  if (/^после (?:последней (?:доставки|развозки)|(?:доставки|развозки) (?:всех (?:писем|конвертов)|каждого (?:письма|конверта)))$/u.test(goal)) return true;
  if (!/^(?:когда|как только) /u.test(goal)) return false;
  const list = words(goal.replace(/^(?:когда|как только) /u, ''));
  if (!list.some(w => carry.test(w)) || !list.every(w =>
    (common.test(w) && w !== 'и') || carry.test(w) || letter.test(w) || all.test(w) || /^(?:будет|будут|последн\p{L}*|всем)$/u.test(w))) return false;
  return list.some((w,i) => (all.test(w) || /^последн/u.test(w)) && letter.test(list[i + 1] ?? '')) ||
    list.includes('все') && !list.some(w => letter.test(w)) || list.includes('всем');
}

function mailContract(core: string, goal: string | undefined): KnownAction | undefined {
  // A transfer when the docks line up is part of turn-post, not an arbitrary when-rule.
  const alignment = /(?:[, ]+)(?:только )?(?:когда|если|как только) (?:причалы (?:совпад\p{L}*|совмещ\p{L}*|встан\p{L}* друг под другом|стоят друг под другом|окажутся друг под другом|напротив друг друга)|совпадут причалы)(?=$|[,.;!?…])/u;
  const transfer = alignment.exec(core);
  if (transfer && !/(?:жди|ждать|жду|ждем|дожда\p{L}*|перелет\p{L}*)[^.!?…]*$/u.test(core.slice(0, transfer.index))) return;
  const phrase = transfer ? core.replace(alignment, ' ') : core;
  const list = words(phrase.replace(/острова (?:стоят|стоят неподвижно) на месте(?=$|[,.;!?…])/gu, 'острова неподвижные'));
  const islands = list.flatMap((w,i) => island.test(w) ? [i] : []);
  if (list.includes('только') || !islands.some(i => route.test(list[i-1] ?? '') || fixed.test(list[i-1] ?? '') && route.test(list[i-2] ?? '') ||
    motion.test(list[i-1] ?? '') && route.test(list[i-2] ?? '') || /^кажд/u.test(list[i-1] ?? '') && route.test(list[i-2] ?? '')) ||
    !list.some(w => letter.test(w)) || !list.some(w => carry.test(w)) || goal !== undefined && !mailVictory(goal)) return;
  const moving = islands.some(i => islandMoves(list,i));
  if (moving && list.some(w => fixed.test(w)) || !moving && (list.some(w => motion.test(w) || waitOrFly.test(w) || dock.test(w)) || transfer)) return;
  if (!list.every(w => common.test(w) || island.test(w) || letter.test(w) || carry.test(w) ||
    all.test(w) || mailScene.test(w) || (moving ? motion.test(w) || waitOrFly.test(w) ||
      dock.test(w) || spatialFiller.test(w) : fixed.test(w)))) return;
  if (moving && list.some(w => waitOrFly.test(w)) && !transfer) return;
  return moving ? 'turn-post' : 'turn-islandmail';
}

export function knownAction(text: string): KnownAction | undefined {
  const spoken = text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е').replace(/\s+/gu, ' ').trim();
  if (/[«»"'“”„\p{N}]/u.test(spoken) || words(spoken).some(w => (w !== 'только' && forbid.test(w)) || numeral.test(w))) return;
  const {core, goal} = splitGoal(spoken);
  return lightContract(core, goal) ? 'turn-light' : mailContract(core, goal);
}
