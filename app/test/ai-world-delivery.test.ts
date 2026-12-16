import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApp} from '../src/server/http.ts';import {openStore} from '../src/server/db.ts';import {compile,prove} from '../src/shared/ai-world/engine.ts';import {randomUUID} from 'node:crypto';import {createServer} from 'node:net';
test("standalone delivery requires the physical destination after collection", async()=>{
const socket=createServer();await new Promise<void>(r=>socket.listen(0,'127.0.0.1',r));const address=socket.address();assert(address&&typeof address==='object');const port=address.port;await new Promise<void>(r=>socket.close(()=>r()));const host='http://127.0.0.1:'+port;
const phrases = [
  'Собери орехи и отнеси их в сундук.',
  'Собери орехи, а потом отнеси их в сундук.',
  'Собери орехи и отнеси орехи в сундук.',
  'Собери орехи, потом положи их в сундук.',
  'Собери орехи, а затем принеси их в сундук.',
  'Собери орехи, затем доставь их к сундуку.',
  'Собери орехи, после этого положи их в сундук.',
  'Я белка. Собери орехи и отнеси их в сундук',
  'Я — белка! Собери орехи! Отнеси их в сундук.',
  'Собери орехи и отнеси в сундук',
  'Собери орехи и отнеси их в сундук, чтобы выиграть.',
  'Собери орехи и отнеси в сундук чтобы выиграть!',
  'Белка собирает орехи и относит их в сундук',
];
const cases = [
  ...phrases.flatMap(text => ['missing', 'early', 'correct'].map(variant => ({text, variant}))),
  {text:'Собери орехи.', variant:'collect-only'},
  {text:'Я белка. Собери орехи рядом с сундуком.', variant:'collect-only'},
  {text:'Белка собирает орехи рядом с сундуком.', variant:'collect-only'},
  {text:'Собери орехи и не отнеси их в сундук.', variant:'collect-only'},
  {text:'Собери орехи и отнеси их рядом с сундуком.', variant:'wrong-role'},
  {text:'Я лиса. Собери орехи и отнеси их в сундук.', variant:'wrong-role'},
  {text:'Собери орехи и отнеси ягоды в сундук.', variant:'wrong-role'},
  {text:'Собери орехи и отнеси их.', variant:'wrong-role'},
];
for(const {text,variant} of cases){
const good = variant === 'correct' || variant === 'collect-only';
const hasTarget = variant === 'early' || variant === 'correct' || variant === 'wrong-role';
const store=openStore(':memory:');const a=createApp({store,origin:host,dist:'dist',aiWorldEnabled:true,aiWorldProvider:{requestAiWorld:async({admitAttempt})=>{admitAttempt?.();const empty={name:'',emoji:'',body:''};return {title:'Лесные орехи',goal:'Собрать орехи',hero:{name:'белка',emoji:'🐿️'},things:[{id:'nut',name:'орех',emoji:'🌰',count:2,body:'item'},...(hasTarget?[{id:'chest',name:'сундук',emoji:'🧰',count:1,body:'item'}]:[])],zones:[],rules:[{event:'touch',thing:'nut',zone:'',if:[],then:[{act:'remove_it',name:'',to:empty,n:0}],say:''},{event:hasTarget?'touch':'after_move',thing:hasTarget?'chest':'',zone:'',if:variant==='early'?[]:[{check:'none_left',name:'nut',op:'==',n:0}],then:[{act:'win',name:'',to:empty,n:0}],say:''}],main:1}}}});await new Promise<void>(r=>a.listen(port,'127.0.0.1',()=>r()));let cookie='';
async function req(path:string,body?:object){const r=await fetch(host+'/api'+path,{method:body?'POST':'GET',headers:{Origin:host,'Content-Type':'application/json',Cookie:cookie,Connection:'close','Idempotency-Key':randomUUID()},body:body?JSON.stringify(body):undefined});cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie;return [r.status,await r.json()] as const}
try{const n=(await req('/nicknames'))[1];const login=await req('/session',{nickname:n.options[0]});if(login[0]!==201)throw Error(JSON.stringify(login));const [status,d]=await req('/ai-worlds',{text});assert.equal(status,good?201:422, text+' / '+variant); if(!good){assert.equal((await req('/ai-worlds'))[1].drafts.length,0);continue;} const g=compile(d.world);assert(!('err' in g));const proof=prove(g);assert(proof.ok);let end=d;for(const direction of proof.path){const moved=await req('/ai-worlds/'+d.id+'/move',{direction,turn:end.turn});assert.equal(moved[0],200);end=moved[1];}assert.equal(end.state.end,'win');if(hasTarget)assert.equal(end.state.hero,g.start.obj.find(([kind])=>kind==='chest')?.[1]);}finally{await new Promise<void>(r=>a.close(()=>r()));store.close();}}

});
