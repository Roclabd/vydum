// Язык модели — подмножество v6. Только касания, одноразовые предметы,
// монотонные счётчики и видимые превращения. В новом формате ребёнок
// видит слова идеи, а не технические имена ресурсов движка.
import { compactFormat, describeLook, describeLookDetailed, fold, heroIcons as roles, lookSchema, objectIcons as inputs, type Look } from './generated-look.ts';
import { z } from 'zod';
import { conditionIntent, gateText } from '../mechanics/conditions.ts';
import { validateV6, type GameV6 } from './contract.ts';
import { findWin, replayWins, type Certificate } from './quality.ts';
import { run } from './sim.ts';

// Только видимые клетки mountBoard без счётчика, привязанного к чужой механике.
const outputs = ['studied','alibi','culprit','flower','bridge','pillar','tree','lake','stream','bud','star','berry','island','rock'] as const;
const counters = ['count','water','light','sound'] as const;
const operand = z.enum(counters);
const coord = z.number().int().min(0).max(4);
const amount = z.number().int().min(1).max(5);
const effect = z.union([
  z.strictObject({ add: operand, value: z.literal(1) }),
  z.strictObject({ become: z.enum(outputs) }),
]);
const engineSchema = z.strictObject({
  role: z.enum(roles),
  autoDoor: z.literal(true).optional(),
  aliases: z.strictObject({ star: z.literal('key').optional(), bridge: z.literal('door').optional() }).optional(),
  objects: z.array(z.strictObject({ kind: z.enum(inputs), x: coord, y: coord })).min(2).max(6),
  rules: z.array(z.strictObject({
    when: z.enum(inputs),
    if: z.array(z.strictObject({ var: operand, gte: amount })).max(3),
    then: z.array(effect).min(1).max(2),
  })).min(2).max(5),
  goal: z.strictObject({ kind: z.enum(outputs), atLeast: amount }),
});
// Для нового формата сохраняем только компактный исходный граф; даже
// повторный вход с готовыми полями движка требует их пересчёта с нуля.
export const generatedPlanSchema = z.union([
  engineSchema, lookSchema, engineSchema.extend({look:lookSchema}).transform(value=>value.look),
]);
export type GeneratedPlan = z.infer<typeof engineSchema> & {look?:Look};
type Rule = GeneratedPlan['rules'][number];
type Counter = typeof counters[number];
type Input = typeof inputs[number];
type Piece = Input | typeof outputs[number];
type Producer = Map<Counter, Input>;
const names: Record<Piece, string> = {
  star:'звезда', berry:'ягода', track:'след', note:'нота', beam:'доска', flower:'цветок', bud:'росток',
  stream:'вода', lake:'озеро', tree:'дерево', critter:'зверёк', baby:'малыш', mill:'мельница',
  rock:'скала', soil:'земля', bridge:'мост', suspect:'подозреваемый', hive:'улей', span:'пролёт',
  elephant:'слон', island:'остров', pier:'место под опору', studied:'готово', alibi:'открыто',
  culprit:'виновник', pillar:'опора',
};
const rolesRu = { cloud:'Облачко', dragon:'Дракон', cat:'Кот', train:'Поезд', robot:'Робот', fox:'Лиса' };
export const GENERATED_PLAN_FORMAT = compactFormat;

