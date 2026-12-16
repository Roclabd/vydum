import { safeV6, type Store } from './db.ts';
import { safeText } from './text-policy.ts';
import type { RequestIdea } from '../shared/fidelity.ts';
import { rendererFor } from '../shared/v6/board.ts';
import { validateV6, type GameV6, type Kind, type V6Rule, type V6Object } from '../shared/v6/contract.ts';
import { draftIdea } from './generated-draft-idea.ts';
import type { GeneratedOutput } from './generated-receipt.ts';

// These are the existing tap board's glyphs; the rules use them as internal
// slots, while every visible label (including the result) lives in names.
function piece(word:string): [Kind,string] {
  if (/^(?:овц|овеч|овец|крол|кот|щен|звер|мыш|зай)/u.test(word)) return ['critter','🐭'];
  if (/^(?:ягод|клубник|яблок|груш|фрукт)/u.test(word)) return ['berry','🍓'];
  if (/^(?:цвет|ромаш|роз)/u.test(word)) return ['flower','✿'];
  if (/^(?:нот|пес)/u.test(word)) return ['note','♪'];
  if (/^(?:след|отпечат)/u.test(word)) return ['track','🐾'];
  if (/^(?:кам|кристалл|рубин|алмаз|самоцвет)/u.test(word)) return ['stone','◆'];
  return ['star','★'];
}
const add = {do:'add',to:{rel:'hero'},var:'count',value:1} as const;
const become = (kind:Kind) => ({do:'become',to:{rel:'self'},kind} as const);
const needs = (value:number) => ({of:'hero',var:'count',op:'>=',value} as const);

