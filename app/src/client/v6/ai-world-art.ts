// Optional decoration only. It never writes to the board or changes the game state.
export type AiWorldArtManifest = {
  hero?: string;
  background?: string;
  sprites?: Readonly<Record<string, string>>;
};
export type AiWorldArtPolicy = { kindIds: ReadonlySet<string> } & (
  /** A deployment constant for existing isolated fixtures, NOT a snapshot field. */
  { prefix: string; questId?: never; worldId?:never } |
  /** Product transport: only the current authenticated quest's asset route. */
  { questId: string; prefix?: never; worldId?:never } |
  { worldId:string; scope:'owner'|'public'; questId?:never; prefix?:never }
);
export type AiWorldArtSlot = 'hero' | 'background' | { kind: string };

const maxSources = 8; // hero + background + at most 6 sprites
const maxTargets = 66; // 8×8 tiles, hero, background
const maxDimension = 2048;
const hidden = 'awb-ai-art-emoji-hidden';
const backgroundHost = 'awb-ai-art-background-host';
const noCleanup = () => {};
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const own = (v: object, key: string) => Object.hasOwn(v,key);
export const isQuestArtId = (id: unknown): id is string => typeof id === 'string' && id.length === 36 &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(id);
const slotId = (id: string) => /^[a-z][a-z0-9]{0,11}$/u.test(id) && !/[^a-z0-9]/u.test(id);

export function decodeAiWorldArt(raw: unknown, policy: AiWorldArtPolicy): AiWorldArtManifest | undefined {
  const {questId,kindIds} = policy;
  if(policy.worldId!==undefined){
    if(!isQuestArtId(policy.worldId) || !['owner','public'].includes(policy.scope) || !record(raw) ||
       Reflect.ownKeys(raw).length!==1 || raw.background!=='/api/ai-world-art/'+policy.scope+'/'+policy.worldId+'/background.webp')return;
    return {background:raw.background};
  }
  const ownerScoped = questId !== undefined;
  if (ownerScoped && (!isQuestArtId(questId) || policy.prefix !== undefined)) return;
  const prefix = ownerScoped ? '/api/quest-art/owner/'+questId+'/' : policy.prefix;
  // Do not feed even a seemingly relative URL to the browser before verifying its literal path.
  if (typeof prefix !== 'string' || prefix.length > 100) return;
  if (!ownerScoped && (!/^\/(?:[a-z][a-z0-9-]*\/)+$/u.test(prefix) || /[^/a-z0-9-]/u.test(prefix))) return;
  const approvedPrefix = prefix;
  if (!record(raw) || Object.keys(raw).some(k => k !== 'hero' && k !== 'background' && k !== 'sprites')) return;
  function src(x: unknown, background=false): x is string {
    if (typeof x !== 'string' || !x.startsWith(approvedPrefix)) return false;
    const tail=x.slice(approvedPrefix.length);
    if (ownerScoped) return background ? tail === 'background.webp'
      : tail.length === 13 && /^sprite-[1-6]\.webp$/u.test(tail);
    return (tail.length === 37 || tail.length === 69) && /^(?:[a-f0-9]{32}|[a-f0-9]{64})\.webp$/u.test(tail);
  }
  const result: AiWorldArtManifest = {};
  let count = 0;
  if (own(raw,'hero')) {
    if (!src(raw.hero)) return;
    result.hero = raw.hero;
    count++;
  }
  if (own(raw,'background')) {
    if (!src(raw.background,true)) return;
    result.background = raw.background;
    count++;
  }
  if (own(raw,'sprites')) {
    if (!record(raw.sprites)) return;
    const entries = Object.entries(raw.sprites);
    if (count + entries.length > maxSources || entries.length > 6) return;
    const sprites: Record<string,string> = Object.create(null);
    for (const [kind,url] of entries) {
      if (!slotId(kind) || !kindIds.has(kind) || !src(url)) return;
      sprites[kind] = url;
    }
    result.sprites = sprites;
    count += entries.length;
  }
  return count ? result : undefined;
}

type Binding = {
  image: HTMLImageElement; src: string; role: 'hero' | 'sprite' | 'background';
  fallback?: HTMLElement; hidFallback?: boolean; madeBackground?: boolean;
};

export function createAiWorldArt(
  raw: unknown,
  policy: AiWorldArtPolicy,
  createImage = (doc: Document) => doc.createElement('img'),
) {
  const art = decodeAiWorldArt(raw,policy);
  const bindings = new Map<HTMLElement,Binding>();
  const failed = new Set<string>();
  let disposed = false;

  function clear(host: HTMLElement) {
    const b = bindings.get(host);
    if (!b) return;
    bindings.delete(host);
    b.image.onload = null;
    b.image.onerror = null;
    b.image.remove();
    b.image.removeAttribute('src');
    if (b.hidFallback) b.fallback?.classList.remove(hidden);
    if (b.madeBackground) host.classList.remove(backgroundHost);
  }

  function bind(host: HTMLElement, slot: AiWorldArtSlot, fallback?: HTMLElement): () => void {
    const role = typeof slot === 'string' ? slot : 'sprite';
    const src = typeof slot === 'string' ? art?.[slot] : art?.sprites?.[slot.kind];
    if (disposed || !src || failed.has(src) ||
        (role === 'background' ? fallback !== undefined : !fallback || fallback.parentElement !== host)) {
      clear(host);
      return noCleanup;
    }
    const prev = bindings.get(host);
    if (prev?.src === src && prev.role === role && prev.fallback === fallback) return () => {
      if (bindings.get(host) === prev) clear(host);
    };
    clear(host);
    if (bindings.size >= maxTargets) return noCleanup;

    const image = createImage(host.ownerDocument);
    // Images stay detached until their own successful load. Never replace controls/labels.
    image.alt = '';
    image.setAttribute('aria-hidden','true');
    image.className = 'awb-ai-art-image';
    image.dataset.artRole = role;
    image.draggable = false;
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    const b: Binding = { image,src,role,fallback };
    bindings.set(host,b);
    const cleanup = () => { if (bindings.get(host) === b) clear(host); };
    const fail = () => {
      if (bindings.get(host) !== b) return;
      failed.add(src); // Per view only, to avoid fetching the same missing image on every move.
      cleanup();
    };
    image.onload = () => {
      if (disposed || bindings.get(host) !== b) return;
      if (!host.isConnected || (fallback && fallback.parentElement !== host)) { cleanup(); return; }
      const {naturalWidth:w,naturalHeight:h} = image;
      if (!(Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= maxDimension && h <= maxDimension)) {
        fail();
        return;
      }
      image.width = w;
      image.height = h;
      if (role === 'background' && !host.classList.contains(backgroundHost)) {
        host.classList.add(backgroundHost);
        b.madeBackground = true;
      }
      host.append(image);
      if (fallback && !fallback.classList.contains(hidden)) {
        fallback.classList.add(hidden);
        b.hidFallback = true;
      }
    };
    image.onerror = fail;
    image.src = src;
    return cleanup;
  }
  return {
    available: art !== undefined,
    bind, clear,
    destroy() {
      disposed = true;
      for (const host of bindings.keys()) clear(host);
    },
  };
}