// Идентификаторы движка выделяются сервером. Клетки с одинаковым
// поведением и разными именами НЕ делят счётчик или подпись, даже если
// модель выбрала один и тот же значок. Финальное правило — последнее.
function lower(look: Look): GeneratedPlan | undefined {
  if (look.rules.length!==look.objects.length || look.objects.reduce((n,o)=>n+o.count,0)>6) return;
  const objects:GeneratedPlan['objects']=[], rules:Rule[]=[];
  const reserved = new Set(look.objects.map(o=>o.icon));
  const used = new Set<Input>();
  const byName = new Map(look.objects.map(o=>[fold(o.name),o]));
  const sources = new Map<string, Counter>();
  const cells=[0,2,6,8,1,7];
  const outcomes = outputs.filter(key=>!reserved.has(key as Input));
  let atLeast=0;
  for (const [i,r] of look.rules.entries()) {
    const key=fold(r.when), o=byName.get(key);
    if (!o) return;
    byName.delete(key);
    const kind = used.has(o.icon) ? inputs.find(k=>!reserved.has(k)&&!used.has(k)&&!outcomes.some(x=>x===k)) : o.icon;
    if (!kind) return;
    used.add(kind);
    for (let j=0;j<o.count;j++) {
      const cell=cells[objects.length];
      objects.push({kind,x:cell%3,y:Math.floor(cell/3)});
    }
    const guards: Rule['if']=[];
    for (const [name,n] of Object.entries(r.if)) {
      const variable=sources.get(fold(name));
      if (!variable) return;
      guards.push({var:variable,gte:n});
    }
    const final=i===look.rules.length-1;
    if (o.kind==='door' && !guards.length || o.kind==='goal' && !final) return;
    if (final) atLeast=o.count;
    // Для каждого результата свой значок. Клетка с обозначением
    // «открыто» в интерфейсе больше не будет называться алиби.
    const result = final ? 'alibi' : outcomes.filter(k=>k!=='alibi')[i];
    if (!result) return;
    const then: Rule['then']=[];
    if (!final) {
      sources.set(key,counters[i]);
      then.push({add:counters[i],value:1});
    }
    then.push({become:result});
    rules.push({when:kind,if:guards,then});
  }
  const parsed=engineSchema.safeParse({role:look.hero.icon,objects,rules,goal:{kind:'alibi',atLeast}});
  return parsed.success ? {...parsed.data,look} : undefined;
}

function displayLook(plan:GeneratedPlan, look:Look) {
  const names: Partial<Record<Piece|'hero',string>>={hero:look.hero.name};
  const hints:string[]=[];
  for (const [i,r] of plan.rules.entries()) {
    const item=look.objects.find(o=>fold(o.name)===fold(look.rules[i].when))!;
    const result=resultOf(r)!;
    const state=look.rules[i].then;
    names[r.when]=item.name;
    names[result]=state;
    const auto=look.auto&&i===plan.rules.length-1;
    const action=auto?'Автоматически':r.if.length?'Затем коснись':
      item.kind==='switch'?'Нажми':item.kind==='zone'?'Зона касания':'Коснись';
    const count=item.count>1?' ×'+item.count:'';
    hints.push(action+': '+item.name+count+' → '+state);
  }
  const subject=look.hero.name;
  const final=look.rules.at(-1)!.when;
  const title=subject+' и '+final;
  return {names,hints,title:title.length<=44&&fold(subject)!==fold(final)?title:final};
}

// Один источник на счётчик, одно условие-потребитель. Нельзя «собрать»
// одну звезду дважды, выиграть иной кнопкой или пририсовать ненужный объект.
function producersFor(plan: GeneratedPlan): Producer | undefined {
  const sources: Producer = new Map();
  const used = new Set<Counter>();
  const kinds = new Set(plan.objects.map(o => o.kind));
  const size = (kind: Input) => plan.objects.filter(o => o.kind === kind).length;
  if (new Set(plan.rules.map(r => r.when)).size !== plan.rules.length || kinds.size !== plan.rules.length ||
      plan.aliases?.star && !kinds.has('star') || plan.aliases?.bridge && !kinds.has('bridge')) return;
  let finish = false;
  for (const rule of plan.rules) {
    const change = rule.then.find(e => 'become' in e);
    if (!kinds.has(rule.when) || !change || plan.objects.some(o => o.kind === change.become)) return;
    const gain = rule.then.find(e => 'add' in e);
    if (gain) {
      if (sources.has(gain.add) || change.become === plan.goal.kind) return;
      sources.set(gain.add, rule.when);
    } else {
      if (finish || !rule.if.length || rule.then.length !== 1 || change.become !== plan.goal.kind ||
          size(rule.when) !== plan.goal.atLeast) return;
      finish = true;
    }
  }
  for (const guard of plan.rules.flatMap(r=>r.if)) {
    const kind = sources.get(guard.var);
    if (!kind || used.has(guard.var) || size(kind) !== guard.gte) return;
    used.add(guard.var);
  }
  return finish && used.size === sources.size ? sources : undefined;
}

