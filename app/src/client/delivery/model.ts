import {generateWorld3} from '../../shared/v6/world3d-gen/generate.ts';
import {themes,type Theme} from './fixture.ts';
import {z} from 'zod';

// Temporary local fixture on an existing, seeded World3 graph. No server version
// or publication is invented. Replace the reducer when Opus exposes delivery.
const source=generateWorld3('giant',17).world;
export const islands=source.nodes.filter(n=>/^f[0-2][0-2]$/.test(n.id));
export const paths=source.links.filter(l=>[l.a,l.b].every(id=>islands.some(n=>n.id===id))&&
  (l.a[1]===l.b[1]||l.a[2]===l.b[2]));
export const station='f11';
export const guests=['Зайчик','Лисёнок'] as const;
export const flavors=['Клубника','Черника'] as const;
export const orders=['Клубничное','Черничное'] as const;
export const place=(id:string)=>['Левый берег','Поляна','Сосны','Водопад','Пролив','Облака','Утёс','Маяк','Бухта'][Number(id[1])*3+Number(id[2])];
const land=z.enum(['f00','f01','f02','f10','f12','f20','f21','f22']);
const spot=z.union([land,z.literal(station)]);
const rules=z.strictObject({
  cafe:land, customer:land, shade:z.boolean(), melts:z.boolean(), cold:z.union([z.literal(-12),z.literal(-9)]),
}).refine(r=>r.cafe!==r.customer);
const index=z.union([z.literal(0),z.literal(1)]);
const trip=z.strictObject({
  order:index.nullable(),at:spot, portions:z.number().int().min(0).max(2),temperature:z.number().int().min(-12).max(0),
  distance:z.number().int().min(0).max(9999),night:z.boolean(),ice:z.boolean(),won:z.boolean(),
});
export const snapshot=z.strictObject({rules,trip});
export type Snapshot=z.infer<typeof snapshot>;
export type Rules=Snapshot['rules'];
export type Trip=Snapshot['trip'];
export const original:Rules={cafe:'f01',customer:'f21',shade:false,melts:false,cold:-12};
export function start(r:Rules,order:Trip['order']=null):Trip{
  return {at:r.cafe,order,portions:0,temperature:0,distance:0,night:false,ice:false,won:false};
}
export function icy(r:Rules,t:Trip){return !r.melts||r.shade||t.night}
export function revise(s:Snapshot,r:Rules):Snapshot {
  const t={...s.trip};
  if(t.at===s.rules.cafe)t.at=r.cafe;
  if(!icy(r,t)){
    if(t.at===station)t.at=s.rules.cafe===r.cafe?r.cafe:s.rules.cafe;
    t.ice=false;
  }
  return {rules:r,trip:t};
}
export function revision(text:string,r:Rules):Rules|undefined{
  const words=text.toLowerCase().replaceAll('ё','е');
  if(/не (тает|растает|тая)/.test(words))return {...r,melts:false};
  if(/солн|свет|дн[её]м/.test(words)&&/та[яеюй]|растает/.test(words))return {...r,melts:true};
  if(/(тень|тени|навес)/.test(words))return {...r,shade:!/(убери|сними|без)/.test(words)};
  return undefined;
}
export function changes(a:Rules,b:Rules){
  const list:string[]=[];
  if(a.cafe!==b.cafe)list.push('Кафе · '+place(a.cafe)+' → '+place(b.cafe));
  if(a.customer!==b.customer)list.push('Клиент · '+place(a.customer)+' → '+place(b.customer));
  if(a.shade!==b.shade)list.push(b.shade?'У воды появится навес':'Навес исчезнет');
  if(a.cold!==b.cold)list.push('Морозилка · '+a.cold+' → '+b.cold+' °C');
  if(a.melts!==b.melts)list.push(b.melts?'На солнце лёд растает':'Лёд выдержит солнце');
  return list;
}
export function linksFrom(at:string){
  return paths.filter(l=>l.a===at||l.b===at).map(l=>({to:l.a===at?l.b:l.a,length:l.length}));
}
// Every shore can be reached with two portions and the channel can be
// frozen at night. Even that best route must stay below melting point.
const warming=(meters:number)=>Math.ceil(meters/6);
export function minimumWarming(r:Rules){
  const best=new Map<string,number>([[r.cafe,0]]);
  const remaining=new Set(islands.map(n=>n.id));
  const cost=(id:string)=>best.get(id)??Infinity;
  while(remaining.size){
    const from=[...remaining].sort((a,b)=>cost(a)-cost(b))[0];
    remaining.delete(from);
    if(from===r.customer)return cost(from);
    for(const edge of linksFrom(from)){
      best.set(edge.to,Math.min(cost(edge.to),cost(from)+warming(edge.length)));
    }
  }
  return Infinity;
}

