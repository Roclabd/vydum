// Генерация по смыслу: слово ребёнка выбирает своё взаимодействие act1, без молчаливых подмен.
// «спит» → «Не разбуди», «боится света» → «Свет и тень», «не утонуть» → «Мостик», «пушка» → «Снежки».
// Если смысла нет ни в одной игре — unsupported с исходным словом и двумя близкими вариантами.
// Наружу уходят только отдельные слова-основания (because), сама фраза не сохраняется.
import {
  MODE_TITLES, inventMixIntent, mixChoices, parseIntent, phraseHash,
  type Because, type Intent, type Invention, type MixPlan, type Mode,
} from '../mix/index.ts';
import { matchEntry, norm, tokenize, type Entry } from '../mix/intent.ts';
import { createAct, type ActGame, type ActPlan } from './index.ts';
import { accessoryForWord, creatureForWord } from '../creatures.ts';
import { ACTS, ACT_INFO, ACT_LAWS, ACT_MODE_TITLES, type Act, type ActMode, type Hero } from './rules.ts';

/** Основы слов. weight 3 — сильное слово, 1 — слабое (решает только вместе с другими). */
const ACT_LEX: Record<Act, Entry[]> = {
  sleep: [
    { stems: ['=спит', '=спал', '=спала', '=спали', '=спать', '=спи', 'спят', 'спящ', 'спяч', 'сонн', '=сон', '=сони', 'разбуд', 'просн', 'просып', 'цыпоч', 'храп', 'дрем', 'задрем', 'уснул', 'засып', 'колыбел', 'баюк'], exclude: ['сонц'] },
    { stems: ['=тихо', 'тихонь', '=тише', 'бесшум'], weight: 1 },
    // «Крадётся» — красться мимо спящих (не «красится»: точное слово, а не опечатка).
    { stems: ['крадетс', 'крадутс', 'крадус', 'крадуч', 'кралс', 'подкрад', 'прокрад'], weight: 1 },
  ],
  carry: [
    { stems: ['принес', 'принос', 'отнес', 'относ', 'донес', 'донос', 'накорм', 'покорм', 'корми', 'угост', 'угощ', 'гостин', 'подарок', 'подарк', 'дарит', 'дарю', 'дарят', 'подари', 'подарю', 'отдат', 'отдай', 'отдает', 'передат', 'передай', '=несет', '=нести', '=несу', '=несут', '=неси', '=несла', '=нес', 'везет', 'везти'], exclude: ['отдых', 'относител', 'принц'] },
    { stems: ['рыбк', 'косточк', 'морковк', 'конфет', 'еду', 'еда', 'обед'], exclude: ['конфетти'], weight: 1 },
  ],
  follow: [
    { stems: ['спаса', 'спасти', 'спаси', 'спасет', 'спасл', 'довед', 'довест', 'довод', 'привед', 'привест', 'утят', 'утен', 'щенк', 'щенок', 'котят', 'потерял', 'заблуд', 'малыш'], exclude: ['привид', 'призрак', 'приведени', 'приед', 'приех', 'приезж'] },
    { stems: ['зайчат', 'птенц', 'медвежат', 'потеряш'], weight: 1 },
    { stems: ['домой', 'домик', 'гнезд'], weight: 1 },
  ],
  throw: [
    { stems: ['стреля', 'стрельн', 'пушк', 'снежк', 'снежок', 'снежк', 'мяч', 'рогатк', 'попаст', 'попада', 'метк', 'метат', 'метае', 'метну', 'метни', 'швыр', 'конфетти'], exclude: ['поряд'] },
    { stems: ['броса', 'бросит', 'кида', 'кинь', 'брось', 'кинет'], weight: 1 },
  ],
  lever: [
    { stems: ['рычаг', 'рычак', 'рычаж', 'рубильн', 'решетк', 'кнопк', 'кнопоч', 'нажм', 'нажим', 'нажат', 'двер', 'ворот', 'калитк', 'переключ'], exclude: ['воротник'] },
    // «Замок» двусмыслен: дверной или замок-крепость («замок из кубиков») — само по себе не рычаг.
    { stems: ['замок', 'замк', 'отпира', 'запира'], weight: 1, exclude: ['замкн'] },
  ],
  bridge: [
    { stems: ['утон', 'тонет', 'тонут', 'тонуть', 'мост', 'речк', '=река', '=реку', '=реки', '=рекой', 'ручей', 'ручь', 'переправ', 'доск', 'дощеч', 'бревн', 'болот', '=пруд', 'пруда', 'пруду'],
      // «тянет» после свёртки гласных совпадает с «тонет»: тянуть — другое слово.
      exclude: ['доскак', 'тян', 'тащ'] },
  ],
  shape: [
    { stems: ['превра', 'уменьш', 'увелич', 'вырос', 'ужима', 'сжима', 'съежи', 'пролез', 'протис', 'раздува', 'раздул', 'надуваетс', 'надулс', 'сдува', 'сдулс'], exclude: ['пролет', 'пролит', 'пролив', 'выраст', 'выращ', 'прибра', 'прибир'] },
    { stems: ['больш', 'маленьк', 'крошеч', 'гриб', 'великан', '=стал', '=стала', 'станет', 'становит', 'станов'], weight: 1 },
  ],
  paint: [
    { stems: ['раскрас', 'раскраш', 'покраш', '=крашу', 'красит', 'краск', 'покрас', 'рисует', 'рисова', 'рисуй', 'радуг', 'радуж', 'кисточ', 'кистью', 'разноцвет', 'узор', 'цветн'], exclude: ['крад'] },
  ],
  light: [
    { stems: ['прожектор', 'освещ', 'засвет', 'фонарик'] },
  ],
  swim: [
    { stems: ['плава', 'плыв', '=плыл', '=плыла', 'поплыв', 'приплыв', 'уплыв', 'переплыв', 'проплыв', 'выплыв', 'заплыв', 'плывет', 'плывут', 'течен', 'ныря', 'нырн', 'купа', 'сплав', '=плот', 'поток', '=плыть',
      '=гребет', '=гребут', '=гребу', '=грести', '=греби', '=греб', 'гребл', 'весл', 'лодочк', 'поплыт', 'уплыт', 'приплыт', 'переплыт', 'проплыт'], exclude: ['плавн', 'плавк'] },
    { stems: ['волн', 'озер'], weight: 1 },
  ],
  hide: [
    { stems: ['прятк', 'прячетс', 'прячутс', 'прятатс', 'спряталс', 'спряталас', 'спрятались', 'спрячетс', 'сторож', 'охран', 'патрул', 'дозор'],
      // «Сторона» на одну букву от «сторож»: допуск опечатки не должен делать из «во все стороны» прятки.
      exclude: ['сторон'] },
    { stems: ['прячет', 'прячут', 'спрята', 'пряч'], weight: 1 },
  ],
  plant: [
    { stems: ['посад', 'сажае', 'сажат', '=садит', '=садят', '=садил', '=садила', 'грядк', 'огород', 'росток', 'ростк', 'прораст', 'пророс'] },
    // Семечко само по себе — вещь (его можно и подарить); посадку задают глагол или грядка.
    { stems: ['семеч', 'семен', '=семя', 'выраст', 'выращ', 'полив', 'цветок', 'цветоч', '=цветы', 'дожид'], exclude: ['дожд'], weight: 1 },
  ],
  sort: [
    { stems: ['сортир', 'рассорт', 'отсорт', 'разлож', 'раскладыв', 'уборк', 'убира', '=убрать', '=уберет', '=уберу', '=убери', '=убрал', '=убрала', '=убрали', 'прибра', 'прибир'],
      // «пробирается», «примеры» на одну букву от «прибирает» — другие слова.
      exclude: ['пробир', 'пробра', 'пример', 'примир'] },
    // Игрушки и корзинки сами по себе — вещи; уборку задают глагол или «по цветам / по коробкам».
    // «По порядку» — это очерёдность (радуга по порядку), а «навести порядок» — уборка.
    { stems: ['игрушк', 'корзин', 'носк', 'мусор', 'разброса', 'раскида', '=порядок'], weight: 1 },
  ],
  fly: [
    { stems: ['воздушн', 'аэростат', 'дирижабл'] },
    // «Шар» сам по себе бывает и мячом, и «раздулся как шар»; полёт на шаре — фразой.
    { stems: ['=шар', '=шаре', '=шара', '=шары', 'шарик', 'шарам'], weight: 1 },
  ],
};

