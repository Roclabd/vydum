import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderQuestArt, runQuestArtQa, type QuestArtPorts } from '../src/server/quest-art/render.ts';

const blob = Buffer.from('RIFF0000WEBPmock');
const fileNames = ['sprite-1.webp','sprite-2.webp','sprite-3.webp','sprite-4.webp','sprite-5.webp','sprite-6.webp','background.webp'];
const input = () => ({motif:'garden' as const,signal:new AbortController().signal,deadline:Date.now()+1500});
const qa = async (root:string) => {
  assert.deepEqual(await readFile(join(root,'sheet.webp')),blob);
  assert.deepEqual(await readFile(join(root,'background.webp')),blob);
  await mkdir(join(root,'out'));
  for(const name of fileNames) await writeFile(join(root,'out',name),blob);
  return true;
};
function ports() {
  let sent=0,write=0,reserve=0;
  const actions:QuestArtPorts<number> = {
    provider:{generate:async request=>{
      assert.ok(request.reserve()); assert.equal(request.reserve(),false);
      ++sent;
      return {status:'ready',bytes:blob};
    }},
    reserve:()=>{ ++reserve; return true; },
    validateAndCut:qa,
    writeAssets:async(files,clock)=>{
      assert.equal(clock.signal.aborted,false);
      assert.deepEqual([...files.keys()],fileNames);
      ++write;
      return 42;
    },
  };
  return {actions,counts:()=>[sent,reserve,write]};
}

test('two fixed part requests may overlap, one atomic write and still needs visual review', async()=>{
  const p=ports();
  let active=0, peak=0;
  const original=p.actions.provider.generate;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  p.actions.provider.generate=async request=>{
    peak=Math.max(peak,++active);
    const result=await original(request);
    if(active===2) release();
    await gate;
    return result;
  };
  const rendered=await renderQuestArt(input(),p.actions);
  assert.deepEqual(rendered,{status:'needs-visual-review',assets:42});
  assert.deepEqual(p.counts(),[2,2,1]);
  assert.equal(peak,2);
});

test('missing part, failed QA and partial output never reach writer',async()=>{
  for(const type of ['provider','qa','output']) {
    const p=ports();
    if(type==='provider') p.actions.provider.generate=async request=>{
      if(request.part==='sheet') return {status:'budget'};
      return {status:'ready',bytes:blob};
    };
    if(type==='qa') p.actions.validateAndCut=async()=>false;
    if(type==='output') p.actions.validateAndCut=async root=>{
      await mkdir(join(root,'out'));
      await writeFile(join(root,'out','sprite-1.webp'),blob);
      return true;
    };
    assert.equal(await renderQuestArt(input(),p.actions),null);
    assert.equal(p.counts()[2],0);
  }
  assert.equal(await runQuestArtQa('not-used',input(),'vydum-fictional-python'),false);
});

test('deadline and disconnect prevent any late paid dispatch and writer call',async()=>{
  for(const mode of ['abort','late']) {
    const p=ports();
    const controller=new AbortController();
    const received:(()=>boolean)[]=[];
    const result=renderQuestArt({...input(),signal:controller.signal,deadline:Date.now()+(mode==='late'?18:1500)},{
      ...p.actions,provider:{generate:async request=>{received.push(request.reserve);return new Promise(()=>{});}},
    });
    if(mode==='abort') controller.abort();
    assert.equal(await result,null);
    assert.equal(received.length,2);
    for(const reserve of received) assert.equal(reserve(),false);
    assert.deepEqual(p.counts(),[0,0,0]);
  }
});
