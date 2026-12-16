// Проверка и редактор работают с одной и той же игрой v6. Из текста модели
// не принимаются ни маршрут, ни «победа», ни готовое доказательство.
import { validateV6, type GameV6, type Kind, type Var } from './contract.ts';
import { findWin, toTrajectory, type RuleReplay } from './quality.ts';
import { run } from './sim.ts';

interface Guard { resource:Kind; variable:Var; need:number; max:number; name:string }
interface Option { label:string; index:number; value:number }
const how = (auto:boolean) => auto ? 'Пусть срабатывает автоматически' : 'Пусть срабатывает только по касанию';

// Не трогаем другие tap-игры (у фонарей тоже есть gen-tap-0), задания на
// порядок, соседние клетки и произвольные счётчики вне компактного плана.
function inspect(g:GameV6) {
  const {goal, rules, world} = g;
  if (world.dim!=='2d' || world.walk || world.objects.length>7 || g.controls.kind!=='tap' ||
      goal.type!=='count' || rules.length<2 || rules.length>5 ||
      rules.some((r,i)=>r.id!=='gen-tap-'+i || r.when.kinds.length!==1)) return;
  const finish=rules.find(r=>r.then.some(e=>e.do==='become' && e.kind===goal.kind));
  if (!finish?.if?.length || finish.then.length!==1 || finish.then[0].to.rel!=='self' ||
      !(finish.when.on==='tap' || finish.when.on==='tick' && finish.when.every===1)) return;
  const kind=finish.when.kinds[0];
  const targets=world.objects.filter(o=>o.kind===kind);
  if (targets.length!==goal.atLeast || world.objects.some(o=>o.kind===goal.kind)) return;
  const guards:Guard[]=[];
  const options:Option[]=[];
  for (const [index,c] of finish.if.entries()) {
    if (!('var' in c) || c.of!=='hero' || c.op!=='>=' || c.value<1 ||
        guards.some(guard=>guard.variable===c.var)) return;
    const sources=rules.filter(r=>r.then.some(e=>e.do==='add' && e.var===c.var &&
      e.to.rel==='hero' && e.value===1));
    if (sources.length!==1 || sources[0].when.on!=='tap') return;
    const resource=sources[0].when.kinds[0];
    const max=world.objects.filter(o=>o.kind===resource).length;
    if (c.value>max) return;
    const name=g.presentation.names?.[resource] ?? 'предметы';
    guards.push({variable:c.var, need:c.value, resource, max, name});
    for (const value of [c.value-1,c.value+1]) {
      if (value>0 && value<=max) options.push({index,value,label:'Теперь нужно: '+name+' ×'+value});
    }
  }
  // Одноразовый рычаг не превращаем в фиктивный порог «ноль». Вместо
  // этого при тех же условиях меняем автоматическое событие на касание.
  const auto=finish.when.on==='tick';
  options.push({index:-1,value:0,label:how(!auto)});
  return {finish,goal,kind,auto,targets,guards,options};
}

export function generatedRuleOptions(game:GameV6):string[] {
  return inspect(game)?.options.map(o=>o.label) ?? [];
}

const norm=(s:string)=>s.toLowerCase().replaceAll('ё','е').trim().replace(/[.!?]+$/u,'').replace(/\s+/gu,' ');
const values=['','один одна одну одно одного одной','два две двух','три трех','четыре четырех','пять пяти'];
const stem=(w:string)=>w.replace(/(?:ами|ями|ей|ов|ам|ям|а|у|я|ы|и|е|о|ь)$/u,'');

