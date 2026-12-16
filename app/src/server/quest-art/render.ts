import { spawn } from 'node:child_process';
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { artMotifs, type ArtMotif } from './venice.ts';
export type QuestArtMotif = ArtMotif;
export type QuestArtPart = 'sheet'|'backdrop';
const motifs = new Set<QuestArtMotif>(artMotifs);
const slots = ['hero','collectible','target','transformed','obstacle','zone'] as const;
const spriteNames = ['sprite-1.webp','sprite-2.webp','sprite-3.webp','sprite-4.webp','sprite-5.webp','sprite-6.webp'] as const;
const assetNames = [...spriteNames,'background.webp'] as const;
export type QuestArtAssetName = typeof assetNames[number];
type Clock = {signal: AbortSignal; deadline: number};
type Request = Clock & {motif: QuestArtMotif; reserve: () => boolean} & (
  {part:'sheet';slots:typeof slots} | {part:'backdrop'}
);
type Generated = {status:'ready';bytes:Buffer} | {status:'unavailable'|'budget'|'invalid'|'timeout'};
export type QuestArtPorts<Assets> = {
  provider: {generate(input: Request): Promise<Generated>};
  reserve(part:QuestArtPart):boolean;
  validateAndCut(root:string, clock:Clock):Promise<boolean>;
  /** Must commit all named assets atomically or none, and recheck signal/deadline at commit. */
  writeAssets(files:ReadonlyMap<QuestArtAssetName,Buffer>, clock:Clock):Promise<Assets | null>;
};
type Input = Clock & {motif: QuestArtMotif};
const maxMs = 30_000;
const maxInputBytes = 12 * 1024 * 1024;
const maxOutputBytes = 8 * 1024 * 1024;

async function verifiedFile(root:string,folder:string,name:QuestArtAssetName) {
  const path = join(folder,name);
  const info = await lstat(path);
  if (!info.isFile() || info.nlink !== 1 || info.size < 1 || info.size > maxOutputBytes ||
      await realpath(path) !== path || dirname(folder) !== root) throw new Error('art-output');
  const bytes = await readFile(path);
  if (bytes.length !== info.size || bytes.toString('ascii',0,4) !== 'RIFF' ||
      bytes.toString('ascii',8,12) !== 'WEBP') throw new Error('art-output');
  return bytes;
}

export async function renderQuestArt<Assets>({motif,signal,deadline}:Input,ports:QuestArtPorts<Assets>):
  Promise<{status:'needs-visual-review';assets:Assets}|null> {
  const expires = Math.min(deadline,Date.now()+maxMs);
  if (!motifs.has(motif) || signal.aborted || !Number.isFinite(expires) || expires <= Date.now()) return null;
  const controller = new AbortController();
  const clock = {signal:controller.signal,deadline:expires};
  const active = () => !signal.aborted && !controller.signal.aborted && Date.now() < expires;
  const assertActive = () => { if (!active()) throw new Error('art-stop'); };
  let stop!:()=>void;
  const ended = new Promise<null>(resolve=>{
    stop = () => { controller.abort(); resolve(null); };
  });
  const timer = setTimeout(stop,Math.max(1,expires-Date.now()));
  signal.addEventListener('abort',stop,{once:true});
  if (signal.aborted) stop();

  async function part(part: QuestArtPart) {
    assertActive();
    let spent = false, tried = false;
    const reserve = () => {
      if (tried || !active()) return false;
      tried = true;
      if (!ports.reserve(part)) return false;
      spent = true;
      return true;
    };
    const generated = await ports.provider.generate(part === 'sheet'
      ? {...clock,motif,reserve,part,slots}
      : {...clock,motif,reserve,part});
    assertActive();
    if (!spent || generated.status !== 'ready' || !Buffer.isBuffer(generated.bytes) ||
        generated.bytes.length < 1 || generated.bytes.length > maxInputBytes) throw new Error('art-part');
    return generated.bytes;
  }

  async function run():Promise<{status:'needs-visual-review';assets:Assets}|null> {
    let owned: string | undefined;
    let parent: string | undefined;
    try {
      const [sheet,backdrop] = await Promise.all([part('sheet'),part('backdrop')]);
      assertActive();
      parent = await realpath(tmpdir());
      owned = await mkdtemp(join(parent,'vydum-quest-art-'));
      if (await realpath(owned) !== owned || dirname(owned) !== parent) return null;
      assertActive();
      await Promise.all([
        writeFile(join(owned,'sheet.webp'),sheet,{flag:'wx'}),
        writeFile(join(owned,'background.webp'),backdrop,{flag:'wx'}),
      ]);
      assertActive();
      if (!await ports.validateAndCut(owned,clock)) return null;
      assertActive();
      const folder = join(owned,'out');
      if (await realpath(folder) !== folder || !(await lstat(folder)).isDirectory()) return null;
      const files = new Map(await Promise.all(assetNames.map(async name=>[name,await verifiedFile(owned!,folder,name)] as const)));
      assertActive();
      const assets = await ports.writeAssets(files,clock);
      if (assets === null || !active()) return null;
      return {status:'needs-visual-review',assets};
    } catch { controller.abort(); return null; }
    finally {
      if (owned && parent && dirname(owned) === parent && await realpath(owned).catch(()=>undefined) === owned) {
        await rm(owned,{recursive:true,force:true}).catch(()=>{});
      }
    }
  }

  try { return await Promise.race([run(),ended]); }
  finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',stop);
    controller.abort();
  }
}

/** Child process sees only the exclusive scratch path, never idea or profile data. */
export function runQuestArtQa(root:string,{signal,deadline}:Clock, python='python'):Promise<boolean> {
  if (signal.aborted || Date.now() >= deadline) return Promise.resolve(false);
  const script = fileURLToPath(new URL('../../../scripts/quest-art-sheet.py',import.meta.url));
  return new Promise(resolve=>{
    try {
      const env=Object.fromEntries(Object.entries(process.env)
        .filter(([name])=>/^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|LANG)$/iu.test(name)));
      const child = spawn(python,[script,'--root',root],{stdio:'ignore',windowsHide:true,signal,env});
      child.once('error',()=>{}); // Wait for close before the scratch owner removes files.
      child.once('close',code=>resolve(code === 0 && !signal.aborted && Date.now() < deadline));
    } catch { resolve(false); }
  });
}
