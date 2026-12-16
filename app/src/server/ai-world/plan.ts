import { createHash } from 'node:crypto';
import { z } from 'zod';
import { compile, prove, step, type AiWorld, type CompiledWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';
import { safeText } from '../text-policy.ts';

// Provider-facing plan. No model coordinates and no executable fragments.
const name = (max: number, min = 1) => z.string().min(min).max(max).refine(s => (min === 0 || !!s.trim()) && safeText(s));
const glyph = z.string().max(16).refine(isAiWorldGlyph);
const ident = z.string().regex(/^[a-z][a-z0-9]{0,11}$/).refine(s => s !== 'constructor' && s !== 'prototype');
const maybeIdent = z.union([z.literal(''), ident]);
const entity = { id: ident, name: name(24), emoji: glyph };
const inlineForm = z.strictObject({ name: entity.name, emoji: glyph, body: z.enum(['item', 'solid']) });
const planSchema = z.strictObject({
  title: name(44), goal: name(120), hero: z.strictObject({ name: name(24), emoji: glyph }),
  things: z.array(z.strictObject({ ...entity, count: z.int().min(1).max(14), body: z.enum(['item', 'solid', 'push']) })).max(8),
  zones: z.array(z.strictObject({ ...entity, size: z.int().min(1).max(8) })).max(4),
  forms: z.array(z.strictObject({ ...entity, body: z.enum(['item', 'solid']) })).max(8),
  rules: z.array(z.strictObject({
    event: z.enum(['touch', 'enter', 'thing_on_zone', 'after_move']), thing: maybeIdent, zone: maybeIdent,
    if: z.array(z.strictObject({
      check: z.enum(['counter', 'hero_on_zone', 'none_left', 'some_left']), name: ident,
      op: z.enum(['>=', '<=', '==', '<', '>']), n: z.int().min(0).max(99),
    })).max(6),
    then: z.array(z.strictObject({
      act: z.enum(['add', 'subtract', 'set', 'remove_it', 'turn_it', 'turn_all', 'remove_all', 'win', 'lose']),
      name: maybeIdent, to: maybeIdent, n: z.int().min(0).max(99),
    })).max(6),
    say: name(72, 0),
  })).max(16),
  // Explicit "out of vocabulary" sentinel, not a shallow substitute.
  main: z.int().min(-1).max(15),
});
type Plan = z.infer<typeof planSchema>;
type Rules = AiWorld['rules'];
// The upstream decoder accepts a smaller dialect than our local validator.
// Keep a strict closed object grammar on the wire, and enforce lengths,
// Unicode glyphs and numeric limits on the server before building a map.
function transportSchema(value: unknown): Record<string,unknown> {
  const shape = value as Record<string,unknown>;
  if (shape.anyOf) return { type: 'string' }; // The only union is empty string | identifier.
  if (shape.type === 'object') {
    const props = Object.entries(shape.properties as Record<string,unknown>);
    return { type:'object', properties:Object.fromEntries(props.map(([k,v])=>[k,transportSchema(v)])),
      required:props.map(([k])=>k), additionalProperties:false };
  }
  if (shape.type === 'array') return { type:'array', items:transportSchema(shape.items) };
  return { type:shape.type, ...(shape.enum === undefined ? {} : { enum:shape.enum }) };
}
export const aiWorldEditResponseSchema = transportSchema(z.toJSONSchema(planSchema));
const wire = structuredClone(aiWorldEditResponseSchema);
const properties = wire.properties as Record<string, unknown>;
delete properties.forms;
wire.required = (wire.required as string[]).filter(key => key !== 'forms');
const rules = properties.rules as { items: { properties: { then: { items: { properties: Record<string, unknown> } } } } };
rules.items.properties.then.items.properties.to = {
  type: 'object', additionalProperties: false, required: ['name', 'emoji', 'body'],
  properties: { name: { type: 'string' }, emoji: { type: 'string' }, body: { type: 'string', enum: ['', 'item', 'solid'] } },
};
export const aiWorldResponseSchema = wire;

export const aiWorldEditSystemPrompt = `Ты делаешь небольшую игру по фразе ребёнка. Герой ходит по одной клетке (вверх, вниз, влево, вправо). Карту строит сервер; координаты не пиши. Верни только JSON по схеме.
Не меняй предметы, действия, числа, отрицания, порядок, автоматическое срабатывание или касание из исходной идеи. Герой — тот, кем играет ребёнок: для «Я — робот» hero.name это «робот», не «игрок», hero или название игры. Если в схеме один вариант hero.name, бери его дословно и подбирай подходящий эмодзи. «Все» — проверка none_left исходного вида, а не произвольное число как условие. Если движок не выражает существенное требование, верни main:-1, rules:[], things:[], zones:[], forms:[] и нейтральные title, goal, hero. Не выдумывай замену.
things — предметы на поле: item (можно встать), solid (не пройти, можно коснуться), push (можно толкнуть). zones — проходимые участки пола из size клеток. forms — виды, которые появляются после превращения. ID (включая имена счётчиков) — латиница a-z и цифры, начинаются с буквы, до 12 символов, без пробелов. Одна простая эмодзи на вид, короткие подписи, без вывода текста ребёнка целиком.
rules.event: touch — касание thing; enter — вход на zone; thing_on_zone — thing лежит на zone; after_move — автоматически после хода. Не заполняй лишние thing и zone: там "".
if: counter — name, сравнение op с n (step — число ходов, только чтение); hero_on_zone — герой на участке name; none_left/some_left — не осталось/есть предметы name. У последних трёх op:"==", n:0.
then: add/subtract/set счётчика name на n; remove_it/turn_it — убрать/превратить предмет события (turn_it указывает to); turn_all — изменить name в to; remove_all — удалить все name; win/lose. remove_it/turn_it допустимы только в touch и thing_on_zone. Все неиспользуемые name, to, n равны "", "", 0. say — короткая реплика или "".
Если сам предмет меняет состояние только на зоне, а игрок его перемещает: исходный предмет body:"push", зона объявлена в zones, событие thing_on_zone со ссылками на этот предмет и эту зону; в then — turn_it в объявленную форму, не герой на зоне. Если на зону ставят один предмет, чтобы изменить другой, event относится к первому, turn_all — ко второму. hero_on_zone — только когда в условии должен стоять сам герой. Открытое/включённое состояние покажи новым значком или изменением проходимости. При зажигании сохраняй названный предмет: назови новую форму «[этот предмет] горит» или «включённый [предмет]» и дай ей заметный светящийся значок; не убирай предмет.
Для touch/enter при совпадении выбирается первое подходящее правило, поэтому более узкое ставь раньше. Нужно ровно одно действие win во всех правилах; у игры есть не мгновенная победа, где main (индекс с нуля) обязателен. Разделяй условие, изменение состояния и победу. Если объект меняется сам после условия, создай отдельное after_move с этим условием и реальным turn_all или remove_all исходного вида. Подпись, счётчик или win не меняют объект. Если нужен результат по явному касанию, используй touch указанного предмета. Следующий контакт с уже изменённым видом может дать win, но не должен запускать само превращение.
Объявляй один id для вида предмета, а не отдельный id для каждой копии: N одинаковых предметов — один id с count:N. Условия и действия ссылаются только на объявленные id; если условие none_left, должна существовать достижимая операция удаления или превращения каждого предмета этого вида.
Фрагмент грамматики, НЕ идея: один вид piece (count:N) и один target объявлены в things; next объявлен в forms с name, emoji и body. Правила: [{"event":"touch","thing":"piece","zone":"","if":[],"then":[{"act":"remove_it","name":"","to":"","n":0}],"say":""},{"event":"after_move","thing":"","zone":"","if":[{"check":"none_left","name":"piece","op":"==","n":0}],"then":[{"act":"turn_all","name":"target","to":"next","n":0}],"say":""},{"event":"touch","thing":"next","zone":"","if":[],"then":[{"act":"win","name":"","to":"","n":0}],"say":""}]. Если замысел заканчивается сразу изменением, win ставится после изменения в том же правиле вместо отдельного касания. Используй собственные предметы и причинность, а не этот шаблон, если он им противоречит.`;

export const aiWorldSystemPrompt = `Ты делаешь небольшую игру по фразе ребёнка. Герой ходит по одной клетке (вверх, вниз, влево, вправо). Карту строит сервер; координаты не пиши. Верни только JSON по схеме.
Не меняй предметы, действия, числа, отрицания, порядок, автоматическое срабатывание или касание из исходной идеи. Герой — тот, кем играет ребёнок: для «Я — робот» hero.name это «робот», не «игрок», hero или название игры. Если в схеме один вариант hero.name, бери его дословно и подбирай подходящий эмодзи. «Все» — проверка none_left исходного вида, а не произвольное число как условие. Если движок не выражает существенное требование, верни main:-1, rules:[], things:[], zones:[] и нейтральные title, goal, hero. Не выдумывай замену.
things — предметы на поле: item (можно встать), solid (не пройти, можно коснуться), push (игрок явно толкает, двигает по полю или катит предмет). Для собирания и обычной доставки предмет item, не push. Если нужно принести набор к названной цели: касание каждого вида убирает один предмет и добавляет +1 только своему счётчику. Вход в зону доставки или касание приёмника проверяет каждый порог в одном if, затем меняет приёмник; сбор вне приёмника не доставка. Для произвольного ручного размещения верни main:-1. zones — проходимые участки пола из size клеток. Не добавляй поле forms. Не ставь итог превращения на карту и не придумывай для него id. ID (включая имена счётчиков) — латиница a-z и цифры, начинаются с буквы, до 12 символов, без пробелов. Одна простая эмодзи на вид, короткие подписи, без вывода текста ребёнка целиком.
rules.event: touch — касание thing; enter — вход на zone; thing_on_zone — thing лежит на zone (счётчик меняется только при входе предмета в зону; превращение может произойти позже, когда выполнится условие); after_move — автоматически после хода. Не заполняй лишние thing и zone: там "".
if: counter — name, сравнение op с n (step — число ходов, только чтение); hero_on_zone — герой на участке name; none_left/some_left — не осталось/есть предметы name. У последних трёх op:"==", n:0.
then: add/subtract/set счётчика name на n; remove_it/turn_it — убрать/превратить предмет события (результат turn_it/turn_all указывай в to как объект {name,emoji,body}, где body только item или solid); turn_all — изменить исходный вид name; remove_all — удалить все name; win/lose. remove_it/turn_it допустимы только в touch и thing_on_zone. Неиспользуемые name и n равны "" и 0. Для действий кроме turn_it и turn_all ставь to:{"name":"","emoji":"","body":""}. say — короткая реплика или "".
Если сам предмет меняет состояние только на зоне, а игрок его перемещает: исходный предмет body:"push", зона объявлена в zones, событие thing_on_zone со ссылками на этот предмет и эту зону; в then — turn_it с результатом в to, не герой на зоне. Если на зону ставят один предмет, чтобы изменить другой, event относится к первому, turn_all — ко второму. hero_on_zone — только когда в условии должен стоять сам герой. Открытое/включённое состояние покажи новым значком или изменением проходимости. Сохраняй названный предмет: светящийся результат имеет ДРУГОЙ заметный значок; изменение одной подписи или say не видно на поле.
Для touch/enter при совпадении выбирается первое подходящее правило, поэтому более узкое ставь раньше. Нужно ровно одно действие win во всех правилах; у игры есть не мгновенная победа, где main (индекс с нуля) обязателен. Если результат должен быть перед финишем, финиш без результата обязан быть невозможен. Проверь в том же правиле победы наличие НОВОГО вида (some_left по to.name, не по исходному виду) либо счётчик готовности, который выставляет только нужное изменение. Если без изменения можно добежать до финиша вокруг преграды, это неверная игра. main указывает на обязательное правило замысла, не на случайно достижимый финиш. Если объект меняется сам после условия, создай after_move с этим условием и реальным turn_all/remove_all исходного вида. Подпись, счётчик или win не меняют объект. Если нужен результат по явному касанию, используй touch указанного предмета. Чтобы сослаться на итог превращения (например, touch или none_left), используй его точное и уникальное to.name вместо ID. Различай имена разных итогов.
Объявляй один id для вида предмета, а не отдельный id для каждой копии: N одинаковых предметов — один id с count:N. Ссылайся на объявленный ID или (только для итога превращения) его точное to.name. Если победа требует none_left, задай действие, которым игрок действительно убирает или превращает все экземпляры нужного вида.
Фрагмент грамматики, НЕ идея: один вид piece (count:N) и один target объявлены в things. Правила: [{"event":"touch","thing":"piece","zone":"","if":[],"then":[{"act":"remove_it","name":"","to":{"name":"","emoji":"","body":""},"n":0}],"say":""},{"event":"after_move","thing":"","zone":"","if":[{"check":"none_left","name":"piece","op":"==","n":0}],"then":[{"act":"turn_all","name":"target","to":{"name":"Открытый проход","emoji":"🚪","body":"item"},"n":0},{"act":"win","name":"","to":{"name":"","emoji":"","body":""},"n":0}],"say":""}]. Если замысел заканчивается сразу изменением, win ставится после изменения в том же правиле. Используй собственные предметы и причинность, а не этот шаблон, если он им противоречит.`;

export const aiWorldEditInstructions =
  'Правка той же игры. Скопируй без изменений title, hero, things, zones и forms из описания текущей карты. ' +
  'Меняй только необходимые rules и их main, а при необходимости подпись goal. ' +
  'Не добавляй предметы, зоны или виды. Если правка этого требует или меняет карту, верни сигнал main:-1.';

type Options = { deadline?: number; seed?: number };
export type AiWorldBuildResult =
  | { ok: true; world: AiWorld; solution: string; main: number }
  | { ok: false; reason: string };
const fail = (reason: string): AiWorldBuildResult => ({ ok: false, reason });
const counter = (s: string) => ident.safeParse(s).success;
const visuals = (p: Plan) => [...p.things, ...p.zones, ...p.forms];
const descriptor = (e: ReturnType<typeof visuals>[number]) => ({
  name: e.name, emoji: e.emoji, solid: 'body' in e && e.body === 'solid', push: 'body' in e && e.body === 'push',
});

// Reject oversized or non-data input before the recursive schema walker.
function boundedData(raw: unknown, depth = 0, budget = { nodes: 880 }): boolean {
  if (--budget.nodes < 0 || depth > 7) return false;
  if (typeof raw === 'string') return raw.length <= 120;
  if (typeof raw === 'number') return Number.isFinite(raw);
  if (!raw || typeof raw !== 'object') return false;
  const array = Array.isArray(raw);
  if (array && raw.length > 16) return false;
  const proto = Object.getPrototypeOf(raw);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return false;
  const keys = Reflect.ownKeys(raw);
  if (array ? keys.length !== raw.length + 1 : keys.length > 9) return false;
  for (const key of array ? Array.from({ length: raw.length }, (_, i) => String(i)) : keys) {
    if (typeof key !== 'string' || key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
    const d = Object.getOwnPropertyDescriptor(raw, key);
    if (!d || !d.enumerable || !Object.hasOwn(d, 'value') || !boundedData(d.value, depth + 1, budget)) return false;
  }
  return true;
}


// Lossless normalization of provider syntax, never a substitute for proof.
// It preserves the meaning of conditions and quantities, outcomes, names and layout.
type DataRecord = Record<string, unknown>;
const isRecord = (x: unknown): x is DataRecord => !!x && typeof x === 'object' && !Array.isArray(x);
const records = (x: unknown): DataRecord[] => Array.isArray(x) ? x.filter(isRecord) : [];

export function normalizeAiWorldProviderPlan(raw: unknown): unknown {
  try {
    if (!isRecord(raw) || !boundedData(raw)) return raw;
    const value = structuredClone(raw);
    const things = records(value.things);
    const entities = [...things, ...records(value.zones), ...records(value.forms)];
    const rules = records(value.rules);
    const slots: { record: DataRecord; key: string }[] = [];
    const add = (record: DataRecord, ...keys: string[]) => { for (const key of keys) slots.push({record,key}); };
    for (const e of entities) add(e,'id');
    for (const r of rules) {
      add(r,'thing','zone');
      for (const c of records(r.if)) add(c,'name');
      for (const e of records(r.then)) add(e,'name','to');
    }
    const used = new Set(slots.map(({record,key})=>record[key]).filter((v): v is string=>typeof v==='string' && counter(v)));
    if (!Object.hasOwn(value, 'forms')) {
      const byVisual = new Map<string, { id: string } & z.infer<typeof inlineForm>>();
      for (const r of rules) for (const action of records(r.then)) {
        if (action.act !== 'turn_it' && action.act !== 'turn_all') {
          if (!isRecord(action.to) || Object.keys(action.to).length !== 3 ||
              action.to.name !== '' || action.to.emoji !== '' || action.to.body !== '') return raw;
          action.to = '';
          continue;
        }
        const checked = inlineForm.safeParse(action.to);
        if (!checked.success) return raw;
        const { name, emoji, body } = checked.data;
        const signature = JSON.stringify([name, emoji, body]);
        let form = byVisual.get(signature);
        if (!form) {
          if (byVisual.size >= 8) return raw;
          let salt = 0, id: string;
          do {
            id = 'f' + createHash('sha256').update(JSON.stringify([signature, salt++])).digest('hex').slice(0,11);
          } while (used.has(id));
          used.add(id);
          form = { id, name, emoji, body };
          byVisual.set(signature, form);
        }
        action.to = form.id;
      }
      const forms = [...byVisual.values()];
      const priorIds = new Set(entities.map(e => e.id));
      const resolve = (entry: DataRecord, key: string) => {
        const ref = entry[key];
        const matches = forms.filter(f => f.name === ref);
        if (!matches.length) return true;
        if (matches.length !== 1 || priorIds.has(ref)) return false;
        entry[key] = matches[0].id;
        return true;
      };
      for (const r of rules) {
        if (!resolve(r, 'thing')) return raw;
        for (const c of records(r.if)) if ((c.check === 'some_left' || c.check === 'none_left') && !resolve(c, 'name')) return raw;
        for (const e of records(r.then)) if ((e.act === 'turn_all' || e.act === 'remove_all') && !resolve(e, 'name')) return raw;
      }
      value.forms = forms;
    }
    const aliases = new Map<string,string>();
    let next = 0;
    for (const {record,key} of slots) {
      const symbol = record[key];
      if (typeof symbol !== 'string' || symbol === '' || counter(symbol) ||
          symbol === 'constructor' || symbol === 'prototype' || !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(symbol)) continue;
      if (!aliases.has(symbol)) {
        let generated: string;
        do generated = 'aw' + next++; while (used.has(generated));
        used.add(generated);
        aliases.set(symbol,generated);
      }
      record[key] = aliases.get(symbol)!;
    }
    // For an integer object count k >= 0, k > 0 and k >= 1 say exactly
    // "some left". In this predicate (never a counter), == 0 is the wire
    // placeholder, not a comparison. Other thresholds are not interchangeable.
    for (const r of rules) for (const c of records(r.if)) {
      if (c.check === 'some_left' && ((c.op === '>' && c.n === 0) || (c.op === '>=' && c.n === 1))) {
        c.op = '==';
        c.n = 0;
      }
    }
    const actions = rules.flatMap(r=>records(r.then));
    for (const r of rules) for (const e of records(r.then)) {
      if ((r.event === 'touch' || r.event === 'thing_on_zone') &&
          (e.act === 'turn_it' || e.act === 'remove_it') && typeof r.thing === 'string' &&
          r.thing !== '' && e.name === r.thing && e.n === 0) {
        e.name = ''; // Repeats the actual event object; dropping it changes nothing.
      } else if (r.event === 'after_move' && e.act === 'turn_it' && typeof e.name === 'string' &&
          counter(e.name) && e.n === 0 && typeof e.to === 'string' && e.to !== e.name && counter(e.to)) {
        const target = e.name;
        const unique = things.filter(t=>t.id===target);
        const effects = records(r.then);
        const guarded = records(r.if).some(c=>c.check==='some_left' && c.name===target && c.op==='==' && c.n===0);
        if (unique.length === 1 && unique[0].count === 1 && Array.isArray(r.if) &&
            (guarded || r.if.length < 6) &&
            effects.filter(action=>action.act==='turn_it').length === 1 &&
            !effects.some(action=>action!==e && ['remove_all','turn_all'].includes(String(action.act)) && action.name===target) &&
            !records(value.forms).some(f=>f.id===target) &&
            !actions.some(action=>action!==e && ['turn_it','turn_all'].includes(String(action.act)) && action.to===target)) {
          e.act = 'turn_all'; // This kind can never occupy more than one cell.
          // An event on a missing object cannot repeat the caption or award an effect.
          if (!guarded) r.if.push({check:'some_left',name:target,op:'==',n:0});
        }
      }
    }
    // A caption is observable. For touch/enter the first allowed rule wins, so
    // even a silent empty rule can block a later effect on the same trigger.
    if (rules.some(r => Array.isArray(r.then) && r.then.length === 0)) {
      const parsed = planSchema.safeParse(value);
      if (parsed.success && !structural(parsed.data, true)) {
        const { main, rules: typed } = parsed.data;
        const inert = (r: Plan['rules'][number], i: number): boolean =>
          r.then.length === 0 && r.say === '' && i !== main &&
          !((r.event === 'touch' || r.event === 'enter') &&
            typed.slice(i + 1).some(later => later.then.length > 0 && later.event === r.event &&
              later.thing === r.thing && later.zone === r.zone));
        if (typed.every((r, i) => r.then.length > 0 || inert(r, i))) {
          value.rules = typed.filter((r, i) => !inert(r, i));
          value.main = main - typed.slice(0, main).filter(inert).length;
        }
      }
    }
    return value;
  } catch { return raw; }
}

function parse(raw: unknown): Plan | undefined {
  try {
    if (!boundedData(raw)) return;
    const p = planSchema.safeParse(raw);
    return p.success ? p.data : undefined;
  } catch { return undefined; }
}

function structural(p: Plan, allowEmpty = false): string | undefined {
  if (p.main === -1) return 'unsupported';
  // Only a moderated, event-local hint may omit effects. The compiler also
  // checks that it follows real actions and cannot shadow any of them.
  if (!allowEmpty && p.rules.some((r, i) => !r.then.length &&
      (i === p.main || !r.say.trim() || (r.event !== 'touch' && r.event !== 'enter')))) return 'schema';
  if (!p.things.length || !p.rules[p.main]) return 'main';
  if (p.things.reduce((n, t) => n + t.count, 0) > 14 || visuals(p).length > 24) return 'map-bounds';
  if (p.rules.reduce((n, r) => n + 1 + r.if.length + r.then.length, 0) > 64) return 'program-bounds';
  const all = new Map(visuals(p).map(e => [e.id, e]));
  if (all.size !== visuals(p).length) return 'duplicate-id';
  const things = new Set([...p.things, ...p.forms].map(e => e.id));
  const zones = new Set(p.zones.map(e => e.id));
  const counters = new Set(['step']);
  for (const r of p.rules) for (const a of r.then) if (a.act === 'add' || a.act === 'subtract' || a.act === 'set') counters.add(a.name);
  let wins = 0;
  for (const r of p.rules) {
    if ((r.event === 'touch' || r.event === 'thing_on_zone') ? !things.has(r.thing) : r.thing !== '') return 'event-thing';
    if ((r.event === 'enter' || r.event === 'thing_on_zone') ? !zones.has(r.zone) : r.zone !== '') return 'event-zone';
    for (const c of r.if) {
      if (c.check === 'counter') {
        if (!counters.has(c.name) || (c.name !== 'step' && c.n > 20)) return 'counter-condition';
      } else {
        if (c.op !== '==' || c.n !== 0) return 'condition-slots';
        if (c.check === 'hero_on_zone' ? !zones.has(c.name) : !things.has(c.name)) return 'condition-kind';
      }
    }
    for (const [i, a] of r.then.entries()) {
      if (a.act === 'add' || a.act === 'subtract' || a.act === 'set') {
        if (a.to || a.name === 'step' || !counter(a.name)) return 'counter-effect';
        if (a.act === 'set' ? a.n > 20 : a.n < 1 || a.n > 9) return 'counter-effect';
      } else {
        if (a.n !== 0) return 'effect-slots';
        if ((a.act === 'remove_it' || a.act === 'turn_it') && r.event !== 'touch' && r.event !== 'thing_on_zone')
          return 'effect-missing-thing';
        const hasName = a.act === 'turn_all' || a.act === 'remove_all';
        const hasTo = a.act === 'turn_all' || a.act === 'turn_it';
        if (hasName ? !things.has(a.name) : a.name !== '') return 'effect-kind';
        if (hasTo ? !things.has(a.to) : a.to !== '') return 'effect-target';
        if (hasTo) {
          const from = all.get(a.act === 'turn_it' ? r.thing : a.name);
          const to = all.get(a.to);
          if (!from || !to || JSON.stringify(descriptor(from)) === JSON.stringify(descriptor(to))) return 'invisible-transform';
        }
        if (a.act === 'win' || a.act === 'lose') {
          if (i !== r.then.length - 1) return 'terminal-not-final';
          if (a.act === 'win') wins++;
        }
      }
    }
  }
  if (wins !== 1) return 'game-win';
  const reachable = new Set(p.things.map(e => e.id));
  for (let n = 0; n < p.forms.length; n++) for (const r of p.rules) for (const a of r.then) {
    if (a.act === 'turn_it' && reachable.has(r.thing) || a.act === 'turn_all' && reachable.has(a.name)) reachable.add(a.to);
  }
  if (p.forms.some(e => !reachable.has(e.id))) return 'unused-form';
}

function program(p: Plan): Rules {
  return p.rules.map(r => ({
    when: r.event === 'touch' ? 'touch ' + r.thing : r.event === 'enter' ? 'enter ' + r.zone :
      r.event === 'thing_on_zone' ? r.thing + ' on ' + r.zone : 'auto',
    if: r.if.map(c => c.check === 'counter' ? c.name + c.op + c.n : c.check === 'hero_on_zone' ?
      'hero on ' + c.name : (c.check === 'none_left' ? 'no ' : 'any ') + c.name),
    do: r.then.map(a => {
      switch (a.act) {
        case 'add': return a.name + '+' + a.n;
        case 'subtract': return a.name + '-' + a.n;
        case 'set': return a.name + '=' + a.n;
        case 'remove_it': return 'remove it';
        case 'turn_it': return 'turn it ' + a.to;
        case 'turn_all': return 'turn all ' + a.name + ' ' + a.to;
        case 'remove_all': return 'remove all ' + a.name;
        default: return a.act;
      }
    }),
    ...(r.say ? { say: r.say } : {}),
  }));
}

const SIDE = 6;
const cells = Array.from({ length: SIDE * SIDE }, (_, i) => i);
const rows = (items: string[]) => Array.from({ length: SIDE }, (_, i) => items.slice(i * SIDE, (i + 1) * SIDE).join(''));
const delta = (a: number, b: number) => Math.abs(a % SIDE - b % SIDE) + Math.abs(Math.floor(a / SIDE) - Math.floor(b / SIDE));
const inner = (i: number) => i % SIDE > 0 && i % SIDE < SIDE - 1 && i >= SIDE && i < SIDE * (SIDE - 1);
function seeded(seed: number) {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let a = Math.imul(n ^ n >>> 15, n | 1);
    a ^= a + Math.imul(a ^ a >>> 7, a | 61);
    return ((a ^ a >>> 14) >>> 0) / 4294967296;
  };
}

function layout(p: Plan, kinds: AiWorld['kinds'], rules: Rules, seed: number): AiWorld | undefined {
  const rand = seeded(seed);
  const pick = <T>(a: readonly T[]): T | undefined => a.length ? a[Math.floor(rand() * a.length)] : undefined;
  const ground = cells.map(() => '.');
  const things = cells.map(() => '.');
  const open = cells.filter(i => delta(0, i) > 1);
  for (const z of p.zones) {
    const start = pick(open.filter(i => ground[i] === '.'));
    if (start === undefined) return;
    const footprint = [start];
    const char = kinds[z.id].char!;
    ground[start] = char;
    while (footprint.length < z.size) {
      const i = pick(open.filter(j => ground[j] === '.' && footprint.some(at => delta(at, j) === 1)));
      if (i === undefined) return;
      footprint.push(i);
      ground[i] = char;
    }
  }
  things[0] = '@';
  // Place crates first to give each space to push. They're never initially on a zone that fires for them.
  for (const t of [...p.things].sort((a, b) => Number(b.body === 'push') - Number(a.body === 'push'))) {
    const triggers = p.rules.filter(r => r.event === 'thing_on_zone' && r.thing === t.id).map(r => kinds[r.zone].char);
    for (let n = 0; n < t.count; n++) {
      const i = pick(open.filter(k => things[k] === '.' && (t.body !== 'push' || inner(k) && !triggers.includes(ground[k]))));
      if (i === undefined) return;
      things[i] = kinds[t.id].char!;
    }
  }
  return { title: p.title, goal: p.goal, hero: p.hero, kinds, ground: rows(ground), things: rows(things), rules, main: p.main };
}
const computeDeadline = (options?: Options) => Math.min(Date.now() + 780,
  options?.deadline !== undefined && Number.isFinite(options.deadline) ? options.deadline : Number.POSITIVE_INFINITY);

export function buildAiWorld(raw: unknown, options?: Options): AiWorldBuildResult {
  const deadline = computeDeadline(options);
  const p = parse(raw);
  if (!p) return fail('schema');
  const unsafe = structural(p);
  if (unsafe) return fail(unsafe);
  if (Date.now() >= deadline) return fail('exhausted');
  const rules = program(p);
  const kinds: AiWorld['kinds'] = Object.fromEntries(visuals(p).map((e, i) => [e.id, { ...descriptor(e), char: String.fromCharCode(97 + i) }]));
  const seed = Number.isSafeInteger(options?.seed) ? options!.seed! >>> 0 : 1;
  let reason = 'unsolvable';
  for (let i = 0; i < 18 && Date.now() < deadline; i++) {
    const world = layout(p, kinds, rules, (seed + i) * 7919);
    if (!world) continue;
    const candidate = compile(world);
    if ('err' in candidate) return fail('compile');
    const proof = prove(candidate, { deadline, maxStates: 6400, maxMoves: 42 });
    if (!proof.ok) { reason = proof.reason; continue; }
    if (proof.path.length < 2) { reason = 'instant-win'; continue; }
    if (Date.now() >= deadline) return fail('exhausted');
    return { ok: true, world, solution: proof.path, main: p.main };
  }
  return fail(Date.now() >= deadline ? 'exhausted' : reason);
}

function editNames(base: AiWorld) {
  const glyphs = new Map(Object.entries(base.kinds).map(([id, k]) => [k.char, id]));
  const counts = (layout: readonly string[]) => {
    const result = new Map<string, number>();
    for (const c of layout.join('')) {
      const id = glyphs.get(c);
      if (id) result.set(id, (result.get(id) ?? 0) + 1);
    }
    return result;
  };
  const t = counts(base.things), z = counts(base.ground);
  const things: Plan['things'] = [], zones: Plan['zones'] = [], forms: Plan['forms'] = [];
  for (const [id, k] of Object.entries(base.kinds)) {
    const entity = { id, name: k.name, emoji: k.emoji };
    const body = k.push ? 'push' : k.solid ? 'solid' : 'item';
    const count = t.get(id), size = z.get(id);
    if (count) things.push({ ...entity, count, body });
    else if (size) zones.push({ ...entity, size });
    else forms.push({ ...entity, body: k.solid ? 'solid' : 'item' });
  }
  return { title: base.title, hero: base.hero, things, zones, forms };
}

export function aiWorldEditContext(base: AiWorld) {
  return { ...editNames(base), goal: base.goal, priorRules: base.rules, main: base.main };
}

const semantic = (r: Rules) => JSON.stringify(r.filter(x => x.do.length).map(x => [x.when, x.if, x.do]));
const sorted = <T extends { id: string }>(entities: readonly T[]) =>
  [...entities].sort((a, b) => a.id.localeCompare(b.id));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function changedOnPath(a: CompiledWorld, b: CompiledWorld, path: string, deadline: number) {
  let x = a.start, y = b.start;
  const visible = (s: typeof x) => [s.hero, s.obj, s.end];
  for (const dir of path as Iterable<Direction>) {
    if (Date.now() >= deadline) return false;
    x = step(a, x, dir); y = step(b, y, dir);
    if (!same(visible(x), visible(y))) return true;
  }
  return false;
}

export function editAiWorld(raw: unknown, baseWorld: AiWorld, options?: Options): AiWorldBuildResult {
  const deadline = computeDeadline(options);
  const p = parse(raw);
  if (!p) return fail('schema');
  const unsafe = structural(p);
  if (unsafe) return fail(unsafe);
  if (Date.now() >= deadline) return fail('exhausted');
  const base = compile(baseWorld);
  if ('err' in base) return fail('base-world');
  const old = editNames(base.world);
  if (old.title !== p.title || old.hero.name !== p.hero.name || old.hero.emoji !== p.hero.emoji ||
      !same(sorted(p.things), sorted(old.things)) || !same(sorted(p.zones), sorted(old.zones)) ||
      !same(sorted(p.forms), sorted(old.forms))) return fail('layout-edit');
  const rules = program(p);
  if (semantic(base.world.rules) === semantic(rules)) return fail('no-edit');
  const world = { ...base.world, goal: p.goal, rules, main: p.main };
  const candidate = compile(world);
  if ('err' in candidate) return fail('compile');
  const proof = prove(candidate, { deadline, maxStates: 6400, maxMoves: 42 });
  if (!proof.ok) return fail(proof.reason);
  if (proof.path.length < 2) return fail('instant-win');
  if (Date.now() >= deadline) return fail('exhausted');
  // If the edited winning path doesn't distinguish versions, try the old one.
  if (!changedOnPath(base, candidate, proof.path, deadline)) {
    const prior = prove(base, { deadline, maxStates: 6400, maxMoves: 42 });
    if (!prior.ok || !changedOnPath(base, candidate, prior.path, deadline))
      return fail(Date.now() >= deadline ? 'exhausted' : 'edit-not-observable');
  }
  if (Date.now() >= deadline) return fail('exhausted');
  return { ok: true, world, solution: proof.path, main: p.main };
}
