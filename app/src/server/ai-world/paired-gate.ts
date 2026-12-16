import { z } from 'zod';
import { compile, play, step, type AiWorld, type CompiledWorld, type Direction } from '../../shared/ai-world/engine.ts';
import { disabledMainStaticallyUnwinnable } from '../../shared/ai-world/static-proof.ts';
import { isAiWorldGlyph } from '../../shared/ai-world/glyph.ts';
import { safeText } from '../text-policy.ts';
import type { AiWorldBuildResult } from './plan.ts';

const actor = z.strictObject({
  name: z.string().trim().min(2).max(24).refine(safeText),
  emoji: z.string().refine(isAiWorldGlyph),
});
const recipe = z.strictObject({
  kind: z.enum(['paired_gate', 'unsupported']),
  hero: actor, cargo: actor, plates: actor, gate: actor,
});
const shape = {
  type: 'object', additionalProperties: false, required: ['name', 'emoji'],
  properties: {name:{type:'string'},emoji:{type:'string'}},
};
export const pairedGateResponseSchema = {
  type:'object', additionalProperties:false, required:['kind','hero','cargo','plates','gate'],
  properties:{kind:{type:'string',enum:['paired_gate','unsupported']},hero:shape,cargo:shape,plates:shape,gate:shape},
};
export const pairedGatePrompt = [
  'Выбери один формат игры: paired_gate или unsupported. Верни только JSON по схеме, без кода и карты.',
  'paired_gate подходит, если мост, дверь или ворота открыты только пока два подвижных груза стоят на двух плитах одновременно.',
  'При уходе груза вход закрывается. Игрок толкает грузы и доходит до финиша за проходом.',
  'hero, cargo, plates и gate: назови героя, груз, вид площадки и проход словами ребёнка, не техническими именами.',
  'Если важная часть идеи требует другого действия или условия, выбери unsupported, не подменяй замысел.',
].join(' ');

const canon = (t:string) => t.normalize('NFC').toLowerCase().replace(/ё/g,'е');
const gateWords = [/мост/u,/ворот/u,/двер/u];
const cargoWords = [/кам(?:ен|н)/u,/ящик/u,/блок/u,/груз/u,/короб/u,/куб/u];
const plateWords = [/плит/u,/площад/u,/платформ/u,/кноп/u,/постамент/u];
const matches = (xs: readonly RegExp[], t: string, label: string) =>
  xs.filter(re=>re.test(t)).every(re=>re.test(canon(label)));

export function pairedGateRequested(text:string):boolean {
  const t=canon(text);
  return gateWords.some(re=>re.test(t)) && cargoWords.some(re=>re.test(t)) && plateWords.some(re=>re.test(t)) &&
    /(?:^|[^а-я0-9])(?:2|дв(?:е|а|ух)|об[ае])(?=$|[^а-я0-9])/u.test(t) &&
    /(?:откро|откры|подним|проход|пуска)/u.test(t) &&
    /(?:пока|когда|одновремен|если|обе|обоих|вместе)/u.test(t);
}

// Gate access is a narrow positive grammar, not keyword voting. Other
// versions of the idea may be queued for support, but are not model requests.
const gateSubjects = ['мост','ворота','дверь'] as const;

