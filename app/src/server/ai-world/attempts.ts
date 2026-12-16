import { safeText } from '../text-policy.ts';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';

// Only this closed vocabulary may be added to the original system prompt.
// Never interpolate a diagnostic, a model reply or a provider error into it.
const hints = new Map([
  ['mechanics', 'Условие и результат должны реально работать в правилах, а не только в подписи.'],
  ['intent', 'Сверь правила с исходным текстом: субъект, объект, условия, исключения и порядок.'],
  ['names', 'Сохрани названия и роли из исходной идеи; используй короткие понятные подписи.'],
  ['item-motion', 'Используй item для предмета, который только собирают. Оставляй push только для явно указанного физического действия: толкать, двигать или катить.'],
  ['map-bounds', 'Уложи исходную механику в лимит карты: убери необязательные предметы, не меняя требуемое количество.'],
  ['program-bounds', 'Сократи необязательные правила и дубли. Не удаляй условия и исключения из исходной идеи.'],
  ['duplicate-thing-rules', 'Экземпляры одного вида объявляй один раз с count. Если свойства или действия действительно различаются по исходной идее, используй разные точные названия. Не объединяй разные условия и количества.'],
  ['duplicate-id', 'Дай каждому виду и зоне уникальный id, согласуй все ссылки.'],
  ['counter-condition', 'Проверь, что условие читает объявленный счётчик с допустимым порогом.'],
  ['counter-effect', 'Изменяй только объявляемый счётчик действия, не системный step; проверь аргументы и допустимый диапазон.'],
  ['terminal-not-final', 'Поставь win или lose последним действием в своём правиле.'],
  ['unused-form', 'Каждая форма должна быть достижима через превращение либо не нужна и убирается.'],
  ['layout-edit', 'Скопируй исходную карту и её виды без изменений. Исправь только правила и при необходимости цель.'],
  ['no-edit', 'Правка должна менять указанное поведение, а не только слова. Не меняй карту.'],
  ['edit-not-observable', 'На том же поле ход должен давать изменённый результат согласно запросу. Не меняй карту.'],
  ['edit-finish', 'На прежней карте победа должна наступать именно при касании новой названной цели, а не старой и не на другом ходе. Сохрани прежние условия победы, которые пользователь не просил изменить.'],
  ['edit-ready', 'Не меняй карту. Названный результат должен появляться на прежнем объекте в ход подбора указанного по счёту предмета, а не раньше и без дополнительного касания. Проверяй фактический подбор отдельных предметов, а не только счётчик или победу.'],
  ['unsolvable', 'Проверь достижимость предпосылок и победы: каждое требуемое состояние должно иметь реальное действие, которое его создаёт. Не ослабляй исходные условия.'],
  ['missing-removal-prerequisite', 'Если для победы нужно не оставить указанных предметов, добавь их удаление или превращение по исходной идее. Не снимай условие победы.'],
  ['exhausted', 'Упрости пространство поиска: убери необязательные подвижные предметы и состояния, не меняя исходные требования.'],
  ['schema', 'Проверь обязательные поля, короткие подписи, простые эмодзи, id до 12 латинских букв и цифр и целые числа.'],
  ['condition-slots', 'У none_left, some_left и hero_on_zone обязательны op:"==" и n:0.'],
  ['condition-kind', 'У hero_on_zone в name укажи id зоны; у none_left и some_left — id вида предмета.'],
  ['effect-slots', 'Для действий кроме add, subtract и set укажи n:0.'],
  ['invisible-transform', 'Назови новое состояние под исходный результат и сделай изменение видимым: у объявленной формы другой подходящий значок или проходимость. Не превращай вид в себя.'],
  ['effect-target', 'У turn_it и turn_all укажи объявленный вид результата в формате поля to текущей схемы. Для остальных действий оставь пустое значение по той же схеме.'],
  ['effect-kind', 'У turn_all и remove_all в name укажи исходный вид. У turn_it, remove_it, win и lose укажи name:"".'],
  ['effect-missing-thing', 'У remove_it и turn_it должен быть предмет события touch или thing_on_zone. Для автоматической смены вида используй turn_all.'],
  ['event-thing', 'События touch и thing_on_zone требуют id предмета в thing. У остальных событий thing:"".'],
  ['event-zone', 'События enter и thing_on_zone требуют id зоны в zone. У остальных событий zone:"".'],
  ['main', 'Выбери в main индекс необходимого правила в rules, начиная с нуля.'],
  ['main-not-needed', 'Сделай главное правило необходимым: без его результата победа должна быть невозможна.'],
  ['game-win', 'Оставь ровно одно действие win во всём плане. Победа происходит после выполнения условия ребёнка и изменения нужного объекта, не раньше.'],
  ['instant-win', 'Победа не должна наступать на первом пустом ходе: до неё игрок выполняет исходное условие.'],
  ['compile', 'Проверь существование всех id, согласуй события с действиями и оставь один достижимый win.'],
  ['critic-objects', 'Сохрани названные ребёнком предметы и их отдельные роли. Не заменяй рабочий объект похожей декорацией.'],
  ['critic-effect', 'Реализуй прямо названное ребёнком видимое изменение на нужном объекте; другое событие, подпись и таймер не заменяют его.'],
  ['critic-win', 'Победа доступна только при выполненном исходном условии и после нужного эффекта. Убери любой путь к более ранней победе.'],
  ['hero', 'Сохрани названного героя и его роль: не меняй местами действующее лицо и предмет.'],
  ['number', 'Сохрани точное число и проверь порог именно для названного предмета, а не только в подписи.'],
  ['negation', 'Сохрани запрет в правилах: исключи запрещённое действие и награду за него.'],
  ['order', 'Правила в списке сами по себе не задают порядок. Поставь исходное условие в if именно второго действия. Для «сначала собрать N, затем коснуться»: один вид с count:N; touch этого вида убирает один предмет, а отдельный touch указанной цели имеет none_left собранного вида. Не переноси второе действие в after_move и не объявляй win раньше требуемого касания. Если предметов на карте больше N, проверяй счётчик отдельных подобранных предметов.'],
  ['condition', 'Привяжи результат к исходному условию. До его выполнения результат недоступен. Для «все» проверь none_left исходного вида.'],
  ['trigger', 'Различай автоматический результат (after_move) и результат при касании конкретного предмета (touch). Если исходная идея требует проигрыш сразу при касании конкретного предмета, укажи для него прямое touch → lose, а не декорацию, вход в зону или проигрыш от таймера.'],
  ['effect-optional', 'Победа сейчас возможна без запрошенного превращения. Проверь в отдельном финише наличие нового вида или счётчик готовности, который выставляет только нужное изменение. Не делай финиш доступным до этого.'],
  ['effect-unproven', 'Сделай запрошенное превращение однозначно необходимым: явное условие наличия нового вида в финишном правиле; убери необязательные пути, не меняя замысел.'],
  ['effect-light', 'Настоящее зажигание сохраняет названный предмет и делает его светящимся. Опиши результат превращения по текущей схеме: то же название предмета плюс «горит» или «включён» и подходящий светящийся значок. Используй turn_it или turn_all, не удаление и не одну реплику. Не меняй условие и инициатора.'],
  ['zone', 'Сохрани названную зону и её роль. Для реакции на положение предмета укажи event:"thing_on_zone", его id в thing и id зоны в zone; для того же предмета используй turn_it, для другого — turn_all. Предмет, который толкают, должен иметь body:"push". Не заменяй положение предмета условием hero_on_zone. Если на зоне должен стоять герой, наоборот, оставь условие героя.'],
]);

