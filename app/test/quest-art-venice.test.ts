import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artSlots, createVeniceQuestArt } from '../src/server/quest-art/venice.ts';

// Tiny structural fixture, not a decoded raster. Downstream decoder owns
// validation of compressed pixel data and visual suitability.
function webp(w=384,h=256){
 const b=Buffer.alloc(30);
 b.write('RIFF',0); b.writeUInt32LE(22,4);b.write('WEBPVP8L',8);b.writeUInt32LE(10,16);
 b[20]=0x2f;b.writeUInt32LE((w-1)|((h-1)<<14),21);
 return b;
}
const call=()=>({part:'sheet' as const,motif:'river' as const,slots:artSlots,
 signal:new AbortController().signal,deadline:Date.now()+1000,reserve:()=>true});
const response=(images:unknown[])=>new Response(JSON.stringify({images}));

test('only fixed endpoint/model/options, one authorized dispatch and static descriptors',async()=>{
 let sends=0,charges=0;
 const service=createVeniceQuestArt({apiKey:'mock-only',fetch:async(url,init)=>{
  sends++;assert.equal(charges,sends);
  assert.equal(url,'https://api.venice.ai/api/v1/image/generate');assert.equal(init?.redirect,'error');
  const body=JSON.parse(String(init?.body));
  assert.equal(body.model,'flux-3-1-image-fast');assert.equal(body.format,'webp');assert.equal(body.safe_mode,true);
  assert.equal(body.aspect_ratio,sends===1?'3:2':'1:1');
  assert.match(body.prompt,sends===1?/pearl; closed wooden chest/:/river bank/);
  assert.doesNotMatch(body.prompt,/mock-only|untrusted input/);
  return response([webp(sends===1?384:256).toString('base64')]);
 }});
 const reserve=()=>{charges++;return true;};
 assert.equal((await service.generate({...call(),reserve})).status,'ready');
 const {slots:_slots,...plain}=call();
 assert.equal((await service.generate({...plain,part:'backdrop',reserve})).status,'ready');
 assert.equal((await service.generate({...call(),motif:'untrusted input' as never,reserve})).status,'invalid');
 assert.equal((await service.generate({...call(),slots:Array(6).fill('hero'),reserve})).status,'invalid');
 assert.equal((await service.generate({...call(),reserve:()=>false})).status,'budget');
 assert.deepEqual([charges,sends],[2,2]);
});

test('reject URL/data URI, aliases, wrong ratio, invalid RIFF, extra images and oversized bodies',async()=>{
 const good=webp().toString('base64');
 const bad=webp();bad.write('NOPE');
 for(const output of [['https://example.invalid/sample'],['data:image/webp;base64,'+good],
   [good+'\n'],[webp(256,256).toString('base64')],[bad.toString('base64')],[good,good]]){
  const service=createVeniceQuestArt({apiKey:'mock-only',fetch:async()=>response(output)});
  assert.equal((await service.generate(call())).status,'invalid');
 }
 const oversized=createVeniceQuestArt({apiKey:'mock-only',fetch:async()=>new Response('x',{headers:{'content-length':'99999999'}})});
 assert.equal((await oversized.generate(call())).status,'invalid');
 const streamed=createVeniceQuestArt({apiKey:'mock-only',fetch:async()=>new Response(new Uint8Array(6*1024*1024))});
 assert.equal((await streamed.generate(call())).status,'invalid');
});

test('timeout & abort bound an uncooperative mock, never retry',async()=>{
 let calls=0;
 const service=createVeniceQuestArt({apiKey:'mock-only',fetch:async()=>{calls++;return new Promise(()=>{});}});
 const controller=new AbortController();
 const r=service.generate({...call(),signal:controller.signal});
 controller.abort();assert.equal((await r).status,'timeout');
 assert.equal((await service.generate({...call(),deadline:Date.now()+25})).status,'timeout');
 assert.equal((await service.generate({...call(),signal:controller.signal})).status,'timeout');
 assert.equal(calls,2);
 const failure=createVeniceQuestArt({apiKey:'mock-only',fetch:async()=>{calls++;return new Response('private failure',{status:429});}});
 assert.deepEqual(await failure.generate(call()),{status:'unavailable'});
 assert.equal(calls,3);
});
