import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSoundRuntime } from '../src/client/sound/runtime.ts';
import type { Note } from '../src/client/sound/palette.ts';

type Automation = [kind: 'set' | 'linear' | 'exponential' | 'cancel', value: number, time: number];
class Param {
  value = 0;
  events: Automation[] = [];
  setValueAtTime(value: number, time: number) { this.events.push(['set', value, time]); }
  linearRampToValueAtTime(value: number, time: number) { this.events.push(['linear', value, time]); }
  exponentialRampToValueAtTime(value: number, time: number) { this.events.push(['exponential', value, time]); }
  cancelScheduledValues(time: number) { this.events.push(['cancel', 0, time]); }
  get goal() { return this.events.findLast(e => e[0] === 'linear')?.[1] ?? this.value; }
}

class Node {
  connections: Node[] = [];
  connect(destination: Node) { this.connections.push(destination); return destination; }
  disconnect() { this.connections = []; }
}

class Source extends Node {
  frequency = new Param();
  startAt = 0;
  stopAt = 0;
  onended: (() => void) | null = null;
  start(t: number) { this.startAt = t; }
  stop(t: number) { this.stopAt = t; }
}

class Context extends EventTarget {
  currentTime = 1;
  sampleRate = 48_000;
  state = 'suspended';
  resumes = 0;
  suspends = 0;
  gains: Param[] = [];
  sources: Source[] = [];
  pan: Param[] = [];
  compressorCount = 0;
  curves: { curve: Float32Array | null }[] = [];
  destination = new Node();
  createGain() {
    const gain = new Param();
    this.gains.push(gain);
    return Object.assign(new Node(), { gain });
  }
  createDynamicsCompressor() {
    this.compressorCount++;
    return Object.assign(new Node(), { threshold: new Param(), knee: new Param(), ratio: new Param(), attack: new Param(), release: new Param() });
  }
  createWaveShaper() {
    const shaper = Object.assign(new Node(), { curve: null as Float32Array | null });
    this.curves.push(shaper);
    return shaper;
  }
  createOscillator() {
    const source = new Source();
    this.sources.push(source);
    return source;
  }
  createStereoPanner() {
    const pan = new Param();
    this.pan.push(pan);
    return Object.assign(new Node(), { pan });
  }
  async resume() { this.resumes++; this.state = 'running'; }
  async suspend() { this.suspends++; this.state = 'suspended'; }
  async close() { this.state = 'closed'; this.dispatchEvent(new Event('statechange')); }
}

class Doc {
  visibilityState = 'visible';
  private events = new Map<string, (event: Event) => void>();
  addEventListener(name: string, handler: (event: Event) => void) { this.events.set(name, handler); }
  emit(type: string, props: Record<string, unknown> = {}) {
    this.events.get(type)?.({ type, ...props } as Event);
  }
  tap(trusted: boolean) { this.emit('pointerup', { isTrusted: trusted, isPrimary: true, button: 0 }); }
}

const basic: Note = { wave: 'sine', hz: 440, at: 0, duration: .1, gain: .09 };

function fixture(plannedMusic: Note[] = []) {
  const doc = new Doc();
  const context = new Context();
  const calls: [string, number, number][] = [];
  const timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  let created = 0;
  let nextTimer = 1;
  const sound = createSoundRuntime({
    document: doc as unknown as Document,
    createContext: () => { created++; return context as unknown as AudioContext; },
    planCue: name => ({ bus: name === 'many-ui' ? 'ui' : 'effects',
      notes: name.startsWith('many') ? new Array<Note>(40).fill(basic) : [basic] }),
    planMusic: (world, progress, step) => {
      calls.push([world, progress, step]);
      return { notes: plannedMusic, wait: .5 };
    },
    setTimer: callback => {
      const id = nextTimer++ as unknown as ReturnType<typeof setTimeout>;
      timers.set(id, callback);
      return id;
    },
    clearTimer: id => { timers.delete(id); },
  });
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const poke = () => {
    const entry = timers.entries().next().value;
    if (entry) { timers.delete(entry[0]); entry[1](); }
  };
  return { doc, context, sound, calls, timers, flush, poke, created: () => created };
}