// Fixed diagnostic paths only. These describe plan fields, never provider data.
const paths: Record<string,string> = {
  schema:'plan', names:'hero.name,things[].name,zones[].name,forms[].name', hero:'hero.name',
  'map-bounds':'things[].count,zones[].size', 'program-bounds':'rules[]',
  'duplicate-thing-rules':'things[],rules[]', 'duplicate-id':'things[].id,zones[].id,forms[].id', 'unused-form':'forms[],rules[].then',
  'item-motion':'things[].body',
  'event-thing':'rules[].event,rules[].thing', 'event-zone':'rules[].event,rules[].zone',
  'effect-target':'rules[].then[].to', 'effect-kind':'rules[].then[].name',
  'condition-slots':'rules[].if', 'condition-kind':'rules[].if', 'effect-light':'rules[].then', 'effect-optional':'rules[].if,rules[].then', 'effect-unproven':'rules[].if,rules[].then',
  'layout-edit':'things[],zones[],forms[],rules[]', 'missing-removal-prerequisite':'rules[].if,rules[].then',
  'edit-finish':'rules[].event,rules[].thing,rules[].if',
  'edit-ready':'rules[].event,rules[].if,rules[].then',
  'critic-objects':'things[],zones[]', 'critic-effect':'rules[].then', 'critic-win':'rules[].if,rules[].then',
  main:'main,rules[]', 'main-not-needed':'main,rules[]', zone:'zones[],rules[].zone,rules[].if',
};
function repairCategory(reason: string) {
  if (reason === 'schema') return 'schema';
  if (reason === 'hero' || reason === 'names') return 'names';
  if (['intent','number','negation','order','condition','trigger','zone','effect-light','effect-optional','effect-unproven','item-motion','critic-objects','critic-effect','critic-win','edit-finish','edit-ready'].includes(reason)) return 'intent';
  if (reason === 'unsolvable' || reason === 'missing-removal-prerequisite') return 'unsolvable';
  if (reason === 'exhausted') return 'exhausted';
  return 'mechanics';
}
const autoCollectGroundedHint = 'Подтверждённое автоматическое превращение после сбора поддерживается: touch убирает один предмет, after_move с none_left меняет названный другой вид. Не запускай превращение касанием цели. Если другое существенное требование не выражается, по-прежнему верни main:-1.';
const zoneGroundedHint = 'Подтверждённое изменение предмета на названной зоне поддерживается: thing_on_zone проверяет сам предмет на зоне; turn_it меняет этот предмет, turn_all — другой вид, если он назван результатом. Не меняй условие на вход героя. Если другое существенное требование не выражается, по-прежнему верни main:-1.';
const groundedHint = 'Подтверждённый порядок «сначала собрать, затем коснуться» поддерживается: touch собираемого вида убирает один предмет, а отдельный touch названной цели проверяет условие в if и меняет названный объект. Не заменяй касание автоматическим событием. Если другое существенное требование не выражается, по-прежнему верни main:-1.';

