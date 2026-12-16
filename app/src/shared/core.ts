import { z } from 'zod';

const label=z.string().trim().min(1).max(28).regex(/^[\p{L} -]+$/u);
const token=z.number().int().min(0).max(7);
const formula=z.strictObject({ take:z.array(token).min(1).max(3), give:token });
export const programSchema=z.strictObject({
  rules:z.array(formula).min(2).max(7),
  goal:token,
  count:z.number().int().min(1).max(3)
});
export type Program=z.infer<typeof programSchema>;
export const planSchema=z.strictObject({
  title:z.string().trim().min(1).max(36).regex(/^[\p{L}«» -]+$/u),heroName:label,items:z.array(label).min(4).max(8),
  verbs:z.array(label).min(2).max(7),program:programSchema
});
export type Plan=z.infer<typeof planSchema>;
export const worlds=['Небо','Космос','Лес','Море','Закат'] as const;
export const heroes=['Кот','Дракон','Зайчик','Пингвин','Лисёнок','Робот','Единорог','Жираф'] as const;
export const stickers=['🍓','🍋','🍄','💎','🧁','⭐','🍯','🦋','🌙','🪐','🫐','🎁'] as const;
export const artSchema=z.strictObject({
  creature:z.strictObject({body:z.enum(['Круг','Капля','Кубик']),tone:z.enum(['Лимон','Мята','Персик','Сирень']),face:z.enum(['Улыбка','Соня','Восторг'])}).optional(),
  world:z.enum(worlds).optional(),hat:z.enum(['Без шляпы','👑','🎩','🎀','🌸']).optional(),
  icons:z.array(z.enum(stickers).nullable()).max(8).optional(),
  tune:z.string().regex(/^[0-7]{8}$/).optional(),
  rounds:z.number().int().min(1).max(3).optional()
});
export const recordSchema=planSchema.extend({
  art:artSchema.optional(),
  version:z.literal(5),law:z.union([z.literal(0),z.literal(1)]),
  template:z.string().regex(/^[a-f0-9]{64}$/),origin:z.enum(['local','model','reuse'])
});
export type CoreGame=z.infer<typeof recordSchema>;
export const initial=()=>Array<number>(8).fill(0);
export function inputs(p:Program,i:number,law:number){
  return p.rules[i].take.map(n=>law&&n<2?1-n:n);
}
export function step(p:Program,state:number[],a:number,law:number){
  if(!Number.isInteger(a)||a<0||a>=2+p.rules.length)return null;
  const next=state.slice();
  if(a<2)next[a]++;
  else{
    for(const n of inputs(p,a-2,law))if(--next[n]<0)return null;
    next[p.rules[a-2].give]++;
  }
  return next.some((n,i)=>n>(i===p.goal?p.count:3))?null:next;
}
export function solve(p:Program,law:number,start=initial()){
  const q=[{s:start,path:[] as number[]}],seen=new Set([start.join()]);
  for(let i=0;i<q.length&&i<3000;i++){
    const {s,path}=q[i];
    if(s[p.goal]>=p.count)return path;
    if(path.length>=14)continue;
    for(let k=p.rules.length+1;k>=0;k--){const a=k<2&&law===0?1-k:k;
      const t=step(p,s,a,law);
      if(!t||seen.has(t.join()))continue;
      seen.add(t.join());q.push({s:t,path:[...path,a]});
    }
  }
}
export function replay(p:Program,law:number,path:number[]){
  let s=initial();
  for(const a of path){
    const t=step(p,s,a,law);if(!t)return false;s=t;
    if(s[p.goal]>=p.count)return true;
  }
  return false;
}
export function certify(plan:Plan){
  const {items,verbs,program:p}=plan;
  if(new Set(items).size!==items.length||verbs.length!==p.rules.length||p.goal!==items.length-1||
    p.rules.some(r=>r.give<2||r.give>p.goal||r.take.some(n=>n>=r.give)))return;
  const paths=[solve(p,0),solve(p,1)];
  for(const [i,path] of paths.entries()){
    if(!path||path.length<4||replay(p,1-i,path)||!replay(p,i,path))return;
    if(!path.includes(0)||!path.includes(1)||new Set(path.filter(n=>n>=2)).size<2)return;
  }
  return {paths:paths as number[][],limit:Math.max(...paths.map(p=>p!.length))+1};
}
export function texts(p:Plan){return [p.title,p.heroName,...p.items,...p.verbs]}
export function parseCore(x:unknown){
  const g=recordSchema.safeParse(x);
  return g.success&&certify(g.data)?g.data:undefined;
}

