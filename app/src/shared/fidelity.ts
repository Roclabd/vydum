// Проверяем именно собранный план до записи черновика.
import type { Activity } from './activity.ts';
import { requestsRobotProgram, robotMailRefinement } from './robot-intent.ts';
import { coverIdea, ideaParts } from './coverage.ts';
import { meaningsOfGame, sameMeaning } from './engines.ts';
import { checkIdea, ideaFromText } from './idea.ts';
import { componentsOf, THEMES } from './mechanics/compose.ts';
import { AVAILABLE, OTHER_ACTIVITY, WISH_COMPONENT, norm, specFromWords } from './mechanics/phrase.ts';
import { puzzleMatches, puzzleStages, puzzles as puzzleLibrary, type Puzzle } from './mechanics/puzzles.ts';
import { tokenize } from './mix/intent.ts';
import { asksCloudTrail } from './cloud-trail.ts';
import { asksCloudJump } from './space-gen.ts';
import type { Space } from './space.ts';
import type { GameV6 } from './v6/contract.ts';

const sideAction = /(?<![а-я])(?:летать|летаю(?!щ)|летит|плыть|плавать|плаваю|ныря|спеть|петь|танцев|прочес|сочин|играть на|сортир|выращ|сажать|искать|прятать|собирать|ловить|поймать|стреля|броса|кида|разгад|чинить|покрас|красить|писать|фотограф)/;
const topic = /^(?:хочу |сделай |давай )?(?:игр[ау] )?про /;
const freezing = /^(?:замор[оа][зж]|замерз|та[еяю]|растая|подта|растоп)/;
const stages = /\s*,?\s*(?<![а-я])(?:а потом|затем|потом|а еще|после этого|в конце)(?![а-я])\s+/;
const independent = /(?<![а-я])(?:фотограф|чита|перекач|опраш|подозреваем|игра[а-я]* (?:на |музык)|перево[зж]|полеч|тащ|кара[бп]к|лаз[иье]|переход|нес[еу]|уход[ияи]|став[а-я]* опор|склады[а-я]* .*арк|превращ|откап|выкоп|пробива|пойма|гре[а-я]* яйц)/;

const puzzleOffer = (p: Puzzle) => 'Сыграть «' + p.title + '»';

export function requestIdea(text: string) {
  const idea = ideaFromText(text);
  const parts = ideaParts(text, idea);
  const coverage = coverIdea(text, idea, parts);
  const spec = specFromWords(text);
  const words = tokenize(text).filter(w => !w.negated).map(w => norm(w.raw));
  const said = words.join(' ');
  const selected = [...puzzleLibrary.values()].find(p => puzzleOffer(p) === text.trim() && !p.cues.some(re => re.source === '(?!)'));
  const puzzles = selected ? [selected] : puzzleMatches(text);
  return { text, idea, coverage, parts, spec, words, said, puzzles, selected };
}
export type RequestIdea = ReturnType<typeof requestIdea>;

export function alternatives(req: RequestIdea, spaces = false) {
  const options = spaces
    ? ['Программирую шаги робота по следам со штампами', 'Доставлять письма на движущиеся острова']
    : [...req.puzzles.slice(0, 2).map(puzzleOffer),
      ...AVAILABLE.slice().sort((a, b) => Number(b.action === req.spec?.action) - Number(a.action === req.spec?.action)).map(x => x.offer)].slice(0, 3);
  return { clarify: {
    question: req.parts.length || req.coverage.unknown.length || req.spec
      ? 'Так пока не умею. Во что сыграем?' : 'Что будет делать герой?',
    options,
  } };
}

function movesFit(req: RequestIdea, moves: string[], actions: string[]) {
  return req.idea.moves.every(m => moves.includes(m.id)) &&
    !req.idea.forbidden.some(f => moves.includes(f.id) || actions.some(a => sameMeaning(a, f.id)));
}

// Действие известно, но герой не назван. Игру можно взять из проверенного каталога.
export function boardFits(req: RequestIdea, game: unknown) {
  const { coverage, said, idea } = req;
  if (!coverage.full || coverage.condition || topic.test(said) || req.puzzles.length || req.spec ||
      idea.unsupported.length || !['act', 'mix'].includes(coverage.engine ?? '')) return false;
  const offered = meaningsOfGame(game);
  if (offered?.actions.includes('act:paint') && !/раскра|покра|рис[уо]|краш|красить|краск/.test(said)) return false;
  if (offered?.actions.includes('act:bridge') && !/мост|доск|переправ/.test(said)) return false;
  if (offered?.actions.includes('act:follow') && !/домой|веду|вести|за мной|за собой|спас|довес|отвес|привес/.test(said)) return false;
  return !!offered && movesFit(req, offered.moves, offered.actions) && checkIdea(idea, offered).autoAccept;
}