function displayName(plan: GeneratedPlan, piece: Piece) {
  return piece === 'star' && plan.aliases?.star ? 'ключ ★' :
    piece === 'bridge' && plan.aliases?.bridge ? 'дверь ═' :
    piece === 'track' ? 'след 🐾' : piece === 'suspect' ? 'подозреваемый ?' : names[piece];
}
function build(plan: GeneratedPlan, sources: Producer): GameV6 {
  const label = (piece: Piece) => displayName(plan, piece);
  const finish = plan.rules.find(r=>r.then.some(e=>'become' in e && e.become===plan.goal.kind))!;
  const titlePiece = plan.aliases?.bridge && finish.when === 'bridge' ? 'дверь' :
    plan.goal.kind==='bridge' ? 'мост' : names[finish.when];
  return validateV6({
    version: 6, revision: { engine:'v6.1', parent:null, edit:null, seed:1 },
    intent: { role:plan.role, actions:['solve'], forbidden:[], promises:[] },
    controls: { kind:'tap' },
    world: {
      dim:'2d', w:Math.max(3, ...plan.objects.map(o=>o.x+1)), h:Math.max(3, ...plan.objects.map(o=>o.y+1)),
      objects: [{id:'hero',kind:'hero',x:0,y:0}, ...plan.objects.map((o,i)=>({...o,id:'tile-'+i}))],
    },
    rules: plan.rules.map((r,i)=>({
      id:'gen-tap-'+i,
      when:(plan.autoDoor || plan.look?.auto) && r===finish ? {on:'tick',every:1,kinds:[r.when]} : {on:'tap',kinds:[r.when]},
      if:r.if.map(c=>({of:'hero',var:c.var,op:'>=',value:c.gte})),
      then:r.then.map(e=>'add' in e ? {do:'add',to:{rel:'hero'},var:e.add,value:e.value} :
        {do:'become',to:{rel:'self'},kind:e.become}),
    })),
    goal: {type:'count', ...plan.goal},
    presentation: {
      hero:plan.role, camera:'top', title:rolesRu[plan.role]+' и '+titlePiece,
      ...(plan.aliases ? {names:{
        ...(plan.aliases.star ? {star:'ключ'} : {}),
        ...(plan.aliases.bridge ? {bridge:'дверь',alibi:'открыто'} : {}),
      }} : {}),
      hints: ['Нажимай на предметы', ...plan.rules.filter(r=>r.if.length).map(r=>{
        const need = r.if.map(c=>label(sources.get(c.var)!)+' ×'+c.gte).join(' + ');
        if (plan.autoDoor && r===finish) return need+' → дверь откроется сама';
        return need+' → '+label(r.when)+' → '+label(r.then.find(e=>'become' in e)!.become);
      })],
      ...(plan.look ? displayLook(plan,plan.look) : {}),
    },
  });
}

interface Witness {
  rule: string;
  counter: Counter;
  cell: number;
  // Для касания обе траектории оканчиваются на cell. Для автоматической
  // двери cell — наблюдаемая клетка, касаться её не нужно.
  blocked: number[];
  allowed: number[];
}
export interface CompiledGeneratedPlan {
  plan: GeneratedPlan;
  details?: {kept:string[];changed:string[]};
  game: GameV6;
  proof: { certificate: Certificate; witnesses: Witness[] };
}
const taps = (cells: number[]) => cells.flatMap((cell,i) => [
  {from:i*2,cell,down:true}, {from:i*2+1,cell,down:false},
]);

// Удаляем одно получение ресурса из настоящей выигрышной траектории.
// Касание цели обязано изменить клетку при всех выполненных условиях
// и не изменить её при нехватке ровно одного предмета. Никаких подстановок
// состояния напрямую: обе ветки проигрываются штатным движком с нуля.
function evidence(game: GameV6, plan: GeneratedPlan, sources: Producer, certificate: Certificate) {
  const path = certificate.trajectory.map(m => m.cell);
  const tile = (cell:number) => game.world.objects.find(o=>o.kind!=='hero' && o.y*game.world.w+o.x===cell);
  const witnesses: Witness[] = [];
  for (const [i, rule] of plan.rules.entries()) {
    if (!rule.if.length) continue;
    const auto = (plan.autoDoor || plan.look?.auto) && resultOf(rule)===plan.goal.kind;
    const target = auto ? path.length-1 : path.findIndex(c=>tile(c)?.kind===rule.when);
    if (target < (auto ? 0 : 1)) return;
    const door = auto && plan.objects.find(o=>o.kind===rule.when);
    const cell = door ? door.y*game.world.w+door.x : path[target], id = tile(cell)!.id;
    const allowed = path.slice(0, target+1);
    const positive = run(game, taps(allowed), allowed.length*2);
    const fired = game.rules[i].id;
    if (!positive.fired.some(f=>f.rule===fired && f.obj===id) ||
        !positive.became.some(b=>b.obj===id && b.tick===target*2)) return;
    for (const condition of rule.if) {
      const omit = allowed.findLastIndex(c=>tile(c)?.kind===sources.get(condition.var));
      if (omit<0 || (!auto && omit===target)) return;
      const blocked = allowed.filter((_, n)=>n!==omit);
      const negative = run(game,taps(blocked),blocked.length*2);
      const vars = negative.state.objects[negative.state.heroIndex].vars;
      if (negative.state.won || negative.state.error || negative.fired.some(f=>f.obj===id) ||
          negative.state.objects.find(o=>o.id===id)?.kind!==rule.when ||
          rule.if.some(c=>(vars[c.var]??0)!==c.gte-Number(c.var===condition.var))) return;
      witnesses.push({rule:fired,counter:condition.var,cell,blocked,allowed});
    }
  }
  return witnesses.length ? witnesses : undefined;
}

