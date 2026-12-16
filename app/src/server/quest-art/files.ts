import { createHash } from 'node:crypto'
import { constants, lstatSync, renameSync } from 'node:fs'
import { lstat, mkdtemp, open, readdir, realpath, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'

export const questArtSlots = [
  'sprite-1.webp','sprite-2.webp','sprite-3.webp','sprite-4.webp',
  'sprite-5.webp','sprite-6.webp','background.webp',
] as const
export type QuestArtSlot = typeof questArtSlots[number]
export type QuestArtManifest = {
  pack: string; sheetHash: string; backdropHash: string; files: Record<QuestArtSlot,string>
}
type Assets = Readonly<Record<QuestArtSlot,Buffer>>
type Options = { signal?: AbortSignal; deadline?: number }
const manifestFile = 'manifest.json'
const sha = (data: Buffer|string) => createHash('sha256').update(data).digest('hex')
const key = (v: unknown): v is string => typeof v==='string' && /^[a-f0-9]{64}$/u.test(v)
const validSlot = (v: unknown): v is QuestArtSlot => (questArtSlots as readonly unknown[]).includes(v)
const bytesMax = (s: QuestArtSlot) => s==='background.webp' ? 8*1024*1024 : 1024*1024
const bad = (code: string): never => { throw new Error('quest-art-'+code) }
const absent = (e: unknown) => (e as NodeJS.ErrnoException)?.code==='ENOENT'
const check = ({signal,deadline}: Options) => {
  if(signal?.aborted || deadline!==undefined && (!Number.isFinite(deadline)||Date.now()>=deadline))bad('cancelled')
}
const samePath = (a: string,b: string) => process.platform==='win32' ? a.toLowerCase()===b.toLowerCase() : a===b

async function checkedDirectory(dir: string, isRoot=false) {
  if(!path.isAbsolute(dir)||dir!==path.resolve(dir)||isRoot&&dir===path.parse(dir).root)bad('path')
  const s=await lstat(dir)
  if(!s.isDirectory()||s.isSymbolicLink()||!samePath(dir,await realpath(dir)))bad('path')
}
function webp(bytes: Buffer, slot: QuestArtSlot) {
  if(bytes.length<22||bytes.length>bytesMax(slot)||bytes.toString('latin1',0,4)!=='RIFF'||
      bytes.readUInt32LE(4)!==bytes.length-8||bytes.toString('latin1',8,12)!=='WEBP')bad('bytes')
  let image=false, extended=false, alpha=false
  for(let i=12;i<bytes.length;){
    if(i+8>bytes.length)bad('bytes')
    const chunk=bytes.toString('latin1',i,i+4), n=bytes.readUInt32LE(i+4), end=i+8+n+(n%2)
    if(end>bytes.length||n===0||n%2&&bytes[end-1]!==0)bad('bytes')
    if(chunk==='VP8X'&&!extended&&!image&&i===12&&n===10&&[0,16].includes(bytes[i+8]))extended=true
    else if(chunk==='ALPH'&&extended&&!image&&!alpha)alpha=true
    else if((chunk==='VP8 '||chunk==='VP8L')&&!image&&(!alpha||chunk==='VP8 '))image=true
    else bad('bytes')
    i=end
  }
  if(!image)bad('bytes')
}
function manifest(pack: string, files: Record<QuestArtSlot,string>): QuestArtManifest {
  return {pack,sheetHash:sha(JSON.stringify(questArtSlots.slice(0,6).map(s=>files[s]))),
    backdropHash:files['background.webp'],files}
}
function validManifest(value: unknown, pack: string): QuestArtManifest {
  if(!value||typeof value!=='object')return bad('manifest')
  const m=value as QuestArtManifest
  if(Object.keys(m).length!==4||m.pack!==pack||!m.files||typeof m.files!=='object'||
      Object.keys(m.files).length!==questArtSlots.length||
      !questArtSlots.every(s=>Object.hasOwn(m.files,s)&&key(m.files[s])))bad('manifest')
  const computed=manifest(pack,Object.fromEntries(questArtSlots.map(s=>[s,m.files[s]])) as QuestArtManifest['files'])
  if(m.sheetHash!==computed.sheetHash||m.backdropHash!==computed.backdropHash)bad('manifest')
  return computed
}

async function safeRead(file: string, max: number) {
  const before=await lstat(file)
  if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1||before.size<1||before.size>max||
      !samePath(file,await realpath(file)))bad('path')
  const fh=await open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0))
  try{
    const stat=await fh.stat()
    if(!stat.isFile()||stat.dev!==before.dev||stat.ino!==before.ino||stat.nlink!==1||stat.size!==before.size)bad('path')
    const data=Buffer.alloc(stat.size+1)
    let off=0
    while(off<data.length){
      const read=await fh.read(data,off,data.length-off,off)
      if(!read.bytesRead)break
      off+=read.bytesRead
    }
    const after=await fh.stat()
    if(off!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==stat.ctimeMs)bad('path')
    return data.subarray(0,off)
  }finally{await fh.close()}
}
async function loadManifest(dir: string,pack: string) {
  await checkedDirectory(dir)
  const names=await readdir(dir)
  if(names.length!==8||![...questArtSlots,manifestFile].every(n=>names.includes(n)))bad('manifest')
  const bytes=await safeRead(path.join(dir,manifestFile),2048)
  let parsed:unknown
  try{parsed=JSON.parse(bytes.toString('utf8'))}catch{return bad('manifest')}
  return validManifest(parsed,pack)
}
async function readFile(dir: string, m: QuestArtManifest, slot: QuestArtSlot) {
  const data=await safeRead(path.join(dir,slot),bytesMax(slot))
  webp(data,slot)
  if(sha(data)!==m.files[slot])bad('hash')
  return data
}