function localBoard(idea:ReturnType<typeof draftIdea>) {
  const { mode, actor, role } = idea;
  const objects:V6Object[] = [{id:'hero',kind:'hero',x:0,y:0}];
  const rules:V6Rule[] = [];
  const names:Partial<Record<Kind,string>> = {hero:actor ?? 'Герой'};
  const kept = new Set<string>();
  if (actor) kept.add(actor);
  function label(word:string | undefined, backup:string) {
    if (word) kept.add(word);
    return word ?? backup;
  }
  function place(kind:Kind,cell:number) {
    objects.push({id:'piece-'+objects.length,kind,x:cell%3,y:Math.floor(cell/3)});
  }
  function rule(when:V6Rule['when'], then:V6Rule['then'], guards:V6Rule['if']=[]) {
    rules.push({id:'gen-tap-'+rules.length,when,if:guards,then});
  }
  let title:string, hints:string[], description:string;
  let goal:GameV6['goal'];
  if (mode==='gate' || mode==='collect') {
    const n=idea.count || (mode==='gate' && !idea.enclosure ? 2 : 3);
    const resource=label(idea.resource,mode==='gate' ? 'ключи' : 'звёзды');
    const [kind,icon]=piece(resource);
    names[kind]=resource;
    names.studied=idea.enclosure ? 'В загоне' : 'Собрано';
    if (idea.enclosure) kept.add('загон');
    for (const cell of [0,2,4,3,5].slice(0,n)) place(kind,cell);
    rule({on:'tap',kinds:[kind]},[add,become('studied')]);
    title=resource;
    hints=[(idea.enclosure ? 'Отправь в загон' : 'Собери касанием')+' '+icon+' «'+resource+'» × '+n];
    description=(idea.enclosure ? 'отправь в загон' : 'собери касанием')+' «'+resource+'» × '+n;
    goal={type:'count',kind:'studied',atLeast:n};
    if (mode==='gate') {
      title=names.bridge=label(idea.target,'дверь');
      names.alibi=idea.conditionalLight?'Зажжён':'Открыто';
      place('bridge',7);
      rule(idea.auto ? {on:'tick',every:1,kinds:['bridge']} : {on:'tap',kinds:['bridge']},
        [become('alibi')],[needs(n)]);
      goal={type:'count',kind:'alibi',atLeast:1};
      const next = idea.auto ? 'не нажимай на ═ «'+title+'» — '+(idea.conditionalLight?'загорится автоматически':'откроется без помощи') : 'затем нажми ═ «'+title+'»';
      hints.push(idea.auto ? 'На ═ «'+title+'» нажимать не нужно' : 'Затем нажми ═ «'+title+'»');
      description+='; '+next;
    }
  } else if (mode==='zone') {
    const melting=/^(?:та|раста|растоп|плав)/u.test(idea.reaction);
    const freezing=/^(?:зам|леден)/u.test(idea.reaction);
    const growing=/^(?:расцвет|прораст|выраст|раст[её]т)/u.test(idea.reaction);
    const result = melting ? 'stream' : freezing ? 'stone' : growing ? 'bloom' : 'alibi';
    const effect = melting ? 'Растаяло' : freezing ? 'Замёрзло' : growing ? 'Расцвело' : 'В зоне';
    title=names.island=label(idea.subject,melting ? 'лёд' : freezing ? 'капля' : growing ? 'бутон' : 'герой');
    names.shadow=label(idea.zone,melting ? 'тепло' : freezing ? 'холод' : 'свет');
    names.studied='Выбрано';
    names[result]=effect;
    place('island',3); place('shadow',4);
    rule({on:'tap',kinds:['island']},[add,become('studied')]);
    rule({on:'tap',kinds:['shadow']},[{do:'become',to:{rel:'neighbors',kinds:['studied']},kind:result}],[needs(1)]);
    goal={type:'count',kind:result,atLeast:1};
    hints=['Нажми ● «'+title+'», затем ◐ «'+names.shadow+'»', 'Результат: '+effect.toLowerCase()];
    description='выбери «'+title+'», а затем зону «'+names.shadow+'». Результат: '+effect.toLowerCase();
  } else {
    title=names.beacon=label(idea.destination,'финиш');
    names.track=label(idea.path,'следы');
    names.stone='Пройдено';
    names.alibi='На месте';
    // Each next step is armed by the previous one, not a reskinned collection.
    for (const [i,cell] of [6,7,8].entries()) {
      place('track',cell);
      objects.at(-1)!.vars={height:i};
      rule({on:'tap',kinds:['track']},[add,become('stone')],
        [{of:'self',var:'height',op:'==',value:i},{of:'hero',var:'count',op:'==',value:i}]);
    }
    place('beacon',5);
    rule({on:'tap',kinds:['beacon']},[become('alibi')],[needs(3)]);
    goal={type:'count',kind:'alibi',atLeast:1};
    hints=['Касайся 🐾 «'+names.track+'» слева направо','Потом нажми ⚑ «'+title+'»'];
    description='пройди три шага по порядку и коснись флажка «'+title+'»';
  }
  if (actor) hints.unshift('Твой герой: '+actor);
  const game=validateV6({
    version:6,revision:{engine:'v6.1',parent:null,edit:null,seed:1},
    intent:{role,actions:['solve'],forbidden:[],promises:[]},controls:{kind:'tap'},
    world:{dim:'2d',w:3,h:3,objects},rules,goal,
    presentation:{hero:role,camera:'top',title:'Пробная игра - '+title,names,hints},
  });
  const changed=['Вместо всей идеи пока одно задание: '+description+'.'];
  return {game,id:'draft-'+mode,kept:[...kept],changed};
}

export function playableReplacement(wish:RequestIdea,store:Store) {
  if (!wish.text.trim() || !safeText(wish.text)) return;
  let board=localBoard(draftIdea(wish));
  // A safe input may still make an unsuitable combination with stock text.
  // Never publish that combination, or turn the child away because of a label.
  if (!safeV6(board.game) || !board.changed.every(safeText)) {
    board=localBoard(draftIdea({...wish,text:'Путь',idea:{...wish.idea,decor:[]}}));
    board.kept=[];
  }
  if (!safeV6(board.game) || !board.changed.every(safeText) || rendererFor(board.game)!=='tap') return;
  const proof=store.proveV6(board.game)?.certificate;
  if (proof) return {...board,proof};
}

export function previewOutput(game:GameV6,aiAttempts:number,kept:readonly string[] = [],changed?:readonly string[]):GeneratedOutput {
  return {source:'draft',aiAttempts,canUpgrade:true,kept:[...kept],
    changed:[...(changed ?? ['Вместо всей идеи пока пробный вариант «'+game.presentation.title+'».'])]};
}

export function exactOutput(game:GameV6,source:'model'|'cache'|'card',aiAttempts:number,
  kept?:readonly string[],changed:readonly string[]=[]):GeneratedOutput {
  return {source,aiAttempts,canUpgrade:false,kept:[...(kept ?? game.presentation.hints ?? [])].slice(0,16),changed:[...changed]};
}
