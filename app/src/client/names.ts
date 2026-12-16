import {icon,node} from './ui.ts';
import {kidUiEnabled} from './kid-ui.ts';
import {sound} from './sound/runtime.ts';
const faces=['Ёжик','Бобёр','Енот','Тюлень','Дельфин','Барсук','Воробей','Слон','Лемур','Кит','Белка','Панда','Черепаха','Выдра','Пчёлка','Рыбка','Ласточка','Синица','Улитка','Зебра','Котёнок','Кошка','Сова','Лиса'];
const dolls=['Кот','Дракон','Зайчик','Пингвин','','Лисёнок','Робот','Хомяк','Лягушка','Единорог','','','','','','Филин'];

export function nickIcon(creature:string){
  const n=faces.indexOf(creature);
  const index=n<0?Math.max(0,dolls.indexOf(creature)):n;
  const size=n<0?4:5;
  const el=node('i',undefined,n<0?'nick-doll':'nick-face');
  el.style.backgroundPosition=(index%size)*100/(size-1)+'% '+Math.floor(index/size)*100/(size-1)+'%';
  el.setAttribute('aria-hidden','true');
  return el;
}

// Озвучка — общий переключатель (по умолчанию выключен, выбор запоминается в браузере).
// say() — автоматическая речь (выбор, подсказки): звучит только при включённой озвучке.
// voiceToggle() — кнопка «Послушать»: включает озвучку и сразу читает текст, повторное касание выключает и
// обрывает речь. Все такие кнопки на странице показывают одно состояние.
// Голос — живой, с сервера (/api/voice: ESpeech на видеокарте, большинство фраз озвучено заранее).
// По кнопке браузер подхватывает речь, если серверная запись ещё не готова. Фразы звучат подряд.
const VOICE_KEY='vydum.voice';
let voiceVolume=1, voiceMuted=false;
let voiceOn=(()=>{try{return localStorage.getItem(VOICE_KEY)==='on'}catch{return false}})();
const voiceListeners=new Set<(on:boolean)=>void>();
const canSpeak=()=>typeof window!=='undefined'&&(!!window.speechSynthesis||!!window.AudioContext);
export function voiceEnabled(){return voiceOn&&canSpeak()}
export function watchVoice(listener:(on:boolean)=>void){
  listener(voiceOn);
  voiceListeners.add(listener);
  return ()=>{voiceListeners.delete(listener)};
}
/** Set the native fallback limit as well as preventing new server speech when muted. */
export function setVoiceMix(volume:number,muted:boolean){
  if(Number.isFinite(volume))voiceVolume=Math.max(0,Math.min(1,volume));
  voiceMuted=muted;
  if(voiceMuted||!voiceVolume)stopVoice();
}
export function setVoice(on:boolean){
  voiceOn=on;
  try{localStorage.setItem(VOICE_KEY,on?'on':'off')}catch{/* озвучка только на эту вкладку */}
  if(!on)stopVoice();
  for(const listener of voiceListeners)listener(on);
}
// Лучший доступный русский голос браузера — запасной: нейросетевые (Edge «Natural», Google) живее системных.
let chosen:SpeechSynthesisVoice|null|undefined;
function voiceScore(v:SpeechSynthesisVoice){
  const name=v.name.toLowerCase();
  return (/natural|neural|online/.test(name)?8:0)+(/google/.test(name)?5:0)+(/svetlana|dariya|алёна|alena|milena/.test(name)?2:0)+(v.localService?0:1);
}
function bestVoice(){
  if(chosen!==undefined)return chosen;
  const ru=window.speechSynthesis.getVoices().filter(v=>/^ru/i.test(v.lang));
  chosen=ru.sort((a,b)=>voiceScore(b)-voiceScore(a))[0]??null;
  return chosen;
}
if(typeof window!=='undefined'&&window.speechSynthesis)window.speechSynthesis.addEventListener?.('voiceschanged',()=>{chosen=undefined});
let context:AudioContext|undefined;
let turn=0;
let voicePauses=0;
let finishBrowserSpeech:(()=>void)|undefined;
const playing=new Map<AudioBufferSourceNode,{finish:()=>void; done:Promise<void>}>();

function browserSpeak(text:string){
  const synthetic=window.speechSynthesis;
  if(!synthetic||!text||voicePauses||voiceMuted||!voiceVolume||document.hidden)return;
  finishBrowserSpeech?.();
  const voice=new SpeechSynthesisUtterance(text);
  voice.lang='ru-RU';voice.rate=.95;voice.pitch=1.08;voice.volume=voiceVolume;
  const best=bestVoice();
  if(best)voice.voice=best;
  let release:(()=>void)|undefined;
  let closed=false;
  let poll=0;
  let startDeadline=0;
  const finish=()=>{
    if(closed)return;
    closed=true;
    clearTimeout(startDeadline);
    clearInterval(poll);
    release?.();
    if(finishBrowserSpeech===finish)finishBrowserSpeech=undefined;
  };
  voice.addEventListener('start',()=>{
    if(closed)return;
    clearTimeout(startDeadline);
    release??=sound.holdSpeech();
    // Некоторые браузеры теряют событие end при прерывании системной речи.
    poll=window.setInterval(()=>{if(!synthetic.speaking&&!synthetic.pending)finish()},400);
  },{once:true});
  voice.addEventListener('end',finish,{once:true});
  voice.addEventListener('error',finish,{once:true});
  finishBrowserSpeech=finish;
  startDeadline=window.setTimeout(()=>{ finish(); try{synthetic.cancel()}catch{/* unavailable */} },10_000);
  try{synthetic.speak(voice)}catch{finish()}
}

