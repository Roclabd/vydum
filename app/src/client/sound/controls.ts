import {setVoice, setVoiceMix, watchVoice} from '../names.ts';
import {icon, node} from '../ui.ts';
import {sound} from './runtime.ts';
import './controls.css';

const key = 'vydum.audio-settings.v1';
export type AudioSettings = {music:number; effects:number; voice:number; muted:boolean; quiet:boolean};
const defaults: AudioSettings = {music:.45, effects:.70, voice:1, muted:false, quiet:false};
const limit = (x: number) => Math.min(1, Math.max(0, x));

function readSettings(): AudioSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<AudioSettings> | null;
    if (!saved) return {...defaults};
    const volume = (v: unknown, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? limit(v) : fallback;
    return {
      music: volume(saved.music, defaults.music), effects: volume(saved.effects, defaults.effects),
      voice: volume(saved.voice, defaults.voice), muted: saved.muted === true, quiet: saved.quiet === true,
    };
  } catch { return {...defaults}; }
}

let settings = readSettings();
function apply() {
  sound.setVolume('music', settings.music);
  sound.setVolume('effects', settings.effects);
  sound.setVolume('ui', settings.effects * (.65/.70));
  sound.setVolume('voice', settings.voice);
  sound.setMuted(settings.muted);
  sound.setQuiet(settings.quiet);
  setVoiceMix(settings.voice, settings.muted);
}
apply();

let serial = 0;
export function soundControls() {
  const holder = node('div', undefined, 'audio-settings');
  const trigger = node('button', undefined, 'button quiet audio-settings-trigger');
  trigger.type = 'button';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', 'Звук, настройки');
  const caption = node('span', 'Звук');
  trigger.append(icon('volume'), caption);
  const panel = node('fieldset', undefined, 'audio-settings-panel');
  panel.append(node('legend', 'Настройки звука'));
  panel.id = 'audio-settings-' + ++serial;
  panel.hidden = true;
  trigger.setAttribute('aria-controls', panel.id);
  const hide = () => {
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };
  trigger.addEventListener('click', () => {
    void sound.unlock();
    if (!panel.hidden) return hide();
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  });
  holder.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      hide();
      trigger.focus();
    }
  });
  holder.addEventListener('focusout', event => {
    if (event.relatedTarget instanceof Node && !holder.contains(event.relatedTarget)) hide();
  });

  function change(part: Partial<AudioSettings>) {
    settings = {...settings, ...part};
    apply();
    try { localStorage.setItem(key, JSON.stringify(settings)); } catch {/* private storage optional */}
    paint();
  }
  function range(channel: 'music' | 'effects' | 'voice', label: string) {
    const row = node('label', undefined, 'audio-settings-row');
    const input = node('input');
    input.type = 'range';
    input.min = '0';
    input.max = '100';
    input.step = '5';
    input.value = String(Math.round(settings[channel]*100));
    input.addEventListener('input', () => change({[channel]: Number(input.value)/100}));
    row.append(node('span', label), input);
    panel.append(row);
    return input;
  }
  function check(label: string, handler: (on:boolean)=>void) {
    const row = node('label', undefined, 'audio-settings-check');
    const input = node('input');
    input.type = 'checkbox';
    input.addEventListener('change', () => handler(input.checked));
    row.append(input, node('span', label));
    panel.append(row);
    return input;
  }
  const master = check('Выключить все звуки', muted => change({muted}));
  const quiet = check('Тихий режим', quiet => change({quiet}));
  const music = range('music','Музыка');
  const effects = range('effects','Эффекты');
  const voice = check('Читать подсказки', on => setVoice(on));
  const voiceVolume = range('voice','Громкость голоса');
  const hint = node('p', 'Без музыки, с тихими эффектами. Голос настраивается отдельно.', 'audio-settings-note');
  panel.append(hint);
  function paint() {
    master.checked = settings.muted;
    quiet.checked = settings.quiet;
    music.value = String(Math.round(settings.music * 100));
    effects.value = String(Math.round(settings.effects * 100));
    voiceVolume.value = String(Math.round(settings.voice * 100));
    const label = settings.muted ? 'Без звука' : 'Звук';
    caption.textContent = label;
    trigger.replaceChildren(icon(settings.muted ? 'mute' : 'volume'), caption);
    trigger.setAttribute('aria-label', 'Звук, настройки' + (settings.muted ? ', без звука' : ''));
  }
  paint();
  holder.append(trigger, panel);
  const dispose = watchVoice(on => { voice.checked = on; });
  return {element: holder, dispose};
}