// «Дверь сама откроется» и «теперь можно открыть дверь» — разные действия.
// Не полагаемся на выбор модели: решение повторяется и для старого кэша.
const autoVerb = /^(?:откро|откры|отопр|отпер|отпир|разблокир|распах)[а-я]*(?:ся|сь)$/u;
const autoMarker = /^(?:сам[аи]|само|сразу|автоматически|моментально)$/u;
const doorPhrase = (text:string) => gateText(text)
  .replace(/(^| )(?:тут же|сразу же|автоматом)(?= |$)/gu,'$1сразу')
  .replace(/(^| )сама собой(?= |$)/gu,'$1сама')
  .replace(/(^| )после того как(?= |$)/gu,'$1когда');
const doorWords = (text:string) => doorPhrase(text).match(/[а-я]+|[0-9]+/gu) ?? [];
function requestsAutoDoor(words: string[]) {
  return words.some(w=>nouns.door.test(w)) && words.some(w=>autoVerb.test(w)) &&
    !words.some((w,i)=> (open.test(w) && !autoVerb.test(w)) ||
      (touch.test(w) && nouns.door.test(words[i+1]==='на' ? words[i+2] : words[i+1])));
}

// Только явно запрошенное автоматическое действие обходит обычную задачу
// с кнопкой. Слово «сразу» не превращает «смогу сразу открыть» в автомат.
export function generatedAutoDoorRequested(text: string): boolean {
  const words = doorWords(text);
  return words.some(w=>autoMarker.test(w)) && requestsAutoDoor(words);
}

// В локальном режиме повторно используем закрытую грамматику ключей:
// она требует точного числа и не отбрасывает второе условие или отрицание.
export function localGeneratedAutoDoor(text: string): CompiledGeneratedPlan | undefined {
  if (text.length>500 || !generatedAutoDoorRequested(text)) return;
  const words = doorPhrase(text).split(' ').filter(w=>!autoMarker.test(w));
  const actor = words[0]==='я' ? 1 : 0;
  const role = entryFor(actors,words[actor]??'');
  if (role) words.splice(0,actor+1);
  const phrase = words.join(' ')
    .replace(/(^| )(?:собери|собрал|собрала|собрали|соберешь|соберем|соберут)(?= |$)/gu,'$1соберу')
    .replace(/(^| )оба(?= |$)/gu,'$1два')
    .replace(/(ключ[а-я]*) и (?!потом |затем |тогда |после )/u,'$1 и потом ');
  const intent = conditionIntent(phrase);
  if (intent?.mode!=='play' || !/^turn-keygate[123]$/u.test(intent.id)) return;
  const count = Number(intent.id.at(-1));
  const compiled = compileGeneratedPlan({
    role:role??'cat', aliases:{star:'key',bridge:'door'},
    objects:[...Array.from({length:count},(_,i)=>({kind:'star',x:i*2,y:0})),{kind:'bridge',x:Math.max(1,count-1),y:2}],
    rules:[
      {when:'star',if:[],then:[{add:'count',value:1},{become:'studied'}]},
      {when:'bridge',if:[{var:'count',gte:count}],then:[{become:'alibi'}]},
    ],
    goal:{kind:'alibi',atLeast:1},
  },text);
  return compiled && generatedPlanFitsIdea(compiled.plan,text) ? compiled : undefined;
}