export type Move={kind:'order';value:0|1}|{kind:'scoop'|'freeze'|'wait'|'deliver'}|{kind:'fly';to:string};
export function step(r:Rules,previous:Trip,move:Move,theme:Theme='cafe'){
  const t={...previous};
  const done=(message:string,ok=true)=>({trip:ok?t:previous,message,ok});
  if(t.won)return done('Заказ уже доставлен.',false);
  if(move.kind==='order'){
    if(t.order!==null)return done('Заказ уже выбран.',false);
    t.order=move.value;
    if(theme==='reef')return done('Удерживай кнопку, чтобы спасти рыбку из сети.');
    if(theme==='post')return done('Возьми письмо на почте. Для пути через грозу пригодятся два.');
    return done('Приготовь одну порцию для клиента или две для переправы.');
  }
  if(t.order===null)return done('Сначала выбери заказ.',false);
  if(move.kind==='scoop'){
    if(t.at!==r.cafe||t.portions>=2)return done('В лапах помещаются только две вещи.',false);
    t.portions++;t.temperature=r.cold;
    if(theme!=='cafe')return done(t.portions===1?'Теперь можно идти в обход или взять ещё один груз.':'Хватит и на переправу, и на доставку!');
    return done(t.portions===1?'Можно лететь в обход. Для льда нужна ещё порция.':'Теперь можно съесть одну порцию и заморозить пролив.');
  }
  if(move.kind==='wait'){
    if(t.at===station)return done('Сначала покинь переправу.',false);
    t.night=!t.night;
    if(!icy(r,t))t.ice=false;
    if(theme!=='cafe')return done(t.night?'Наступила ночь. Короткий путь теперь безопасен.':'Снова день.');
    return done(t.night?'Стемнело. Теперь лёд не растает.':'Снова день.');
  }
  if(move.kind==='freeze'){
    if(!linksFrom(t.at).some(l=>l.to===station)||!t.portions||t.ice)return done('Нужны порция и берег у воды.',false);
    t.portions--;t.ice=icy(r,t);
    if(!t.portions)t.temperature=0;
    if(theme!=='cafe')return done(t.ice?'Путь открыт. Пересекай пролив!':'На солнце путь снова закрыт. Дождись ночи или облети сбоку.');
    return done(t.ice?'Лёд держится! Теперь можно пересечь пролив.':'Солнце растопило лёд. Дождись ночи или облети воду.');
  }
  if(move.kind==='deliver'){
    if(t.at!==r.customer||!t.portions)return done('Нужна холодная порция у клиента.',false);
    t.won=true;t.portions--;
    if(theme!=='cafe')return done(theme==='reef'?'Рыбка добралась до дома!':'Письмо у адресата!');
    return done(guests[t.order]+' получил мороженое!');
  }
  if(move.kind!=='fly')return done('Выбери участок.',false);
  const link=linksFrom(t.at).find(l=>l.to===move.to);
  if(!link)return done('Лети по линии на соседний остров.',false);
  if(move.to===station&&!t.ice)return done('Пролив закрыт. Открой путь или двигайся по краю.',false);
  t.at=spot.parse(move.to);t.distance=Math.min(9999,t.distance+link.length);
  if(theme!=='cafe')return done(t.at===r.customer&&t.portions?'Ты на месте! Заверши доставку.':'Выбирай соседний остров.');
  if(t.portions){
    t.temperature=Math.min(0,t.temperature+warming(link.length));
    if(!t.temperature){t.portions=0;return done('Мороженое растаяло. Вернись в кафе за новой порцией.')}
  }
  return done(t.at===r.customer&&t.portions?'Клиент рядом. Отдай мороженое!':t.portions?'До нуля мороженое останется холодным.':'Вернись в кафе за мороженым.');
}

export function previewFreeze(s:Snapshot,r:Rules){
  const at=linksFrom(s.trip.at).some(l=>l.to===station)?s.trip.at:'f01';
  const base:Trip={...s.trip,at,order:s.trip.order??0,portions:2,temperature:-12,night:false,ice:false,won:false};
  return {at,before:step(s.rules,base,{kind:'freeze'}).trip.ice,after:step(r,base,{kind:'freeze'}).trip.ice};
}

export const projectSchema=z.strictObject({
  format:z.literal(1),theme:z.enum(themes).default('cafe'),id:z.string().uuid(),source:z.string().uuid().nullable(),
  current:snapshot,versions:z.array(snapshot).min(1).max(24),
});
export type Project=z.infer<typeof projectSchema>;
export function create(theme:Theme='cafe'):Project{
  const current={rules:original,trip:start(original)};
  return {format:1,theme,id:crypto.randomUUID(),source:null,current,versions:[current]};
}
export const localKey='vydum.route.1';
export function readProject(value:string|null):Project|undefined{
  try{return value?projectSchema.parse(JSON.parse(value)):undefined}catch{return undefined}
}
// Share a compact immutable, allowlisted scene in a fragment. No nickname,
// child text, session ID or executable markup enters the link.
const share=z.strictObject({theme:z.enum(themes).default('cafe'),id:z.string().uuid(),current:snapshot});
export function shareUrl(project:Project){
  return location.origin+'/lab?world=delivery#scene='+btoa(JSON.stringify({theme:project.theme,id:project.id,current:project.current}));
}
export function decodeScene(hash:string):Project|undefined{
  if(!hash.startsWith('#scene=')||hash.length>1200)return;
  try{
    const {theme,id,current}=share.parse(JSON.parse(atob(hash.slice(7))));
    return {format:1,theme,id,source:null,current,versions:[current]};
  }catch{return}
}
