// Реестр игровых шаблонов T001–T200 (TIM-STUDIO-200 §3.3, §6) и подбор шаблона по замыслу.
// Шаблон — законченная игровая задача на механиках движка: карточка хранит, что игрок делает, чем шаблон отличается
// от соседей, какие смыслы замысла он выполняет и какие действия использует сам (для проверки запретов).
// Здесь только данные и подбор: сборка и доказательство проходимости — на сервере (src/server/templates.ts).
// Предлагаются только принятые карточки (status: 'accepted'); кандидат хранит, чего ему не хватает.
import { sameMeaning, type EngineId, type MeaningId, type WinCheck } from './engines.ts';
import { coverIdea } from './coverage.ts';
import { ideaFromText, type Idea } from './idea.ts';
import { tokenize } from './mix/intent.ts';

export type TemplateId = `T${string}`;
export type TemplateStatus = 'accepted' | 'candidate';

export interface TemplateLaw {
  /** 0 — основной закон, 1 — альтернативный («что если»). */
  id: 0 | 1;
  title: string;
}

export interface TemplateCard {
  id: TemplateId;
  version: number;
  title: string;
  /** Направление каталога (TIM-STUDIO-200 §7). */
  family: string;
  engine: EngineId;
  /** Механики каталога M001–M150. */
  mids: readonly string[];
  /** Действующие идентификаторы движка: компоненты, тема, занятие, работа пространства. */
  engineIds: readonly string[];
  /** Смыслы замысла, которые шаблон выполняет (действие игрока). Хотя бы один — обязательное действие шаблона. */
  meanings: readonly MeaningId[];
  /** Необычные правила шаблона (rule:*): совпадение с правилом из замысла повышает ранг. */
  rules: readonly MeaningId[];
  /** Что шаблон использует сам: запрет из замысла на любое из этого — противоречие, шаблон отсеивается. */
  uses: readonly MeaningId[];
  /**
   * Слова-признаки задачи шаблона (не декорации). Отличают шаблоны одного действия: лёд у T006, тень у T022.
   * Только для ранжирования; без обязательного действия признаки не дают автопринятия.
   */
  cues: readonly RegExp[];
  /**
   * Глаголы действия шаблона: словарь шаблона дополняет разборщики («кладу льдины», «гоню овец»). Если разборщик
   * не узнал действия, а глагол шаблона назван — действие выполнено этим шаблоном.
   */
  verbs: RegExp;
  /**
   * Смыслы, которые задача шаблона выполняет как свою часть (точное совпадение, без синонимов): переправа по льду у
   * T006 — это act:bridge, но не «строить мост» сборщика; письмо в ящик у робота — доставка.
   */
  absorbs: readonly MeaningId[];
  /**
   * Правила, которые и составляют задачу шаблона (отгон у T041, лёд у T022). Если просьба их не называет, шаблон —
   * про другое: «веду дракончиков» не равно «гоню овец». Такой шаблон можно предложить вопросом, но не принять сам.
   */
  requires?: readonly { id: MeaningId; words: RegExp }[];
  /** Примеры просьб, которые должны выбирать шаблон, и просьбы, которые не должны. Проверяются тестом. */
  examples: readonly string[];
  negatives: readonly string[];
  /** Роли и предметы, которые можно менять без потери задачи. */
  roles: readonly string[];
  /** Генератор карты и пределы параметров. */
  generator: string;
  limits: Readonly<Record<string, readonly [number, number]>>;
  /** Обучение первым действием, два осмысленных решения игрока, финал и повтор. */
  firstAction: string;
  decisions: readonly [string, string];
  finale: string;
  replay: string;
  laws: readonly [TemplateLaw, TemplateLaw];
  check: WinCheck;
  test: string;
  status: TemplateStatus;
  /** Для кандидата: чего не хватает до принятия. */
  missing?: string;
}

/** Признак и глагол ищутся только с начала слова: «стро» не должно находиться в «островах». */
const W = (s: string) => new RegExp('(?<![а-я])(?:' + s + ')', 'u');