/** Фразы, которые сильнее отдельных слов. */
const ACT_PHRASES: Partial<Record<Act, RegExp[]>> = {
  light: [/не\s+(?:увид|замет)/u,
    // Свет жжётся, обжигает: та же опасность света.
    /(?:свет|ламп|фонар)\p{L}*\s.{0,24}(?:жж|жг|обжиг|горяч)/u, /(?:жж|жг|обжиг)\p{L}*\s.{0,24}(?:свет|ламп|фонар)/u, /пряч\p{L}*\s.{0,30}свет/u, /свет\p{L}*\s.{0,30}пряч/u, /бо[ия]\p{L}*\s+(?:\p{L}+\s+)?свет/u, /свет\p{L}*\s+(?:\p{L}+\s+)?бо[ия]/u, /прячет\p{L}*\s+(?:в|от)\s+(?:тен|свет)/u, /(?:^|\s)в тени(?:\s|$)/u, /от света/u, /не попаст\p{L}*\s+(?:под|на)\s+свет/u,
    /по\s+тен/u, /на свет\p{L}*\s.{0,24}(?:плох|опасн|нелз|страшн|болн)/u, /(?:фонар|ламп|свет)\p{L}*.{0,24}опасн/u, /опасн\p{L}*.{0,24}(?:фонар|ламп|свет)/u],
  follow: [/(?:идут|идет|топает|топают|бежит|бегут|шагает|шагают)\s+за\s+(?:ним|ней|мной|нами|героем)/u, /вед\p{L}*\s+(?:\p{L}+\s+)?за\s+собо/u],
  // Бросить в цель («мяч в корзину», «снежок в мишень»): метание. Игрушки и носки в корзину — уборка, не метание.
  throw: [/(?:брос|кида|кину|кинет|кинул|швыр)\p{L}*\s(?!игрушк|носк|мусор|кубик|вещ)(?:\p{L}+\s){0,2}(?:в|во)\s(?:корзин|цел|мишен|ворот|кольц|банк|ведр|ямк|лунк)/u],
  bridge: [/не\s+(?:у)?тон/u, /через\s+(?:речк|реку|ручей|воду|болот)/u],
  // Семечко и ожидание («закапывает семена и ждёт», «копает ямку для семечка»): это посадка.
  plant: [/(?:семеч|семен|семя)\p{L}*.{0,40}(?:\sжд|\sждет|выраст|вырос|появ|полив)/u, /(?:закапыв|закопа|копа)\p{L}*\s.{0,24}(?:семеч|семен|семя)/u],
  // «на шаре», «летит на воздушном шарике», «перелетает над речкой».
  fly: [/на\s+(?:воздушн\p{L}*\s+)?шар/u, /(?:лет|пролет|перелет|подним)\p{L}*\s+(?:над|через)\s+(?:вод|рек|речк|озер|мор|пруд|ручей|ручь|болот)/u],
  // «по цветам», «по коробкам», «каждую в свою» — раскладывать по местам (а не толкать ящики).
  sort: [/навод\p{L}*\s+порядок|навест\p{L}*\s+порядок|навел\p{L}*\s+порядок/u, /(?:собира|собрат|собер)\p{L}*\s+(?:\p{L}+\s+)?игрушк/u,
    /(?:^|\s)по\s+(?:цвет|коробк|корзин|ящик|короб|полк|мест)\p{L}*/u, /(?:кажд|все)\p{L}*\s+(?:\p{L}+\s+)?в\s+сво/u],
  sleep: [/не\s+(?:раз)?буд/u, /не\s+просн/u],
  // Текст здесь уже нормализован (norm): без ь/ъ, «шо» → «ше». Поэтому «болш», «маленк».
  shape: [/(?:стал|стан|выраст|вырос)\p{L}*\s+(?:\p{L}+\s+)?(?:болш|маленк|огромн|крошечн|махон|малюс|великан|гигант|мышк|мыш)/u, /превратил\p{L}*\s+в/u,
    // «то большой, то маленький» — смена роста; просто «большие звёзды и маленькие луны» — нет.
    /(?:^|\s)то\s+(?:\p{L}+\s+)?(?:болш|огромн|велик|маленк|крошечн|малюс)\p{L}*\s+то\s+(?:\p{L}+\s+)?(?:болш|огромн|велик|маленк|крошечн|малюс)/u],
};

