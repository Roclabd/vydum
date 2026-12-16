import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { realpath, mkdtemp, readdir, writeFile, readFile, symlink, unlink, rmdir, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { questArtSlots, readQuestArtAsset, readQuestArtManifest, writeQuestArtPack, type QuestArtSlot } from '../src/server/quest-art/files.ts'
const pack='a'.repeat(64)
const a=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvD8ADAAcQ/Y/+ByKi/wEA','base64')
const b=Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvD8ADAAcQ0f/+ByKi/wEA','base64')
const assets=()=>Object.fromEntries(questArtSlots.map(s=>[s,a])) as Record<QuestArtSlot,Buffer>
async function setup(t: {after:(f:()=>Promise<void>)=>void}){
  const root=await mkdtemp(path.join(await realpath(os.tmpdir()),'quest-art-files-'))
  t.after(async()=>{
    // Only fixed test-owned entries; no recursive operation.
    for(const entry of await readdir(root)){
      assert.ok(entry===pack||entry==='symlink-fixture')
      const dir=path.join(root,entry)
      for(const file of await readdir(dir))await unlink(path.join(dir,file))
      await rmdir(dir)
    }
    await rmdir(root)
  })
  return root
}
test('idempotent complete pack, and a conflicting attempt cannot overwrite an existing pack',async t=>{
  const root=await setup(t)
  const manifest=await writeQuestArtPack(root,pack,assets())
  assert.match(manifest.sheetHash,/^[a-f0-9]{64}$/)
  assert.equal(manifest.backdropHash,manifest.files['background.webp'])
  assert.deepEqual(await writeQuestArtPack(root,pack,assets()),manifest)
  assert.deepEqual(await readQuestArtManifest(root,pack),manifest)
  await assert.rejects(writeQuestArtPack(root,pack,{...assets(),'sprite-1.webp':b}),/conflict/)
  assert.deepEqual(await readQuestArtAsset(root,pack,'sprite-1.webp',manifest),a)
  assert.deepEqual(await readdir(root),[pack])
})
test('tampered asset or metadata fails closed, no path escape or collision',async t=>{
  const root=await setup(t)
  const manifest=await writeQuestArtPack(root,pack,assets())
  await assert.rejects(readQuestArtAsset(root,pack,'../manifest.json' as QuestArtSlot),/path/)
  await assert.rejects(readQuestArtAsset(root,'../'+pack,'background.webp'),/path/)
  await writeFile(path.join(root,pack,'sprite-2.webp'),b)
  await assert.rejects(readQuestArtAsset(root,pack,'sprite-2.webp',manifest),/hash/)
  await assert.rejects(readQuestArtManifest(root,pack),/hash/)
  await assert.rejects(writeQuestArtPack(root,pack,assets()),/hash/)
  const files={...manifest.files,'sprite-2.webp':createHash('sha256').update(b).digest('hex')}
  const rewritten={...manifest,files,sheetHash:createHash('sha256').update(
    JSON.stringify(questArtSlots.slice(0,6).map(s=>files[s]))).digest('hex')}
  await writeFile(path.join(root,pack,'manifest.json'),JSON.stringify(rewritten))
  const report=await readQuestArtManifest(root,pack)
  assert.notEqual(report.sheetHash,manifest.sheetHash)
  assert.equal(report.backdropHash,manifest.backdropHash)
  await assert.rejects(readQuestArtAsset(root,pack,'sprite-2.webp',manifest),/hash/)
  await writeFile(path.join(root,pack,'manifest.json'),'{"bad":"metadata"}')
  await assert.rejects(readQuestArtAsset(root,pack,'background.webp'),/manifest/)
  await assert.rejects(readQuestArtManifest(root,pack),/manifest/)
})
test('abort before atomic rename removes only its private work and creates no pack',async t=>{
  const root=await setup(t), controller=new AbortController()
  let reads=0
  await assert.rejects(writeQuestArtPack(root,pack,assets(),{
    get signal(){if(++reads===12)controller.abort();return controller.signal},
  }),/cancelled/)
  assert.equal(reads,12)
  await assert.rejects(writeQuestArtPack(root,pack,assets(),{deadline:Date.now()-1}),/cancelled/)
  assert.deepEqual(await readdir(root),[])
})
test('concurrent writers never replace a pack or expose half a pack',async t=>{
  const root=await setup(t)
  const results=await Promise.allSettled([
    writeQuestArtPack(root,pack,assets()),
    writeQuestArtPack(root,pack,{...assets(),'sprite-1.webp':b}),
  ])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.filter(r=>r.status==='rejected'&&/busy|conflict/.test(String(r.reason))).length,1)
  assert.equal((await readdir(path.join(root,pack))).length,8)
  assert.deepEqual(await readdir(root),[pack])
})
test('invalid bytes and an existing non-pack directory cannot be adopted',async t=>{
  const root=await setup(t)
  await assert.rejects(writeQuestArtPack(root,pack,{...assets(),'background.webp':Buffer.from('not-webp')}),/bytes/)
  const hidden=path.join(root,pack)
  await mkdir(hidden)
  await assert.rejects(writeQuestArtPack(root,pack,assets()),/manifest/)
  assert.deepEqual(await readdir(hidden),[])
})
test('symlinked asset is rejected without following its bytes',async t=>{
  const root=await setup(t)
  await writeQuestArtPack(root,pack,assets())
  const dir=path.join(root,'symlink-fixture')
  await mkdir(dir)
  const target=path.join(dir,'source.webp')
  await writeFile(target,b)
  const victim=path.join(root,pack,'sprite-5.webp')
  await unlink(victim)
  try{await symlink(target,victim,'file')}catch(e){
    if((e as NodeJS.ErrnoException).code!=='EPERM')throw e
    t.skip('Windows symlink unavailable')
    return
  }
  await assert.rejects(readQuestArtAsset(root,pack,'sprite-5.webp'),/path/)
  assert.deepEqual(await readFile(target),b)
})
