import {z} from 'zod';
export const themes = ['cloud','flat','reef','orbit','park','market','volcano','forest','ice'] as const;
export const objects = ['cafe','house','tower','mail','sugar','fish','nest','plant','water','ride','shelf','star','icecream','bridge','tree','rock','dragon','shop','battery','secret','lamp','seed','gate','spring'] as const;
export const moves = ['walk','run','fly','swim','drive'] as const;
export const jobs = ['deliver','cook','collect','rescue','grow','build','explore','freeze'] as const;
const coord=z.number().finite().min(-65).max(65);
const point={x:coord,z:coord};
const index=z.number().int().min(0).max(15);
const island=z.object({...point,r:z.number().min(2).max(28),height:z.number().min(0).max(16),stretch:z.number().min(.4).max(2)}).strict();
const item=z.object({id:z.number().int().min(0).max(255),kind:z.enum(objects),...point,land:index,scale:z.number().min(.35).max(3),behavior:z.enum(['still','wander','follow','help','quest'])}).strict();
export const spaceSchema=z.object({
  version:z.literal(1),seed:z.number().int().min(0).max(2147483647),theme:z.enum(themes),
  hero:z.enum(['dragon','ant','cat','diver','pilot','builder']),move:z.enum(moves),
  lands:z.array(island).min(1).max(16),items:z.array(item).max(128),
  jobs:z.array(z.enum(jobs)).min(1).max(8),target:z.number().int().min(1).max(12),
  night:z.boolean(),drift:z.boolean(),glow:z.boolean(),gravity:z.number().min(1).max(30),
  cloudJump:z.literal(3).optional(),
  cloudTrail:z.strictObject({
    clouds:z.array(index).min(1).max(15), delayMs:z.union([z.literal(0),z.literal(1000)]), flag:index,
  }).optional(),
  doubleJump:z.boolean().optional(),
  start:z.object(point).strict()
}).strict();
export type Space=z.infer<typeof spaceSchema>;
export type Land=Space['lands'][number];
export type Item=Space['items'][number];
export type Point={x:number;z:number};
export type Theme=Space['theme'];
export type Job=Space['jobs'][number];
export type Kind=Item['kind'];
export const progressSchema=z.object({score:z.number().int().min(0).max(9999),done:z.array(z.number().int().min(0).max(255)).max(128),cargo:z.enum(['none','order','icecream','mail','fish','water','seed','battery']),frozen:z.boolean()}).strict();
export type Progress=z.infer<typeof progressSchema>;
export function emptyProgress():Progress{return {score:0,done:[],cargo:'none',frozen:false}}
export type Avatar=Point & {y:number;yaw:number};

// The second impulse reaches a shelf that an ordinary ground jump (2.8 m) cannot.
export function shelfHeight(world:Space,item:Item){
  if(world.cloudTrail && item.kind==='mail')return 1.8;
  return world.doubleJump && item.kind==='sugar' ? 4.2 : 0;
}
