import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';

test('U10 verified reverse-proxy identities feed the separate forty-ideas address budgets', async t=>{
  const socket=createServer();
  await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const address=socket.address(); assert(address&&typeof address==='object');
  const origin='http://127.0.0.1:'+address.port;
  await new Promise<void>(resolve=>socket.close(()=>resolve()));
  const store=openStore(':memory:');
  let providerCalls=0;
  const app=createApp({origin,dist:'dist',store,trustProxy:true,aiWorldEnabled:true,aiWorldProvider:{
    async requestAiWorld(){
      providerCalls++;
      return {title:'Кот и сыр',goal:'Найди сыр',hero:{name:'кот',emoji:'🐈'},
        things:[{id:'cheese',name:'сыр',emoji:'🧀',count:1,body:'item'}],zones:[],forms:[],
        rules:[{event:'touch',thing:'cheese',zone:'',if:[],then:[{act:'win',name:'',to:'',n:0}],say:'Готово'}],main:0};
    },
  }});
  await new Promise<void>((resolve,reject)=>{app.once('error',reject);app.listen(address.port,'127.0.0.1',resolve);});
  t.after(async()=>{await new Promise<void>(resolve=>app.close(()=>resolve()));store.close();});
  const text='Кот ищет сыр';
  async function post(path:string,ip:string,body:object,cookie='') {
    return await fetch(origin+'/api/'+path,{method:'POST',headers:{Origin:origin,Cookie:cookie,
      'Content-Type':'application/json','Idempotency-Key':randomUUID(),'X-Real-IP':ip},body:JSON.stringify(body)});
  }
  const starter='192.0.2.10', other='192.0.2.11', cookies:string[]=[];
  for(const name of ['Лунный Кот 7','Ясный Лисёнок 8','Тихая Сова 9','Тихий Ёжик 7','Добрый Енот 3']){
    const res=await post('session',starter,{nickname:name});
    const body=await res.json();
    assert.equal(res.status,201,JSON.stringify(body));
    const cookie=res.headers.get('set-cookie')?.split(';')[0]; assert(cookie);
    cookies.push(cookie);
  }
  for(const cookie of cookies.slice(0,4)) for(let n=0;n<10;n++){
    const res=await post('ai-worlds',starter,{text},cookie);
    const body=await res.json(); assert.equal(res.status,201,JSON.stringify(body));
  }
  const blocked=await post('ai-worlds',starter,{text},cookies[4]);
  assert.equal(blocked.status,429);
  assert.match(JSON.stringify(await blocked.json()),/с одного адреса.*Твоя идея осталась/iu);
  const accepted=await post('ai-worlds',other,{text},cookies[4]);
  assert.equal(accepted.status,201,JSON.stringify(await accepted.json()));
  assert.equal(providerCalls,1);
});
