import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configuredGeneratedProvider} from '../src/server/generated-provider.ts';
import {generatedGames} from '../src/server/generated-games.ts';
import {openStore} from '../src/server/db.ts';

const idea='Маяк зажжётся, когда совёнок соберёт две искры';
const valid={
  hero:{name:'совёнок',icon:'fox'},
  objects:[{name:'искры',icon:'star',kind:'collectible',count:2},{name:'маяк',icon:'tree',kind:'goal'}],
  rules:[{when:'искры',if:{},then:'собраны'},{when:'маяк',if:{искры:2},then:'зажжётся'}],
  auto:true,changed:[],
};
const env={
  VYDUM_GENERATED_PLAN:'on',LLM_PROVIDER:'fable',
  FABLE_BASE_URL:'https://mock.invalid',FABLE_MODEL:'synthetic-model',
  FABLE_API_KEY:'synthetic-secret-marker',
};

test('диагностика: связывает HTTP и проверку каждой попытки без фразы или тела',async t=>{
  const log:Record<string,unknown>[]=[];
  t.mock.method(console,'info',(value:string)=>{log.push(JSON.parse(value));});
  const db=openStore(':memory:');
  t.after(()=>db.close());
  let n=0;
  const queued=[JSON.stringify({secret:'synthetic-answer-marker'}),JSON.stringify(valid)];
  const provider=configuredGeneratedProvider({...env,VYDUM_GENERATED_TIMING:'on'},async ()=>{
    return Response.json({content:[{type:'text',text:queued[n++]}],usage:{input_tokens:40,output_tokens:15}});
  });
  assert.ok(provider);
  const games=generatedGames(db,provider,5);
  const answer=await games.propose(idea,new AbortController().signal,true,2,undefined,true);
  assert.ok('compiled' in answer && answer.calls===2);
  assert.deepEqual(log.map(e=>e.phase),['generated-provider','generated-attempt','generated-provider','generated-attempt']);
  assert.deepEqual(log.filter(x=>x.phase==='generated-attempt').map(x=>x.stage),['schema','accepted']);
  assert.deepEqual(log.map(x=>x.attempt),[1,1,2,2]);
  assert.ok(typeof log[0].run==='string' && log.every(x=>x.run===log[0].run));
  assert.equal(log[0].http,200);
  assert.equal(log[0].tokens,55);
  assert.doesNotMatch(JSON.stringify(log),/synthetic-secret-marker|synthetic-answer-marker|совёнок|искры|mock\.invalid|synthetic-model/);
  const cached=await games.propose(idea,new AbortController().signal,true,2,undefined,true);
  assert.ok('source' in cached && cached.source==='cache');
  assert.equal(log.length,4);
  assert.equal(n,2);
});