export const TEMPLATES: readonly TemplateCard[] = [
  {
    id: 'T006', version: 1, title: 'Доставить мороженое через лёд', family: 'Кафе', engine: 'mech',
    mids: ['M052', 'M141', 'M063'], engineIds: ['day-night', 'cook', 'order', 'freeze', 'map:islands', 'theme:cafe'],
    meanings: ['mech:serve'], rules: ['rule:freeze', 'rule:melt-in-sun'], uses: ['move:walk'],
    cues: [W('морож'), W('(?<![а-я])(лед|льд)'), W('замор|замерз'), W('ручей|реч|вод')],
    verbs: W('готов|развоз|развож|разнош|разнос|относ|отнош|угощ|корм|подава|замор|замерз'), absorbs: ['act:bridge', 'act:carry', 'v6:deliver'], requires: [{ id: 'rule:freeze', words: W('(?<![а-я])(лед|льд|замор|замерз)') }],
    examples: [
      'Дракон готовит мороженое и относит гостям через замёрзший ручей',
      'Хочу кафе где мороженое замораживает речку и по льду можно пройти к гостю',
      'Развожу мороженое гостям, а ручей можно заморозить порцией',
    ],
    negatives: ['Дракон строит мост из досок', 'Робот по следам доставляет письмо', 'Дракон не готовит, а гонит овечек в загон'],
    roles: ['герой (дракон)', 'кафе', 'гость', 'порция (мороженое)', 'ручей'],
    generator: 'карта islands сборщика механик, зеркало по seed; берётся вариант, где переправа по льду короче обхода',
    limits: { wants: [1, 1], flip: [0, 3] },
    firstAction: 'Держи палец у кафе — получится порция',
    decisions: ['Съесть порцию у ручья ради ледяной переправы или нести её гостю в обход', 'Когда идти: днём лёд в тени держится, а на солнце (по закону 1) тает'],
    finale: 'Все гости получили мороженое',
    replay: 'Тот же seed — та же карта; другой seed — другое зеркало карты',
    laws: [{ id: 0, title: 'Лёд держится' }, { id: 1, title: 'Лёд тает на солнце' }],
    check: 'solver', test: 'test/templates.test.ts', status: 'accepted',
  },
  {
    id: 'T011', version: 1, title: 'Письма на движущихся островах', family: 'Служба доставки', engine: 'space',
    mids: ['M001', 'M007', 'M063'], engineIds: ['space:cloud', 'job:deliver', 'drift'],
    meanings: ['family:space', 'v6:deliver'], rules: [], uses: ['move:jump', 'move:walk'],
    cues: [W('письм|почт|посыл|конверт'), W('остров'), W('облак|облач|неб'), W('движ|плыв|меня|дрейф|езд|катают')],
    verbs: W('развоз|развож|разнос|разнош|разнес|разне|достав|относ|отнош|лета|прыг'), absorbs: ['mech:serve', 'act:carry'],
    requires: [{ id: 'family:space', words: W('остров|облак|облач') }],
    examples: [
      'Дракон развозит почту между облачными островами, острова движутся',
      'Хочу разносить письма по летающим облачным островам, которые плывут',
    ],
    negatives: ['Робот по следам доставляет письмо', 'Дракон готовит мороженое в кафе'],
    roles: ['герой', 'почта', 'домики-адресаты', 'острова'],
    generator: 'generateSpace (облачный мир, работа deliver, дрейф островов), лучший из кандидатов по seed',
    limits: { target: [2, 5] },
    firstAction: 'Возьми письмо на почте',
    decisions: ['К какому домику лететь первым, пока острова сближаются', 'Прыгать сейчас через разрыв или дождаться, когда остров подплывёт'],
    finale: 'Письма доставлены во все домики',
    replay: 'Тот же seed — те же острова и адреса',
    laws: [{ id: 0, title: 'Острова плывут' }, { id: 1, title: 'Острова стоят' }],
    check: 'free-cycle', test: 'test/templates.test.ts', status: 'accepted',
  },
  {
    id: 'T022', version: 1, title: 'Ледяная дорожка в тени', family: 'Стройка', engine: 'mech',
    mids: ['M031', 'M141'], engineIds: ['day-night', 'carry-stock', 'freeze', 'melt-in-sun', 'map:islands', 'theme:icebuilder'],
    meanings: ['mech:build'], rules: ['rule:freeze', 'rule:melt-in-sun'], uses: ['move:walk'],
    cues: [W('(?<![а-я])(лед|льд)'), W('тен[ьи]|теньк'), W('солн|та[еяю]|раста|подта'), W('дорожк|мост|пролет|переправ')],
    verbs: W('стро|клад|клас|полож|держ'), absorbs: [], requires: [{ id: 'rule:freeze', words: W('(?<![а-я])(лед|льд)') }],
    examples: [
      'Дракон строит ледяной мост через ручей, но на солнце лёд тает',
      'Сделай мост из льдин, который держится только в тени',
      'Хочу строить дорожку изо льда, а днём она подтаивает',
    ],
    negatives: ['Дракон готовит мороженое гостям', 'Дракон гонит овечек в загон'],
    roles: ['герой (дракон)', 'склад льдин', 'ручей', 'деревья (тень)', 'флажок'],
    generator: 'карта islands сборщика механик, зеркало по seed, запас льдин 3–4 по seed',
    limits: { stock: [3, 4], flip: [0, 3] },
    firstAction: 'Коснись склада — возьмёшь льдину',
    decisions: ['Класть пролёт на солнце сейчас или в тени длиннее', 'Сколько льдин нести за раз, пока не наступил день'],
    finale: 'Дракон дошёл до флажка по льду',
    replay: 'Тот же seed — та же карта; другой seed — зеркало и запас',
    laws: [{ id: 0, title: 'Лёд тает на солнце' }, { id: 1, title: 'Лёд не тает' }],
    check: 'solver', test: 'test/templates.test.ts', status: 'accepted',
  },
  {
    id: 'T031', version: 1, title: 'Следопыт со штампами', family: 'Роботы', engine: 'activity',
    mids: ['M022', 'M131', 'M132', 'M134'], engineIds: ['activity:robot', 'tracks', 'stamps'],
    meanings: ['family:robot'], rules: [], uses: [],
    cues: [W('след'), W('штамп|печат|сч[её]тчик'), W('робот'), W('программ|команд|карточ|маршрут')],
    verbs: W('программ|след|штамп|печат|достав'), absorbs: ['v6:deliver', 'mech:serve', 'act:carry'],
    requires: [{ id: 'family:robot', words: W('робот') }],
    examples: [
      'Робот идёт по следам и ставит штампы на письма',
      'Хочу программировать робота-следопыта, чтобы он печатал штамп через каждые три шага',
    ],
    negatives: ['Дракон развозит почту между облачными островами', 'Дракон строит ледяной мост'],
    roles: ['робот', 'почтовый ящик', 'следы лап и ботинок', 'штамп'],
    generator: 'createRobotLevel (три уровня: маршрут, цикл, отладка), отражения карты по seed',
    limits: { stages: [3, 3], period: [2, 4], delay: [0, 2] },
    firstAction: 'Найди отпечаток лапы рядом с роботом',
    decisions: ['По каким следам идти: лапы или ботинки', 'Какой интервал и задержку поставить штампу, чтобы печать пришлась на нужные шаги'],
    finale: 'Письмо в ящике, штампы стоят на нужных шагах',
    replay: 'Тот же seed — те же три уровня',
    laws: [{ id: 0, title: 'Следы скрывают карту' }, { id: 1, title: 'Карта открыта, только штампы' }],
    check: 'solver', test: 'test/templates.test.ts', status: 'accepted',
  },
  {
    id: 'T041', version: 1, title: 'Отогнать стаю к загону', family: 'Стая и питомцы', engine: 'mech',
    mids: ['M084'], engineIds: ['drive', 'map:meadow', 'theme:shepherd'],
    meanings: ['mech:herd'], rules: ['rule:drive', 'rule:freeze'], uses: ['move:walk'],
    cues: [W('овеч|овц|стад|стая|стаю|стаи'), W('заг[оа]н'), W('гон|гнат|гоню|отгон|прогон'), W('ручей|ручь|реч')],
    verbs: W('гон|гна|загон|отгон|отогна|прогна|убега|разбега|пас'), absorbs: [], requires: [{ id: 'rule:drive', words: W('(?<![а-я])(гон|гна|загон|отгон|прогон|убега|разбега)') }],
    examples: [
      'Дракон-пастух загоняет овечек в загон',
      'Хочу гнать стадо овец к загону, а они убегают от меня',
    ],
    negatives: ['Дракон ведёт дракончиков к гнезду, они идут за ним', 'Дракон готовит мороженое гостям'],
    roles: ['пастух (дракон)', 'овечки', 'загон', 'ручей'],
    generator: 'карта meadow сборщика механик, зеркало по seed; при законе 1 берётся вариант, где лёд сокращает путь',
    limits: { flip: [0, 3] },
    firstAction: 'Подойди к овечке — она отойдёт от тебя',
    decisions: ['С какой стороны зайти, чтобы овечка пошла к загону, а не в угол', 'Гнать в обход ручья или заморозить его порцией и гнать напрямик (закон 1)'],
    finale: 'Все овечки в загоне',
    replay: 'Тот же seed — тот же луг',
    laws: [{ id: 0, title: 'Ручей обходят сушей' }, { id: 1, title: 'Ручей можно заморозить' }],
    check: 'solver', test: 'test/templates.test.ts', status: 'accepted',
  },
  {
    id: 'T052', version: 0, title: 'Освободить рыбок переключением потоков', family: 'Риф', engine: 'mech',
    mids: ['M044', 'M115'], engineIds: [],
    meanings: ['act:swim'], rules: [], uses: [],
    cues: [W('рыб'), W('поток|течен'), W('переключ|поверн|рычаг')],
    verbs: W('переключ|поверн'), absorbs: [],
    examples: ['Черепаха переключает течения, чтобы рыбки выплыли из сети'],
    negatives: ['Дракон готовит мороженое гостям'],
    roles: ['черепаха', 'рыбки', 'течения', 'рычаги'],
    generator: '—', limits: {},
    firstAction: '—', decisions: ['—', '—'], finale: '—', replay: '—',
    laws: [{ id: 0, title: '—' }, { id: 1, title: '—' }],
    check: 'solver', test: 'test/templates.test.ts', status: 'candidate',
    missing: 'Нет механики переключения направления течения игроком: в act течения постоянны, рычаг открывает только двери',
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** Самопроверка карточек: заполненные поля у принятых, уникальные id, два закона. */
export function checkTemplates(cards: readonly TemplateCard[] = TEMPLATES): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of cards) {
    if (!/^T\d{3}$/.test(t.id)) out.push(t.id + ': id не T000');
    if (seen.has(t.id)) out.push(t.id + ': повтор');
    seen.add(t.id);
    if (t.status !== 'accepted') { if (!t.missing) out.push(t.id + ': кандидат без причины'); continue; }
    if (!t.meanings.length) out.push(t.id + ': нет смысла');
    if (!t.mids.length || t.mids.some((m) => !/^M\d{3}$/.test(m))) out.push(t.id + ': M-ID');
    if (t.examples.length < 2 || !t.negatives.length) out.push(t.id + ': мало примеров');
    if (t.decisions.some((d) => d.length < 10)) out.push(t.id + ': нет двух решений');
    if (t.laws[0].id !== 0 || t.laws[1].id !== 1) out.push(t.id + ': законы');
  }
  return out;
}