const ids=new Map<string,string>();
const buffers=new Map<string,AudioBuffer>();
// Разблокировка звука — синхронно в обработчике касания (иначе iOS Safari не даст играть).
function unlockAudio(){
  try{
    context??=new AudioContext();
    if(context.state==='suspended')void context.resume().catch(()=>{});
  }catch{context=undefined}
}
/** Оборвать речь (уход с экрана, закрытие карточки); переключатель не меняется. */
export function hushVoice(){stopVoice()}
export function pauseVoice() {
  voicePauses++;
  stopVoice();
  let active=true;
  return () => { if(active){active=false;voicePauses--} };
}
function stopVoice(){
  turn++;
  for(const [source,{finish}] of playing){
    try{source.stop()}catch{/* уже доиграл */}
    finish();
  }
  finishBrowserSpeech?.();
  try{window.speechSynthesis?.cancel()}catch{/* optional fallback */}
}
if(typeof document!=='undefined')document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice()});
function scheduleSpeech(ac:AudioContext, buffer:AudioBuffer, at:number) {
  const source=ac.createBufferSource();
  const output=sound.voiceOutput(ac);
  source.buffer=buffer;
  source.connect(output);
  const release=sound.holdSpeech();
  let complete!:()=>void;
  const done=new Promise<void>(resolve=>{complete=resolve});
  const finish=()=>{
    if(!playing.delete(source))return;
    source.onended=null;
    try{source.disconnect()}catch{/* already disconnected */}
    release();
    complete();
  };
  playing.set(source,{finish,done});
  source.onended=finish;
  try{source.start(at)}catch(error){finish();throw error}
}
async function voiceId(text:string,timeout:number){
  const known=ids.get(text);
  if(known)return known;
  const response=await fetch('/api/voice',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
    body:JSON.stringify({text}),signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error('voice');
  const {id}=await response.json() as {id:string};
  if(!/^[\da-f]{32}$/.test(id))throw Error('voice');
  ids.set(text,id);
  return id;
}
// Обрезаем тишину по краям: склейка «Хитрый Воробей,» + «97» должна звучать одной фразой.
function trimmed(ac:AudioContext,buffer:AudioBuffer){
  const data=buffer.getChannelData(0),edge=.012;
  let start=0,end=data.length-1;
  while(start<end&&Math.abs(data[start])<edge)start++;
  while(end>start&&Math.abs(data[end])<edge)end--;
  const pad=Math.round(buffer.sampleRate*.03);
  start=Math.max(0,start-pad);end=Math.min(data.length,end+pad);
  if(end-start<buffer.sampleRate*.05)return buffer;
  const out=ac.createBuffer(buffer.numberOfChannels,end-start,buffer.sampleRate);
  for(let c=0;c<buffer.numberOfChannels;c++)out.copyToChannel(buffer.getChannelData(c).subarray(start,end),c);
  return out;
}
async function voiceBuffer(text:string,timeout:number){
  const ac=context;
  if(!ac)throw Error('voice');
  const id=await voiceId(text,timeout);
  const cached=buffers.get(id);
  if(cached)return cached;
  const response=await fetch('/api/voice/'+id,{credentials:'same-origin',signal:AbortSignal.timeout(timeout)});
  if(!response.ok)throw Error('voice');
  const buffer=trimmed(ac,await ac.decodeAudioData(await response.arrayBuffer()));
  if(buffers.size>120)buffers.delete(buffers.keys().next().value!);
  buffers.set(id,buffer);
  return buffer;
}
const NICKNAME=/^(\S+ \S+) (\d{1,2})$/u;
// Псевдоним: целиком (сервер озвучивает варианты, как только их показал), а если запись ещё не готова —
// заранее озвученные части «Хитрый Воробей,» и «97» встык.
async function nicknameBuffers(text:string,explicit:boolean){
  const match=NICKNAME.exec(text);
  if(match&&explicit){
    return Promise.any([
      voiceBuffer(text,2500).then(buffer=>[buffer]),
      Promise.all([voiceBuffer(match[1]+',',2500),voiceBuffer(match[2],2500)]),
    ]);
  }
  try{return [await voiceBuffer(text,match?2500:6000)]}
  catch(error){
    if(!match)throw error;
    return Promise.all([voiceBuffer(match[1]+',',6000),voiceBuffer(match[2],6000)]);
  }
}
function speak(parts:readonly string[],explicit=false){
  if(voicePauses||voiceMuted||!voiceVolume||document.hidden)return;
  const texts=parts.map(t=>t.replace(/\s+/g,' ').trim()).filter(Boolean);
  stopVoice();
  if(!texts.length)return;
  unlockAudio();
  const mine=turn;
  const ac=context;
  if(!ac||!window.fetch){if(explicit||!kidUiEnabled())browserSpeak(texts.join('. '));return}
  // Всё грузим сразу, играем по порядку по мере готовности.
  const loads=texts.map(t=>nicknameBuffers(t,explicit));
  for(const load of loads)load.catch(()=>{});
  void (async()=>{
    let at=0,index=0;
    let deadline=0;
    try{
      // По кнопке ждём весь текст до первого звука, чтобы запасной голос не наложился на серверный.
      if(explicit&&window.speechSynthesis){
        await Promise.race([
          Promise.all(loads),
          new Promise<never>((_,reject)=>{deadline=window.setTimeout(()=>reject(Error('voice timeout')),2500)}),
        ]);
      }
      for(;index<loads.length;index++){
        const chunk=await loads[index];
        if(mine!==turn)return;
        if(ac.state==='suspended')await ac.resume().catch(()=>{});
        if(mine!==turn)return;
        at=Math.max(at,ac.currentTime+.03);
        chunk.forEach((buffer,i)=>{
          scheduleSpeech(ac,buffer,at);
          at+=buffer.duration+(i<chunk.length-1?.06:.28);
        });
      }
    }catch{
      if(mine===turn&&(explicit||!kidUiEnabled())){
        // Не накладываем запасной голос на уже звучащие серверные фрагменты.
        await Promise.all([...playing.values()].map(item=>item.done));
        if(mine===turn)browserSpeak(texts.slice(index).join('. '));
      }
    }finally{
      clearTimeout(deadline);
    }
  })();
}
export function say(text:string|readonly string[]){if(voiceOn)speak(typeof text==='string'?[text]:text)}
export function voiceToggle(read:()=>string|readonly string[],className='quiet',offLabel='Послушать',onLabel='Выключить озвучку'){
  const element=node('button',undefined,'button '+className);
  element.type='button';
  element.hidden=!canSpeak();
  const text=node('span');
  element.append(icon('volume'),text);
  const paint=(on:boolean)=>{
    text.textContent=on?onLabel:offLabel;
    element.setAttribute('aria-pressed',String(on));
    element.setAttribute('aria-label',on?onLabel:offLabel);
  };
  paint(voiceOn);
  const listener=(on:boolean)=>{if(!element.isConnected){voiceListeners.delete(listener);return}paint(on)};
  voiceListeners.add(listener);
  element.addEventListener('click',()=>{
    if(voiceOn){setVoice(false);return}
    setVoice(true);
    const value=read();
    speak(typeof value==='string'?[value]:value,true);
  });
  return element;
}

// Строки подсказок в играх: экран помечает свою строку voiceLine(el, 'race') (или data-voice="race" в разметке),
// и при включённой озвучке новый текст строки звучит, когда он устоялся (0,35 с) — счётчики и кадры не мешают.
// Пока на экране есть такая строка, в углу видна круглая кнопка озвучки; повторное касание выключает.
const spokenBySlot=new Map<string,string>();
let lineTimer=0,fab:HTMLButtonElement|undefined,observer:MutationObserver|undefined;
const lineText=(el:HTMLElement)=>(el.innerText||el.textContent||'').replace(/\s+/g,' ').trim();
function visibleLines(){
  return [...document.querySelectorAll<HTMLElement>('[data-voice]')].filter(el=>el.isConnected&&!el.closest('[hidden]')&&el.getClientRects().length>0);
}
function checkLines(){
  const lines=visibleLines();
  const slots=new Set(lines.map(el=>el.dataset.voice!));
  for(const slot of [...spokenBySlot.keys()])if(!slots.has(slot))spokenBySlot.delete(slot);
  const fresh:string[]=[];
  for(const el of lines){
    const slot=el.dataset.voice!,text=lineText(el);
    if(spokenBySlot.get(slot)===text)continue;
    spokenBySlot.set(slot,text);
    if(text)fresh.push(text);
  }
  if(fresh.length)say(fresh);
  if(lines.length&&!fab){
    fab=voiceToggle(()=>visibleLines().map(lineText).filter(Boolean),'voice-fab','Озвучивать подсказки','Выключить озвучку');
    document.body.append(fab);
  }else if(!lines.length&&fab){fab.remove();fab=undefined}
}
function watchLines(){
  if(observer||typeof MutationObserver==='undefined')return;
  observer=new MutationObserver(()=>{clearTimeout(lineTimer);lineTimer=window.setTimeout(checkLines,350)});
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  lineTimer=window.setTimeout(checkLines,350);
}
export function voiceLine(el:HTMLElement,slot:string){
  el.dataset.voice=slot;
  watchLines();
}
if(typeof document!=='undefined')watchLines();
