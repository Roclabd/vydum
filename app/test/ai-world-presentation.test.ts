import assert from 'node:assert/strict';
import test from 'node:test';
import { aiWorldKindChange, aiWorldKindLabel } from '../src/shared/ai-world/presentation.ts';
import { aiWorldUnderstanding, describeAiWorldForCritic } from '../src/server/ai-world/understanding.ts';
import { compile, play, type AiWorld } from '../src/shared/ai-world/engine.ts';

const pie=Object.freeze({name:'pie',emoji:'🥧'});
test('localizes a single canonical English token and preserves arbitrary or ambiguous labels',()=>{
  assert.equal(aiWorldKindLabel(pie),'пирог');
  assert.equal(aiWorldKindLabel({name:'pie',emoji:'🥧\uFE0F'}),'пирог');
  assert.deepEqual(pie,{name:'pie',emoji:'🥧'});
  for(const [name,emoji] of [['Pie','🥧'],['Captain Pie','🥧'],['pie','🧰'],['piegon','🥧'],['Тесто','🥟'],['Ванильный пирог','🥧']]){
    assert.equal(aiWorldKindLabel({name,emoji}),name);
  }
  assert.equal(aiWorldKindChange({name:'Тесто',emoji:'🥟'},pie),'Было: Тесто. Теперь: пирог.');
  assert.equal(aiWorldKindChange({name:'пирог',emoji:'🥧'},pie),undefined);
});

const fixture=():AiWorld=>({
 title:'Грушевый пирог',goal:'Собрать две груши и коснуться пирога',
 hero:{name:'Пекарь',emoji:'🧑‍🍳'},
 kinds:{pear:{name:'Груша',char:'p',emoji:'🍐'},dough:{name:'Тесто',char:'d',emoji:'🥟',solid:true},pie},
 ground:['....'],things:['@ppd'],
 rules:[
  {when:'touch pear',if:[],do:['pears+1','remove it']},
  {when:'auto',if:['pears==2'],do:['turn all dough pie']},
  {when:'touch pie',if:[],do:['win']},
 ],main:1,
});
test('player rule rendering localizes the known noun without changing the map, critic evidence or outcome',()=>{
 const world=fixture(), before=JSON.stringify(world), g=compile(world);
 assert(!('err' in g));
 assert.equal(play(g,'R').end,'');
 assert.deepEqual(play(g,'R').obj,[['pear',2],['dough',3]]);
 assert.deepEqual(play(g,'RR').obj,[['pie',3]]);
 assert.equal(play(g,'RRR').end,'win');
 assert.deepEqual(aiWorldUnderstanding(world),[
  'После хода, если собрано ровно 2 предметов «Груша»: все «Тесто» меняются на «пирог».',
  'При касании «пирог»: победа.',
 ]);
 assert.equal(describeAiWorldForCritic(world,'RRR')?.objects.find(v=>v.id==='pie')?.name,'pie');
 assert.equal(JSON.stringify(world),before);
});
test('rule illustration still fails closed for unrecognized Latin labels',()=>{
 const world=fixture();
 world.kinds.pie={name:'Captain Pie',emoji:'🥧'};
 assert.deepEqual(aiWorldUnderstanding(world),[]);
});
