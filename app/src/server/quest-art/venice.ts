const endpoint = 'https://api.venice.ai/api/v1/image/generate';
const model = 'flux-3-1-image-fast';
const imageCap = 4 * 1024 * 1024;
const encodedCap = Math.ceil(imageCap / 3) * 4;
const bodyCap = encodedCap + 16 * 1024;
const timeoutMs = 20_000;

export const artMotifs = ['garden', 'river', 'moon', 'snow', 'forest', 'workshop', 'kitchen', 'city', 'castle', 'circus', 'dino'] as const;
export type ArtMotif = typeof artMotifs[number];
export const artSlots = ['hero', 'collectible', 'target', 'transformed', 'obstacle', 'zone'] as const;
export type ArtSlot = typeof artSlots[number];
export type ArtPart = 'sheet' | 'backdrop';
export type ArtTransportResult = { status: 'ready'; bytes: Buffer }
  | { status: 'unavailable' | 'budget' | 'invalid' | 'timeout' };
type Options = { apiKey?: string; fetch?: typeof globalThis.fetch };
type Call = { motif: ArtMotif; signal: AbortSignal; deadline: number; reserve: () => boolean }
  & ({ part:'sheet'; slots: readonly ArtSlot[] } | { part:'backdrop'; slots?: never });
const elements: Readonly<Record<ArtMotif, readonly [string,string,string,string,string,string]>> = {
  garden: ['friendly hedgehog','acorn','closed flower box','open blooming flower box','smooth stone','round green mat'],
  river: ['friendly otter','pearl','closed wooden chest','open wooden chest','smooth river stone','blue dock tile'],
  moon: ['friendly penguin astronaut','moon crystal','unlit rocket','lit rocket','moon rock','round landing pad'],
  snow: ['friendly polar bear','snowflake token','unlit lantern','lit lantern','snow mound','round patterned ice tile'],
  forest: ['friendly fox','pine cone','closed wooden gate','open wooden gate','tree stump','round moss mat'],
  workshop: ['friendly toy robot','wooden cog','unlit beacon','lit beacon','wooden block','round work mat'],
  kitchen: ['friendly bear cook','apple','empty plate','plate with apple','kitchen stool','round kitchen mat'],
  city: ['friendly bicycle courier','envelope','closed mailbox','open mailbox','traffic cone','round pavement marker'],
  castle: ['friendly rabbit knight','golden key','closed castle gate','open castle gate','smooth stone','round castle rug'],
  circus: ['friendly seal','striped ball','unlit lantern','lit lantern','wooden crate','round circus mat'],
  dino: ['friendly triceratops','fern leaf','closed nest','open nest','rounded boulder','round sandy patch'],
};
const settings: Readonly<Record<ArtMotif,string>> = {
  garden:'flower garden',river:'river bank',moon:'moon surface',snow:'snowy clearing',forest:'forest floor',workshop:'wooden workshop floor',
  kitchen:'kitchen floor',city:'pedestrian city plaza',castle:'castle courtyard',circus:'circus ring',dino:'prehistoric fern clearing',
};
const style = 'Friendly children’s picture book paper-cut art, clean silhouettes, calm warm colours, no symbols, text, letters or numbers.';
function prompt(call: Call): string | undefined {
  if (!Object.hasOwn(elements, call.motif)) return;
  if (call.part === 'backdrop' && call.slots === undefined) {
    return 'Top-down board backdrop, '+settings[call.motif]+'. Quiet uncluttered middle, no characters or gameplay objects. '+style;
  }
  if (call.part !== 'sheet' || !Array.isArray(call.slots) || call.slots.length !== 6 ||
      new Set(call.slots).size !== 6 || [...call.slots].some(s=>!artSlots.includes(s))) return;
  return 'Sprite sheet: exactly 3 columns by 2 rows, equal cells, six separate centred objects. Pure white background, no grid lines or shadows, wide blank margins. In reading order: '+
    call.slots.map(slot=>elements[call.motif][artSlots.indexOf(slot)]).join('; ')+'. '+style;
}