export function compileGeneratedPlan(raw: unknown, idea?: string): CompiledGeneratedPlan | undefined {
  const result = compileGeneratedPlanDetailed(raw,idea);
  return result.stage === 'accepted' ? result.compiled : undefined;
}

// Возвращаем только первый этап отказа, никогда не возвращаем исходный
// ответ, строки идеи или подробности исключений из валидатора.
export type GeneratedPlanRejectStage = 'schema'|'mechanics'|'game_size'|'names'|'intent'|'solvability'|'simulation';
type PlanResult = {stage:'accepted';compiled:CompiledGeneratedPlan} | {stage:GeneratedPlanRejectStage};
export function compileGeneratedPlanDetailed(raw: unknown, idea?: string): PlanResult {
  const parsed = generatedPlanSchema.safeParse(raw);
  if (!parsed.success) return {stage:'schema'};
  const plan: GeneratedPlan | undefined = 'hero' in parsed.data ? lower(parsed.data) : parsed.data;
  if (!plan) return {stage:'mechanics'};
  let details:CompiledGeneratedPlan['details'];
  if (plan.look) {
    // Без исходной идеи невозможно проверить ни имя, ни условие.
    if (!idea) return {stage:'intent'};
    const words=doorWords(idea);
    if (requestsAutoDoor(words)) plan.look.auto=true;
    else if (plan.look.auto && words.some(w=>nouns.door.test(w)) && words.some(w=>open.test(w))) return {stage:'intent'};
    const result=describeLookDetailed(plan.look,idea);
    if (typeof result==='string') return {stage:result};
    details=result;
  } else if (idea!==undefined) {
    const auto = requestsAutoDoor(doorWords(idea));
    if (plan.autoDoor && !auto) return {stage:'intent'};
    if (auto) plan.autoDoor = true;
  }
  if (plan.autoDoor) {
    if (plan.aliases?.bridge!=='door' || plan.goal.kind!=='alibi' ||
        !plan.rules.some(r=>r.when==='bridge' && resultOf(r)==='alibi')) return {stage:'mechanics'};
    // Симулятор обрабатывает события в порядке правил: сначала последнее
    // начисление, затем проверка двери в ТОМ ЖЕ такте нажатия (не отпускания).
    plan.rules.sort((a,b)=>Number(a.when==='bridge')-Number(b.when==='bridge'));
  }
  const sources = producersFor(plan);
  if (!sources) return {stage:'mechanics'};
  let game: GameV6;
  try { game = build(plan,sources); } catch { return {stage:'mechanics'}; }
  if (JSON.stringify(game).length > 4096) return {stage:'game_size'};
  // Не более шести одноразовых клеток: 2^6 подмножеств × 7 позиций.
  const certificate = findWin(game, {depth:6, states:512});
  const requiredTaps = plan.objects.length - (plan.autoDoor || plan.look?.auto ? plan.goal.atLeast : 0);
  if (!certificate) return {stage:'solvability'};
  if (certificate.trajectory.length!==requiredTaps || !replayWins(game,certificate)) return {stage:'simulation'};
  const witnesses = evidence(game, plan, sources, certificate);
  if (!witnesses) return {stage:'simulation'};
  return {stage:'accepted',compiled:{ game, plan, proof: { certificate, witnesses }, ...(details ? {details} : {}) }};
}