function pairedGateSubject(text:string): typeof gateSubjects[number] | false {
  if (!pairedGateRequested(text)) return false;
  const rawClauses=canon(text).split(/[.!?;]+/u).map(clause=>clause.trim()).filter(Boolean);
  const clauses=rawClauses.map(clause=>clause.replace(/[,–—:]/gu,' ').replace(/\s+/gu,' ').trim());
  const opens=clauses.flatMap((clause,i)=>/(?:^| )(?:(?:откро|откры|подним|пуска)[а-я]*|можно пройти)(?: |$)/u.test(clause)?[i]:[]);
  if (opens.length!==1) return false;
  const [index]=opens;
  const scope=clauses[index];
  if (!gateWords.some(re=>re.test(scope)) ||
      !/(?:^| )(?:пока|когда|если|при условии)(?: |$)/u.test(scope) ||
      /(?:^| )(?:не|ни|никогда|без|или|либо|но|люб[а-я]*|одн(?:а|ой|ого|у)|хотя бы|по очереди|пуст[а-я]*|свободн[а-я]*)(?: |$)/u.test(scope) ||
      /(?:таймер|секунд|микрофон|тряс|треть)/u.test(canon(text))) return false;
  const cargo='(?:камен[а-я]*|камн[а-я]*|ящик[а-я]*|груз[а-я]*|блок[а-я]*|короб[а-я]*|куб[а-я]*)';
  const pad='(?:плит[а-я]*|площад[а-я]*|платформ[а-я]*|кноп[а-я]*|постамент[а-я]*)';
  const exactCargo='(?:2|два|две|оба|обе) '+cargo;
  const bothPlaces='на (?:2|двух|обеих) (?:разных )?'+pad;
  const present='(?:стоят|лежат|находятся|размещены|поставлены)';
  const pause='(?: одновременно| сейчас)?';
  const positive=[
    exactCargo+pause+' (?:'+present+' )?'+bothPlaces,
    bothPlaces+pause+' '+present+pause+' '+exactCargo,
    '(?:две|обе) (?:разные )?'+pad+pause+' занят[а-я]* (?:двумя )?'+cargo,
    'на каждой из двух '+pad+' (?:стоит|лежит|находится) (?:по одному )?'+cargo,
  ].join('|');
  const opensNow='(?:(?:будет |будут )?открыт[аы]?|открыва(?:ется|ются)|откро(?:ется|ются))';
  const condition='(?:только )?(?:пока|когда|если|при условии) ';
  const wrapper='(?:(?:хочу|сделай так|пусть) чтобы )?';
  const gate=gateSubjects.find(gate=>[
    new RegExp('^'+wrapper+gate+' '+opensNow+' '+condition+'(?:'+positive+')$','u'),
    new RegExp('^'+wrapper+condition+'(?:'+positive+') (?:то )?'+gate+' '+opensNow+'$','u'),
    new RegExp('^(?:открой|откройте) '+gate+' '+condition+'(?:'+positive+')$','u'),
  ].some(re=>re.test(scope)));
  if (!gate) return false;
  // Do not approve a positive clause while silently dropping a second goal.
  // Optional extras are limited to an explicit hero, closing on removal,
  // and walking to the flag. Everything else is outside this pilot.
  const removal=new RegExp('^(?:если |когда )?(?:сдвинуть|убрать|сдвину|уберу) (?:один |одну |одного )?'+cargo+
    ' '+gate+' (?:закроется|закроются|закрывается|закрываются)$','u');
  return clauses.every((clause,i)=>i===index ||
    /^мой герой\s*[—–:-]\s*[а-я]{2,18}(?: +[а-я]{2,18})?$/u.test(rawClauses[i]) ||
    /^я (?:робот|роботик|кот|котик|кошка|котенок|собака|щенок|пес|лиса|лисенок|еж|ежик|гном|дракон|панда|енот|выдра|сова|совенок|птица|принц|принцесса|рыцарь)$/u.test(clause) ||
    /^(?:потом |затем )?(?:дойду|дойти|доберусь|доберись|хочу дойти|цель дойти) (?:до|к) (?:флажк[а-я]*|флаг[а-я]*|финиш[а-я]*)$/u.test(clause) ||
    removal.test(clause)) ? gate : false;
}

export const pairedGateSupported = (text:string):boolean => Boolean(pairedGateSubject(text));

function singleGateLabel(label:string,subject:typeof gateSubjects[number]):boolean {
  // One physical noun, with an optional descriptive adjective, not a list.
  const qualified=new RegExp('^(?:[а-я]{2,18}(?:ый|ий|ой|ая|яя|ые|ие) )?'+subject+'$','u');
  return qualified.test(canon(label));
}

function fixture(d:z.infer<typeof recipe>):AiWorld {
  // Fixed small topology, variable safe names. The wall is a cut separating
  // the entrance and exit, with exactly one gate cell. Both crates can be
  // pushed off their plates and put back without requiring multitouch.
  return {
    title: 'Две плиты и проход',
    goal: 'Поставь оба груза на плиты и доберись до флажка. Без одного груза проход снова закрыт.',
    hero:d.hero,
    kinds:{
      crate:{...d.cargo,char:'c',push:true},
      left:{...d.plates,name:'Верхняя '+d.plates.name,char:'a'},
      right:{...d.plates,name:'Нижняя '+d.plates.name,char:'b'},
      wall:{name:'Стена',emoji:'🧱',solid:true,char:'w'},
      gate:{...d.gate,solid:true,char:'g'},
      open:{name:'Открыто: '+d.gate.name,emoji:d.gate.emoji==='✨'?'🟢':'✨',char:'o'},
      exit:{name:'Финиш',emoji:'🚩',char:'f'},
    },
    ground:['.....w..','..a..w..','........','..b..w..','.....w..'],
    things:['........','.c......','@....g.f','.c......','........'],
    rules:[
      {when:'auto',if:['pair crate left right 1'],do:['turn all gate open']},
      {when:'auto',if:['pair crate left right 0'],do:['turn all open gate']},
      {when:'touch exit',if:['any open'],do:['win']},
    ],
    main:0,
  };
}

