import { api } from '../api.ts';
import { decodeAiWorldArt, isQuestArtId, type AiWorldArtManifest, type AiWorldArtPolicy } from './ai-world-art.ts';

export type QuestArtScene = { questId: string; sceneId: string; kindIds: ReadonlySet<string> };
export type QuestArtReply =
  | { status: 'pending' | 'fallback' }
  | { status: 'ready'; manifest: AiWorldArtManifest };
const isRecord = (value: unknown): value is Record<string,unknown> => value !== null &&
  typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const sceneIdOkay = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 128 && v.trim().length > 0 && !/[\u0000-\u001f\u007f]/u.test(v);

export function questArtPolicy(questId: string, kindIds: ReadonlySet<string>): AiWorldArtPolicy | undefined {
  return isQuestArtId(questId) ? { questId,kindIds } : undefined;
}

export function decodeQuestSceneArt(reply: unknown, expected: QuestArtScene): QuestArtReply | undefined {
  const policy=questArtPolicy(expected.questId,expected.kindIds);
  if (!policy || !sceneIdOkay(expected.sceneId) || !isRecord(reply) || reply.sceneId !== expected.sceneId) return;
  if (reply.status === 'pending' || reply.status === 'fallback') return { status:reply.status };
  if (reply.status !== 'ready' || !isRecord(reply.manifest) ||
      Object.keys(reply.manifest).some(key=>key!=='sprites'&&key!=='background')) return;
  const {sprites:rawSprites}=reply.manifest;
  if (!isRecord(rawSprites) || Object.keys(rawSprites).length > 7) return;
  // The hero lives in the route's reserved sprites.hero slot, not in world.kinds.
  const {hero,...sprites}=rawSprites;
  const wire={
    ...(Object.hasOwn(rawSprites,'hero')?{hero}:{}),
    ...(Object.hasOwn(reply.manifest,'background')?{background:reply.manifest.background}:{}),
    sprites,
  };
  const manifest=decodeAiWorldArt(wire,policy);
  if (manifest) return {status:'ready',manifest};
}

const deadlineMs=12_000;
const pausesMs=[0,4_000,6_000] as const; // Three total polls, only while the same scene is pending.
function pause(delay: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise(resolve=>{
    const timeout=setTimeout(()=>complete(true),delay);
    const aborted=()=>complete(false);
    function complete(elapsed: boolean) {
      clearTimeout(timeout);
      signal.removeEventListener('abort',aborted);
      resolve(elapsed);
    }
    signal.addEventListener('abort',aborted,{once:true});
  });
}

// Inject the wait only to test scheduling deterministically; HTTP uses the ordinary same-origin API.
export function createQuestArtLoader(wait=pause) {
  return async (expected: QuestArtScene, cancelled?: AbortSignal): Promise<AiWorldArtManifest | undefined> => {
    if (!questArtPolicy(expected.questId,expected.kindIds) || !sceneIdOkay(expected.sceneId) || cancelled?.aborted) return;
    const deadline=AbortSignal.timeout(deadlineMs);
    const signal=cancelled ? AbortSignal.any([cancelled,deadline]) : deadline;
    const path='/quests/'+encodeURIComponent(expected.questId)+'/art';
    try {
      for (const delay of pausesMs) {
        if (signal.aborted) return;
        if (delay>0 && !await wait(delay,signal)) return;
        if (signal.aborted) return;
        const raw=await api<unknown>(path,{method:'GET',signal});
        if (signal.aborted) return;
        const next=decodeQuestSceneArt(raw,expected);
        if (!next || next.status==='fallback') return;
        if (next.status==='ready') return next.manifest;
      }
    } catch { /* No user-visible error for optional decoration; existing emoji remain. */ }
  };
}
export const loadQuestSceneArt=createQuestArtLoader();
