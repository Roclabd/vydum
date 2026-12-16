import { kidUiEnabled } from './kid-ui.ts';
import { pauseVoice } from './names.ts';
import { sound } from './sound/runtime.ts';

function microphoneSilence(){
  const releaseMix=sound.holdRecording();
  const resumeVoice=pauseVoice();
  return ()=>{resumeVoice();releaseMix()};
}

interface Recognizer extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  abort(): void;
}
type Browser = Window & {
  SpeechRecognition?: new () => Recognizer;
  webkitSpeechRecognition?: new () => Recognizer;
};
const missed = 'Не расслышал. Скажи ещё раз или напиши.';
const unavailable = 'Голос сейчас недоступен — напиши';
const noMic = 'Микрофон недоступен. Напиши здесь.';

export type Listening = { stop(): void; cancel(): void };

function speech() {
  const browser = window as Browser;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

export function voiceAvailable(local = false) {
  return window.isSecureContext && (local
    ? typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined'
    : Boolean(speech()));
}

export function listen(onText: (text: string) => void, onError: (message: string) => void, onEnd: () => void,
  local = false, onUpload?: () => void): Listening {
  if (local) return record(onText, onError, onEnd, onUpload);
  const Speech = speech();
  const kid = kidUiEnabled();
  const releaseSilence = microphoneSilence();
  let active = true;
  let closing = false;
  let timer = 0;
  let recognizer: Recognizer | undefined;
  let finalText: string | undefined;
  let finishError: string | undefined;
  const finish = (error?: string) => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    releaseSilence();
    try {
      if (finalText) onText(finalText);
      else if (error) onError(error);
    } finally { onEnd(); }
  };
  const close = (error?: string) => {
    if (!active || closing) return;
    closing = true;
    finishError = error;
    clearTimeout(timer);
    if (!recognizer) return finish(error);
    // У некоторых браузеров после abort() нет end. Не держим интерфейс вечно.
    timer = window.setTimeout(() => finish(finishError), 650);
    try { recognizer.abort(); } catch { finish(finishError); }
  };
  if (Speech) {
    try {
      recognizer = new Speech();
      recognizer.lang = 'ru-RU';
      recognizer.continuous = false;
      recognizer.interimResults = false;
      recognizer.addEventListener('result', event => {
        if (!active || closing) return;
        finalText = (event as Event & { results: SpeechRecognitionResultList }).results[0]?.[0]?.transcript.trim();
        close(finalText ? undefined : missed);
      });
      recognizer.addEventListener('error', event => {
        if (!active || closing) return;
        const code = (event as Event & { error?: string }).error;
        close(kid && ['not-allowed', 'service-not-allowed', 'audio-capture'].includes(code ?? '')
          ? noMic
          : 'Не удалось услышать тебя. Попробуй ещё раз или напиши.');
      });
      recognizer.addEventListener('end', () => finish(closing ? finishError : missed));
      timer = window.setTimeout(() => close(missed), 8_000);
      recognizer.start();
    } catch { finish('Проверь доступ к микрофону или напиши свою идею.'); }
  } else finish('В этом браузере можно ввести идею текстом.');
  const cancel = () => {
    if (!active) return;
    finalText = undefined;
    finishError = undefined;
    close();
  };
  return { stop: cancel, cancel };
}

function record(onText: (text: string) => void, onError: (message: string) => void, onEnd: () => void,
  onUpload?: () => void): Listening {
  const releaseSilence = microphoneSilence();
  const upload = new AbortController();
  const chunks: Blob[] = [];
  let active = true;
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let silenceCheck = 0;
  let deadline = window.setTimeout(() => finish(noMic), 15_000);

  function releaseCapture() {
    clearInterval(silenceCheck);
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    void context?.close().catch(() => {});
    context = undefined;
  }

  function finish(error?: string) {
    if (!active) return;
    active = false;
    upload.abort();
    try { if (recorder?.state === 'recording') recorder.stop(); } catch {/* device already stopped */}
    clearTimeout(deadline);
    releaseCapture();
    releaseSilence();
    try { if (error) onError(error); } finally { onEnd(); }
  }

  function stop() {
    if (!active) return;
    if (!recorder) finish();
    else if (recorder.state === 'recording') {
      clearTimeout(deadline);
      deadline = window.setTimeout(() => finish(noMic), 2_500);
      try { recorder.stop(); } catch { finish(noMic); }
      releaseCapture();
    }
  }

  async function send() {
    clearTimeout(deadline);
    releaseCapture();
    if (!active || !recorder) return;
    const body = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type });
    chunks.length = 0;
    if (!body.size) return finish(missed);
    deadline = window.setTimeout(() => finish(unavailable), 20_500);
    try {
      onUpload?.();
      const response = await fetch('/api/listen', {
        method: 'POST', body, credentials: 'same-origin',
        // До 8 с у Groq, затем до 10 с у локального сервиса.
        signal: AbortSignal.any([upload.signal, AbortSignal.timeout(20_000)]),
      });
      if (!active) return;
      if (response.status === 503) return finish(unavailable);
      const payload = await response.json() as { text?: string; message?: string };
      if (!active) return;
      if (!response.ok) return finish(payload.message || unavailable);
      if (!payload.text) return finish(missed);
      onText(payload.text);
      finish();
    } catch { finish(unavailable); }
  }

  void (async () => {
    try {
      if (typeof AudioContext !== 'undefined') {
        context = new AudioContext();
        void context.resume().catch(() => {});
      }
      const acquired = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']
        .find(type => MediaRecorder.isTypeSupported(type));
      recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
      recorder.ondataavailable = ({ data }) => { if (active && data.size) chunks.push(data); };
      recorder.onstop = () => { void send(); };
      recorder.onerror = () => finish(noMic);
      recorder.start();
      clearTimeout(deadline);
      deadline = window.setTimeout(stop, 15_000);
      if (context) {
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        let lastSound = performance.now();
        // До первого слова ребёнку нужно время подумать; после речи хватает короткой паузы.
        let heard = false;
        silenceCheck = window.setInterval(() => {
          if (context?.state !== 'running') return;
          analyser.getFloatTimeDomainData(samples);
          const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
          if (power > 0.0001) { heard = true; lastSound = performance.now(); }
          else if (performance.now() - lastSound >= (heard ? 1_500 : 6_000)) stop();
        }, 100);
      }
    } catch { finish(noMic); }
  })();
  return { stop, cancel: () => finish() };
}