function exactData(raw: unknown, keys: readonly string[]): Record<string,unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Object.getPrototypeOf(raw) !== Object.prototype ||
      Reflect.ownKeys(raw).length !== keys.length) return;
  const entries: [string,unknown][] = [];
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(raw,key);
    if (!field?.enumerable || !Object.hasOwn(field,'value')) return;
    entries.push([key,field.value]);
  }
  return Object.fromEntries(entries);
}

function canonicalUnsupported(raw: unknown) {
  try {
    const createKeys = ['main','title','goal','hero','things','zones','rules'] as const;
    const data = exactData(raw, createKeys) ?? exactData(raw,[...createKeys,'forms']);
    if (data?.main !== -1) return false;
    const hero = exactData(data.hero,['name','emoji']);
    if (!hero || !isAiWorldGlyph(hero.emoji)) return false;
    for (const key of Object.hasOwn(data,'forms') ? ['things','zones','forms','rules'] : ['things','zones','rules']) {
      const empty = data[key];
      if (!Array.isArray(empty) || Object.getPrototypeOf(empty) !== Array.prototype ||
          Reflect.ownKeys(empty).length !== 1 || Object.getOwnPropertyDescriptor(empty,'length')?.value !== 0) return false;
    }
    const prose = [data.title,data.goal,hero.name];
    return prose.every(value=>typeof value === 'string' && !!value.trim() && safeText(value)) &&
      String(data.title).length <= 44 && String(data.goal).length <= 120 && String(hero.name).length <= 24 &&
      safeText(prose.join(' '));
  } catch { return false; }
}