// Независимая от модели проверка смысла. Словарь описывает только те
// сущности, которые действительно можно показать на этой доске. Если
// осталось незнакомое действие или предмет — лучше уточнить, чем выдать
// достижимую, но чужую задачу. Фраза в шаблон не записывается.
type Noun = Piece | 'key' | 'door';
const nouns: Record<Noun,RegExp> = {
  star:/^звезд/u, key:/^ключ/u, door:/^(?:двер|ворот)/u, bridge:/^мост/u,
  berry:/^(?:ягод|клубник)/u, track:/^(?:след(?:ы|а|у|е|ов|ам|ами|ах|ом)?$|отпечат)/u,
  note:/^нот(?:а|ы|у|ок|е|ки|ку|ка|ами|ах)?$/u, beam:/^(?:доск|дощеч)/u,
  flower:/^(?:цвет(?:ок|к|оч)|цветы|цветов)/u, bud:/^рост(?:ок|к)/u,
  stream:/^(?:вод(?:а|ы|у|е|ой)$|руч(?:ей|ья|ьи|ью|ьев))/u, lake:/^озер/u,
  tree:/^дерев/u, critter:/^(?:звер[ье]|зверек|мыш)/u, baby:/^малыш/u, mill:/^мельниц/u,
  rock:/^скал/u, soil:/^земл/u, suspect:/^подозреваем/u, hive:/^ул(?:ей|ь)/u,
  span:/^пролет/u, elephant:/^слон/u, island:/^остров/u, pier:/^мест[оа]$/u,
  studied:/^изучено$/u, alibi:/^алиби$/u, culprit:/^(?:виновник|виновног|виноват|преступник)/u,
  pillar:/^опор/u,
};
const actors: Record<GeneratedPlan['role'],RegExp> = {
  cat:/^(?:кот(?:а|ом|ик[а-я]*|ен[а-я]*|у|ам|ы)?$|кошк)/u, dragon:/^дракон/u, train:/^(?:поезд|паровоз)/u,
  cloud:/^(?:облак|облачк|тучк)/u, robot:/^робот/u, fox:/^лис(?:а|у|ой|ен|ич|ы|$)/u,
};
const quantities = [/^(?:один|одна|одно|одну|одного|одной|1)$/, /^(?:два|две|двух|двумя|оба|обе|пару|2)$/,
  /^(?:три|трех|тремя|3)$/, /^(?:четыре|четырех|4)$/, /^(?:пять|пяти|5)$/];
const filler = /^(?:я|он|ты|она|оно|его|меня|мой|моя|мы|мне|на|под|за|из|и|с|в|у|для|а|по|потом|сначала|сперва|лишь|уже|после|когда|только|сразу|затем|тогда|как|тут|там|если|то|сделай|где|давай|теперь|вот|нужно|надо|хочется|хочу|пусть|смогу|сможет|сможешь|можно|чтобы|где|все|этого|про|пожалуйста|игр[аыуе]|игрушку|будет|бы|должен|должна|должно|должны|детектив|лап|лапок)$/u;
const touch = /^(?:нажм|нажи|тап|клик|косн|кликн|тык|дотрон)/u;
const reveal = /^(?:замет|вычисл|разоблач|укаж|узна|покаж|появ|определ|отыщ)/u;
const collect = /^(?:собир|собер|собр|сбор|взя|возьм|бери|забер|подбер|подним|набери|найд|нахож|наход|найти|отыс|изуч|исслед|рассмотр|рассматр|осмотр|осматр|проверь|проверя|проверить)/u;
const open = /^(?:откр|отопр|отпер|отпир|разблокир|распах)/u;
const buildIt = /^(?:постро|строи|строй|строю|сооруж|возвест)/u;
const grow = /^(?:выраст|прораст|растет|расцвет|распуст|зацвет|вырос|преврат)/u;