/**
 * Опасность, а не отказ: «не разбудить», «не утонуть», «не попасть под свет» — отрицание не отменяет взаимодействие.
 * Так же «чтобы не заблудились» у «Доведи домой»: это и есть цель (проверка — в parseActIntent).
 */
const DANGER: readonly Act[] = ['sleep', 'bridge', 'light'];

/** Режимы mix, слова которых в этом взаимодействии — часть того же смысла (не теряются). */
export const ACT_ABSORB: Record<Act, readonly Mode[]> = {
  // Превращение: «большой толкает камень» — толкание камня входит в саму игру.
  sleep: [], carry: [], follow: ['duo'], throw: ['boomerang'], lever: [], bridge: ['rain'], shape: ['crate'], paint: [], light: ['lights', 'echo'],
  swim: ['rain'], hide: [], plant: ['flood'], sort: ['crate'], fly: ['gravity', 'inertia', 'rain'],
};

const EFFECT: Record<Act, string> = {
  sleep: '«Не разбуди»: рядом со спящим ходи по коврику',
  carry: '«Принеси»: гостинец в лапах можно отдать другу',
  follow: '«Доведи домой»: малыш идёт следом до домика',
  throw: '«Снежки»: снежок летит по прямой и сбивает звезду',
  lever: '«Рычаг»: рычаг открывает и закрывает двери',
  bridge: '«Мостик»: в воду нельзя, доска станет мостиком',
  shape: '«Превращение»: гриб делает большим или маленьким',
  paint: '«Раскраска»: набери краску и раскрась клетки',
  light: '«Свет и тень»: под светом нельзя, выключатель гасит лампы',
  swim: '«Течение»: вода несёт по стрелке, плыви куда нужно',
  hide: '«Прятки»: сторож ходит туда-сюда, прячься в кустах',
  plant: '«Огород»: посади семечко и дождись цветка',
  sort: '«Уборка»: отнеси каждую игрушку в коробку её цвета',
  fly: '«Шарик»: воздушный шарик поднимает над водой на три хода',
};

export interface ActHit { act: Act; weight: number; word: string; at: number }

/** Детские безударные гласные: «пападает», «снижки», «утануть». */
const fold = (w: string) => w.replace(/о/g, 'а').replace(/[её]/g, 'и').replace(/я/g, 'а');