// The plan parser also reports unsafe captions as "schema". Refuse a repair
// in that case, even if the invalid plan never reached world moderation.
function safeForRepair(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const captions: string[] = [];
  let remaining = 880;
  function check(value: unknown, key: string, depth: number): boolean {
    if (--remaining < 0 || depth > 7) return false;
    if (typeof value === 'string') {
      if (key === 'op' && ['<', '<=', '>', '>=', '=='].includes(value)) return true;
      if (key === 'emoji') return isAiWorldGlyph(value) || safeText(value);
      if (value && ['title', 'goal', 'name', 'say'].includes(key)) captions.push(value);
      return safeText(value);
    }
    if (typeof value === 'number') return Number.isFinite(value);
    if (value === null || typeof value === 'boolean') return true;
    if (!value || typeof value !== 'object') return false;
    const keys = Object.keys(value);
    return keys.length <= 16 && keys.every(k => {
      const field = Object.getOwnPropertyDescriptor(value, k);
      return !!field && 'value' in field && check(field.value, k, depth + 1);
    });
  }
  try {
    const main = Object.getOwnPropertyDescriptor(raw, 'main')?.value;
    if (main === -1 || (typeof main === 'string' && main.trim() === '-1')) return false;
    return check(raw, '', 0) && safeText(captions.join(' '));
  } catch { return false; }
}

type Options = { deadline: number; signal: AbortSignal; now?: () => number };

/** One instance per generation, not per provider. The caller shares its original
 * abort signal across both requests and reserves the final 1.2 s for proof. */
export function createAiWorldAttempts({ deadline, signal, now = Date.now }: Options) {
  let sent = 0;
  let corrected = false;
  // The caller already reserves proof time after the provider deadline.
  const available = () => sent < 2 && !signal.aborted && deadline - now() >= (corrected ? 4_000 : 3_500);
  const admitAttempt = Object.assign(() => {
    if (!available()) return false;
    sent++;
    return true;
  }, { available });

  function repairHint(reason: string, raw: unknown, {groundedUnsupported = false, path, related = []}: {groundedUnsupported?:boolean|'zone'|'auto-collect';path?:string;related?:readonly string[]} = {}): string | undefined {
    if (corrected || sent !== 1 || !available() || deadline - now() < 4_000) return;
    let hint: string | undefined;
    if (reason === 'unsupported') {
      if (!groundedUnsupported || !canonicalUnsupported(raw)) return;
      hint = groundedUnsupported === 'zone' ? zoneGroundedHint : groundedUnsupported === 'auto-collect' ? autoCollectGroundedHint : groundedHint;
    } else {
      hint = hints.get(reason);
      if (!hint || !safeForRepair(raw)) return;
    }
    const exactPath = reason === 'duplicate-thing-rules' && path && /^\/(?:main|things\/[0-7](?:\/(?:name|emoji|body))?|rules\/(?:[0-9]|1[0-5])(?:\/(?:event|thing|(?:if|then)\/[0-5](?:\/to)?))?)$/.test(path) ? path : undefined;
    const additional = [...new Set(related)].filter(r=>r!==reason&&hints.has(r)).slice(0,2)
      .map(r=>({category:repairCategory(r),path:paths[r] ?? 'rules[]',instruction:hints.get(r)}));
    corrected = true;
    return 'Собери план заново по исходной фразе, не меняя её смысл. ' +
      JSON.stringify({category:repairCategory(reason),path:exactPath ?? paths[reason] ?? 'rules[]',instruction:hint, ...(additional.length ? {additional} : {})});
  }
  return { admitAttempt, repairHint, used: () => sent };
}