export function editGeneratedRule(game:GameV6,text:string,parent:string):GameV6|undefined {
  const spec=inspect(game);
  if (!spec) return;
  const {finish,guards,options,auto,kind}=spec;
  const t=norm(text);
  let option=options.find(o=>norm(o.label)===t);
  if (!option) {
    // Свободная правка порога для однозначного ресурса. Не отбрасываем
    // незнакомое имя, отрицание или вторую половину пожелания.
    const m=t.match(/^(?:теперь )?(?:нужно|надо|хватит|достаточно|собрать|собери|пусть будет)[: ]+([а-я]+|[1-5])(?: ([а-я -]+))?$/u);
    if (!m) return;
    const value=Number(m[1]) || values.findIndex(words=>words.split(' ').includes(m[1]));
    const hits=guards.flatMap((g,index)=>
      (m[2] ? stem(norm(g.name))===stem(m[2]) : guards.length===1) ? [index] : []);
    if (hits.length!==1 || value<1 || value>guards[hits[0]].max || value===guards[hits[0]].need) return;
    option={index:hits[0],value,label:''};
  }
  const {index,value}=option;
  const automatic=index<0 ? !auto : auto;
  const next=structuredClone(game);
  const target=next.rules.find(r=>r.id===finish.id)!;
  if (index<0) target.when=automatic ? {on:'tick',every:1,kinds:[kind]} : {on:'tap',kinds:[kind]};
  else target.if![index].value=value;
  next.revision={...next.revision,parent,edit:'rule-generated'};
  // Не оставляем на карте инструкцию «три» при новом пороге «два».
  const names=next.presentation.names;
  const hints=guards.map((g,i)=>'Нужно: '+g.name+' ×'+(i===index?value:g.need));
  hints.push((automatic?'Сработает автоматически: ':'Затем коснись: ')+(names?.[kind] ?? 'цель'));
  next.presentation.hints=hints;
  try { return validateV6(next); } catch { return; }
}

const play=(game:GameV6,cells:number[])=>{
  const segments=toTrajectory(cells.map(cell=>({cell,ticks:-1})));
  const ticks=2*cells.length;
  return {segments,ticks,...run(game,segments,ticks)};
};
const winPath=(game:GameV6)=>findWin(game,{depth:6,states:512})?.trajectory.map(m=>m.cell);
const trialParent='00000000-0000-4000-8000-000000000001';

export interface GeneratedRuleWitness {
  rule:string; cell:number; blocked:number[]; allowed:number[]; edit:string; replay:RuleReplay;
}

export function proveGeneratedRule(game:GameV6):GeneratedRuleWitness|undefined {
  const spec=inspect(game);
  if (!spec) return;
  const {finish,kind,targets,goal,guards,options}=spec;
  const allowed=winPath(game);
  if (!allowed?.length) return;
  const yes=play(game,allowed);
  const target=targets[0], cell=target.y*game.world.w+target.x;
  if (!yes.state.won || yes.state.error || !yes.fired.some(f=>f.rule===finish.id && f.obj===target.id) ||
      !yes.became.some(b=>b.obj===target.id && b.kind===goal.kind)) return;
  const negatives:number[][]=[];
  // Отнимаем по одному предмету у КАЖДОГО входа AND. Все остальные
  // условия по-прежнему исполнены, а целевая клетка не меняется.
  for (const guard of guards) {
    const omit=allowed.findLastIndex(c=>game.world.objects.some(o=>
      o.kind===guard.resource && o.y*game.world.w+o.x===c));
    if (omit<0) return;
    const blocked=allowed.filter((_,i)=>i!==omit);
    if (!blocked.length) blocked.push(cell); // с одного клика: пробуем саму цель
    const no=play(game,blocked);
    const vars=no.state.objects[no.state.heroIndex].vars;
    if (no.state.won || no.state.error || no.fired.some(f=>f.rule===finish.id) ||
        no.state.objects.find(o=>o.id===target.id)?.kind!==kind ||
        guards.some(g=>(vars[g.variable]??0)!==g.need-Number(g===guard))) return;
    negatives.push(blocked);
  }
  const option=options[0];
  const edited=editGeneratedRule(game,option.label,trialParent);
  if (!edited) return;
  const revised=winPath(edited);
  if (!revised?.length || !play(edited,revised).state.won) return;
  const blocked=negatives[Math.max(0,option.index)];
  // Тот же ввод с нуля в обеих версиях. Ни текст, ни изменённый счётчик,
  // ни разное число тактов не заменяют реальный эффект и смену победы.
  for (const cells of [blocked,allowed,revised]) {
    const {state:before,segments,ticks}=play(game,cells);
    const after=run(edited,segments,ticks).state;
    if (before.error || after.error || before.won===after.won) continue;
    const result=(s:typeof before)=>s.objects.find(o=>o.id===target.id)?.kind;
    if (result(before)!==(before.won?goal.kind:kind) || result(after)!==(after.won?goal.kind:kind)) continue;
    return {rule:finish.id,cell,blocked,allowed,edit:option.label,replay:{segments,ticks,before,after}};
  }
}