/** Расстояние не больше одной правки (вставка, пропуск, замена, перестановка соседних). */
function oneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/**
 * Слово к основе словаря взаимодействий: точно (как в mix), затем с допуском детских ошибок только для длинных основ —
 * свёртка безударных гласных от 5 букв и одна правка от 6 букв при совпадающих первых двух буквах. Исключения действуют всегда.
 */
/** Основы, где одна буква меняет смысл («спрятал орехи» ≠ «спрятался»): только точное совпадение. */
const NO_FUZZY = new Set(['прибир', 'прибра', 'прячетс', 'прячутс', 'прятатс', 'спряталс', 'спряталас', 'спрятались', 'спрячетс']);

function matchAct(word: string, e: Entry): boolean {
  if (matchEntry(word, e)) return true;
  if (e.exclude?.some((x) => word.startsWith(norm(x)))) return false;
  const fw = fold(word);
  return e.stems.some((raw) => {
    // Точное слово («=несет») допускает только свёртку безударных гласных целиком: «нисёт» = «несёт».
    if (raw.startsWith('=')) return raw.length > 5 && fw === fold(norm(raw.slice(1)));
    if (NO_FUZZY.has(raw)) return false;
    const st = fold(norm(raw));
    if (st.length < 5 || fw[0] !== st[0]) return false;
    if (fw.startsWith(st)) return true;
    if (st.length < 6 || fw[1] !== st[1]) return false;
    return [st.length - 1, st.length, st.length + 1].some((n) => fw.length >= n && oneEdit(fw.slice(0, n), st));
  });
}

/**
 * Опорные слова фразовых шаблонов: детская опечатка в них («сфета», «балшим») исправляется перед шаблонами.
 * Только слова от пяти букв и только одна правка при той же первой букве («лапы» не станут «лампами»).
 */
const ANCHORS = ['света', 'свету', 'светом', 'лампы', 'лампу', 'лампа', 'болшим', 'болшой', 'болшая', 'маленким', 'маленкий', 'маленкая', 'станет', 'станут', 'становится'];
function anchored(w: string): string {
  if (w.length < 5 || ANCHORS.includes(w)) return w;
  return ANCHORS.find((a) => a[0] === w[0] && oneEdit(w, a)) ?? w;
}

export interface ActIntent {
  mix: Intent;
  hits: ActHit[];
  denied: Act[];
  /** Слова, которые прочитаны как взаимодействие (их нельзя отдавать свойствам mix, например «спит» → пчёлка). */
  words: Set<string>;
}

export function parseActIntent(text: string): ActIntent {
  const tokens = tokenize(text);
  // Для фразовых шаблонов нужны все слова, включая «не» (tokenize переносит отрицание в флаг).
  const joined = Array.from(text.slice(0, 280).matchAll(/\p{L}+/gu), (m) => anchored(norm(m[0]))).join(' ');
  const hits = new Map<Act, ActHit>();
  const denied: Act[] = [];
  const sleepless: Act[] = [];
  const words = new Set<string>();
  tokens.forEach((t, i) => {
    for (const act of ACTS) {
      const entry = ACT_LEX[act].find((e) => matchAct(t.n, e));
      if (!entry) continue;
      // «Не разбудить» — опасность, а «не спит» — герой просто не спит. Но «не спит, крадётся мимо спящего волка» —
      // всё равно «Не разбуди»: отрицание состояния снимает игру, только если сна больше нигде нет.
      if (t.negated && act === 'sleep' && !/^(?:разбуд|буд|прасн|прасып)/.test(fold(t.n))) { if (!sleepless.includes(act)) sleepless.push(act); continue; }
      if (t.negated && !DANGER.includes(act) && !(act === 'follow' && /^(?:заблуд|потеря)/.test(t.n))) { if (!denied.includes(act)) denied.push(act); continue; }
      const prior = hits.get(act);
      hits.set(act, { act, weight: (entry.weight ?? 3) + (prior?.weight ?? 0), word: prior?.word ?? t.raw.toLowerCase(), at: prior?.at ?? i });
      words.add(t.n);
    }
  });
  for (const act of ACTS) {
    for (const re of ACT_PHRASES[act] ?? []) {
      const m = joined.match(re);
      if (!m) continue;
      const first = m[0].trim().split(/\s+/).find((w) => w !== 'не' && w !== 'через' && w !== 'в' && w !== 'от') ?? m[0];
      const token = tokens.find((t) => t.n.startsWith(first.slice(0, 4)));
      const prior = hits.get(act);
      hits.set(act, { act, weight: (prior?.weight ?? 0) + 3, word: prior?.word ?? token?.raw.toLowerCase() ?? first, at: prior?.at ?? (token ? tokens.indexOf(token) : 0) });
      for (const w of m[0].split(/\s+/)) if (w.length > 2) words.add(w);
    }
  }
  for (const act of sleepless) if (!hits.has(act) && !denied.includes(act)) denied.push(act);
  for (const act of denied) hits.delete(act);
  // Прятаться от света — это «Свет и тень»: опасность задаёт свет, а прятки — только способ.
  const light = hits.get('light'), hide = hits.get('hide');
  if (light && hide && /^(?:пряч|спрят)/.test(norm(hide.word))) {
    hide.weight -= 3;
    if (hide.weight <= 0) hits.delete('hide');
  }
  // «Выросла тыква» у посадки — рост растения, а не превращение героя.
  const plant = hits.get('plant'), shape = hits.get('shape');
  if (plant && plant.weight >= 3 && shape && /^(?:вырос|выраст)/.test(norm(shape.word))) {
    shape.weight -= 3;
    if (shape.weight <= 0) hits.delete('shape');
  }
  // Река — место и для плавания, и для полёта, и для мостика: решает глагол. «Плывёт по речке», «летит на шаре через речку» —
  // не мостик, если мостик назван только рекой (нет моста, доски, бревна, «утонуть»).
  const bridge = hits.get('bridge');
  const moving = (['swim', 'fly'] as const).some((a) => (hits.get(a)?.weight ?? 0) >= 3);
  if (bridge && moving && !/(?:мост|доск|дощеч|бревн|тон|переправ)/u.test(joined)) hits.delete('bridge');
  // Слова поглощённых режимов («лампы», «выключить» у «Свет и тень») усиливают взаимодействие, если оно названо сильным словом.
  const mixParsed = parseIntent(text);
  for (const h of hits.values()) {
    if (h.weight < 3) continue;
    for (const a of mixParsed.actions) if (ACT_ABSORB[h.act].includes(a.mode) && a.mode !== 'walk' && a.mode !== 'slide') h.weight += a.weight;
  }
  // Слова взаимодействий больше не считаются свойствами mix: «спит» не превращается в пчёлку, «двери» — в ключ.
  const mix = mixParsed;
  const own = (w: string) => words.has(norm(w));
  const cleaned: Intent = {
    ...mix,
    wanted: mix.wanted.filter((w) => !own(w.word)),
  };
  return { mix: cleaned, hits: [...hits.values()].sort((a, b) => b.weight - a.weight || a.at - b.at), denied, words };
}