// Only display labels come from the provider. This witness belongs to the
// fixed board above; replay it after compilation rather than searching again.
const winningTrace='URDLDRURRRRRR';
const has=(world:CompiledWorld,path:string,kind:string)=>play(world,path).obj.some(([k])=>k===kind);
function witnesses(world:CompiledWorld) {
  const gate = 2 * world.w + 5;
  // A solid wall spans the full height at x=5 except for the door cell.
  // Nothing can move a wall or the original door; only the checked rules
  // change the door's kind. Validate the cut independently of the win rule.
  if (world.w !== 8 || world.h !== 5 || world.ground[gate] ||
      ![0,1,3,4].every(y => world.ground[y * world.w + 5] === 'wall' && world.K.wall.solid) ||
      !world.K.gate.solid || world.K.gate.push ||
      !world.start.obj.some(([kind,cell]) => kind === 'gate' && cell === gate)) return false;
  for (const [one,both,blocked] of [['UR','URDLDR','URRR'],['DR','DRULUR','DRRR']]) {
    const removed=both+'R';
    if (!has(world,'','gate') || !has(world,one,'gate') || !has(world,both,'open') ||
        !has(world,removed,'gate') || has(world,removed,'open') ||
        play(world,removed+blocked).hero % world.w >= 5) return false;
  }
  return true;
}

export function buildPairedGate(raw:unknown,text:string,deadline:number):AiWorldBuildResult {
  const a=recipe.safeParse(raw);
  const subject=pairedGateSubject(text);
  if (!a.success || a.data.kind!=='paired_gate' || !subject)return {ok:false,reason:'unsupported'};
  const t=canon(text),d=a.data;
  if (/(?:не открыва|без плит|таймер|секунд|микрофон|тряс|два разных груза|треть)/u.test(t) ||
      !singleGateLabel(d.gate.name,subject)||!matches(cargoWords,t,d.cargo.name)||!matches(plateWords,t,d.plates.name))
    return {ok:false,reason:'intent'};
  const expired=()=>!Number.isFinite(deadline) || Date.now()>=deadline;
  if (expired()) return {ok:false,reason:'exhausted'};
  const world=fixture(d),compiled=compile(world);
  if ('err' in compiled || !witnesses(compiled))return {ok:false,reason:'compile'};
  // The trace proves a win; the static certificate excludes every win with
  // main disabled. Unknown is rejection, not permission to skip that proof.
  if (!disabledMainStaticallyUnwinnable(compiled)) return {ok:false,reason:'gate-proof'};
  let state=compiled.start,crossed=false;
  for (let i=0;i<winningTrace.length;i++) {
    if (expired()) return {ok:false,reason:'exhausted'};
    const next=step(compiled,state,winningTrace[i] as Direction);
    if (next.end && (next.end!=='win' || i!==winningTrace.length-1))
      return {ok:false,reason:'gate-proof'};
    if (state.hero % compiled.w < 5 && next.hero % compiled.w >= 5) {
      const positive=state.obj.some(([k,c])=>k==='crate'&&compiled.ground[c]==='left') &&
                     state.obj.some(([k,c])=>k==='crate'&&compiled.ground[c]==='right');
      if (!positive || next.hero!==2*compiled.w+5 || !state.obj.some(([k,c])=>k==='open'&&c===next.hero))
        return {ok:false,reason:'gate-proof'};
      crossed=true;
    }
    state=next;
  }
  if (expired()) return {ok:false,reason:'exhausted'};
  return crossed && state.end==='win' ? {ok:true,world,solution:winningTrace,main:0}
    : {ok:false,reason:'gate-proof'};
}
