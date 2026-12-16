import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { buildPairedGate, pairedGateSupported } from '../src/server/ai-world/paired-gate.ts';
import { advance, compile, play, type CompiledWorld, type Direction } from '../src/shared/ai-world/engine.ts';
import { disabledMainStaticallyUnwinnable } from '../src/shared/ai-world/static-proof.ts';

const actor=(name:string,emoji:string)=>({name,emoji});
const recipe={kind:'paired_gate',hero:actor('сова','🦉'),cargo:actor('камень','🪨'),plates:actor('плита','⬜'),gate:actor('мост','🌉')};
const idea='Я — сова. Мост открыт, только пока два камня одновременно стоят на двух плитах.';
const good=[
  idea,
  'Мост открывается, когда на каждой из двух плит стоит по одному камню.',
  'Мост откроется, если на двух разных плитах стоят два камня.',
  'Мост открывается только когда обе плиты заняты двумя камнями.',
  'Ворота откроются, если на двух разных площадках стоят два ящика.',
  'Когда два камня стоят на двух плитах, мост открыт. Дойду до флажка.',
];
const bad=[
  'Ворота открыты, пока обе плиты пустые; рядом два ящика. Дойду до флажка.',
  'Ворота откроются, если хотя бы один из двух ящиков стоит на любой плите.',
  'Ворота откроются, если сначала нажать одну плиту, а потом вторую. Ящики не трогай: два ящика для красоты.',
  'Ворота откроются, если поставить два ящика на одну плиту.',
  'Мост не открывается, пока два камня стоят на двух плитах.',
  'Дверь открывается, когда обе плиты заняты двумя блоками или без грузов.',
  'Дверь открывается, когда обе плиты заняты двумя блоками. Открывается и без грузов.',
  'Мост откроется, если нажать две кнопки по очереди.',
  'Мост открыт, пока два камня стоят на двух плитах. Я выиграю, только если соберу звезду.',
  'Мост открыт, пока два камня стоят на двух плитах и собрана звезда.',
  'Мост открыт, пока два камня стоят на двух плитах. Если камни снять, мост тоже открыт.',
];

function build(text=idea) {
  const built=buildPairedGate(recipe,text,Date.now()+1000);
  assert.ok(built.ok,JSON.stringify(built));
  const game=compile(built.world);
  assert.ok(!('err' in game));
  return {game,built};
}
function at(g:CompiledWorld,path:string){
  const s=play(g,path);
  return {s,positions:s.obj.filter(([kind])=>kind==='crate').map(([,cell])=>g.ground[cell]).sort(),
    door:s.obj.find(([,cell])=>cell===21)?.[0]};
}

test('две актуальные физические позиции, каждая сторона снимается и восстанавливается',()=>{
  const {game,built}=build();
  for(const [one,both,blocked] of [['UR','URDLDR','URRR'],['DR','DRULUR','DRRR']]){
    assert.equal(at(game,'').door,'gate');
    assert.equal(at(game,one).door,'gate');
    assert.equal(at(game,one).positions.filter(Boolean).length,1);
    assert.deepEqual(at(game,both).positions,['left','right']);
    assert.equal(at(game,both).door,'open');
    assert.equal(at(game,both+'R').door,'gate');
    assert.equal(at(game,both+'R').positions.filter(Boolean).length,1);
    assert.equal(at(game,both+'R'+blocked).s.hero % game.w,4);
    assert.notEqual(at(game,both+'R'+blocked).s.end,'win');
  }
  let state=game.start, crossed=false;
  for(const direction of built.solution){
    const next=advance(game,state,direction as Direction).state;
    if(next.hero===21 && state.hero!==21){
      assert.ok(state.obj.some(([k,c])=>k==='open'&&c===21));
      assert.ok(state.obj.some(([k,c])=>k==='crate'&&game.ground[c]==='left'));
      assert.ok(state.obj.some(([k,c])=>k==='crate'&&game.ground[c]==='right'));
      crossed=true;
    }
    state=next;
  }
  assert.ok(crossed);
  assert.equal(state.end,'win');
  // An independent flood-fill ignores both crates (a superset of movement).
  // With the only immovable gate closed, it cannot even stand next to the
  // finish. This geometric exclusion does not assume the win predicate.
  const seen=new Set([game.start.hero]), frontier=[game.start.hero];
  const gate=game.start.obj.find(([kind])=>kind==='gate')![1];
  assert.ok(game.K.gate.solid && !game.K.gate.push);
  for(const cell of frontier){
    const x=cell%game.w,y=Math.floor(cell/game.w);
    for(const [a,b] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
      if(a<0||a>=game.w||b<0||b>=game.h)continue;
      const n=b*game.w+a,k=game.ground[n];
      if(n===gate||seen.has(n)||k&&game.K[k].solid)continue;
      seen.add(n);frontier.push(n);
    }
  }
  assert.equal([...seen].some(cell=>cell%game.w>=5),false);
});