export type AnyOption =
  | { family: 'act'; plan: ActPlan; title: string }
  | { family: 'mix'; plan: MixPlan; title: string };

const actOption = (hero: Hero, act: Act, mode: ActMode, law: 0 | 1 = 0): AnyOption =>
  ({ family: 'act', plan: { hero, mode, act, law: ACT_LAWS[mode][law] }, title: ACT_INFO[act][0] + ' · ' + ACT_MODE_TITLES[mode][0] });

const mixOption = (hero: Hero, mode: Mode): AnyOption => {
  const row = mixChoices().find((c) => c.mode === mode)!;
  return { family: 'mix', plan: { hero, mode, properties: [...row.properties] as MixPlan['properties'], law: row.laws[0] }, title: MODE_TITLES[mode][0] };
};

/** Темы, которых нет ни в одной игре, и два ближайших варианта для каждой. */
/**
 * Слова и темы, которых нет в играх: честный ответ с исходным словом и двумя близкими вариантами.
 * strong — тема целиком другая (спорт, уроки, врач, космос…): побеждает слабое «ходи», но не явное взаимодействие.
 */
const NEAR: { entry: Entry; near: (hero: Hero) => [AnyOption, AnyOption]; why: string; strong?: boolean }[] = [
  { entry: { stems: ['взрыв', 'бомб', 'салют', 'фейерверк'] }, why: 'взрывов в играх нет', near: (h) => [actOption(h, 'throw', 'walk'), mixOption(h, 'rain')] },
  { entry: { stems: ['драт', 'дерет', 'дерут', 'убива', 'убит', '=меч', '=мечом', 'оруж', 'сража', 'вою', 'бьет', 'побед'], exclude: ['мечт'] }, why: 'драк в играх нет', near: (h) => [actOption(h, 'throw', 'walk'), actOption(h, 'lever', 'walk')] },
  { entry: { stems: ['готов', 'варит', 'печет', 'жарит'] }, why: 'готовить пока нельзя', near: (h) => [actOption(h, 'carry', 'walk'), mixOption(h, 'flood')] },
  { entry: { stems: ['поет', '=петь', 'песн', 'песен', '=пела', '=пел', '=пели', '=пою', '=спою', '=споет', '=спеть', 'музык', 'оркестр', 'игра на',
    'барабан', 'гитар', 'пианин', 'рояль', 'роял', 'скрипк', 'дудк', 'дудоч', 'флейт', 'балалайк', 'бубен', 'бубн', 'ксилофон', 'синтезатор', 'аккордеон', 'гармошк'] }, why: 'песен в играх нет', near: (h) => [mixOption(h, 'blink'), actOption(h, 'sleep', 'walk')] },
  { entry: { stems: ['строит', 'построй', 'постро', 'кирпич'] }, strong: true, why: 'строить пока нельзя', near: (h) => [actOption(h, 'bridge', 'walk'), mixOption(h, 'stack')] },
  { entry: { stems: ['удочк', 'рыбач', 'рыбалк'] }, why: 'рыбалки в играх нет', near: (h) => [actOption(h, 'carry', 'walk'), mixOption(h, 'slide')] },
  { entry: { stems: ['велосипед', 'самокат', 'скейт', 'роликах', 'роликов'] }, why: 'велосипеда и скейта в играх нет', near: (h) => [mixOption(h, 'rover'), mixOption(h, 'slide')] },
  { entry: { stems: ['футбол', 'хоккей', 'баскетбол', 'волейбол', 'теннис', '=гол', '=голы', '=голов', 'забива', 'спортив', 'олимпиад'], exclude: ['голов'] }, strong: true,
    why: 'спортивных игр пока нет', near: (h) => [actOption(h, 'throw', 'walk'), mixOption(h, 'slide')] },
  { entry: { stems: ['пример', 'математ', 'задачк', 'урок', 'школ', 'уравнен', 'таблиц', 'диктант', 'контрольн'] }, strong: true,
    why: 'уроков в играх нет', near: (h) => [actOption(h, 'lever', 'walk'), mixOption(h, 'knight')] },
  { entry: { stems: ['лечит', 'лечи', 'вылеч', 'больниц', 'врач', 'доктор', 'укол', 'градусник', 'таблетк', 'ветеринар'] }, strong: true,
    why: 'лечить в играх пока нельзя', near: (h) => [actOption(h, 'carry', 'walk'), actOption(h, 'follow', 'walk')] },
  { entry: { stems: ['ракет', 'космос', 'космич', 'космонавт', 'астронавт', 'планет', '=марс', '=марсе', '=марса', 'инопланет', 'галактик', 'звездолет'] }, strong: true,
    why: 'космоса в играх пока нет', near: (h) => [mixOption(h, 'rover'), mixOption(h, 'inertia')] },
  { entry: { stems: ['магазин', 'прода', 'покупа', 'купит', 'сдач', 'касс', 'деньг', 'монетк'] }, strong: true,
    why: 'магазина в играх нет', near: (h) => [actOption(h, 'carry', 'walk'), mixOption(h, 'crate')] },
  { entry: { stems: ['шахмат', 'шашк', 'домино'], exclude: ['шахматн'] }, strong: true,
    why: 'шахмат в играх нет', near: (h) => [mixOption(h, 'knight'), actOption(h, 'lever', 'walk')] },
  { entry: { stems: ['гонк', 'гоняет', 'машинк', 'машин', 'поезд', 'машинист', 'автобус', 'трамва', 'самолет', 'вертолет'], exclude: ['машинал'] }, strong: true,
    why: 'машин и поездов в играх нет', near: (h) => [mixOption(h, 'rover'), mixOption(h, 'slide')] },
  { entry: { stems: ['стих', 'сочин', 'сказк', 'книжк', 'книг', 'читат', 'читает'], exclude: ['стихи'] }, strong: true,
    why: 'стихов и книжек в играх нет', near: (h) => [actOption(h, 'paint', 'walk'), actOption(h, 'carry', 'walk')] },
  { entry: { stems: ['пазл', 'паззл', 'мозаик', 'головолом', 'конструктор', '=лего'] }, strong: true,
    why: 'пазлов в играх нет', near: (h) => [actOption(h, 'sort', 'walk'), mixOption(h, 'crate')] },
  { entry: { stems: ['мультик', 'мультфильм', 'телевизор', '=телик', 'компьютер', 'планшет', 'приставк', 'видеоигр'] }, strong: true,
    why: 'мультиков и компьютера в играх нет', near: (h) => [mixOption(h, 'blink'), actOption(h, 'paint', 'walk')] },
];