test('mixer does not open a context until a trusted primary gesture, then suspends and resumes without catch-up', async () => {
  const f = fixture();
  f.sound.cue('good');
  await f.sound.unlock();
  f.doc.tap(false);
  assert.equal(f.created(), 0);
  f.doc.tap(true);
  await f.sound.unlock();
  assert.equal(f.created(), 1);
  assert.equal(f.context.resumes, 1);
  assert.deepEqual(f.calls, [['menu', 0, 0]]);
  f.doc.visibilityState = 'hidden';
  f.doc.emit('visibilitychange');
  await f.flush();
  assert.equal(f.context.suspends, 1);
  assert.equal(f.timers.size, 0);
  f.sound.cue('good');
  assert.equal(f.context.sources.length, 0);
  f.doc.visibilityState = 'visible';
  f.doc.emit('visibilitychange');
  await f.flush();
  assert.equal(f.context.resumes, 2);
  assert.deepEqual(f.calls, [['menu', 0, 0], ['menu', 0, 1]]);
});

test('level cap is connected once; speech and recording holds nest, are idempotent and gate new cues', async () => {
  const f = fixture();
  f.doc.tap(true);
  await f.sound.unlock();
  const [master, music] = f.context.gains;
  assert.equal(f.context.compressorCount, 1);
  assert.ok(Math.max(...f.context.curves[0].curve!) < .821);
  const a = f.sound.holdSpeech();
  const b = f.sound.holdSpeech();
  assert.ok(Math.abs(music.goal - .45 * 10 ** (-12 / 20)) < 1e-8);
  a(); a();
  assert.ok(Math.abs(music.goal - .45 * 10 ** (-12 / 20)) < 1e-8);
  b(); assert.equal(music.goal, .45);
  const one = f.sound.holdRecording();
  const two = f.sound.holdRecording();
  f.sound.cue('good');
  assert.equal(f.context.sources.length, 0);
  one(); one();
  assert.equal(master.goal, 0);
  two();
  assert.equal(master.goal, 1);
  f.sound.cue('good');
  assert.equal(f.context.sources.length, 1);
});

test('one engine bounds voices and panning and applies attack and release envelopes', async () => {
  const f = fixture(new Array<Note>(12).fill(basic));
  f.doc.tap(true);
  await f.sound.unlock();
  assert.equal(f.context.sources.length, 8);
  f.sound.cue('many-effects', { pan: 4 });
  assert.equal(f.context.sources.length, 20);
  assert.ok(f.context.pan.every(v => v.value === 1));
  f.sound.cue('many-ui');
  assert.equal(f.context.sources.length, 24);
  f.sound.cue('many-effects');
  assert.equal(f.context.sources.length, 24);
  for (const envelope of f.context.gains.slice(5)) {
    const [set, attack, hold, release] = envelope.events;
    assert.equal(set[1], 0);
    assert.ok(attack[2] - set[2] >= .005);
    assert.ok(release[2] - hold[2] >= .005);
    assert.equal(release[1], 0);
  }
});

test('quiet retains voice, restarts world music, and the next phrase sees clamped progress', async () => {
  const f = fixture();
  f.doc.tap(true);
  await f.sound.unlock();
  const [, music, effects, ui] = f.context.gains;
  const ext = new Context();
  const webContext = ext as unknown as AudioContext;
  const input = f.sound.voiceOutput(webContext);
  assert.strictEqual(input, f.sound.voiceOutput(webContext));
  assert.equal(ext.compressorCount, 1);
  f.sound.setQuiet(true);
  assert.equal(f.timers.size, 0);
  assert.equal(music.goal, 0);
  assert.ok(effects.goal < .70 && ui.goal < .65);
  assert.equal(ext.gains[4].goal, 1);
  f.sound.setWorld('robot');
  f.sound.setProgress(99);
  f.sound.setQuiet(false);
  assert.deepEqual(f.calls.at(-1), ['robot', 1, 0]);
  f.sound.setProgress(.5);
  f.poke();
  assert.deepEqual(f.calls.at(-1), ['robot', .5, 1]);
  f.sound.setMuted(true);
  assert.equal(ext.gains[0].goal, 0);
  assert.equal(ext.suspends, 0, 'external context keeps its own lifecycle');
});