test('фиксированный маршрут доказывает победу и необходимость правила, истёкший бюджет не принимается',()=>{
  const {game,built}=build();
  assert.ok(built.solution.length<=42);
  assert.equal(play(game,built.solution.slice(0,-1)).end,'');
  assert.equal(play(game,built.solution).end,'win');
  assert.equal(disabledMainStaticallyUnwinnable(game),true);
  assert.deepEqual(buildPairedGate(recipe,idea,Date.now()-1),{ok:false,reason:'exhausted'});
  assert.deepEqual(buildPairedGate(recipe,idea,NaN),{ok:false,reason:'exhausted'});
  for (const foreign of [{ground:['...']},{rules:[{when:'auto',if:[],do:['win']}]}])
    assert.deepEqual(buildPairedGate({...recipe,...foreign},idea,Date.now()+1000),{ok:false,reason:'unsupported'});
});

test('компилятор отвергает одинаковую плиту, неподвижный груз и единственный объект',()=>{
  const {built}=build();
  const bug=(str:string)=>({...built.world,rules:built.world.rules.map((r,i)=>i===0?{...r,if:[str]}:r)});
  for(const str of ['pair crate left left 1','pair gate left right 1','pair crate left ghost 1','pair crate left right 2'])
    assert.ok('err' in compile(bug(str)),str);
  const things=built.world.things.map((row,i)=>i===1?row.replace('c','.'):row);
  assert.ok('err' in compile({...built.world,things}));
});

test('смысл: эквивалентные формулировки; пустые, один, ИЛИ, очередность и отрицание не проходят',()=>{
  for(const text of good)assert.ok(pairedGateSupported(text),text);
  for(const hero of ['Я робот','Я — робот','Я выдра','Мой герой — Малыш Кот'])
    assert.ok(pairedGateSupported(hero+'. '+idea.split('. ')[1]),hero);
  for(const extra of ['Я собираю звезду','Я — собираю звезду'])
    assert.equal(pairedGateSupported(idea+' '+extra+'.'),false,extra);
  for(const text of bad){
    assert.equal(pairedGateSupported(text),false,text);
    assert.equal(buildPairedGate(recipe,text,Date.now()+1000).ok,false,text);
  }
  assert.equal(buildPairedGate({...recipe,kind:'unsupported'},idea,Date.now()+1000).ok,false);
  assert.equal(buildPairedGate({...recipe,gate:actor('дверь','🚪')},idea,Date.now()+1000).ok,false);
});

test('один и тот же проход открывается, закрывается и назван в результате',()=>{
  const scope='Мост открыт, пока два камня стоят на двух плитах.';
  const mixed=scope+' Уберу один камень — дверь закроется.';
  const same=scope+' Уберу один камень — мост закроется.';
  const multi={...recipe,gate:actor('мост и дверь','🌉')};
  assert.equal(pairedGateSupported(mixed),false);
  assert.equal(buildPairedGate(multi,mixed,Date.now()+1000).ok,false);
  assert.equal(buildPairedGate(multi,same,Date.now()+1000).ok,false);
  assert.equal(buildPairedGate({...recipe,gate:actor('два моста','🌉')},same,Date.now()+1000).ok,false);
  assert.equal(buildPairedGate({...recipe,gate:actor('мост и калитка','🌉')},same,Date.now()+1000).ok,false);
  assert.ok(buildPairedGate({...recipe,gate:actor('каменный мост','🌉')},same,Date.now()+1000).ok);
});