// ---------- Подбор ----------

export interface TemplateCandidate {
  id: TemplateId;
  title: string;
  /** Обязательные действия замысла, которые шаблон выполняет / теряет. */
  covered: MeaningId[];
  lost: MeaningId[];
  /** Правила замысла, которых в шаблоне нет. */
  rulesLost: MeaningId[];
  /** Определяющие правила шаблона, которых нет в просьбе: шаблон про другое. */
  other: MeaningId[];
  /** Назван глагол шаблона (словарь шаблона дополнил разборщики). */
  verbNamed: boolean;
  cues: number;
  score: number;
}

export interface TemplatePick {
  /** Выбранный шаблон (лучший кандидат) или null. */
  template: TemplateId | null;
  /** Можно принять без вопроса. */
  autoAccept: boolean;
  /** Один уточняющий вопрос и варианты (id шаблонов). Задаётся только один раз: при asked вопроса нет. */
  question: { text: string; options: TemplateId[] } | null;
  /** Кандидаты по рангу (только принятые и без противоречий). */
  candidates: TemplateCandidate[];
  /** Отсеянные: противоречие с запретом. */
  rejected: { id: TemplateId; why: 'forbidden'; ids: MeaningId[] }[];
  /** Причины, почему нет автопринятия (идентификаторы, без слов ребёнка). */
  reasons: string[];
}

