import { renderQuestArt, runQuestArtQa, type QuestArtAssetName, type QuestArtMotif, type QuestArtPorts } from './render.ts';
import { artMotifs } from './venice.ts';
import { questArtPackHash, type QuestArtPack, type QuestArtPhase, type QuestArtStatus } from './store.ts';

type Snapshot = {status:QuestArtStatus; needsReview:boolean; approved:boolean; started?:boolean};
type Store = {
  inspect(hash:string):Snapshot | undefined;
  ensure(hash:string):Snapshot;
  bind(owner:string,questId:string,hash:string):boolean;
  reserve(hash:string,phase:QuestArtPhase,eligible:boolean):boolean;
  record(hash:string,phase:QuestArtPhase,asset:string,needsReview:boolean):boolean;
  fallback(hash:string):boolean;
  approvedForQuest(owner:string,questId:string):QuestArtPack | undefined;
  inspectForQuest?(owner:string,questId:string):Pick<Snapshot,'status'> | undefined;
};
type Receipts = {sheet:string;backdrop:string};
type Input = {owner:string;questId:string;descriptor:unknown};
type Ports = {
  store:Store;
  provider:QuestArtPorts<Receipts>['provider'];
  files:{write(hash:string,files:ReadonlyMap<QuestArtAssetName,Buffer>,clock:{signal:AbortSignal;deadline:number}):Promise<Receipts|null>};
  qa?:QuestArtPorts<Receipts>['validateAndCut'];
  now?:()=>number;
};
const motifs = new Set<string>(artMotifs);
const maxActive = 2;
const ttlMs = 30_000;
const receipt = /^[a-f0-9]{64}$/u;
let active = 0;

function artMotif(raw:unknown):QuestArtMotif|undefined {
  try {
    if (!raw || typeof raw!=='object' || Object.getPrototypeOf(raw)!==Object.prototype ||
      Reflect.ownKeys(raw).length!==1) return;
    const field=Object.getOwnPropertyDescriptor(raw,'motif');
    if (!field?.enumerable || !Object.hasOwn(field,'value') || typeof field.value!=='string' || !motifs.has(field.value)) return;
    return field.value as QuestArtMotif;
  } catch { return; }
}

export function createQuestArtService({store,provider,files,qa=runQuestArtQa,now=Date.now}:Ports) {
  const running = new Map<string,AbortController>();
  function fallback(hash:string) { try { store.fallback(hash); } catch { /* Emoji remains available. */ } }

  function schedule({owner,questId,descriptor}:Input):{status:QuestArtStatus;hash?:string} {
    const motif=artMotif(descriptor);
    if (!motif) return {status:'fallback'};
    const hash=questArtPackHash(['quest-three-scenes-v1',motif,'six-fixed-slots']);
    try {
      const current=store.ensure(hash);
      if (current.status==='pending' && !current.started && !running.has(hash) && active>=maxActive)
        return {status:'fallback'};
      if (!store.bind(owner,questId,hash)) return {status:'fallback'};
      if (current.status!=='pending' || current.started || running.has(hash)) return {status:current.status,hash};
      const deadline=now()+ttlMs;
      if (!Number.isFinite(deadline)) return {status:'fallback'};
      const controller=new AbortController();
      running.set(hash,controller);
      active++;
      void Promise.resolve().then(async()=>{
        let sheetOwner=false;
        try {
          const result=await renderQuestArt({motif,signal:controller.signal,deadline},{
            provider,
            reserve:phase=>{
              if (phase==='backdrop' && !sheetOwner) return false;
              const took=store.reserve(hash,phase,true);
              if (phase==='sheet' && took) sheetOwner=true;
              return took;
            },
            validateAndCut:qa,
            writeAssets:(parts,clock)=>files.write(hash,parts,clock),
          });
          if (controller.signal.aborted || now()>=deadline || !result ||
              !receipt.test(result.assets.sheet) || !receipt.test(result.assets.backdrop) ||
              !store.record(hash,'sheet',result.assets.sheet,true) ||
              !store.record(hash,'backdrop',result.assets.backdrop,true)) {
            if (sheetOwner || !store.inspect(hash)?.started) fallback(hash);
          }
        } catch {
          try { if (sheetOwner || !store.inspect(hash)?.started) fallback(hash); } catch { /* best effort */ }
        } finally {
          running.delete(hash);
          active--;
        }
      });
      return {status:'pending',hash};
    } catch { return {status:'fallback'}; }
  }

  return {
    schedule,
    cancel(hash:string) {
      const job=running.get(hash);
      if (!job) return false;
      job.abort();
      return true;
    },
    pending(owner:string,questId:string) {
      return store.inspectForQuest?.(owner,questId)?.status==='pending';
    },
    approved(owner:string,questId:string) { return store.approvedForQuest(owner,questId); },
  };
}