export interface UnsupportedWord { word: string; why: string; options: [AnyOption, AnyOption] }

/** Существо из словаря дорисовки, названное вместо героя библиотеки (часть C): героем игры становится ближайший. */
export interface DrawnHero { creature: string; accessory: string | null; word: string }

type InventedCore =
  | { kind: 'act'; game: ActGame; intent: Intent; because: Because[]; unsupported: UnsupportedWord[]; alternatives: number; fallback: null | 'hero'; options: AnyOption[] }
  | { kind: 'mix'; invention: Invention; because: Because[]; unsupported: UnsupportedWord[]; options: AnyOption[] }
  | { kind: 'unsupported'; because: Because[]; unsupported: UnsupportedWord[]; fallback: null | 'hero'; options: AnyOption[] };
export type Invented = InventedCore & { drawn: DrawnHero | null };

function unsupportedWords(text: string, hero: Hero, covered: Set<string>): UnsupportedWord[] {
  const out: UnsupportedWord[] = [];
  for (const t of tokenize(text)) {
    if (covered.has(t.n)) continue;
    const near = NEAR.find((x) => matchEntry(t.n, x.entry));
    if (near && !out.some((u) => u.word === t.raw.toLowerCase())) out.push({ word: t.raw.toLowerCase(), why: near.why, options: near.near(hero) });
  }
  return out;
}

const mixStrength = (intent: Intent, absorb: readonly Mode[]) =>
  Math.max(0, ...intent.actions.filter((a) => a.mode !== 'walk' && a.mode !== 'slide' && !absorb.includes(a.mode)).map((a) => a.weight));