// Слова вроде «рыбка» и «письмо» сами по себе не задают доставку.
export function walkFits(req: RequestIdea, game: GameV6, templateAction?: string, answer = false) {
  const { idea, coverage, parts, spec, said } = req;
  const offered = meaningsOfGame(game);
  if (!offered || !game.world.walk || !movesFit(req, offered.moves, offered.actions)) return false;
  const ids = componentsOf(game);
  const action = templateAction ?? (spec && 'mech:' + spec.action);
  if (!action || !offered.actions.includes(action)) return false;
  if (answer) return true;
  if (spec && (!offered.actions.includes('mech:' + spec.action) ||
      spec.rules.some(r => !ids.includes(WISH_COMPONENT[r])))) return false;
  if (spec?.action === 'serve') {
    if (!ids.some(id => id === 'order' || id === 'order-window')) return false;
    if (spec.theme && game.presentation.names?.source !== THEMES[spec.theme].names.source) return false;
  }
  if (spec?.action === 'herd' && !templateAction && ids.includes('drive') !== spec.rules.includes('drive')) return false;
  if (!templateAction && !idea.actions.some(a => a.required && sameMeaning(a.id, action))) return false;
  if (topic.test(said) && !idea.actions.some(a => a.required && a.id === action)) return false;
  if (spec?.action === 'serve' && /термик|остров[а-я]* (?:езд|дрейф|движ)|(?:движущ|дрейфующ)[а-я]* остров/.test(said)) return false;
  if (OTHER_ACTIVITY.test(said) || sideAction.test(said) || req.puzzles.length) return false;
  if (coverage.unknown.some(w => req.words.includes(w) && !(ids.includes('freeze') && freezing.test(w)) &&
      !(ids.includes('drive') && /^(?:убега|разбега)/.test(w)))) return false;
  // Острова могут быть местом действия, лёд — способом переправы в кафе.
  const scenery = (id: string) => id === 'family:space' && ids.includes('freeze') ||
    id === 'act:bridge' && ids.includes('freeze') && !/стро|мост/.test(said);
  return parts.every(part => part.some(id => scenery(id) || offered.actions.some(a => sameMeaning(a, id))));
}

// У задачи должны совпасть все признаки. Независимые просьбы нельзя подменять одной.
export function puzzleFits(req: RequestIdea, p: Puzzle) {
  if (req.selected) return req.selected === p;
  const moves = ['turn-jump', 'turn-swing', 'turn-transfer', 'turn-riverjump'].includes(p.id) ? ['move:jump']
    : ['turn-sled', 'turn-gravity', 'turn-penguin'].includes(p.id) ? ['move:slide'] : [];
  if (!movesFit(req, moves, ['mech:' + p.id])) return false;
  const other = /^(?:чита|фотограф|танц|сочин|рису|рисовать|нарис|пишу|писать|исполня|рыбач|записыв|скрыва|прятат|запуска|печатат|раскраш)/;
  if (req.words.some(w => other.test(w) && !p.cues.some(re => re.test(w)))) return false;
  if (req.spec?.rules.includes('melt-in-sun') ||
      req.spec?.rules.includes('freeze') && /заморажи|заморозить|тает/.test(req.said) && !p.cues.some(re => re.test('заморозить'))) return false;
  // Подсветка моста не выполняет отдельную просьбу построить или починить его.
  if (p.id === 'turn-plate' && /стро|чинить|разруш/.test(req.said)) return false;
  // Неизвестный глагол после союза не объясняется темой первой части.
  const extraVerb = req.coverage.unknown.some(w => w !== 'опять' && req.words.includes(w) && !p.cues.some(re => re.test(w)) &&
    /(?:ать|ять|еть|ить|уть|аю|яю|ую)$/.test(w) && new RegExp('(?:^| )(?:и|затем|потом|еще) (?:я |хочу )?' + w + '(?: |$)').test(req.said));
  if (extraVerb) return false;
  const clauses = norm(req.text).split(/[,;.!?]+|\s+(?:и|затем|потом|а еще)\s+/);
  if (clauses.some(c => !p.cues.some(re => re.test(c)) &&
    /(?<![а-я])(?:стро[юи]|постро|готов[иьлю]|достав|разво[зж]|веду|вести|загоня|гоню|замораж|замороз|собираю|отда[юм]|меняю|обмен|выращ|сажаю|копаю|пряч|летаю|плыву|прыгаю|ловлю|кормлю|играю на)/.test(c))) return false;
  // Дополнительное действие должно иметь собственное основание в этой задаче.
  return !clauses.some(c => independent.test(c) && !p.cues.some(re => re.test(c)));
}

export function puzzlePlan(req: RequestIdea): Puzzle[] {
  const chunks = norm(req.text).split(stages);
  if (chunks.length > 1) {
    const scoped = chunks.map(requestIdea);
    const choices = scoped.map(part => part.puzzles.filter(p => puzzleFits(part, p)));
    // Рост после опыления — следствие, а не просьба дополнительно сажать и поливать.
    if (choices.length === 2 && choices[0].length === 1 && choices[0][0].id === 'turn-pollinate' &&
        /^(?:и )?(?:вырастают|вырастут|вырастает|вырастет) (?:новые |новый )?(?:цветы|цветок|растения|растение)$/.test(scoped[1].said)) return choices[0];
    if (choices.length <= 3 && choices.every(c => c.length === 1)) return choices.map(c => c[0]);
    // Уточняем только если за пределами выбранной сцены осталось действие.
    if (scoped.some((part, i) => !choices[i].length &&
        (part.puzzles.length > 1 || independent.test(part.said)))) return [];
  }
  const viable = req.puzzles.filter(p => puzzleFits(req, p));
  if (viable.length !== 1) return [];
  const [p] = viable;
  if (p.id !== 'turn-pair' && /(?:вдвоем|вместе|с другом)/.test(req.said) &&
      /(?:один|каждый|другой|по очереди|связка)/.test(req.said)) return [];
  return [p];
}

