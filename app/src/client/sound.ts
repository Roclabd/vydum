import {sound as mixer} from './sound/runtime.ts';
let sound = true;
try {sound=localStorage.getItem('vydum.sound')!=='off'}catch{/* optional */}
export function isSoundOn(){return sound}
export function toggleSound(){
  sound=!sound;
  try{localStorage.setItem('vydum.sound',sound?'on':'off')}catch{/* optional */}
  if(sound){unlock();chime([523,784])}
  return sound;
}

export function unlock() {
  if (sound) void mixer.unlock();
}

export function chime(notes: number[]) {
  if (!sound) return;
  mixer.motif(notes.map((hz,i)=>({hz,endHz:hz*1.04,at:i*.09,duration:.23,gain:.11,wave:'sine'})));
}