/**
 * Verify every local asset against the manifest. This is not approval:
 * a coordinated rewrite of bytes and metadata must still be compared with
 * trusted approval hashes before any asset is exposed.
 */
export async function readQuestArtManifest(root: string, pack: string): Promise<QuestArtManifest> {
  if(!key(pack))bad('path')
  await checkedDirectory(root,true)
  const dir=path.join(root,pack)
  const m=await loadManifest(dir,pack)
  for(const slot of questArtSlots)await readFile(dir,m,slot)
  return m
}

/** Root must be precreated and writable only by the service account. A root
 * writable by an adversary can't be secured with path-based portable Node APIs.
 * The caller alone handles authentication, moderation and approved hashes. */
export async function readQuestArtAsset(root: string, pack: string, slot: QuestArtSlot,
  approved?: QuestArtManifest): Promise<Buffer> {
  if(!key(pack)||!validSlot(slot))bad('path')
  await checkedDirectory(root,true)
  const dir=path.join(root,pack)
  const m=await loadManifest(dir,pack)
  if(approved&&JSON.stringify(m)!==JSON.stringify(validManifest(approved,pack)))bad('hash')
  return readFile(dir,m,slot)
}

/** Atomic visibility, not a closed-over DB approval or a power-loss guarantee.
 * Pack locks serialize service writers; no writer ever replaces an existing pack. */
export async function writeQuestArtPack(root: string, pack: string, assets: Assets,
  options: Options={}): Promise<QuestArtManifest> {
  if(!key(pack))bad('path')
  check(options)
  if(!assets||typeof assets!=='object'||Reflect.ownKeys(assets).length!==7)bad('assets')
  const snapshots=questArtSlots.map(slot=>{
    const d=Object.getOwnPropertyDescriptor(assets,slot)
    if(!d?.enumerable||!Buffer.isBuffer(d.value)||d.value.length>bytesMax(slot))return bad('assets')
    const copy=Buffer.from(d.value)
    webp(copy,slot)
    return [slot,copy] as const
  })
  const requested=manifest(pack,Object.fromEntries(snapshots.map(([slot,b])=>[slot,sha(b)])) as QuestArtManifest['files'])
  await checkedDirectory(root,true)
  check(options)
  const final=path.join(root,pack), lockPath=path.join(root,'.lock-'+pack)
  const lock=await open(lockPath,'wx',0o600).catch((e: NodeJS.ErrnoException)=>{
    if(e.code==='EEXIST')return bad('busy')
    throw e
  })
  let stage: string|undefined
  try{
    check(options)
    let existing=false
    try{await lstat(final);existing=true}catch(e){if(!absent(e))throw e}
    if(existing){
      const cached=await loadManifest(final,pack)
      if(JSON.stringify(requested)!==JSON.stringify(cached))bad('conflict')
      for(const slot of questArtSlots){check(options);await readFile(final,cached,slot)}
      check(options)
      return cached
    }
    stage=await mkdtemp(path.join(root,'.stage-'))
    await checkedDirectory(stage)
    async function put(name: string, b: Buffer|string){
      check(options)
      const fh=await open(path.join(stage!,name),'wx',0o600)
      try{await fh.writeFile(b);await fh.sync()}finally{await fh.close()}
    }
    for(const [slot,buf] of snapshots)await put(slot,buf)
    await put(manifestFile,JSON.stringify(requested))
    try{lstatSync(final);bad('conflict')}catch(e){if(!absent(e))throw e}
    check(options)
    renameSync(stage,final)
    stage=undefined
    return requested
  }finally{
    try{
      // Only fixed direct descendants of this invocation's private staging dir.
      if(stage&&path.dirname(stage)===root&&path.basename(stage).startsWith('.stage-')){
        await checkedDirectory(stage)
        for(const name of [...questArtSlots,manifestFile]){
          try{await unlink(path.join(stage,name))}catch(e){if(!absent(e))throw e}
        }
        await rmdir(stage)
      }
    }finally{try{await lock.close()}finally{await unlink(lockPath)}}
  }
}