export function faithfulGame(req: RequestIdea, game: GameV6) {
  const puzzles = puzzleStages(game);
  if (puzzles.length) {
    const plan = puzzlePlan(req);
    return plan.length === puzzles.length && plan.every((p, i) => p.id === puzzles[i].id);
  }
  if (game.world.walk) return walkFits(req, game);
  const offered = meaningsOfGame(game);
  return !!offered && movesFit(req, offered.moves, offered.actions) && !req.coverage.unknown.length &&
    req.parts.length > 0 && req.parts.every(part => part.some(id => offered.actions.some(a => sameMeaning(a, id))));
}

export function spaceFits(req: RequestIdea, world: Space | Activity) {
  const { said, idea, coverage } = req;
  if (world.version === 1 && world.cloudTrail) return asksCloudTrail(req.text);
  if (world.version === 2 && world.theme === 'robot' && (!requestsRobotProgram(req.text) || robotMailRefinement(req.text))) return false;
  const family = world.version === 2 ? world.theme : 'space';
  if (!idea.actions.some(a => a.id === 'family:' + family)) return false;
  if (/(?<![а-я])(?:чита|фотограф|танц|сочин|пишу|писать|рису|рисов|раскраш|ловить|прята|сортир|петь|спеть|рыбач|печь|пеку|печет)/.test(said)) return false;
  if (world.version === 2) {
    if (idea.moves.length || /мост|морожен|кафе|стая|стаю|пастух|овеч|замороз/.test(said)) return false;
    const actions: Record<Activity['theme'], string[]> = {
      robot: ['v6:deliver', 'act:lever', 'mix:crate'],
      race: ['v6:race', 'mix:rover', 'mix:inertia'],
      rail: ['act:lever', 'mix:stack', 'v6:deliver', 'mix:crate'],
      pets: ['v6:care', 'act:carry', 'act:follow'],
      city: ['v6:build', 'act:shape'],
      gravity: ['mix:gravity', 'act:lever'],
    };
    if (world.theme === 'robot' && /стро[юи]|постро|выращ|полив|зажиг/.test(said)) return false;
    if (!req.parts.every(part => part.some(id => id === 'family:' + family ||
        actions[world.theme].some(a => sameMeaning(a, id))))) return false;
    if (world.theme === 'robot' && (/штамп|печат/.test(said) && !world.stamps || /следам|следы/.test(said) && !world.tracks)) return false;
    return !coverage.unknown.some(w => !/^(?:управ|став|постав|программ|повтор|меня|настро|отлад|найти|идти|печат|собра|выбир)/.test(w));
  }
  if (!movesFit(req, ['move:jump', 'move:walk'], [])) return false;
  if (asksCloudJump(req.text) !== (world.cloudJump === 3)) return false;
  const jobs = world.jobs;
  const actions = new Set(['family:space']);
  if (jobs.includes('deliver') || jobs.includes('cook') || jobs.includes('rescue')) actions.add('mech:serve');
  if (jobs.includes('grow')) { actions.add('mix:flood'); actions.add('act:plant'); actions.add('v6:grow'); }
  if (jobs.includes('build') || jobs.includes('freeze')) actions.add('mech:build');
  if (jobs.includes('explore') || jobs.includes('collect')) actions.add('v6:search');
  if (!req.parts.every(part => part.some(id => [...actions].some(a => sameMeaning(a, id))))) return false;
  if (/движущ|дрейф/.test(said) && !world.drift) return false;
  if (/двойн[а-я]* прыж/.test(said) && !world.doubleJump) return false;
  if (/сахар/.test(said) && !jobs.includes('collect')) return false;
  if (/выращ|сажаю|сажать/.test(said) && !jobs.includes('grow')) return false;
  if (/строю|строит|постро/.test(said) && !jobs.includes('build')) return false;
  if (/спас/.test(said) && !jobs.includes('rescue')) return false;
  if (req.spec?.action === 'herd' || /мост|стадо|загоня/.test(said)) return false;
  if (/достав|разно[сш]|разнес|разво[зж]|письм|почтал/.test(said) && !jobs.includes('deliver')) return false;
  if (/готов|кафе/.test(said) && !jobs.includes('cook')) return false;
  if (/замор[ао][зж]/.test(said) && !jobs.includes('freeze')) return false;
  if (req.spec?.rules.includes('melt-in-sun')) return false;
  return !coverage.unknown.some(w => !freezing.test(w) &&
    !/^(?:откр|добав|собир|собр|иск|найти|исслед|лет|управ|выращ|спас|работ|жив|разнес|долж)/.test(w));
}
