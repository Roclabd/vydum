import { ApiError } from '../api.ts';
import { node } from '../ui.ts';
import { createQuest, getQuestTemplates, questSelectionInput, toQuestPicker, type QuestInput } from './quest-api.ts';
import { questPicker } from './quest-picker.ts';
import './quest-creator.css';

type Options = {
  host: HTMLElement;
  input: HTMLTextAreaElement;
  navigate: (path: string, afterMount?: () => void) => void;
  signal?: AbortSignal;
};

const waitMs = 12_000;
async function untilAbort<T>(signal: AbortSignal, work: () => Promise<T>) {
  signal.throwIfAborted();
  let stop: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
  });
  try {
    return await Promise.race([work(), aborted]);
  } finally { signal.removeEventListener('abort', stop); }
}

export function questError(error: unknown) {
  return (error instanceof ApiError && error.status === 504) || (error instanceof Error && error.name === 'TimeoutError')
    ? 'Квест не успел открыться. Попробуй ещё раз.'
    : 'Квест пока не открылся. Попробуй снова или выбери готовую игру.';
}

export function mountQuestCreator({ host, input, navigate, signal }: Options) {
  const life = new AbortController();
  const dispose = () => life.abort();
  let root: HTMLElement | undefined;
  let picker: HTMLElement | undefined;
  let busy = false;
  signal?.addEventListener('abort', dispose, { once: true });
  life.signal.addEventListener('abort', () => {
    signal?.removeEventListener('abort', dispose);
    root?.remove();
  }, { once: true });
  if (signal?.aborted) dispose();
  else void setup();

  async function setup() {
    try {
      const lookup = AbortSignal.any([life.signal, AbortSignal.timeout(waitMs)]);
      const catalog = await untilAbort(lookup, () => getQuestTemplates(lookup));
      if (!catalog || lookup.aborted) return;
      const pickerData = toQuestPicker(catalog);
      if (!pickerData.links.length) return;
      const section = node('section', undefined, 'quest-creator');
      const status = node('p', undefined, 'quest-creator-status');
      status.setAttribute('role', 'status');
      picker = questPicker({
        catalog: pickerData,
        choose: async choice => {
          if (busy || input.readOnly) return;
          const value = questSelectionInput(pickerData, choice);
          if (!value) return;
          status.textContent = 'Собираем квест…';
          try { await submit(value); }
          catch (error) { if (!life.signal.aborted) status.textContent = questError(error); }
        },
        typeIdea: () => input.focus({ preventScroll: true }),
      });
      picker.inert = busy;
      section.append(picker, status);
      root = section;
      host.append(section);
    } catch { /* Optional catalogue must not block or replace the ordinary form. */ }
  }

  async function submit(value: QuestInput, afterMount?: () => void, caller?: AbortSignal) {
    if (busy) throw new Error('quest_busy');
    const deadline = AbortSignal.timeout(waitMs);
    const request = AbortSignal.any([life.signal, deadline, ...(caller ? [caller] : [])]);
    request.throwIfAborted();
    busy = true;
    if (picker && 'text' in value) picker.inert = true;
    root?.setAttribute('aria-busy', 'true');
    try {
      const result = await untilAbort(request, () => createQuest(value, request));
      request.throwIfAborted();
      navigate('/lab?quest=' + encodeURIComponent(result.id), afterMount);
    } finally {
      if (!life.signal.aborted) {
        busy = false;
        if (picker) picker.inert = false;
        root?.setAttribute('aria-busy', 'false');
      }
    }
  }

  return {
    dispose,
    submitText: (text: string, afterMount?: () => void, caller?: AbortSignal) => submit({ text }, afterMount, caller),
  };
}
