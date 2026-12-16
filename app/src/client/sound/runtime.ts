import { cuePlan, musicPlan, type Note } from './palette.ts';

export type SoundBus = 'music' | 'effects' | 'ui' | 'voice';
export type CueOptions = {
  pan?: number;
  position?: { x: number; y: number; z: number };
  world?: string;
};
type NoteBus = Exclude<SoundBus, 'voice'>;
type Source = OscillatorNode | AudioBufferSourceNode;
type GainRamp = { from: number; to: number; start: number; end: number };
type Voice = {
  bus: NoteBus; nodes: AudioNode[]; source: Source; envelope: GainNode;
  attack: GainRamp; release: GainRamp; end: number; cancelled: boolean;
};
type Graph = {
  context: AudioContext;
  master: GainNode;
  buses: Record<SoundBus, GainNode>;
  levels: Map<AudioParam, GainRamp>;
};
type Timer = ReturnType<typeof setTimeout>;
type RuntimeOptions = {
  document?: Document;
  createContext?: () => AudioContext | undefined;
  planCue?: typeof cuePlan;
  planMusic?: typeof musicPlan;
  setTimer?: (task: () => void, delayMs: number) => Timer;
  clearTimer?: (timer: Timer) => void;
};

const RAMP = .01;
const NOTE_MIN = .018;
const DUCK = 10 ** (-12 / 20);
const LIMIT = 24;
const BUS_LIMIT: Record<NoteBus, number> = { music: 8, effects: 12, ui: 6 };
const BASE: Record<SoundBus, number> = { music: .45, effects: .70, ui: .65, voice: 1 };
const QUIET: Record<SoundBus, number> = { music: 0, effects: .30, ui: .45, voice: 1 };
const BUS_NAMES = ['music', 'effects', 'ui', 'voice'] as const;
const bound = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));
const validWorld = (world: string) => typeof world === 'string' && world.length > 0 && world.length <= 48 ? world : 'menu';
const waveTypes = new Set(['sine', 'triangle', 'square', 'sawtooth', 'noise']);

function contextFromBrowser(): AudioContext | undefined {
  if (typeof window === 'undefined') return;
  const Context = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Context ? new Context() : undefined;
}

function outputGraph(context: AudioContext): Graph {
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 20;
  compressor.ratio.value = 12;
  compressor.attack.value = .005;
  compressor.release.value = .18;

  // The compressor eases loud hits; this last, bounded curve also caps fast
  // transients during compressor attack. This is a signal peak cap, not an SPL claim.
  const ceiling = context.createWaveShaper();
  ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) =>
    bound((i - 512) / 512, -.82, .82));
  const master = context.createGain();
  master.gain.value = 0;
  compressor.connect(ceiling);
  ceiling.connect(master);
  master.connect(context.destination);

  const buses = Object.fromEntries(BUS_NAMES.map(bus => {
    const input = context.createGain();
    input.gain.value = 0;
    input.connect(compressor);
    return [bus, input];
  })) as Record<SoundBus, GainNode>;
  return { context, master, buses, levels: new Map() };
}

function valueAt(r: GainRamp, t: number) {
  if (t <= r.start) return r.from;
  if (t >= r.end || r.end === r.start) return r.to;
  return r.from + (r.to - r.from) * (t - r.start) / (r.end - r.start);
}

function ramp(graph: Graph, param: AudioParam, next: number) {
  const previous = graph.levels.get(param);
  if (previous?.to === next) return;
  const now = graph.context.currentTime;
  const from = previous ? valueAt(previous, now) : param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(from, now);
  param.linearRampToValueAtTime(next, now + RAMP);
  graph.levels.set(param, { from, to: next, start: now, end: now + RAMP });
}