/**
 * Движение для взаимодействия: названное ребёнком (скользит / прыгает), иначе по герою. Запрет сильнее привычки героя:
 * «пингвин не скользит» играет шагом, «кот не прыгает» — шагом без прыжка через клетку.
 */
export function pickMode(intent: Intent): { mode: ActMode; word: string | null; law: 0 | 1; lawWord: string | null } {
  const denied = new Set(intent.denied);
  const move = intent.actions.find((a) => (a.mode === 'walk' || a.mode === 'slide') && !denied.has(a.mode));
  const usual: ActMode = intent.hero === 'penguin' && !denied.has('slide') ? 'slide' : 'walk';
  const mode: ActMode = move ? (move.mode as ActMode) : usual;
  const hint = denied.has(mode) ? undefined : intent.lawHints[mode];
  return { mode, word: move?.word.toLowerCase() ?? null, law: hint ? hint[0] : 0, lawWord: hint ? hint[1].split(' ').pop()! : null };
}

const short = (b: Because[]) => b
  .filter((x, i) => x.word.length <= 24 && /^[\p{L}-]+(?: [\p{L}-]+)?$/u.test(x.word) && b.findIndex((y) => y.word === x.word && (y.part === x.part || y.part === 'missing' || x.part === 'missing')) === i)
  .slice(0, 6);

/** Варианты без повторов: ребёнок не должен видеть две одинаковые кнопки. */
const unique = (list: AnyOption[]) => list.filter((o, i) => list.findIndex((x) => x.family === o.family && x.title === o.title) === i);

const heroWords = (intent: Intent): Because[] => {
  const out: Because[] = [];
  if (intent.hero && intent.heroWord) out.push({ word: intent.heroWord, part: 'hero', effect: 'герой игры' });
  if (intent.detail) out.push({ word: intent.detail, part: 'detail', effect: 'деталь автора в названии' });
  return out;
};

/** Связь «слово → действие» для игры act1 с планом plan: кто бы его ни выбрал (разбор или модель), объяснение одно. */
function actBecause(ai: ActIntent, plan: ActPlan, unsupported: UnsupportedWord[]): Because[] {
  const intent = ai.mix;
  const own = ai.hits.find((h) => h.act === plan.act);
  const m = pickMode(intent);
  const because: Because[] = [...heroWords(intent)];
  if (own) because.push({ word: own.word, part: 'action', effect: EFFECT[plan.act] });
  if (m.word && m.mode === plan.mode) because.push({ word: m.word, part: 'action', effect: 'движение «' + ACT_MODE_TITLES[plan.mode][0] + '»' });
  if (m.lawWord && m.law === 1 && m.mode === plan.mode && plan.law === ACT_LAWS[plan.mode][1]) {
    because.push({ word: m.lawWord, part: 'rule', effect: 'закон «' + ACT_MODE_TITLES[plan.mode][2] + '»' });
  }
  for (const a of intent.actions) {
    if (a.mode === 'walk' || a.mode === 'slide' || a.word.toLowerCase() === own?.word) continue;
    because.push(ACT_ABSORB[plan.act].includes(a.mode)
      ? { word: a.word.toLowerCase(), part: 'world', effect: 'часть игры «' + ACT_INFO[plan.act][0] + '»' }
      : { word: a.word.toLowerCase(), part: 'missing', effect: 'не вошло: есть отдельная игра «' + MODE_TITLES[a.mode][0] + '»' });
  }
  for (const h of ai.hits) if (h.act !== plan.act) because.push({ word: h.word, part: 'missing', effect: 'не вошло: есть отдельная игра «' + ACT_INFO[h.act][0] + '»' });
  for (const w of intent.wanted) because.push({ word: w.word.toLowerCase(), part: 'missing', effect: 'в игре «' + ACT_INFO[plan.act][0] + '» такого нет' });
  for (const u of unsupported) because.push({ word: u.word, part: 'unsupported', effect: u.why + ': выбери из двух вариантов' });
  return short(because);
}

/** Объяснение для плана act1, выбранного моделью из короткого списка: те же правила слов. */
export function explainActPlan(text: string, plan: ActPlan): Because[] {
  const ai = parseActIntent(text);
  return actBecause(ai, plan, unsupportedWords(text, plan.hero, ai.words));
}

/** Короткий список планов act1 для модели: выбранный разбором, его второй закон и другие названные взаимодействия. */
export function actPlanOptions(r: Extract<Invented, { kind: 'act' }>): ActPlan[] {
  const { hero, mode, act, law } = r.game;
  const list: ActPlan[] = [{ hero, mode, act, law }, { hero, mode, act, law: ACT_LAWS[mode].find((l) => l !== law)! }];
  for (const o of r.options) if (o.family === 'act') list.push(o.plan);
  return list.filter((p, i) => list.findIndex((x) => x.act === p.act && x.mode === p.mode && x.law === p.law) === i).slice(0, 6);
}

/**
 * Главный разбор фразы для новых клиентов: взаимодействие act1, пошаговая игра mix или честный выбор.
 * Взаимодействие выбирается, если его слово не слабее самого сильного действия mix (кроме движения: шаг и горка
 * сочетаются со взаимодействием). Проигравшая сторона не теряется молча: её слово попадает в because как «не вошло»,
 * а сама игра — в варианты.
 */
