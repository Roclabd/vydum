import { compile, step, type AiWorld, type CompiledWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { checkPlacementCausality } from './placement-causality.ts';

// A winning path does not prove that the player got the game they asked for.
// Narrative strings (title/goal/say) are not gameplay evidence.
export type AiWorldIntentReason = 'schema' | 'hero' | 'number' | 'negation' | 'zone' | 'condition' | 'order' | 'trigger' | 'effect-light' | 'item-motion' | 'effect-optional' | 'effect-unproven';
export type AiWorldIntentCheck =
  | { ok: true; checked: number; unresolved: number }
  | { ok: false; checked: number; unresolved: number; reason: AiWorldIntentReason };

type Entity = { id: string; name: string; group: 'thing' | 'zone' | 'form'; count: number; body?: string; emoji?: string };
type Condition = { check: string; name: string; op: string; n: number };
type Effect = { act: string; name: string; to: string; n: number };
type Rule = { event: string; thing: string; zone: string; if: Condition[]; then: Effect[] };
type Plan = { hero: string; entities: Entity[]; rules: Rule[] };

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const smallText = (v: unknown): v is string => typeof v === 'string' && v.length <= 512;
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const bounded = (v: unknown, limit: number): v is unknown[] => Array.isArray(v) && v.length <= limit;
const named = (v: unknown): v is Record<string, unknown> & { id: string; name: string } =>
  object(v) && smallText(v.id) && smallText(v.name);
function readPlan(raw: unknown): Plan | undefined {
  if (!object(raw) || !object(raw.hero) || !smallText(raw.hero.name) || !bounded(raw.rules, 64) ||
      !natural(raw.main) || raw.main >= raw.rules.length) return;
  const entities: Entity[] = [];
  for (const [field, group] of [['things', 'thing'], ['zones', 'zone'], ['forms', 'form']] as const) {
    const list = raw[field];
    if (!bounded(list, 32)) return;
    for (const entity of list) {
      if (!named(entity)) return;
      const count = group === 'thing' ? entity.count : 0;
      if (!natural(count)) return;
      entities.push({ id: entity.id, name: entity.name, group, count, ...(typeof entity.body==='string'?{body:entity.body}:{}), ...(typeof entity.emoji==='string'?{emoji:entity.emoji}:{}) });
    }
  }
  const rules: Rule[] = [];
  for (const item of raw.rules) {
    if (!object(item) || !smallText(item.event) || !smallText(item.thing) || !smallText(item.zone) ||
        !bounded(item.if, 16) || !bounded(item.then, 16)) return;
    const conditions: Condition[] = [], effects: Effect[] = [];
    for (const c of item.if) {
      if (!object(c) || !smallText(c.check) || !smallText(c.name) || !smallText(c.op) || !natural(c.n)) return;
      conditions.push({ check: c.check, name: c.name, op: c.op, n: c.n });
    }
    for (const f of item.then) {
      if (!object(f) || !smallText(f.act) || !smallText(f.name) || !smallText(f.to) || !natural(f.n)) return;
      effects.push({ act: f.act, name: f.name, to: f.to, n: f.n });
    }
    rules.push({ event: item.event, thing: item.thing, zone: item.zone, if: conditions, then: effects });
  }
  return { hero: raw.hero.name, entities, rules };
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
const lex = (s: string) => normalize(s).match(/[а-я]+|[0-9]+|[,;.!?]/gu) ?? [];
const cmp = (w: string) => {
  if (/^(?:лед|льд)(?:а|у|е|ом|ов|ы|ами)?$/u.test(w)) return 'лед';
  if (/^солн(?:ц|еч)/u.test(w)) return 'солнц';
  return w.replace(/(?:иями|ями|ами|ого|ему|ыми|ими|ая|яя|ое|ее|ую|юю|ый|ий|ые|ие|ых|их|ой|ей|ью|ям|ам|ом|ем|ов|ев|ах|ях|а|у|я|ю|ы|и|е|о|ь)$/u, '');
};
const same = (a: string, b: string) => a === b || cmp(a).length >= 2 && cmp(a) === cmp(b);
const qty = new Map<string, number>();
for (const [i, words] of [
  'один одна одно одну одного одной', 'два две двух двумя оба обе', 'три трех тремя', 'четыре четырех четырьмя',
  'пять пяти пятью', 'шесть шести шестью', 'семь семи семью', 'восемь восьми восемью', 'девять девяти девятью',
  'десять десяти', 'одиннадцать одиннадцати', 'двенадцать двенадцати', 'тринадцать тринадцати', 'четырнадцать четырнадцати',
  'пятнадцать пятнадцати', 'шестнадцать шестнадцати', 'семнадцать семнадцати', 'восемнадцать восемнадцати',
  'девятнадцать девятнадцати', 'двадцать двадцати',
].entries()) for (const word of words.split(' ')) qty.set(word, i + 1);
const quantity = (w = '') => /^\d{1,3}$/u.test(w) ? Number(w) : qty.get(w);
const letter = (w = '') => /^[а-я]+$/u.test(w);
const adj = (w = '') => /(?:ая|яя|ое|ее|ый|ий|ые|ие|ых|их|ого|ыми|ими|ую|юю|ому)$/u.test(w);
const stop = new Set(('и или а но в во на под около над у к из по за до от через перед с со для о об этом ' +
  'когда если пока то тогда сначала сперва потом затем после лишь только еще не нельзя сам сама само сами автоматически ' +
  'играй игра ходов ход хода шага шаг шагов раз секунды секунд минуту минут чтобы чтоб что будет можно нужно сможет дальше').split(' '));
const breakAt = (w = '') => !letter(w) || stop.has(w);
const neg = (w = '') => /^(?:не|нельзя|запрещено)$/u.test(w);
const collectWord = (w = '') => /^(?:собер|собир|собра|подбер|подбира|подобра|забер|возьм|бери|подним|набери)/u.test(w);
const touchWord = (w = '') => /^(?:косн|косни|дотрон|касани|прикоснов|нажм|нажим|нажати|трог|задев|заден)/u.test(w);
const resultWord = (w = '') => /^(?:откр(?!ытк|ыточ)|отопр|разблокир|распах|гас|погас|поту|светит|заж|загора|загор|включ|тает|раста|плав|замерз|расцве|вырас|прорас|появ|превра|крас(?:ит|ил|ишь|ят|им)|(?:по|рас)кра[сш])/u.test(w);
const intentional = (w = '') => /^(?:открой|открою|откроем|открыть|открывай|раскрась|покрась|крась|зажги|зажгу|зажечь|включи|включу|включить)$/u.test(w);
const self = (w = '') => /^(?:сам[аои]?|автоматически)$/u.test(w);
const units = /^(?:ход(?:а|ов)?|шаг(?:а|ов)?|раз(?:а|ов)?|секунд[а-я]*|минут[а-я]*)$/u;
const entityLike = (name: string, query: readonly string[]) => {
  const words = lex(name);
  return query.length > 0 && query.every(q => words.some(w => same(w, q)));
};
function inferTerm(words: string[], at: number): string[] {
  const w = words[at];
  if (breakAt(w) || !letter(w) || w.length < 3 || units.test(w) || touchWord(w) || collectWord(w) || resultWord(w)) return [];
  const group = [w];
  // Qualifiers preceding the noun belong to the same entity ("синие камни").
  for (let i = at + 1; i < at + 3 && adj(group.at(-1)) && !breakAt(words[i]) &&
      !touchWord(words[i]) && !collectWord(words[i]) && !resultWord(words[i]); i++) group.push(words[i]);
  return group;
}
function findUnique(entities: Entity[], term: string[]) {
  const hits = entities.filter(e => entityLike(e.name, term));
  return hits.length === 1 ? hits[0] : undefined;
}
function phraseHas(plan: Plan, words: string[], from: number, to: number) {
  const within = words.slice(Math.max(0, from), to);
  const hits = plan.entities.filter(e => e.group === 'thing' && lex(e.name).some(o =>
    o.length >= 3 && within.some(w => same(o, w))));
  return hits.length === 1 ? hits[0] : undefined;
}
type Action = { index: number; termEnd: number; term: string[]; entity?: Entity; count?: number; minimum?: boolean; type: 'collect' | 'touch' | 'result' };
function actionsOf(plan: Plan, words: string[]) {
  const actions: Action[] = [];
  const things = plan.entities.filter(e => e.group === 'thing' && e.count > 0);
  for (const [i, w] of words.entries()) {
    const type = collectWord(w) ? 'collect' : touchWord(w) ? 'touch' : resultWord(w) ? 'result' : undefined;
    if (!type) continue;
    let j = i + 1;
    if (['на', 'до', 'ровно', 'целых', 'всего'].includes(words[j])) j++;
    if (type !== 'result' && ['все', 'всех'].includes(words[j])) j++;
    const minimum = type === 'collect' && (words[j] === 'не' && ['меньше', 'менее'].includes(words[j + 1]) ||
      words[j] === 'хотя' && words[j + 1] === 'бы' || words[j] === 'минимум');
    if (minimum) j += words[j] === 'минимум' ? 1 : 2;
    const count = type === 'collect' ? quantity(words[j]) : undefined;
    if (count !== undefined) j++;
    const term = inferTerm(words, j);
    // For "лампа сама загорается" inspect the explicit subject, never a distant noun.
    const subject = type === 'result' && !intentional(w) ?
      phraseHas(plan, words, i - (self(words[i - 1]) || neg(words[i - 1]) ? 2 : 1), i) : undefined;
    actions.push({ type, index: i, termEnd: j + term.length, count, minimum, term, entity: subject ?? findUnique(things, term) });
  }
  return actions;
}

const optionalSecondGoal = /^(?:если|или|либо|иначе|можно|не|необязательн[а-я]*|бонус[а-я]*|желанию)$/u;
const explicitPairFinish = /^(?:[,.;] )?(?:(?:только|лишь) )?(?:затем|потом) (?:(?:дойди|доберись|иди) до|коснись|нажми) ([а-я]{2,24}(?: [а-я]{2,24}){0,2}?)(?:(?: ,)? (?:чтобы|чтоб) (выиграть|победить))?(?: [.!;] (без (?:любого|каждого) из них победы нет))?$/u;

function carriesBothPickups(tail: string[], finding: boolean) {
  if (tail.at(-1) === '.' || tail.at(-1) === '!') tail.pop();
  if (!finding && (!tail.length ||
      /^(?:, )?(?:затем|потом) (?:дойди|доберись|иди|коснись|нажми|открой) [а-я ]+$/u.test(tail.join(' ')) &&
      !tail.some(w=>optionalSecondGoal.test(w)))) return true;
  const finish = explicitPairFinish.exec(tail.join(' '));
  if (!finish || finish[1].split(' ').some(w=>w==='и'||optionalSecondGoal.test(w)||breakAt(w))) return false;
  return finding ? !!finish[3] : !!(finish[2]||finish[3]);
}

function firstCountedFind(plan: Plan, words: string[]): Action | undefined {
  if (words[0]!=='найди') return;
  const count=quantity(words[1]), term=inferTerm(words,2);
  if (!count || !term.length) return;
  const entity=findUnique(plan.entities.filter(e=>e.group==='thing'&&e.count>0),term);
  return {type:'collect',index:0,termEnd:2+term.length,term,count,entity};
}

// "Собери две звезды и три монеты" shares a verb, not a counter or an
// order. Only expand an unambiguous imperative for the pickup checks: the
// next noun could instead be a subject ("и три лампы загорятся").
function secondPickup(plan: Plan, words: string[], first?: Action): Action | 'number' | undefined {
  const finding = words[0]==='найди';
  if (!first?.count || !first.term.length || first.index !== 0 ||
      !/^(?:собери|подбери|возьми|найди)$/u.test(words[0]) || !quantity(words[1])) return;
  const and = first.termEnd;
  if (words[and] !== 'и') return;
  const repeated = words[and + 1] === words[0];
  const at = and + (repeated ? 2 : 1);
  const count = quantity(words[at]);
  if (!count) return;
  const term = inferTerm(words, at + 1), termEnd = at + 1 + term.length;
  if (!term.length) return;
  if (!carriesBothPickups(words.slice(termEnd),finding)) return;
  const things = plan.entities.filter(e => e.group === 'thing' && e.count > 0);
  const entity = findUnique(things, term);
  // Finding is not necessarily picking up. Only add these requests if the
  // model itself made both discoveries into individual collectible contacts.
  const consumesOnTouch = (id: string) => plan.rules.some(r=>r.event==='touch'&&r.thing===id&&
    r.then.some(e=>e.act==='remove_it'||e.act==='turn_it'&&e.to!==id));
  if (finding && (!first.entity || !entity || !consumesOnTouch(first.entity.id) || !consumesOnTouch(entity.id))) return;
  // An unknown inflection alone proves nothing. On a removal-only board,
  // even counting every piece (including the finish) may be insufficient.
  if (!!entity !== !!first.entity && !same(first.term.at(-1)!, term.at(-1)!) &&
      plan.rules.every(r => r.then.every(e => ['remove_it', 'win', 'lose'].includes(e.act))) &&
      things.reduce((n, t) => n + t.count, 0) < first.count + count) return 'number';
  if (entity && entity.id === first.entity?.id) return;
  return { type: 'collect', index: repeated ? and + 1 : first.index, term, termEnd, count, entity };
}

const changes = (r: Rule, id: string) => r.then.some(e =>
  (e.act === 'remove_it' || e.act === 'turn_it' && e.to !== id) && r.thing === id ||
  (e.act === 'remove_all' || e.act === 'turn_all' && e.to !== id) && e.name === id);
const isLighting = (word:string) => /^(?:загорается|загорится|зажигается|зажжется|включается|включится)$/u.test(word);
function showsNamedLight(plan:Plan, original:Entity, r:Rule) {
  const effects = r.then.filter(e =>
    (e.act==='turn_it'||e.act==='remove_it')&&r.thing===original.id ||
    (e.act==='turn_all'||e.act==='remove_all')&&e.name===original.id);
  if(!effects.length)return false;
  const noun=lex(original.name).at(-1);
  return !!noun&&effects.every(e=>{
    if(e.act!=='turn_it'&&e.act!=='turn_all')return false;
    const next=plan.entities.find(k=>k.id===e.to);
    if(!next||next.id===original.id||!entityLike(next.name,[noun])||
      next.emoji?.replaceAll('\uFE0F','') === original.emoji?.replaceAll('\uFE0F',''))return false;
    const name=lex(next.name).join(' ');
    if (/(?:^| )(?:не|разбит[а-я]*|сломан[а-я]*|потух[а-я]*|погасш[а-я]*|выключенн[а-я]*|мертв[а-я]*|разрушенн[а-я]*)($| )/u.test(name)) return false;
    const litName=/(?:^| )(?:горящ[а-я]*|светящ[а-я]*|зажженн[а-я]*|включенн[а-я]*|ярк[а-я]*|светл[а-я]*|горит|светится|сияет|включилась|включился|загорелась|загорелся)(?: |$)/u.test(name);
    const litGlyph=!!next.emoji&&next.emoji!==original.emoji&&/^(?:💡|🔆|🔦|🕯|🏮|🔥|✨|🌟|⚡)\uFE0F?$/u.test(next.emoji);
    const indicatorGlyph=/^(?:🟢|🟡|🟨)\uFE0F?$/u.test(next.emoji??'') &&
      next.emoji!==original.emoji && /(?:маяк|ламп|фонар|сигнал|индикатор)/u.test(normalize(original.name));
    return litName||litGlyph||indicatorGlyph;
  });
}
// One whole explicit collection clause and a named automatic lighting result.
// Do not infer this from themes, alternatives, a bare effect verb or opening.
function collectLightPattern(initial: string, finish: string | null, beforeWin: string, join = 'и|тогда|(?:только |лишь )?после этого') {
  return new RegExp(
    '^((?:собери|подбери) [^,.;!?]+)' + initial + '(?:' + join + ') ' +
    '([а-я]{3,24}(?: [а-я]{3,24})?) (?:сам[аои]?|автоматически) ' +
    '(загорится|загорается|зажигается|зажжется|включится|включается)' +
    (finish === null ? '' : '(?:' + finish + '(?:потом |затем )?коснись [а-я]{3,24}(?: [а-я]{3,24})?' +
      beforeWin + '(?:чтобы|чтоб) выиграть)?') + '$', 'u');
}
const explicitCollectLight = collectLightPattern('[,.;] ', '\\. ', ' ');
// Only the same complete imperative + «и … сам включится» can omit its comma
// for the intent proof. The first prompt hint also handles a separately stated finish.
const dictatedCollectLightProof = collectLightPattern(' ', null, '', 'и');
const dictatedCollectLightHint = collectLightPattern('[,.;]? ', '[,.;]? ', ',? ');

function collectLightPhrase(text: string, pattern = explicitCollectLight) {
  const idea=text.trim().replace(/ +/gu,' ').replace(/[.!]$/u,'')
    .replace(/^(?:я *(?:[—–:-] *)?|(?:мой )?герой *[—–:-] *)[а-я -]{3,30}[.!] +/u,'');
  return pattern.exec(idea);
}

// A named automatic change is not by itself a request to end the game.
// Require an explicit victory clause and immediate timing; a later instruction
// to touch the lit object stays outside this grammar.
const instantLightPattern = new RegExp(
  '^((?:собери|подбери|(?:я )?хочу (?:собрать|подобрать)) [^,.;!?]+)[,.;]? (?:и|тогда|чтобы) ' +
  '([а-я]{3,24}(?: [а-я]{3,24})??) ' +
  '((?:(?:сразу|сам[аои]?|автоматически) ){0,2}' +
  '(?:загорится|загорается|зажигается|зажжется|включится|включается|зажегся|зажглась|загорел[ао]сь|загорелся|включил[ао]сь|включился)' +
  '(?: (?:сам[аои]?|автоматически))?)(?:[,.;] |,? и )' +
  '((?:(?:в (?:этот|тот) же ход|сразу|тут же|немедленно) )?' +
  '(?:(?:я )?(?:сразу )?(?:выигрываю|побеждаю|выиграю|побежу)|победа(?: сразу)?|игра (?:закончится|закончилась|заканчивается) победой))$', 'u');
function immediateCollectLight(text: string) {
  const match = collectLightPhrase(text, instantLightPattern);
  if (!match || !lex(match[3]).some(self)) return;
  if (/(?:^| )(?:в (?:этот|тот) же ход|сразу|тут же|немедленно)(?: |$)/u.test(match[3]+' '+match[4])) return match;
}

export function aiWorldCollectLightHint(text: string) {
  const clean=normalize(text), immediate=immediateCollectLight(clean);
  const match=immediate ?? collectLightPhrase(clean, dictatedCollectLightHint);
  if(!match)return '';
  const before=lex(match[1]), target=lex(match[2]);
  const [pickup,...others]=actionsOf({hero:'',entities:[],rules:[]},before);
  if(others.length||pickup?.type!=='collect'||!pickup.count||pickup.termEnd!==before.length||
      inferTerm(target,0).length!==target.length||!pickup.term.length||
      [...pickup.term,...target].some(w=>neg(w)||/^(?:либо|она|оно|они|этот|другой|другая)$/u.test(w))||
      same(pickup.term.at(-1)!,target.at(-1)!))return '';
  return '\nПри автоматическом включении после сбора меняй именно названную цель. ' +
    'После выполнения исходного количественного условия задай after_move с этим if и turn_all цели. ' +
    'В to сохрани её название, добавь «горит» или «включён» и поставь другой светящийся значок; не убирай цель через remove_all. ' +
    'Не требуй дополнительного касания для включения.' +
    (immediate ? ' Победа нужна в тот же ход: добавь win сразу после turn_all без отдельного касания.' : '');
}

function namedCollectLight(text: string, plan: Plan) {
  const immediate=immediateCollectLight(text);
  const match=immediate ?? collectLightPhrase(text) ?? collectLightPhrase(text, dictatedCollectLightProof);
  if(!match)return;
  const before=lex(match[1]), [pickup,...others]=actionsOf(plan,before);
  if(others.length||pickup?.type!=='collect'||pickup.count===undefined||pickup.count<1||
      pickup.termEnd!==before.length||!pickup.entity)return;
  const name=lex(match[2]), noun=inferTerm(name,0);
  if(noun.length!==name.length||name.some(w=>neg(w)||/^(?:либо|она|оно|они|этот|другой|другая)$/u.test(w)))return;
  const target=findUnique(plan.entities.filter(e=>e.group==='thing'),name);
  if(target&&target.id!==pickup.entity.id)return {pickup,target,immediate:immediate && {piece:pickup.entity.id,count:pickup.count}};
}

function checkCollectLight(plan: Plan, spec: NonNullable<ReturnType<typeof namedCollectLight>>, evidence?: Evidence) {
  const {pickup,target}=spec;
  const rules=plan.rules.filter(r=>changes(r,target.id));
  if(!rules.length||rules.some(r=>!showsNamedLight(plan,target,r)))return 'effect-light' as const;
  if(rules.some(r=>r.event!=='after_move'))return 'trigger' as const;
  if(rules.some(r=>!afterResource(plan,r,pickup)))return 'condition' as const;
  if(!evidence)return;
  const g=compile(evidence.world);
  if('err' in g)return 'effect-light' as const;
  const forms=new Set(rules.flatMap(r=>r.then.filter(e=>e.act==='turn_all'&&e.name===target.id).map(e=>e.to)));
  const origins=g.start.obj.filter(([id])=>id===target.id);
  if(!origins.length||g.K[target.id]?.push)return 'effect-light' as const;
  const picked=new Set<number>();
  let state=g.start;
  for(const d of evidence.solution as Iterable<Direction>){
    const next=step(g,state,d);
    const changed=origins.filter(([,p])=>!next.obj.some(([id,at])=>id===target.id&&p===at));
    if(spec.immediate){
      // Check the actual move, not the shape of the model's rules: a second
      // automatic rule can end the game just as well as an inline win.
      const {piece,count}=spec.immediate;
      if(next.hero!==state.hero && state.obj.some(([id,p])=>id===piece&&p===next.hero) &&
          !next.obj.some(([id,p])=>id===piece&&p===next.hero)) picked.add(next.hero);
      const ready=picked.size===count;
      if((changed.length>0)!==ready || (next.end==='win')!==ready)return 'trigger' as const;
    }
    if(changed.length){
      if(changed.some(([,p])=>!next.obj.some(([id,at])=>forms.has(id)&&p===at)))return 'effect-light' as const;
      return;
    }
    state=next;
  }
  return 'effect-light' as const;
}
// Explicit personal/imperative counted action: “Я фея, зажигаю четыре
// звёздочки” or “Зажги четыре звёздочки”. Leave other clauses untouched.
function namedDirectLight(text: string, plan: Plan) {
  const match=/^(?:я *(?:[—–:-] *)?[а-я]{3,24}(?: [а-я]{3,24})?, (?:я )?зажигаю|зажги|зажигай) ([а-я]+|[0-9]{1,2}) ([а-я]{3,24}(?: [а-я]{3,24})?)[.!]?$/u.exec(text.trim().replace(/ +/gu,' '));
  if(!match)return;
  const count=quantity(match[1]), name=lex(match[2]), noun=inferTerm(name,0);
  if(!count||noun.length!==name.length||name.some(w=>neg(w)||/^(?:либо|она|оно|они|этот|другой|другая)$/u.test(w)))return;
  const target=findUnique(plan.entities.filter(e=>e.group==='thing'),name);
  if(target)return {target,count};
}
function checkDirectLight(plan: Plan, {target,count}: NonNullable<ReturnType<typeof namedDirectLight>>, evidence?: Evidence) {
  const rules=plan.rules.filter(r=>changes(r,target.id));
  if(!rules.length||rules.some(r=>!showsNamedLight(plan,target,r)))return 'effect-light' as const;
  if(target.count<count)return 'number' as const;
  if(!evidence)return;
  const g=compile(evidence.world);
  if('err' in g||g.K[target.id]?.push)return 'effect-light' as const;
  const forms=new Set(rules.flatMap(r=>r.then.filter(e=>
    e.act==='turn_it'&&r.thing===target.id||e.act==='turn_all'&&e.name===target.id).map(e=>e.to)));
  const origins=g.start.obj.filter(([id])=>id===target.id);
  let state=g.start;
  for(const d of evidence.solution as Iterable<Direction>){
    state=step(g,state,d);
    if(origins.some(([,p])=>!state.obj.some(([id,at])=>at===p&&(id===target.id||forms.has(id)))))return 'effect-light' as const;
  }
  return origins.filter(([,p])=>state.obj.some(([id,at])=>at===p&&forms.has(id))).length===count ?
    undefined : 'number' as const;
}
const consumesOne = (r: Rule, id: string) => r.event === 'touch' && r.thing === id &&
  r.then.some(e => e.act === 'remove_it' || e.act === 'turn_it' && e.to !== id) &&
  !r.then.some(e => (e.act === 'remove_all' || e.act === 'turn_all') && e.name === id);
const triggers = (plan: Plan, action: Action) => {
  const id = action.entity?.id;
  if (!id) return [];
  if (action.type === 'result') return plan.rules.filter(r => changes(r, id));
  return plan.rules.filter(r => r.event === 'touch' && r.thing === id &&
    r.then.some(e => e.act !== 'lose') && !r.then.some(e => e.act === 'lose'));
};
const beginsAt = (c: Condition, n: number) =>
  (c.op === '>=' || c.op === '==') && c.n === n || c.op === '>' && c.n === n - 1;
// A full, unambiguous placement clause can name two different actors:
// the pushed thing and the affected thing. Do not treat either as the hero.
function placementConsequence(text:string) {
  const withoutHero=text.replace(/^(?:я(?: *[—–:-] *| +)|(?:мой +)?герой *[—–:-] *)[а-я -]{3,30}[.!] +(?![.!])/u,'')
    .trim().replace(/[.!]$/u,'');
  const end=/[.!] +(?:(?:затем|потом|после этого) +)?(?:коснись|дотронься до|добеги до|дойди до) [а-я]{3,24}(?: [а-я]{3,24}){0,2}?(?:(?:,? (?:чтобы|чтоб) выиграть)|(?: за ([а-я]{3,24}(?: [а-я]{3,24}){0,2})))$/u.exec(withoutHero);
  const idea=end ? withoutHero.slice(0,end.index) : withoutHero;
  const move='(?:толкни|дотолкай|подвинь|передвинь|перемести|закати|толкну|дотолкаю|подвину|передвину|перемещу|закачу)';
  const named='([а-я]{3,24}(?: +[а-я]{3,24}){0,2}?)';
  const reaction='(?:сам[аои]? +|автоматически +)?(загорится|загорается|зажигается|зажжется|включается|включится|погаснет|гаснет|откроется|открывается|распахнется|закроется|закрывается|разблокируется|растает|тает)';
  const state=named+' +'+reaction+'(?: +сам[аои]?| +автоматически)?';
  const place=move+' +'+named+' +(в|на) +'+named;
  const forward=new RegExp('^(?:сначала +)?'+place+'[,.;] +(?:и +)?(?:(?:тогда|затем|после этого|только тогда) +)'+state+'$','u');
  const temporal=new RegExp('^(?:когда|как только|только когда) +(?:я +)?'+place+', +(?:тогда +)?'+state+'$','u');
  const reverse=new RegExp('^'+state+', +(?:когда|как только|только когда) +(?:я +)?'+place+'$','u');
  const match=forward.exec(idea)??temporal.exec(idea), backwards=match?null:reverse.exec(idea);
  if(!match&&!backwards)return;
  const names=(match?[match[1],match[3],match[4]]:[backwards![3],backwards![5],backwards![1]]).map(lex);
  if(names.some(n=>n.length===0||n.some(w=>breakAt(w)||/^(?:либо|туда|это|другой|близко|внутрь|герой|игрок)$/u.test(w))))return;
  const access = end?.[1] && lex(end[1]);
  const finish = !!end && (!access || access.length === names[2].length && access.every(q => names[2].some(w=>same(q,w))));
  return {moved:names[0],zone:names[1],affected:names[2],light:isLighting(match?match[5]:backwards![2]),finish};
}

function placementFailure(plan:Plan,spec:NonNullable<ReturnType<typeof placementConsequence>>):'zone'|'effect-light'|undefined {
  const items=plan.entities.filter(e=>e.group==='thing');
  const moved=findUnique(items,spec.moved), affected=findUnique(items,spec.affected);
  const zone=findUnique(plan.entities.filter(e=>e.group==='zone'),spec.zone);
  if(!moved || moved.body!=='push' || !affected || !zone)return 'zone';
  const onZone=(r:Rule)=>r.event==='thing_on_zone'&&r.thing===moved.id&&r.zone===zone.id;
  const mapped=plan.rules.filter(r=>changes(r,affected.id));
  if(!mapped.length)return spec.light?'effect-light':'zone';
  if(!mapped.every(r=>onZone(r) || r.event==='after_move'&&r.if.some(c=>{
    if(c.check!=='counter'||c.name==='step'||!beginsAt(c,1))return false;
    const writers=plan.rules.flatMap(a=>a.then.filter(e=>e.name===c.name&&
      (e.act==='add'||e.act==='subtract'||e.act==='set')).map(e=>({a,e})));
    return writers.length>0&&writers.every(({a,e})=>onZone(a)&&e.n===1&&(e.act==='add'||e.act==='set'));
  })))return 'zone';
  if(spec.light&&mapped.some(r=>!showsNamedLight(plan,affected,r)))return 'effect-light';
}
function afterResource(plan: Plan, r: Rule, first: Action) {
  const use = first.entity;
  if (!use) return false;
  const amount = first.count;
  const removers = plan.rules.filter(a => changes(a, use.id));
  if (r.if.some(c => c.check === 'none_left' && c.name === use.id) &&
      (amount === undefined || use.count === amount || first.minimum && use.count > amount) && removers.length &&
      (first.type === 'result' || removers.every(a => consumesOne(a, use.id)))) return true;
  return r.if.some(c => {
    if (c.check !== 'counter' || !c.name || c.name === 'step') return false;
    const writers = plan.rules.flatMap(a => a.then.filter(e =>
      e.name === c.name && (e.act === 'add' || e.act === 'set') && e.n > 0).map(e => ({ a, e })));
    if (!writers.length || writers.some(({ a }) => a.event !== 'touch' || a.thing !== use.id)) return false;
    if (amount === undefined) return beginsAt(c, 1) && writers.every(({ e }) => e.n === 1);
    // Amount attaches to distinct objects, not to repeated hits on a reusable object.
    const threshold = c.op === '>' ? c.n + 1 : c.op === '>=' || c.op === '==' ? c.n : -1;
    return (first.minimum ? threshold >= amount : threshold === amount) && writers.every(({ a, e }) =>
      (e.act === 'add' && e.n === 1 || amount === 1 && e.act === 'set' && e.n === 1) && consumesOne(a, use.id));
  });
}

const punctuation = (w = '') => /^[,.!?;]$/u.test(w);
const sameSide = (words: string[], a: number, b: number) =>
  !words.slice(Math.min(a, b) + 1, Math.max(a, b)).some(w => punctuation(w) && w !== ',');
const within = (actions: Action[], from: number, to: number) => actions.filter(a => a.index >= from && a.index < to);
const closeActions = (actions: Action[], words: string[], i: number) =>
  within(actions, i - 9, i + 10).filter(a => sameSide(words, a.index, i));

function anaphoricOrder(plan: Plan, words: string[], actions: Action[], after: number, only: boolean) {
  const boundary = after - (only ? 2 : 1);
  // The emphatic cue can start the next sentence; unqualified "после этого"
  // is often just narration. Keep its existing in-sentence use, not a new hard rule.
  if (!punctuation(words[boundary]) || !only && words[boundary] !== ',') return;
  let start = boundary - 1;
  while (start >= 0 && (!punctuation(words[start]) || words[start] === ',')) start--;
  const prior = within(actions, start + 1, boundary);
  if (prior.length !== 1) return;
  const [first] = prior;
  const subject = words.slice(start + 1, first.index);
  const explicitActor = subject.length === 1 && /^(?:я|мы|ты|он|она|они|игрок|герой|персонаж)$/u.test(subject[0]);
  // Require a complete simple antecedent ("Собери три ключа"), not one action
  // buried in another condition, a list or a broken/empty clause.
  if (!first.entity || first.type === 'result' || first.termEnd !== boundary) return;
  if (first.type === 'collect' && first.count === undefined &&
      (first.entity.count !== 1 || words.slice(first.index + 1, boundary).some(w => w === 'все' || w === 'всех'))) return;
  if (subject.length && !explicitActor &&
      (subject.length > 3 || subject.some(w => breakAt(w) || neg(w)) || !entityLike(plan.hero, subject))) return;
  let end = after + 2;
  while (end < words.length && !punctuation(words[end])) end++;
  const following = within(actions, after + 2, end);
  if (following.length !== 1) return;
  const [second] = following;
  if (second.type !== 'result' || !second.entity) return;
  const resultSubject = words.slice(after + 2, second.index).filter(w => !self(w));
  if (resultSubject.length && (intentional(words[second.index]) || !entityLike(second.entity.name, resultSubject))) return;
  if (words.slice(second.index + 1, end).some(w => /^(?:и|или|либо|ни|иначе|но|а|пока|если|когда|как|после|не|нельзя)$/u.test(w))) return;
  return { first, second };
}

// A direct choice ("я — ...", "герой: ...", "играю за ...") overrides narration.
function requestedHero(text: string) {
  const hit = /(?:^|[.!?;]\s*)(?:(?:я|(?:мой\s+)?герой)\s*[-–—:]\s*|(?:я\s+)?играю\s+за\s+|я\s+хочу\s+быть\s+)([а-я][а-я –-]*)/u.exec(text);
  if (!hit) return [];
  const words = lex(hit[1]), term = inferTerm(words, 0);
  return term.length ? [term.at(-1)!] : [];
}

// Nominative actor labels only. This small lexicon avoids guessing parts of
// speech from a suffix ("вдруг подбирает …") or conflating player and NPC.
const actorRoles = new Map<string, string>();
for (const words of [
  'сова совушка совенок', 'заяц зайчик зайка зайчонок', 'кролик крольчонок', 'кот кошка котик котенок',
  'лиса лис лисица лисенок лисичка', 'барсук барсучонок', 'выдра выдренок', 'енот енотик енотенок',
  'еж ежик ежонок', 'ворона вороненок', 'ворон', 'белка бельчонок белочка',
  'волк волчица волчонок', 'медведь медведица медвежонок', 'пес собака щенок',
  'бобр бобер бобренок', 'жаба жабенок', 'лягушка лягушонок', 'мышь мышка мышонок',
  'пингвин пингвиненок', 'дракон дракоша дракончик', 'робот роботик',
]) {
  const [head, ...aliases] = words.split(' ');
  for (const word of [head, ...aliases]) actorRoles.set(word, head);
}
const worldTransition = /^(?:открывается|откроется|распахивается|распахнется|загорается|загорится|гаснет|погаснет|тает|растает|замерзает|замерзнет|расцветает|расцветет|появляется|появится)$/u;

function soleCollectingActor(text: string, words: string[], actions: Action[]) {
  const plain = text.trim();
  const lead = /^([а-я]+)\s+(?:собирает|подбирает)\s+/u.exec(plain);
  const role = lead && actorRoles.get(lead[1]);
  if (!role || /[^а-я0-9\s,.!?;-]/u.test(plain)) return;
  const mark = words.findIndex(punctuation);
  const end = mark < 0 ? words.length : mark;
  const initial = within(actions, 0, end);
  if (initial.length !== 1 || initial[0].index !== 1 || !initial[0].term.length || initial[0].termEnd !== end) return;
  // The nearest reading of one character gathering the item is the hero. A
  // competing character/command or "помоги", "игра про" doesn't entail that.
  if (end === words.length || end === words.length - 1 && /^[.!]$/u.test(words[end])) return role;
  if (words[end] === '?' || !/^(?:только|лишь)$/u.test(words[end + 1]) ||
      words[end + 2] !== 'после' || words[end + 3] !== 'этого') return;
  const next = end + 4;
  const hasStop = /^[.!]$/u.test(words.at(-1) ?? '');
  const finish = words.length - (hasStop ? 1 : 0);
  const tail = words.slice(next, finish);
  if (!tail.length || tail.some(w => punctuation(w) || actorRoles.has(w) ||
      /^(?:я|он|она|оно|они|ты|вы|мы|игрок|герой|персонаж|помоги|или|но|а|если|когда|чтобы)$/u.test(w))) return;
  const following = within(actions, next, finish);
  if (following.length === 1 && following[0].type === 'result' &&
      worldTransition.test(words[following[0].index]) &&
      [words[following[0].index - 1], words[following[0].index + 1]].some(self)) return role;
}

type CountGoal = { entity: Entity; count: number };
type Evidence = { world: AiWorld; solution: string; deadline?: number };

// Plan-only callers have no board. Recognize the simple, deterministic pickup ->
// guarded transformation(s) -> finish vocabulary only. A side reward is not a
// finish, and a valid producer does not excuse a different, cheaper producer.
function earlyRuleWin(plan: Plan, { entity, count }: CountGoal): boolean {
  const touch = plan.rules.filter(r => r.event === 'touch' && r.thing === entity.id);
  if (touch.length > 1 || touch.some(r => r.if.length || !consumesOne(r, entity.id)) ||
      plan.rules.some(r => changes(r, entity.id) && r !== touch[0] || r.then.some(e =>
        (e.act === 'turn_it' || e.act === 'turn_all') && e.to === entity.id))) return false;
  const rates = new Map<string, number>();
  for (const e of touch[0]?.then ?? []) if (e.act === 'add')
    rates.set(e.name, (rates.get(e.name) ?? 0) + e.n);
  for (const r of plan.rules) for (const e of r.then) if (e.act === 'set' || e.act === 'subtract' ||
      e.act === 'add' && r !== touch[0]) rates.delete(e.name);
  const things = plan.entities.filter(e => e.group === 'thing').map(e => e.id);
  for (let k = 0; k < count; k++) {
    const present = new Set(things);
    const enabled = (c: Condition) => {
      if (c.check === 'some_left') return present.has(c.name);
      if (c.check === 'none_left' && c.name === entity.id) return false;
      const rate = rates.get(c.name);
      if (c.check !== 'counter' || rate === undefined || c.name === 'step') return;
      const v = Math.min(20, k * rate);
      switch (c.op) {
        case '>=': return v >= c.n;
        case '>': return v > c.n;
        case '==': return v === c.n;
        case '<=': return v <= c.n;
        case '<': return v < c.n;
      }
    };
    let size;
    do {
      size = present.size;
      for (const [i, r] of plan.rules.entries()) {
        if (r.event === 'touch') {
          if (!present.has(r.thing) || r.thing === entity.id && k + 1 >= count) continue;
          if (plan.rules.slice(0, i).some(a => a.event === 'touch' && a.thing === r.thing &&
              a.if.every(c => enabled(c) !== false))) continue;
        } else if (r.event !== 'after_move') continue;
        if (!r.if.every(enabled) || r.then.some(e => e.act === 'lose')) continue;
        for (const e of r.then) {
          if (e.act === 'win') return true;
          if (e.act === 'turn_it' || e.act === 'turn_all' && present.has(e.name)) present.add(e.to);
        }
      }
    } while (present.size > size);
  }
  return false;
}

// Only an actual winning trace is a counterexample on a built map. Each original
// stationary piece can be picked up at most once; counting even an attempted
// contact is an upper bound, including when a single effect clears every piece.
export function winsBeforeOriginalContacts(game: CompiledWorld, path: string,
  {id,count,startingCount,pickupOnly}: {id:string;count:number;startingCount:number;pickupOnly?:boolean}, budget: { left: number }) {
  const cells = game.start.obj.filter(([kind]) => kind === id).map(([, p]) => p);
  if (cells.length !== startingCount || game.K[id]?.push || game.rules.some(r =>
    r.when.t === 'on' && r.when.k === id || r.do.some(a =>
      a.t === 'it' && a.k === id || a.t === 'all' && a.to === id))) return;
  // Stationary original pieces that only disappear on individual contact,
  // with none left required to win, need no share of the search budget.
  if (cells.length >= count && game.rules.every(r =>
    !r.do.some(a => a.t === 'rm' && a.k === id || a.t === 'all' && a.from === id) &&
    (!r.do.some(a => a.t === 'win') || r.if.some(c => c.t === 'no' && c.k === id)))) return false;
  const bits = new Map(cells.map((cell, i) => [cell, 1 << i]));
  const delta = { U: -game.w, D: game.w, L: -1, R: 1 };
  const start = { state: game.start, mask: 0, needed: count };
  const move = ({ state, mask, needed }: typeof start, d: Direction) => {
    const at = state.hero + delta[d];
    const wraps = d === 'L' && state.hero % game.w === 0 || d === 'R' && at % game.w === 0;
    const bit = wraps ? undefined : bits.get(at);
    let next: typeof state | undefined;
    if (bit && !(mask & bit) && state.obj.some(([k, p]) => k === id && p === at)) {
      // The narrow old-counter edit case counts entering and consuming the
      // distinct original piece; merely touching a decoration is not pickup.
      if (pickupOnly) next = step(game, state, d);
      if (!next || next.hero===at && !next.obj.some(([k,p])=>k===id && p===at)) {
        if (needed === 1) return;
        needed--;
        mask |= bit;
      }
    }
    return { state: next ?? step(game, state, d), mask, needed };
  };
  // Always check the solver's witness, even if it is longer than the optional
  // search below. A shortest win may still hide a longer bypass.
  let current: typeof start | undefined = start;
  for (const d of path as Iterable<Direction>) {
    current = move(current, d);
    if (!current || current.state.end) break;
  }
  if (current?.state.end === 'win') return true;
  const queue = [start], seen = new Set([game.key(start.state) + '|0']);
  // A fixed shared state budget makes the result independent of server load.
  // Exhaustion is unknown, never evidence for accepting or rejecting a path.
  for (let i = 0; i < queue.length; i++) {
    if (budget.left-- <= 0) return;
    for (const d of ['U', 'D', 'L', 'R'] as const) {
      const next = move(queue[i], d);
      if (!next) continue;
      if (next.state.end === 'win') return true;
      if (next.state.end) continue;
      const key = game.key(next.state) + '|' + next.mask;
      if (!seen.has(key)) { seen.add(key); queue.push(next); }
    }
  }
  return false;
}

function statedActorRole(name: string) {
  const words = lex(name);
  const roles = words.flatMap((w, index) => {
    const role = actorRoles.get(w);
    return role ? [{ role, index }] : [];
  });
  if (roles.length !== 1 || !words.slice(0, roles[0].index).every(w => adj(w) || w.endsWith('ой'))) return;
  return roles[0].role;
}

/**
 * This is a contradiction gate, not a proof of semantics for arbitrary natural language.
 * checked counts supported explicit assertions; unresolved counts recognized but
 * ambiguous/unmapped assertions. A caller must not show "all intent verified" on ok=true.
 * The engine still needs its own schema, safety, reachability and counterexample checks.
 */

/** Narrow, whole-clause delivery. Do not treat a second destination/action as a noun. */
function collectionDelivery(text: string, plan: Plan, evidence?: Evidence): boolean | undefined {
  let phrase = text.trim().replace(/\s+/gu, ' ');
  const explicit = /^я +(?:[-–—:] *)?([а-я]+)[.!:;] +/u.exec(phrase);
  if (explicit) phrase = phrase.slice(explicit[0].length);
  // Only a known, single, named subject and two verb forms for that subject.
  const narrative = !explicit ? /^([а-я]+) +(?:собирает|подбирает) +/u.exec(phrase) : undefined;
  const actor = narrative && actorRoles.has(narrative[1]) ? narrative[1] : undefined;
  if (actor) phrase = phrase.slice(actor.length).trimStart();
  const collect = actor ? '(?:собирает|подбирает)' : '(?:собери|подбери)';
  if (!new RegExp('^' + collect + ' +', 'u').test(phrase)) return;
  // Detect a positive second action independently: an unsupported connector
  // or ambiguous roles must not quietly turn this into collect-only.
  const transfer = actor ? '(?:относит|приносит|доставляет|кладет|складывает|помещает|отдает)'
    : '(?:отнеси|принеси|доставь|положи|сложи|помести|отдай)';
  if (!new RegExp(`(?:^|[^а-я])(?<!не +)${transfer}(?=$|[^а-я])`, 'u').test(phrase)) return;
  const connector = '(?:[,.;!?]? +(?:(?:и|а) +)?(?:потом|затем|после +этого) +|,? +и +|[.;!?] +)';
  const match = new RegExp(`^${collect} +([^.!?;,]+?)${connector}${transfer} +(?:([^.!?;,]+?) +)?(?:в|во|к|ко|на) +([^.!?;,]+?)(?:,? +чтобы +выиграть)?[.!?]*$`, 'u').exec(phrase);
  if (!match) return false;
  const subject = explicit?.[1] ?? actor;
  const role = subject && actorRoles.get(subject);
  if (subject && !(role && statedActorRole(plan.hero) === role) && !entityLike(plan.hero, [subject])) return false;
  const [first, ...rest] = match[1].split(/ +/u);
  const number = quantity(first);
  const cargo = number === undefined ? [first, ...rest] : rest;
  const reference = match[2]?.split(/ +/u) ?? [];
  const destination = match[3].split(/ +/u);
  const noun = (words: string[]) => words.length > 0 && words.length <= 3 &&
    words.every(w => /^[а-я]+$/u.test(w) && !breakAt(w) && !/^(?:либо|домой|сразу|ровно|еще|например)$/u.test(w)) &&
    words.slice(0, -1).every(adj);
  if (!noun(cargo) || !noun(destination)) return false;
  const pronoun = reference.length === 1 && /^(?:их|его|ее)$/u.test(reference[0]);
  if (reference.length && !pronoun && (!noun(reference) || reference.length !== cargo.length ||
      !reference.every((word, i) => same(word, cargo[i])))) return false;
  const things = plan.entities.filter(e => e.group === 'thing');
  const item = findUnique(things, cargo), target = findUnique(things, destination);
  if (!item || !target || item.id === target.id || item.body !== 'item' || target.body !== 'item' || target.count !== 1 ||
      (number !== undefined && item.count !== number)) return false;
  const removals = plan.rules.filter(r => changes(r, item.id));
  if (!removals.length || removals.some(r => r.event !== 'touch' || r.thing !== item.id ||
      !r.then.some(a => a.act === 'remove_it') ||
      r.then.some(a => (a.act === 'remove_all' || a.act === 'turn_all') && a.name === item.id))) return false;
  if (plan.rules.some(r => changes(r, target.id) ||
      r.then.some(a => (a.act === 'turn_it' || a.act === 'turn_all') && (a.to === item.id || a.to === target.id)))) return false;
  const wins = plan.rules.filter(r => r.then.some(a => a.act === 'win'));
  if (!wins.length || wins.some(r => r.event !== 'touch' || r.thing !== target.id ||
      !r.if.some(c => c.check === 'none_left' && c.name === item.id))) return false;
  if (!evidence) return true;
  const game = compile(evidence.world);
  if ('err' in game) return false;
  const at = game.start.obj.find(([kind]) => kind === target.id)?.[1];
  if (at === undefined || game.start.obj.filter(([kind]) => kind === item.id).length !== item.count) return false;
  let state = game.start;
  for (const dir of evidence.solution as Iterable<Direction>) {
    if (evidence.deadline !== undefined && Date.now() >= evidence.deadline) return false;
    const before = state;
    state = step(game, state, dir);
    if (state.end) return state.end === 'win' && state.hero === at && !before.obj.some(([kind]) => kind === item.id);
  }
  return false;
}

export function validateAiWorldIntent(text: string, raw: unknown, evidence?: Evidence): AiWorldIntentCheck {
  const plan = readPlan(raw);
  if (!plan) return { ok: false, checked: 0, unresolved: 0, reason: 'schema' };
  const clean = normalize(text.slice(0, 1000)), words = lex(clean), actions = actionsOf(plan, words);
  let checked = 0, unresolved = 0;
  const fail = (reason: AiWorldIntentReason): AiWorldIntentCheck => ({ ok: false, checked, unresolved, reason });
  const delivery = collectionDelivery(clean, plan, evidence);
  if (delivery === false) return fail('condition');
  if (delivery === true) checked++;
  const hero = requestedHero(clean);
  if (hero.length) {
    if (!entityLike(plan.hero, hero)) return fail('hero');
    checked++;
  } else {
    const role = text.length <= 1000 ? soleCollectingActor(clean, words, actions) : undefined;
    if (role) {
      const actual = statedActorRole(plan.hero);
      if (!actual) unresolved++;
      else if (actual !== role) return fail('hero');
      else checked++;
    }
  }
  const goals = new Map<string, CountGoal>();
  const found = firstCountedFind(plan,words);
  const extra = secondPickup(plan,words,found ?? actions[0]);
  if (extra === 'number') return fail(extra);
  // A repeated verb already has its own entry in actions.
  const pickups = extra && found ? [...actions,found,extra] :
    extra && extra.index === actions[0]?.index ? [...actions,extra] : actions;
  // A positive collect instruction is not a request for Sokoban. If a
  // separate physical-movement instruction exists, leave the mixed case to
  // other rule proofs instead of guessing which action owns a shared item.
  const explicitDisplacement = words.some(w => /^(?:[а-я]{0,5}толк(?:а|н)|[а-я]{0,5}двиг|[а-я]{0,5}двин|[а-я]{0,4}кати|[а-я]{0,4}катай|перемест|перемещ|перетащ)/u.test(w));
  if (!explicitDisplacement && pickups.some(a => a.type === 'collect' && a.entity?.body === 'push' &&
      !neg(words[a.index - 1]) && !words.slice(Math.max(0, a.index - 3), a.index).some(neg)))
    return fail('item-motion');
  const directLight=text.length<=1000 ? namedDirectLight(clean,plan) : undefined;
  if(directLight){
    const reason=checkDirectLight(plan,directLight,evidence);
    if(reason)return fail(reason);
    checked++;
  }
  const collectLight=text.length<=1000 ? namedCollectLight(clean,plan) : undefined;
  if(collectLight){
    const reason=checkCollectLight(plan,collectLight,evidence);
    if(reason)return fail(reason);
    checked++;
  }
  const placement=placementConsequence(clean.replace(/ +/gu,' '));
  if(placement){
    const reason=placementFailure(plan,placement);
    if(reason)return fail(reason);
    checked++;
  }
  for (const action of pickups) {
    const negated = neg(words[action.index - 1]);
    const until = words.slice(Math.max(0, action.index - 3), action.index - 1).includes('пока');
    const denial = action.type !== 'result' || intentional(words[action.index]);
    if (negated && denial && !until) {
      if (!action.entity) { if (action.term.length) unresolved++; continue; }
      if (triggers(plan, action).some(r => r.event === 'touch' && !r.then.some(e => e.act === 'lose') &&
          (action.type === 'result' || r.then.some(e =>
            ['win', 'remove_it', 'remove_all', 'turn_it', 'turn_all'].includes(e.act) ||
            (e.act === 'add' || e.act === 'set') && e.n > 0)))) return fail('negation');
      checked++;
    } else if (action.type === 'collect' && action.count !== undefined) {
      // An unknown alias is not silently counted as a match, and is not proof
      // of a contradiction. Reject the wrong count only once we can bind the noun.
      if (!action.entity) { unresolved++; continue; }
      // The starting quantity is not an upper bound if more can appear.
      if (extra && action.entity.count < action.count && plan.rules.some(r => r.then.some(e =>
          (e.act === 'turn_it' || e.act === 'turn_all') && e.to === action.entity!.id))) {
        unresolved++;
        continue;
      }
      if (action.entity.count !== action.count && !(action.minimum && action.entity.count > action.count)) {
        // More pieces may exist than are needed to win; prove this exact count on
        // a real consumer rather than insisting that the map contain only N pieces.
        if (action.entity.count < action.count ||
            !plan.rules.some(r => r.then.length && afterResource(plan, r, action))) return fail('number');
      }
      if (!negated && action.count > 0 && words[action.index + 1] !== 'до')
        goals.set(action.entity.id, { entity: action.entity, count: action.count });
      checked++;
    }
  }

  for (const [i, word] of words.entries()) {
    // Only the explicit automatic trigger or named direct-contact trigger.
    const manual = (word === 'по' || word === 'при' || word === 'от') && touchWord(words[i + 1]);
    if (self(word) || manual) {
      const results = closeActions(actions, words, i).filter(a => a.type === 'result' && a.entity &&
        (manual || !intentional(words[a.index])));
      if (results.length !== 1) { unresolved++; continue; }
      const result = results[0], hit = triggers(plan, result);
      if (!hit.length) return fail('trigger');
      const namedTrigger = actions.find(a => a.index === i + 1);
      if (manual && namedTrigger?.term.length && !namedTrigger.entity) { unresolved++; continue; }
      const via = manual ? namedTrigger?.entity ?? result.entity : undefined;
      const specifiedContacts = closeActions(actions, words, i).filter(a =>
        a.type === 'touch' && a.entity && !neg(words[a.index - 1])).map(a => a.entity!.id);
      if (manual ? hit.some(r => r.event !== 'touch' || r.thing !== via?.id)
        : hit.some(r => r.event === 'touch' &&
          (r.thing === result.entity!.id || !specifiedContacts.includes(r.thing)))) return fail('trigger');
      checked++;
    }
    const only = (word === 'только' || word === 'лишь') && !neg(words[i - 1]);
    if (only && ['в', 'на', 'под'].includes(words[i + 1])) {
      const z = findUnique(plan.entities.filter(e => e.group === 'zone'), inferTerm(words, i + 2));
      const options = closeActions(actions, words, i).filter(a => a.type !== 'touch' && a.entity);
      if (options.length !== 1) { unresolved++; continue; }
      if (!z) return fail('zone');
      const [a] = options;
      const rules = triggers(plan, a);
      // A thing reacts in its own zone; a hero picking up something is gated by the hero's zone.
      if (a.type === 'result' && intentional(words[a.index])) { unresolved++; continue; }
      const thingState = a.type === 'result';
      if (!rules.length || rules.some(r => thingState
        ? r.event !== 'thing_on_zone' || r.thing !== a.entity!.id || r.zone !== z.id
        : !r.if.some(c => c.check === 'hero_on_zone' && c.name === z.id))) return fail('zone');
      if (thingState && isLighting(words[a.index]) && rules.some(r=>!showsNamedLight(plan,a.entity!,r))) return fail('effect-light');
      checked++;
    }
    const order = word === 'сначала' || word === 'сперва';
    const after = word === 'после' || (word === 'пока' && (neg(words[i + 1]) ||
      ['я','мы','он','она'].includes(words[i + 1]) && neg(words[i + 2]))) ||
      (word === 'когда' && (words[i - 1] === 'только' || words[i - 1] === 'лишь'));
    if (!order && !after) continue;
    const around = closeActions(actions, words, i);
    let first: Action | undefined, second: Action | undefined;
    if (order) {
      const next = words.findIndex((w, j) => j > i && j < i + 16 && /^(?:потом|затем|тогда)$/u.test(w));
      if (next < 0 || !sameSide(words, i, next)) { unresolved++; continue; }
      first = within(actions, i + 1, next).find(a => a.entity);
      second = within(actions, next + 1, next + 7).find(a => sameSide(words, next, a.index));
    } else if (word === 'после' && words[i + 1] === 'этого') {
      // Do not skip past a different clause to find a convenient prerequisite.
      // Ambiguous anaphora stay unresolved instead of becoming a guessed rule.
      const link = anaphoricOrder(plan, words, actions, i,
        /^(?:только|лишь)$/u.test(words[i - 1]));
      if (link) ({ first, second } = link);
    } else {
      // Do not jump over a different condition: "после заката собери ... и открой ...".
      // Only a resource action immediately introduced by the marker is a prerequisite.
      const joins = /^[s,]*$/u;
      const linkWords = /^(?:того|как|я|мы|ты|он|она|они|не|уже|все)$/u;
      first = around.find(a => a.type !== 'result' && a.index > i &&
        words.slice(i + 1, a.index).every(w => joins.test(w) || linkWords.test(w)));
      second = around.find(a => a.type === 'result' && a !== first);
      const n = word === 'после' && /^(?:ход(?:а|ов)?|шаг(?:а|ов)?)$/u.test(words[i + 2]) ?
        quantity(words[i + 1]) : undefined;
      if (!first && second?.entity && n !== undefined) {
        const hit = triggers(plan, second);
        if (!hit.length || hit.some(r => !r.if.some(c => c.check === 'counter' && c.name === 'step' && beginsAt(c, n))))
          return fail('condition');
        checked++;
        continue;
      }
    }
    if (!first?.entity || !second?.entity || first.entity.id === second.entity.id) { unresolved++; continue; }
    const hit = triggers(plan, second);
    if (!hit.length || hit.some(r => !afterResource(plan, r, first))) return fail(order ? 'order' : 'condition');
    checked++;
  }
  // Don't turn an optional side quest, a choice, or an unresolved reference
  // into a mandatory win condition. More specific order/trigger errors win above.
  if (evidence) {
    const required = new Set<string>();
    const placed = placement?.finish ? findUnique(plan.entities.filter(e=>e.group==='thing'),placement.affected) : undefined;
    if (placed) required.add(placed.id);
    // A placed item and an unambiguous automatic state change followed by an
    // explicitly ordered finish have the same causal obligation. Abstain on
    // optional side paths, branching instructions and unnamed subject changes.
    if (!words.some(w=>/^(?:или|либо|иначе|необязательно|бонус|побочно)$/u.test(w))) {
      const auto = actions.filter(a=>a.type==='result' && a.entity && !neg(words[a.index-1]) &&
        (self(words[a.index-1]) || self(words[a.index+1])));
      if (auto.length === 1) {
        const [result] = auto;
        const tail = words.slice(result.index+1).join(' ');
        const orderedFinish = /(?:^|[,.!;] )(?:(?:и )?(?:потом|затем|после этого|только тогда)) (?:можно |нужно )?[^.!;?]{1,130} (?:выиграть|победить|выиграю|побежу)(?: ?[.!;?]|$)/u.test(tail);
        if (orderedFinish && triggers(plan,result).some(r=>r.then.some(e=>e.act==='turn_it'||e.act==='turn_all')))
          required.add(result.entity!.id);
      }
    }
    if (required.size) {
      const g = compile(evidence.world);
      if ('err' in g) return fail('schema');
      const deadline = Math.min(evidence.deadline ?? Date.now()+150, Date.now()+150);
      for (const id of required) {
        const result = checkPlacementCausality(g,id,deadline,evidence.solution);
        if (result !== 'required') return fail(result);
        checked++;
      }
    }
  }
  if (goals.size && !(unresolved && words.some((w, i) => w === 'после' && words[i + 1] === 'этого')) &&
      !words.some(w => /^(?:или|либо|можно|необязательно|бонус|бонуса|иначе)$/u.test(w))) {
    const game = evidence && compile(evidence.world);
    if (game && 'err' in game) return fail('schema');
    const budget = { left: 1400 };
    for (const goal of goals.values()) {
      const early = game && evidence ? winsBeforeOriginalContacts(game, evidence.solution,
        {id:goal.entity.id,count:goal.count,startingCount:goal.entity.count}, budget)
        : earlyRuleWin(plan, goal);
      if (early) return fail('number');
      if (early === undefined) unresolved++;
    }
  }
  return { ok: true, checked, unresolved };
}