function connectSpatial(context: AudioContext, input: AudioNode, options: CueOptions | undefined, nodes: AudioNode[]) {
  const pos = options?.position;
  const isPosition = pos && [pos.x, pos.y, pos.z].every(Number.isFinite);
  if (isPosition && typeof context.createPanner === 'function') {
    const panner = context.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1;
    panner.maxDistance = 64;
    panner.rolloffFactor = .20;
    const [x, y, z] = [pos.x, pos.y, pos.z].map(v => bound(v, -64, 64));
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    } else panner.setPosition(x, y, z);
    nodes.push(panner);
    return input.connect(panner);
  }
  const p = typeof options?.pan === 'number' && Number.isFinite(options.pan) ? options.pan : isPosition ? pos.x / 6 : 0;
  if (!p || typeof context.createStereoPanner !== 'function') return input;
  const panner = context.createStereoPanner();
  panner.pan.value = bound(p, -1, 1);
  nodes.push(panner);
  return input.connect(panner);
}

/** One owned engine, created from a trusted gesture only. Existing speech
 * AudioContexts may feed the voice bus but retain their own lifecycle. */
export function createSoundRuntime(options: RuntimeOptions = {}) {
  const doc = options.document ?? (typeof document === 'undefined' ? undefined : document);
  const createContext = options.createContext ?? contextFromBrowser;
  const planCue = options.planCue ?? cuePlan;
  const planMusic = options.planMusic ?? musicPlan;
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  const volumes = { ...BASE };
  const outside = new Map<AudioContext, Graph>();
  const voices = new Set<Voice>();

  let graph: Graph | undefined;
  let noise: AudioBuffer | undefined;
  let resumeTask: Promise<void> | undefined;
  let pendingTrack: Timer | undefined;
  let step = 0;
  let world = 'menu';
  let progress = 0;
  let allowed = false;
  let muted = false;
  let quiet = false;
  let speech = 0;
  let recording = 0;

  const background = () => doc?.visibilityState === 'hidden';
  const suppressed = () => muted || recording > 0 || background();

  function levels(target: Graph) {
    ramp(target, target.master.gain, suppressed() ? 0 : 1);
    for (const bus of BUS_NAMES) {
      const mode = quiet ? QUIET[bus] : 1;
      ramp(target, target.buses[bus].gain, volumes[bus] * mode * (bus === 'music' && speech > 0 ? DUCK : 1));
    }
  }

  function mix() {
    if (graph && graph.context.state !== 'closed') levels(graph);
    for (const [context, external] of outside) {
      if (context.state === 'closed') outside.delete(context);
      else levels(external);
    }
  }

  function clean(voice: Voice) {
    if (!voices.delete(voice)) return;
    voice.source.onended = null;
    for (const node of voice.nodes) {
      try { node.disconnect(); } catch { /* The browser may already have disconnected it. */ }
    }
  }

  function prune(t: number) {
    for (const voice of voices) if (voice.end <= t) clean(voice);
  }

  function fade(bus?: NoteBus) {
    const now = graph?.context.currentTime ?? 0;
    for (const voice of voices) {
      if (voice.cancelled || bus && voice.bus !== bus) continue;
      voice.cancelled = true;
      voice.end = Math.min(voice.end, now + RAMP);
      try {
        const gain = voice.envelope.gain;
        // Hold the true computed envelope when available. Older implementations
        // fall back to interpolation from the scheduled attack, hold, and release.
        if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(now);
        else {
          const val = now < voice.attack.end ? valueAt(voice.attack, now) : valueAt(voice.release, now);
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(val, now);
        }
        gain.linearRampToValueAtTime(0, now + RAMP);
        voice.source.stop(now + RAMP);
      } catch {
        clean(voice);
      }
    }
  }

  function whiteNoise(context: AudioContext) {
    if (!noise) {
      noise = context.createBuffer(1, Math.max(1, Math.round(context.sampleRate)), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    return noise;
  }

  function playNotes(notes: readonly Note[], bus: NoteBus, cue?: CueOptions) {
    const engine = graph;
    if (!engine || engine.context.state !== 'running' || suppressed()) return;
    const context = engine.context;
    const now = context.currentTime;
    prune(now);
    let count = [...voices].filter(v => v.bus === bus).length;
    for (const note of notes.slice(0, LIMIT)) {
      if (count >= BUS_LIMIT[bus] || voices.size >= LIMIT) break;
      if (!waveTypes.has(note.wave) || ![note.at, note.duration, note.gain, note.hz].every(Number.isFinite)
          || note.duration <= 0 || note.gain <= 0 || (note.wave !== 'noise' && note.hz <= 0)) continue;
      const start = now + .006 + bound(note.at, 0, 4);
      const duration = bound(note.duration, NOTE_MIN, 4);
      const end = start + duration;
      const attack = Math.max(.005, Math.min(.022, duration * .23));
      const release = Math.max(.005, Math.min(.07, duration * .24));
      const peak = bound(note.gain, 0, .26);
      const nodes: AudioNode[] = [];
      let voice: Voice | undefined;
      try {
        let source: Source;
        if (note.wave === 'noise') {
          const generator = context.createBufferSource();
          generator.buffer = whiteNoise(context);
          generator.loop = true;
          source = generator;
        } else {
          const oscillator = context.createOscillator();
          oscillator.type = note.wave;
          const maxHz = Math.min(context.sampleRate * .45, 16_000);
          oscillator.frequency.setValueAtTime(bound(note.hz, 20, maxHz), start);
          if (typeof note.endHz === 'number' && Number.isFinite(note.endHz) && note.endHz > 0) {
            oscillator.frequency.exponentialRampToValueAtTime(bound(note.endHz, 20, maxHz), end);
          }
          source = oscillator;
        }
        const envelope = context.createGain();
        envelope.gain.value = 0;
        envelope.gain.setValueAtTime(0, start);
        envelope.gain.linearRampToValueAtTime(peak, start + attack);
        envelope.gain.setValueAtTime(peak, end - release);
        envelope.gain.linearRampToValueAtTime(0, end);
        nodes.push(source, envelope);
        let tail = source.connect(envelope);
        if (typeof note.cutoff === 'number' && Number.isFinite(note.cutoff) && note.cutoff > 0) {
          const filter = context.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.value = bound(note.cutoff, 80, Math.min(16_000, context.sampleRate * .45));
          nodes.push(filter);
          tail = tail.connect(filter);
        }
        connectSpatial(context, tail, cue, nodes).connect(engine.buses[bus]);
        const added: Voice = {
          bus, nodes, source, envelope, end: end + .003, cancelled: false,
          attack: { from: 0, to: peak, start, end: start + attack },
          release: { from: peak, to: 0, start: end - release, end },
        };
        voice = added;
        voices.add(added);
        source.onended = () => clean(added);
        source.start(start);
        source.stop(added.end);
        count++;
      } catch {
        if (voice) clean(voice);
        else for (const node of nodes) {
          try { node.disconnect(); } catch { /* An audio failure must not stop play. */ }
        }
      }
    }
  }

  function stopTrack() {
    if (pendingTrack !== undefined) clearTimer(pendingTrack);
    pendingTrack = undefined;
    fade('music');
  }

  function startTrack() {
    if (pendingTrack !== undefined || !graph || graph.context.state !== 'running'
        || suppressed() || quiet || !volumes.music) return;
    // A single short-lookahead phrase at a time; resuming visibility never catches up
    // missed music, and the next phrase uses the latest logical-world progress.
    let wait = 1;
    try {
      const plan = planMusic(world, progress, step++);
      playNotes(plan.notes, 'music');
      if (Number.isFinite(plan.wait)) wait = bound(plan.wait, .12, 12);
    } catch { /* The optional soundtrack is recoverable. */ }
    pendingTrack = setTimer(() => {
      pendingTrack = undefined;
      startTrack();
    }, wait * 1_000);
  }

  async function unlock(): Promise<void> {
    if (!allowed || background()) return;
    try {
      if (!graph || graph.context.state === 'closed') {
        const context = createContext();
        if (!context) return;
        try { graph = outputGraph(context); }
        catch (error) {
          void context.close().catch(() => {});
          throw error;
        }
        voices.clear();
        noise = undefined;
        levels(graph);
      }
      const context = graph.context;
      if (context.state !== 'running') {
        if (resumeTask) return resumeTask;
        // Invoke resume synchronously while a trusted browser event is active.
        const task = context.resume().then(() => {
          if (background()) void context.suspend().catch(() => {});
          else startTrack();
        }).catch(() => {}).finally(() => { if (resumeTask === task) resumeTask = undefined; });
        resumeTask = task;
        return task;
      }
      startTrack();
    } catch { /* Unsupported Web Audio does not interfere with the game. */ }
  }

  const gesture = (event: Event) => {
    if (!event.isTrusted) return;
    if (event.type === 'pointerup') {
      const pointer = event as PointerEvent;
      if (!pointer.isPrimary || pointer.button !== 0) return;
    } else {
      const key = event as KeyboardEvent;
      if (key.repeat || !['Enter', ' ', 'Spacebar'].includes(key.key) || key.altKey || key.ctrlKey || key.metaKey) return;
      const target = key.target as HTMLElement | null;
      if (target?.isContentEditable || target?.matches?.('input,textarea,select')) return;
    }
    allowed = true;
    if (!graph || graph.context.state !== 'running') void unlock();
  };

  function visibility() {
    mix();
    if (background()) {
      stopTrack();
      fade();
      const context = graph?.context;
      if (context && context.state !== 'closed') {
        void context.suspend().then(() => { if (!background()) void unlock(); }).catch(() => {});
      }
    } else if (allowed) void unlock();
  }

  doc?.addEventListener('pointerup', gesture, { capture: true, passive: true });
  doc?.addEventListener('keydown', gesture, { capture: true, passive: true });
  doc?.addEventListener('visibilitychange', visibility);

  return {
    unlock,
    cue(name: string, cue?: CueOptions) {
      if (suppressed() || graph?.context.state !== 'running' || typeof name !== 'string' || name.length > 48 || !name) return;
      try {
        const plan = planCue(name, cue?.world === undefined ? world : validWorld(cue.world));
        if ((plan.bus === 'ui' || plan.bus === 'effects') && volumes[plan.bus]) playNotes(plan.notes, plan.bus, cue);
      } catch { /* Cue audio never owns game state. */ }
    },
    motif(notes: readonly Note[], bus: NoteBus = 'effects', cue?: CueOptions) {
      if (volumes[bus]) playNotes(notes, bus, cue);
    },
    setWorld(name: string) {
      const next = validWorld(name);
      if (world === next) return;
      world = next;
      progress = 0;
      step = 0;
      stopTrack();
      startTrack();
    },
    setProgress(value: number) {
      if (Number.isFinite(value)) progress = bound(value, 0, 1);
    },
    holdSpeech() {
      speech++;
      mix();
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        speech--;
        mix();
      };
    },
    holdRecording() {
      recording++;
      if (recording === 1) {
        stopTrack();
        fade();
        mix();
      }
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        recording--;
        if (!recording) {
          mix();
          startTrack();
        }
      };
    },
    setVolume(bus: SoundBus, value: number) {
      if (!BUS_NAMES.includes(bus) || !Number.isFinite(value)) return;
      volumes[bus] = bound(value, 0, 1);
      mix();
      if (bus === 'music') {
        if (!volumes.music) stopTrack();
        else startTrack();
      }
    },
    setMuted(value: boolean) {
      if (muted === value) return;
      muted = value;
      mix();
      if (value) {
        stopTrack();
        fade();
      } else startTrack();
    },
    setQuiet(value: boolean) {
      if (quiet === value) return;
      quiet = value;
      mix();
      if (value) stopTrack();
      else startTrack();
    },
    voiceOutput(context: AudioContext): AudioNode {
      if (graph?.context === context) return graph.buses.voice;
      let external = outside.get(context);
      if (!external) {
        external = outputGraph(context);
        outside.set(context, external);
        const forget = () => {
          if (context.state === 'closed') {
            outside.delete(context);
            context.removeEventListener('statechange', forget);
          }
        };
        context.addEventListener('statechange', forget);
        levels(external);
      }
      return external.buses.voice;
    },
  };
}

export const sound = createSoundRuntime();