function entryFor<T extends string>(table:Record<T,RegExp>, word:string) {
  return (Object.keys(table) as T[]).find(k=>table[k].test(word));
}
function resultOf(r:Rule) {
  return r.then.find(e=>'become' in e)?.become;
}
export function generatedPlanFitsIdea(plan: GeneratedPlan, rawText: string): boolean {
  if (plan.look) return !!describeLook(plan.look, rawText);
  if (!rawText || rawText.length>500 || /[^а-яё0-9 ,.!?:;«»"—–-]/iu.test(rawText)) return false;
  const phrase = rawText.toLowerCase().replace(/ё/g,'е')
    .replace(/(^|[^а-я])как +только(?=$|[^а-я])/gu,'$1когда')
    .replace(/(^|[^а-я])до +тех +пор +пока(?=$|[^а-я])/gu,'$1пока');
  const words: string[] = plan.autoDoor ? doorWords(phrase) : phrase.match(/[а-я]+|[0-9]+/gu) ?? [];
  const auto = requestsAutoDoor(words);
  if (plan.autoDoor && !auto) return false;
  if (!plan.autoDoor && auto && words.some(w=>autoMarker.test(w))) return false;
  // «Не откроется, пока не соберу»: только парное отрицание. Одиночное
  // «не» менять на положительное условие ни при каких обстоятельствах нельзя.
  const until = words.indexOf('пока');
  if (until>=0) {
    const other = words.findIndex((w,i)=>w==='не' && i!==until+1);
    if (words[until+1]!=='не' || words.filter(w=>w==='не').length!==2 || other<0 ||
        ![open,buildIt,grow,reveal].some(action=>action.test(words[other+1]??'')) ||
        ![touch,collect].some(action=>action.test(words[until+2]??''))) return false;
    words[until]='когда';
    words[until+1]=words[other]='';
  }
  const sources = producersFor(plan);
  if (!sources) return false;
  const finish = plan.rules.find(r=>resultOf(r)===plan.goal.kind)!;
  const mentioned = new Set<Input>();
  const first = new Map<Input,number>();
  const results = new Set<Noun>();
  let amount = 0, verb = false;
  for (const [i, word] of words.entries()) {
    if (!word) continue;
    const n = quantities.findIndex(re=>re.test(word))+1;
    if (n) {
      if (amount) return false;
      amount=n;
      continue;
    }
    const role = entryFor(actors,word);
    if (role) {
      if (role!==plan.role) return false;
      continue;
    }
    const noun=entryFor(nouns,word);
    if (noun) {
      const rule = plan.rules.find(({when})=>
        (when==='star' || when==='bridge' ? plan.aliases?.[when] ?? when : when)===noun);
      // Игра сама рисует заготовку моста или росток. Эти промежуточные
      // состояния ребёнок не обязан перечислять, но результат назвать нужно.
      const implied = noun===plan.goal.kind && (
        noun==='culprit' && finish.when==='suspect' ||
        noun==='bridge' && finish.when==='span' && words.some(w=>buildIt.test(w)) ||
        noun==='flower' && finish.when==='bud' && words.some(w=>grow.test(w))
      );
      const piece = rule?.when ?? (implied ? finish.when : undefined);
      if (!piece && !plan.rules.some(r=>resultOf(r)===noun)) return false;
      if (amount && plan.objects.filter(o=>o.kind===piece).length!==amount) return false;
      amount=0;
      results.add(noun);
      if (piece) {
        mentioned.add(piece);
        if (!first.has(piece)) first.set(piece,i);
      }
      continue;
    }
    if (filler.test(word) || (plan.autoDoor && autoMarker.test(word))) continue;
    if (amount) return false;
    if (open.test(word)) {
      if (plan.goal.kind!=='alibi'||finish.when!=='bridge') return false;
      results.add('alibi');
    } else if (buildIt.test(word)) {
      if (plan.goal.kind!=='bridge'&&plan.goal.kind!=='pillar') return false;
    } else if (grow.test(word)) {
      if (!['tree','bud','flower'].includes(plan.goal.kind)) return false;
    } else if (reveal.test(word)) {
      if (plan.goal.kind!=='culprit') return false;
      results.add('culprit');
    } else if (!touch.test(word) && !collect.test(word)) return false;
    verb = true;
  }
  if (amount || !verb || plan.rules.some(r=>!mentioned.has(r.when))) return false;
  // Порядок перечисления не равен порядку действий: «открой после двух
  // звёзд» и «собери две звезды, потом открой» выражают один и тот же закон.
  for (const r of plan.rules) {
    const result = resultOf(r)!;
    // Отметки сбора (✓) не требуют отдельного слова, но модель не может
    // молча сделать из поднятых предметов озёра или другую цель.
    if (result !== 'studied' && !results.has(result) &&
        !(result==='culprit' && r.when==='suspect' && words.some(w=>touch.test(w)))) return false;
    for (const guard of r.if) {
      const source = first.get(sources.get(guard.var)!)!;
      const dest = first.get(r.when)!;
      const between = words.slice(Math.min(source,dest)+1, Math.max(source,dest));
      const reverse = between.some(w=>['если','когда','после'].includes(w));
      if ((source>dest)!==reverse) return false;
    }
  }
  return true;
}

/** Whether a guarded request refers to remotely composable board pieces.
 * Used to preserve a known classic scene outside this pilot's vocabulary. */
export function generatedIdeaHasPieces(text:string) {
  const tokens = text.normalize('NFC').toLowerCase().replaceAll('ё','е').match(/[а-я]+/gu) ?? [];
  return new Set(tokens.map(w=>entryFor(nouns,w)).filter(Boolean)).size >= 2;
}
