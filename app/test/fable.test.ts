import {test} from 'node:test';
import assert from 'node:assert/strict';
import {configuredProviders} from '../src/server/generator.ts';
import {spatialAdapter} from '../src/server/space-provider.ts';
const env={LLM_PROVIDER:'fable',FABLE_API_KEY:'fake'};
test('FableAI: явное включение, Anthropic Messages, текст и расход',async()=>{
  assert.throws(()=>configuredProviders({LLM_PROVIDER:'fable'}));
  assert.equal(configuredProviders({...env,LLM_PROVIDER:'local'})[0].mode,'local');
  const [gen]=configuredProviders(env,async(url,init)=>{
    assert.equal(url,'https://api.fableaiapi.com/v1/messages');
    assert.equal(init?.redirect,'error');
    const body=JSON.parse(String(init?.body));
    assert.equal(body.system,'Правила');
    assert.deepEqual(body.messages,[{role:'user',content:'Идея'}]);
    assert.equal(body.max_tokens,256);
    return Response.json({content:[{type:'text',text:'{}'}],usage:{input_tokens:12,output_tokens:4}});
  });
  assert.deepEqual(await gen.worldChat!([{role:'system',content:'Правила'},{role:'user',content:'Идея'}],new AbortController().signal,256),{text:'{}',tokens:16});
});
test('FableAI: корректные координаты применяются, чужой объект не принимается',async()=>{
  for(const id of [0,9999]){
    const [gen]=configuredProviders(env,async()=>Response.json({content:[{type:'text',text:JSON.stringify({moves:[{id,x:-1.56,z:-3.38}]})}]}));
    const result=await spatialAdapter(gen)!.plan('Муравей исследует огромную квартиру',123,'creative',{maxAttempts:1});
    assert.equal(result.source,id===0?'model':'local');
  }
});
