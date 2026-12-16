/** Display-only adapter for the server's current scene. No local win or scene logic. */
export type QuestJourneyScene = {
  title: string;
  goal?: string;
  ordinal: number; // One-based index supplied by the server.
  total: number;
  status: 'playing' | 'cleared' | 'completed';
};

export type QuestJourneyOptions = {
  current?: QuestJourneyScene | null;
  nextPending?: boolean;
  finalText?: string;
  // Resolve only when the server accepted the transition. A rejection permits a retry.
  onNext?: (current: QuestJourneyScene) => Promise<void>;
};

type PresentedScene = QuestJourneyOptions & { current: QuestJourneyScene };
type View = {
  root: HTMLElement;
  progress: HTMLElement;
  next: HTMLButtonElement;
  scene?: PresentedScene;
  request?: symbol;
  failed: boolean;
};

const views = new WeakMap<HTMLElement, View>();

function valid(current?: QuestJourneyScene | null): current is QuestJourneyScene {
  return !!current && typeof current.title === 'string' && !!current.title.trim()
    && Number.isSafeInteger(current.ordinal) && Number.isSafeInteger(current.total)
    && current.ordinal >= 1 && current.ordinal <= current.total
    && (current.status === 'playing' || current.status === 'cleared' || current.status === 'completed');
}

function mayContinue(scene?: PresentedScene): scene is PresentedScene & {
  onNext: NonNullable<QuestJourneyOptions['onNext']>;
} {
  return !!scene && scene.current.status === 'cleared'
    && scene.current.ordinal < scene.current.total && typeof scene.onNext === 'function';
}

function paint(view: View) {
  const { root, progress, next, scene } = view;
  let label = '';
  if (scene) {
    const { ordinal, total, status, title, goal } = scene.current;
    label = 'Сцена ' + ordinal + ' из ' + total + ' · ' + title.trim();
    const objective = typeof goal === 'string' ? goal.trim() : '';
    if (objective && objective !== title.trim()) label += ' · ' + objective;
    if (status === 'completed' && ordinal === total) {
      const ending = typeof scene.finalText === 'string' ? scene.finalText.trim() : '';
      label += ' · ' + (ending || 'Приключение завершено!');
    } else if (view.failed && mayContinue(scene)) {
      label += ' · Не получилось открыть следующую сцену. Попробуй ещё раз.';
    }
  }
  if (progress.textContent !== label) progress.textContent = label;
  if (!mayContinue(scene)) {
    next.remove();
    return;
  }
  const busy = !!(view.request || scene.nextPending);
  next.disabled = busy;
  const buttonLabel = busy ? 'Открываем следующую сцену…' : 'Дальше';
  if (next.textContent !== buttonLabel) next.textContent = buttonLabel;
  if (!next.parentElement) root.append(next);
}

function createView() {
  const root = document.createElement('div');
  root.className = 'ai-world-journey';
  const progress = document.createElement('p');
  progress.className = 'ai-world-goal';
  progress.setAttribute('role', 'status');
  progress.setAttribute('aria-live', 'polite');
  progress.setAttribute('aria-atomic', 'true');
  root.append(progress);

  const next = document.createElement('button');
  next.type = 'button';
  next.className = 'button primary';
  const view: View = { root, progress, next, failed: false };
  next.addEventListener('click', async () => {
    const { scene } = view;
    if (!mayContinue(scene) || scene.nextPending || view.request) return;
    const token = Symbol();
    view.request = token;
    view.failed = false;
    paint(view);
    try {
      // Keep this scene locked until the adapter presents a new server state.
      await scene.onNext({ ...scene.current });
    } catch {
      if (view.request !== token) return;
      view.request = undefined;
      view.failed = true;
      paint(view);
    }
  });
  views.set(root, view);
  return view;
}

/**
 * Reuse the returned node during this run so that changes reach the same live region.
 * Start with a new node for a different game or player.
 * A null result means the caller should display its existing, non-quest UI.
 */
export function renderQuestJourney(options: QuestJourneyOptions, previous?: HTMLElement | null): HTMLElement | null {
  const view = previous ? views.get(previous) : undefined;
  const { current } = options;
  if (!valid(current)) {
    if (view) {
      view.scene = undefined;
      view.request = undefined;
      view.failed = false;
      paint(view);
    }
    return null;
  }

  const mounted = view ?? createView();
  const old = mounted.scene?.current;
  if (!old || old.ordinal !== current.ordinal || old.total !== current.total || old.status !== current.status) {
    mounted.request = undefined;
    mounted.failed = false;
  }
  mounted.scene = { ...options, current: { ...current } };
  paint(mounted);
  return mounted.root;
}

