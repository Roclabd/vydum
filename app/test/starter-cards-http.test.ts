import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { STARTER_CARDS } from '../src/shared/v6/starter-card-list.ts';

test('пять стартовых карточек: обычный вход, серверное изменение правила и ноль вызовов модели',async(t)=>{
  const oldV6=process.env.VYDUM_V6,oldJourneys=process.env.VYDUM_JOURNEYS;
  process.env.VYDUM_V6='on';process.env.VYDUM_JOURNEYS='on';
  t.after(()=>{if(oldV6===undefined)delete process.env.VYDUM_V6;else process.env.VYDUM_V6=oldV6;
    if(oldJourneys===undefined)delete process.env.VYDUM_JOURNEYS;else process.env.VYDUM_JOURNEYS=oldJourneys;});
  const reserved=createServer();
  await new Promise<void>(resolve=>reserved.listen(0,'127.0.0.1',resolve));
  const address=reserved.address();assert.ok(address&&typeof address==='object');
  await new Promise<void>(resolve=>reserved.close(()=>resolve()));
  const origin='http://127.0.0.1:'+address.port;
  const store=openStore(':memory:');
  let calls=0;
  const app=createApp({store,origin,dist:'dist',generatedDailyCalls:10,
    generatedProvider:{mock:true,async complete(){calls++;throw Error('Карточка не должна вызывать модель');}}});
  await new Promise<void>((resolve,reject)=>{app.once('error',reject); app.listen(address.port,'127.0.0.1',resolve);});
  t.after(async()=>{ await new Promise<void>(resolve=>app.close(()=>resolve()));store.close(); });
  let cookie='';
  const req=async(path:string,payload:object)=>{
    const res=await fetch(origin+'/api'+path,{method:'POST',body:JSON.stringify(payload),
      headers:{'Idempotency-Key':randomUUID(),Origin:origin,Cookie:cookie,'Content-Type':'application/json'}});
    return {status:res.status,ticket:res.headers.get('set-cookie'),data:await res.json()};
  };
  const entry=await req('/session',{nickname:'Тихий Ёжик 7'});
  assert.equal(entry.status,201);
  cookie=entry.ticket!.split(';')[0];
  for(const [i,card] of STARTER_CARDS.entries()) {
    if(card.dimension==='2d'){
      const created=i%2 ? await req('/generate',{kind:'invent',text:card.text}) : await req('/v6/compose',{text:card.text});
      assert.equal(created.status,201,card.title+': '+JSON.stringify(created.data));
      assert.equal(created.data.game.presentation.title,card.title);
      assert.equal(created.data.generated.source,'card');
      assert.equal(created.data.aiAttempts,0);
      const preview=await req('/v6/compose',{baseId:created.data.id,text:card.change,preview:true});
      assert.equal(preview.status,200,card.title+': '+JSON.stringify(preview.data));
      assert.ok(preview.data.replay?.ticks>0,card.title);
      assert.notEqual(preview.data.before,preview.data.after,card.title);
      const edited=await req('/v6/compose',{baseId:created.data.id,text:card.change});
      assert.equal(edited.status,201,card.title+': '+JSON.stringify(edited.data));
      assert.equal(edited.data.parentId,created.data.id);
    }else{
      const created=await req('/spaces',{text:card.text});
      assert.equal(created.status,201,JSON.stringify(created.data));
      assert.equal(created.data.world.cloudTrail.delayMs,1000);
      const edited=await req('/spaces',{baseId:created.data.id,edit:card.change});
      assert.equal(edited.status,201,JSON.stringify(edited.data));
      assert.equal(edited.data.world.cloudTrail.delayMs,0);
      assert.deepEqual(edited.data.world.lands,created.data.world.lands);
    }
  }
  assert.equal(calls,0);
});
