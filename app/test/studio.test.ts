import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localPlan} from '../src/server/core.ts';
import {studioRequest,checkEdit,interpret} from '../src/server/studio.ts';
import {keyOf} from '../src/server/core-policy.ts';
import {playableStored} from '../src/server/moderation.ts';
const plan=localPlan('кафе дракона с мороженым')!;
const base={...plan,version:5 as const,origin:'local' as const,template:keyOf(plan),law:0 as const};
function req(text:string){
 return studioRequest.parse({edits:{title:plan.title,heroName:plan.heroName,items:plan.items,program:plan.program,art:{},law:0},save:false,text,focus:2})
}
test('studio — names, ingredient, continuation, both rules proved',async()=>{
 const renamed=await interpret(base,req('замени сахар на мёд'));
 assert.equal(renamed.game?.items[1],'Мёд');
 assert.equal(renamed.game?.art?.icons?.[1],'🍯');
 const next=await interpret(renamed.game!,req('добавь мёд'));
 assert.deepEqual(next.game?.program.rules[0].take,[0,1]);
 assert.ok(playableStored(next.game));
 const again=await interpret(next.game!,{...req('Ещё'),history:['добавь мёд']});
 assert.deepEqual(again.game?.program.rules[0].take,[0,1,1]);
 assert.deepEqual(base.program.rules[0].take,[0]);
 assert.ok(!('game' in await interpret(again.game!,req('добавь мёд'))))
});
test('studio — typed edits reject contacts, invalid paths and unknown fields',()=>{
 const q=req('Хочу лес');
 assert.equal(studioRequest.safeParse({...q,edits:{...q.edits,script:'foo'}}).success,false);
 assert.equal(studioRequest.safeParse({...q,edits:{...q.edits,art:{world:'foo'}}}).success,false);
 assert.equal(checkEdit(base,{...q.edits,title:'Напиши мне'}),undefined);
 assert.equal(checkEdit(base,{...q.edits,program:{...plan.program,count:3}}),undefined);
 assert.ok(checkEdit(base,q.edits))
});
test('studio — edits are atomic, conflicting worlds ask for clarification',async()=>{
 const g=(await interpret(base,req('Хочу кота в короне на Луне'))).game!;
 assert.equal(g.heroName,'Кот');assert.equal(g.art?.world,'Космос');assert.equal(g.art?.hat,'👑');
 assert.equal((await interpret(g,req('В лес или на море'))).game,undefined);
 assert.equal((await interpret(g,req('Теперь в лесу'))).game?.art?.world,'Лес')
});

test('studio — proposed alternative is playable without a model',async()=>{
 const result=await interpret(base,req('Придумай новый рецепт'));
 assert.ok(result.game);
 assert.notDeepEqual(result.game.program.rules[0].take,base.program.rules[0].take);
 assert.ok(playableStored(result.game));
});