function validWebp(b:Buffer, part:ArtPart) {
  const name = (i:number) => b.toString('latin1',i,i+4);
  if (b.length<30 || name(0)!=='RIFF' || b.readUInt32LE(4)!==b.length-8 || name(8)!=='WEBP') return false;
  let actual: [number,number] | undefined, extended: [number,number] | undefined;
  for(let i=12;i<b.length;){
    if(i+8>b.length)return false;
    const type=name(i), size=b.readUInt32LE(i+4), p=i+8, end=p+size+(size&1);
    if(end>b.length || (size&1) && b[end-1]!==0)return false;
    if(type==='ANIM'||type==='ANMF')return false;
    if(type==='VP8X'){
      if(i!==12 || size!==10 || b[p]&2)return false;
      extended=[b.readUIntLE(p+4,3)+1,b.readUIntLE(p+7,3)+1];
    }
    if(type==='VP8L'){
      if(actual || size<6 || b[p]!==0x2f)return false;
      const bits=b.readUInt32LE(p+1);
      if(bits>>>29)return false;
      actual=[(bits&0x3fff)+1,((bits>>>14)&0x3fff)+1];
    }
    if(type==='VP8 '){
      if(actual || size<11 || b[p]&1 || b[p+3]!==0x9d || b[p+4]!==0x01 || b[p+5]!==0x2a)return false;
      actual=[b.readUInt16LE(p+6)&0x3fff,b.readUInt16LE(p+8)&0x3fff];
    }
    i=end;
  }
  if(!actual || extended && (extended[0]!==actual[0]||extended[1]!==actual[1]))return false;
  const [w,h]=actual;
  return w>=128 && h>=128 && w<=2048 && h<=2048 && w*h<=3_000_000 &&
    (part==='sheet'?w*2===h*3:w===h);
}

async function parse(response: Response, part: ArtPart) {
  const length = response.headers.get('content-length');
  if (length!==null && (!/^\d+$/.test(length)||Number(length)>bodyCap)) {
    void response.body?.cancel().catch(()=>{});
    return;
  }
  const reader = response.body?.getReader();
  if (!reader) return;
  const chunks: Buffer[] = [];
  let size=0;
  try {
    for(;;){
      const read=await reader.read();
      if(read.done)break;
      size+=read.value.byteLength;
      if(size>bodyCap)return;
      chunks.push(Buffer.from(read.value));
    }
    const body: unknown=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,size)));
    if(!body || typeof body!=='object' || !('images' in body) || !Array.isArray(body.images) || body.images.length!==1)return;
    const encoded: unknown=body.images[0];
    if(typeof encoded!=='string' || encoded.length>encodedCap || encoded.length%4!==0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return;
    const bytes=Buffer.from(encoded,'base64');
    if(bytes.length>imageCap || bytes.toString('base64')!==encoded || !validWebp(bytes,part))return;
    return bytes;
  } finally { void reader.cancel().catch(()=>{}); reader.releaseLock(); }
}

/** Fixed endpoint, fixed prompt vocabulary. Run a full raster decode and visual review downstream. */
export function createVeniceQuestArt(options:Options) {
  const key=options.apiKey?.trim(), request=options.fetch??globalThis.fetch;
  async function generate(call:Call):Promise<ArtTransportResult>{
    const text=prompt(call);
    if(!text)return {status:'invalid'};
    if(!key)return {status:'unavailable'};
    const expires=Math.min(call.deadline,Date.now()+timeoutMs);
    if(call.signal.aborted || !Number.isFinite(expires) || expires<=Date.now())return {status:'timeout'};
    const controller=new AbortController();
    let stop=()=>{};
    const ended=new Promise<ArtTransportResult>(resolve=>{
      stop=()=>{controller.abort();resolve({status:'timeout'});};
    });
    const timer=setTimeout(stop,Math.max(1,expires-Date.now()));
    call.signal.addEventListener('abort',stop,{once:true});
    const active=()=>!call.signal.aborted&&!controller.signal.aborted&&Date.now()<expires;
    const run=async():Promise<ArtTransportResult>=>{
      try{
        const body=JSON.stringify({model,prompt:text,format:'webp',safe_mode:true,hide_watermark:true,
          aspect_ratio:call.part==='sheet'?'3:2':'1:1',resolution:'1K'});
        // Charge the actual attempt, including failures. No fallback or automatic retry.
        if(!active())return {status:'timeout'};
        if(!call.reserve())return {status:'budget'};
        if(!active())return {status:'timeout'};
        const response=await request(endpoint,{method:'POST',redirect:'error',signal:controller.signal,
          headers:{'content-type':'application/json',authorization:'Bearer '+key},body});
        if(!active() || !response.ok || response.redirected){
          void response.body?.cancel().catch(()=>{});
          return {status:active()?'unavailable':'timeout'};
        }
        let bytes:Buffer|undefined;
        try { bytes=await parse(response,call.part); } catch { /* Fixed status, never provider text. */ }
        if(!active())return {status:'timeout'};
        return bytes?{status:'ready',bytes}:{status:'invalid'};
      }catch{return {status:active()?'unavailable':'timeout'};}
    };
    try{return await Promise.race([ended,run()]);}
    finally{clearTimeout(timer);call.signal.removeEventListener('abort',stop);controller.abort();}
  }
  return {generate};
}