const LINKED = /(?<![а-я])(если|когда|пока|вместо)(?![а-я])/;
const norm = (t: string) => t.toLowerCase().replace(/ё/g, 'е');
const meets = (offered: readonly MeaningId[], id: MeaningId) => offered.some((o) => sameMeaning(o, id));

/**
 * Подбор шаблона: сначала отсеять противоречия (запрет на то, что шаблон делает или использует) и невозможное
 * (шаблон не выполняет ни одного обязательного действия замысла), затем ранжировать по покрытию существенного:
 * обязательные действия, правила, признаки задачи. Потеря обязательного действия, правила или неизвестный глагол
 * запрещают автопринятие. Если лучшие кандидаты различаются смыслом, а деталь не названа, — один вопрос.
 * Неизвестное действие никогда не подменяется прогулкой: без обязательного действия шаблон не выбирается сам.
 */
export function pickTemplate(text: string, opts: { asked?: boolean; idea?: Idea; cards?: readonly TemplateCard[] } = {}): TemplatePick {
  const idea = opts.idea ?? ideaFromText(text);
  const cards = (opts.cards ?? TEMPLATES).filter((t) => t.status === 'accepted');
  const t = norm(text);
  const required = [...new Set(idea.actions.filter((a) => a.required).map((a) => a.id))];
  const forbidden = idea.forbidden.map((f) => f.id);
  const wantedRules = idea.rules.map((r) => r.id).filter((id) => !id.endsWith('-law'));
  // Отрицание («а не убегать», «не готовит») — запрет, а не просьба: такие слова не называют глагол шаблона и не
  // заказывают его определяющее правило. Определяющее правило, названное только с «не», отсекает шаблон.
  const tokens = tokenize(text);
  const said = tokens.filter((x) => !x.negated).map((x) => norm(x.raw));
  const denied = tokens.filter((x) => x.negated).map((x) => norm(x.raw));
  const words = said.length || denied.length ? said : t.split(/[^а-яa-z]+/).filter(Boolean);
  const tSaid = words.join(' ');
  const linkOf = new Map<MeaningId, string>();
  for (const a of idea.actions) if (a.link && !linkOf.has(a.id)) linkOf.set(a.id, a.link.word);
  const rejected: TemplatePick['rejected'] = [];
  const candidates: TemplateCandidate[] = [];
  for (const card of cards) {
    const offered = [...card.meanings, ...card.uses, ...card.rules];
    const clash = forbidden.filter((f) => meets(offered, f) || card.absorbs.includes(f));
    const refused = (card.requires ?? []).filter((r) => denied.some((w) => r.words.test(w)) && !r.words.test(tSaid)).map((r) => r.id);
    clash.push(...refused);
    if (clash.length) { rejected.push({ id: card.id, why: 'forbidden', ids: clash }); continue; }
    // Слово объяснено шаблоном: это признак или глагол его задачи.
    const explained = (word: string | undefined) => !!word && (card.verbs.test(norm(word)) || card.cues.some((r) => r.test(norm(word))));
    const verbNamed = words.some((w) => card.verbs.test(w));
    const absorbed = (id: MeaningId) => card.absorbs.includes(id) || explained(linkOf.get(id));
    const covered = required.filter((id) => meets(card.meanings, id) || meets(card.rules, id) || absorbed(id));
    // Невозможное: шаблон не выполняет ни одного названного действия и его глагол не назван.
    const actionCovered = required.some((id) => meets(card.meanings, id)) || verbNamed;
    const cues = card.cues.filter((r) => r.test(tSaid)).length;
    if (!actionCovered && !(covered.length && cues >= 2)) continue;
    if (!required.length && !verbNamed && cues < 2) continue;
    const lost = required.filter((id) => !covered.includes(id)).filter((id, i, list) => !list.slice(0, i).some((x) => sameMeaning(x, id) || covered.some((c) => sameMeaning(c, id))));
    const rulesLost = wantedRules.filter((r) => !card.rules.includes(r));
    const other = (card.requires ?? []).filter((r) => !idea.rules.some((x) => x.id === r.id) && !r.words.test(tSaid)).map((r) => r.id);
    const score = (covered.length + (verbNamed && !required.length ? 1 : 0)) * 10 - lost.length * 6
      + (wantedRules.length - rulesLost.length) * 4 - rulesLost.length * 4 - other.length * 8 + cues;
    candidates.push({ id: card.id, title: card.title, covered, lost, rulesLost, other, verbNamed, cues, score });
  }
  candidates.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = candidates[0] ?? null;
  const reasons: string[] = [];
  const cover = coverIdea(text, idea);
  if (!best) reasons.push(required.length ? 'Нет шаблона с этим действием' : 'Действие не названо');
  if (best && !required.length && !best.verbNamed) reasons.push('Действие не названо, только тема');
  if (best?.other.length) reasons.push('Шаблон про другое: ' + best.other.join(', '));
  if (best?.lost.length) reasons.push('Потеряно действие: ' + best.lost.join(', '));
  if (best?.rulesLost.length) reasons.push('Нет правила: ' + best.rulesLost.join(', '));
  // Неизвестные разборщикам глаголы, которые объясняет словарь выбранного шаблона, известны.
  const card = best ? templateById(best.id)! : null;
  const unknown = cover.unknown.filter((w) => !card || !(card.verbs.test(w) || card.cues.some((r) => r.test(w))));
  if (unknown.length) reasons.push('Неизвестное действие');
  // Связанное условие («если», «когда», «вместо») без узнанного правила. «Потом» и «сначала» — порядок этапов:
  // лишний этап уже виден как потерянное действие или неизвестный глагол.
  if (cover.condition && LINKED.test(t)) reasons.push('Связанные условия');
  // Кандидаты с тем же рангом и другим смыслом: без детали выбрать нельзя.
  const tied = best ? candidates.filter((c) => c !== best && c.score === best.score) : [];
  const differs = tied.filter((c) => !sameSense(templateById(c.id)!, templateById(best!.id)!));
  if (differs.length) reasons.push('Кандидаты различаются смыслом');
  let question: TemplatePick['question'] = null;
  // Вопрос имеет смысл, только если шаблон выполняет названное действие (или его глагол назван, а определяющая
  // деталь есть). Иначе вариантов из библиотеки нет — отвечает общий путь (уточнение движка или модель).
  const relevant = !!best && (best.covered.some((id) => required.includes(id)) || (best.verbNamed && !best.other.length));
  if (!opts.asked && reasons.length && relevant) {
    const options = (differs.length ? [best!, ...differs] : candidates).slice(0, 2).map((c) => c.id);
    // Нечего предложить — вопроса из шаблонов нет: отвечает общий путь (уточнение движка или модель).
    if (options.length) question = { text: questionText(options), options };
  }
  // После вопроса (asked) выбор принимается только при названном и выполненном действии.
  const autoAccept = !!best && !reasons.length;
  return { template: best?.id ?? null, autoAccept, question, candidates, rejected, reasons };
}

/** Шаблоны одного смысла: одно и то же действие игрока и одинаковые правила. */
function sameSense(a: TemplateCard, b: TemplateCard): boolean {
  return a.meanings.some((m) => meets(b.meanings, m)) && a.rules.join() === b.rules.join();
}

function questionText(options: readonly TemplateId[]): string {
  const titles = options.map((id) => '«' + templateById(id)!.title + '»');
  return titles.length > 1 ? 'Что сделаем: ' + titles.join(' или ') + '?' : 'Сделаем ' + titles[0] + '?';
}

/** Для журнала владельца: только идентификаторы и причины. */
export function summarizePick(p: TemplatePick) {
  return { template: p.template, autoAccept: p.autoAccept, asked: !!p.question, options: p.question?.options ?? [], rejected: p.rejected.map((r) => r.id), reasons: p.reasons };
}