test('пилот API с явно локальным двойником: один выбор модели, второй профиль получает отдельный ID и не видит A',async t=>{
  const prior=process.env.VYDUM_AI_WORLD_PAIR_GATE;
  process.env.VYDUM_AI_WORLD_PAIR_GATE='on';
  t.after(()=>{if(prior===undefined)delete process.env.VYDUM_AI_WORLD_PAIR_GATE;else process.env.VYDUM_AI_WORLD_PAIR_GATE=prior;});
  const reserved=createServer();
  await new Promise<void>(resolve=>reserved.listen(0,'127.0.0.1',resolve));
  const address=reserved.address();assert.ok(address&&typeof address==='object');
  await new Promise<void>(resolve=>reserved.close(()=>resolve()));
  const origin='http://127.0.0.1:'+address.port,store=openStore(':memory:');
  let calls=0;
  const stages:string[]=[];
  const app=createApp({store,origin,dist:'dist',aiWorldEnabled:true,aiWorldObserve:event=>stages.push(event.stage),
    aiWorldProvider:{async requestAiWorld(input){
      calls++;
      assert.ok(JSON.stringify(input.schema).includes('paired_gate'));
      // Deliberately local provider double: it supplies only the recipe and
      // does not simulate the server, gameplay or acceptance.
      return recipe;
    }}});
  await new Promise<void>((resolve,reject)=>{app.once('error',reject);app.listen(address.port,'127.0.0.1',resolve);});
  t.after(async()=>{ await new Promise<void>(resolve=>app.close(()=>resolve()));store.close(); });
  const req=async(method:string,path:string,cookie='',payload?:object)=>{
    const res=await fetch(origin+'/api'+path,{method,body:payload ? JSON.stringify(payload) : undefined,
      headers:{'Idempotency-Key':randomUUID(),Origin:origin,Cookie:cookie,'Content-Type':'application/json'}});
    return {status:res.status,ticket:res.headers.get('set-cookie'),data:await res.json()};
  };
  const entry=await req('POST','/session','',{nickname:'Тихий Ёжик 7'});
  const guest=await req('POST','/session','',{nickname:'Добрый Енот 3'});
  assert.equal(entry.status,201);assert.equal(guest.status,201);
  assert.equal(entry.data.aiWorld,true);
  assert.equal(entry.data.quests,undefined);
  const a=entry.ticket!.split(';')[0], b=guest.ticket!.split(';')[0];

  for(const text of bad.slice(0,2)){
    const refusal=await req('POST','/ai-worlds',a,{text});
    assert.equal(refusal.status,422,text);
    assert.equal(calls,0);
  }

  const local=await req('POST','/generate',a,{kind:'invent',text:idea});
  assert.equal(local.status<400,true,JSON.stringify(local.data));
  assert.equal(local.data.localCoverage,'unverified',JSON.stringify(local.data));
  assert.equal(calls,0);
  const made=await req('POST','/ai-worlds',a,{text:idea});
  const second=await req('POST','/ai-worlds',b,{text:idea.replace('два камня','два  камня')});
  assert.equal(made.status,201,JSON.stringify(made.data));
  assert.equal(second.status,201,JSON.stringify(second.data));
  assert.ok(made.data.id&&second.data.id&&made.data.id!==second.data.id);
  assert.equal(calls,1);
  assert.ok(stages.includes('accepted')&&stages.includes('cached'));
  assert.equal((await req('GET','/ai-worlds/'+made.data.id,b)).status,404);

  // The actual server move API, not a local rerender, carries the reachable
  // result through publication and a fresh copy. A withdraw does not mutate B.
  const path=build().built.solution;
  async function win(cookie:string,id:string,initialTurn:number) {
    let turn=initialTurn, last;
    for(const direction of path){
      const response=await req('POST','/ai-worlds/'+id+'/move',cookie,{direction,turn});
      assert.equal(response.status,200,JSON.stringify(response.data));
      last=response.data;turn=last.turn;
    }
    assert.equal(last?.state.end,'win');
  }
  await win(a,made.data.id,made.data.turn);
  assert.equal((await req('GET','/ai-worlds/'+second.data.id,b)).data.state.end,'');
  const pub=await req('POST','/ai-worlds/'+made.data.id+'/publish',a,{});
  assert.equal(pub.status,201,JSON.stringify(pub.data));
  const copy=await req('POST','/ai-world-publications/'+pub.data.id+'/copy',b,{});
  assert.equal(copy.status,201,JSON.stringify(copy.data));
  assert.notEqual(copy.data.id,made.data.id);
  assert.notEqual(copy.data.id,second.data.id);
  assert.deepEqual(copy.data.world.rules,made.data.world.rules);
  assert.equal((await req('DELETE','/ai-world-publications/'+pub.data.id,a)).status,200);
  assert.equal((await req('GET','/ai-world-publications/'+pub.data.id,b)).status,404);
  const reopened=await req('GET','/ai-worlds/'+copy.data.id,b);
  assert.equal(reopened.status,200);
  await win(b,copy.data.id,reopened.data.turn);
  assert.equal(calls,1);
});