export function inventAny(text: string, variant = 0): Invented {
  const ai = parseActIntent(text);
  // Герой не из библиотеки, но есть в словаре дорисовки («жираф»): играет ближайший герой, спрайт дорисуется.
  const subject = ai.mix.hero ? null : drawnSubject(text, ai);
  if (!subject) return { ...inventParsed(ai, text, variant), drawn: null };
  ai.mix.hero = subject.creature.near;
  ai.mix.heroWord = subject.word;
  const drawn: DrawnHero = { creature: subject.creature.id, accessory: subject.accessory, word: subject.word };
  const result = inventParsed(ai, text, variant);
  const mark = (list: Because[]) => list.map((b) => (b.part === 'hero' && b.word === subject.word ? { ...b, effect: 'герой игры: дорисуем, пока похожий' } : b));
  result.because = mark(result.because);
  if (result.kind === 'mix') result.invention.because = mark(result.invention.because);
  return { ...result, drawn };
}

/**
 * Существо-герой из словаря дорисовки: в именительном падеже (подлежащее) и не спящее.
 * Существо рядом со словом сна («спит большой медведь», «спит ёжик») — это тот, кого нельзя разбудить, а не герой.
 */
function drawnSubject(text: string, ai: ActIntent) {
  const tokens = tokenize(text);
  const sleep = ai.hits.filter((h) => h.act === 'sleep').map((h) => tokens[h.at]).filter(Boolean);
  const accessory = tokens.map((t) => accessoryForWord(t.raw)).find(Boolean) ?? null;
  for (const [i, t] of tokens.entries()) {
    const creature = creatureForWord(t.raw);
    if (!creature) continue;
    if (sleep.some((s) => s.clause === t.clause && Math.abs(tokens.indexOf(s) - i) <= 2)) continue;
    return { creature, accessory: accessory?.id ?? null, word: t.raw.toLowerCase() };
  }
  return null;
}

function inventParsed(ai: ActIntent, text: string, variant: number): InventedCore {
  const { mix: intent } = ai;
  const hero: Hero = intent.hero ?? 'cat';
  const top = ai.hits[0];
  const covered = new Set(ai.words);
  const unsupported = unsupportedWords(text, hero, covered);
  const fallback = intent.hero ? null : 'hero' as const;
  const heroBecause = heroWords(intent);
  const unsupportedBecause = unsupported.map((u): Because => ({ word: u.word, part: 'unsupported', effect: u.why + ': выбери из двух вариантов' }));

  if (top && top.weight >= 3 && top.weight >= mixStrength(intent, ACT_ABSORB[top.act])) {
    const m = pickMode(intent);
    const plan: ActPlan = { hero, mode: m.mode, act: top.act, law: ACT_LAWS[m.mode][m.law] };
    const game = createAct(plan, phraseHash(text) + variant);
    const options: AnyOption[] = [];
    for (const h of ai.hits.slice(1)) options.push(actOption(hero, h.act, m.mode));
    const strong = intent.actions.find((a) => a.mode !== 'walk' && a.mode !== 'slide' && !ACT_ABSORB[top.act].includes(a.mode));
    if (strong) options.push(mixOption(hero, strong.mode));
    options.push(actOption(hero, top.act, m.mode === 'walk' ? 'slide' : 'walk'));
    for (const u of unsupported) options.push(...u.options);
    return {
      kind: 'act', game, intent, because: actBecause(ai, plan, unsupported), unsupported, alternatives: 4, fallback,
      options: unique(options).slice(0, 4),
    };
  }

  // Слабые слова (например «водой») не перебивают явно неподдержанное действие («плавает под водой»).
  // Целиком другая тема (футбол, уроки, ракета) не подменяется ходилкой: честный выбор из двух.
  const strongTopic = unsupported.some((u) => NEAR.find((x) => x.why === u.why)?.strong);
  if (unsupported.length && !intent.wanted.length && (strongTopic || !intent.actions.some((a) => a.weight >= 3))) {
    return { kind: 'unsupported', because: short([...heroBecause, ...unsupportedBecause]), unsupported, fallback, options: unsupported[0].options };
  }

  const invention = inventMixIntent(intent, text, variant);
  const because: Because[] = [...invention.because.filter((b) => b.part !== 'unsupported')];
  for (const h of ai.hits) because.push({ word: h.word, part: 'missing', effect: 'не вошло: есть отдельная игра «' + ACT_INFO[h.act][0] + '»' });
  const options: AnyOption[] = ai.hits.map((h) => actOption(hero, h.act, pickMode(intent).mode));
  for (const u of unsupported) options.push(...u.options);
  const rest = invention.options.filter((p) => p.mode !== invention.game.mode).map((p): AnyOption => ({ family: 'mix', plan: p, title: MODE_TITLES[p.mode][0] }));
  return { kind: 'mix', invention, because: short([...because, ...unsupportedBecause]), unsupported, options: unique([...options, ...rest]).slice(0, 4) };
}
