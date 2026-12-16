import { ApiError } from '../api.ts';
import { button, link, node } from '../ui.ts';
import { qrLink } from '../share.ts';
import { mountAiWorldBoard } from './ai-world-board.ts';
import { changeAiTurn, getAiWorld, type AiTurn, type AiWorldDraft } from './ai-world-api.ts';
import { advanceQuest, editQuest, getQuest, getQuestPublication, playQuestPublication, publishQuest,
  type QuestSnapshot, type QuestPublication } from './quest-api.ts';
import { applyQuestTheme } from './quest-board-theme.ts';
import './quest-board-theme.css';
import { renderQuestJourney } from './quest-journey.ts';
import { loadQuestSceneArt, questArtPolicy } from './quest-art-api.ts';
import './ai-world-screen.css';

export const questPath = (id: string) => '/lab?quest=' + encodeURIComponent(id);
export const questPublicPath = (id: string) => '/lab?questPublic=' + encodeURIComponent(id);

type Viewer = { navigate: (path: string) => void; onReady?: () => void };
type PublicViewer = Viewer & { signedIn: boolean };
type Run = { quest: QuestSnapshot; draft: AiWorldDraft };

async function getDraft(id: string, signal: AbortSignal) {
  const draft = await getAiWorld(id, false, signal);
  if (!('parentId' in draft) || !draft.state) throw new ApiError(502, 'Не удалось прочитать сцену.');
  return draft;
}

const defaults = { getQuest, getDraft, changeAiTurn, advanceQuest, editQuest, publishQuest, mountAiWorldBoard,
  getQuestPublication, playQuestPublication, qrLink, loadQuestSceneArt };

export type QuestPageDeps = typeof defaults;
type PrivateDeps = Pick<QuestPageDeps, 'getQuest' | 'getDraft' | 'changeAiTurn' | 'advanceQuest' | 'editQuest' |
  'publishQuest' | 'mountAiWorldBoard' | 'qrLink'> & Partial<Pick<QuestPageDeps, 'loadQuestSceneArt'>>;
type PublicDeps = Pick<QuestPageDeps, 'getQuestPublication' | 'playQuestPublication'>;

function sourceText(source: QuestSnapshot['source']) {
  return source === 'ai' ? 'План предложил ИИ' : 'Готовый шаблон';
}

function networkMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Чтобы играть, выбери псевдоним.';
    if (error.status === 404) return 'Приключение больше недоступно.';
    if (error.status === 429) return 'Сейчас много игроков. Попробуй чуть позже.';
  }
  return fallback;
}

function statusLine() {
  const status = node('p', undefined, 'ai-world-notice');
  status.setAttribute('role', 'status');
  return status;
}

export function mountQuestPage(page: HTMLElement, id: string, viewer: Viewer, deps: PrivateDeps = defaults) {
  const controller = new AbortController();
  const { signal } = controller;
  let run: Run | undefined;
  let publication: QuestPublication | undefined;
  let busy = false;
  let progress: HTMLElement | null = null;
  let board: ReturnType<PrivateDeps['mountAiWorldBoard']> | undefined;
  let boardId: string | undefined;
  let boardSceneId: string | undefined;
  let sceneArt: AbortController | undefined;
  let boardMessage = '';
  let understandingText = '';

  const root = node('section', undefined, 'ai-world-screen');
  const title = node('h1', 'Приключение');
  const badge = node('span', undefined, 'ai-world-source');
  badge.hidden = true;
  const header = node('header');
  header.append(title, badge);
  const marker = node('div');
  marker.hidden = true;
  const notice = statusLine();
  const ruleNotice = node('p', 'Особое правило пока не вошло в игру.', 'ai-world-credit');
  ruleNotice.hidden = true;
  const arena = node('div', undefined, 'ai-world-arena');
  arena.hidden = true;
  const tools = node('div', undefined, 'ai-world-tools');
  const sharing = node('div', undefined, 'ai-world-sharing');
  const retry = button('Попробовать ещё раз', 'outline', () => void start());
  retry.hidden = true;
  const finish = button('Завершить квест', 'primary', () => {
    if (!busy && run) report(advance(run.quest.currentIndex + 1), 'Не получилось завершить квест. Попробуй ещё раз.');
  }, 'trophy');
  const undo = button('Отменить ход', 'outline', () => move({ action: 'undo' }), 'back');
  const reset = button('Сначала', 'outline', () => move({ action: 'reset' }), 'reset');
  const understanding = node('section', undefined, 'ai-world-understanding');
  understanding.setAttribute('aria-label', 'Как я понял');
  const origin = node('div');
  origin.hidden = true;
  const edit = node('details', undefined, 'ai-world-editor');
  const editForm = node('form');
  const input = node('textarea');
  input.required = true;
  input.maxLength = 280;
  input.rows = 2;
  input.placeholder = 'Например, сделай целью спасение друга';
  input.setAttribute('aria-label', 'Новая идея квеста');
  const editSubmit = button('Собрать новую версию', 'primary');
  editSubmit.disabled = true;
  input.addEventListener('input', () => { editSubmit.disabled = busy || !input.value.trim(); });
  editForm.append(input, editSubmit);
  edit.append(node('summary', 'Изменить идею'),
    node('p', 'Получится новое приключение. Эта версия и её прогресс сохранятся.'), editForm);

  editForm.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!run || busy || !text || editSubmit.disabled) return;
    report(exclusive(async () => {
      const updated = await deps.editQuest(id, { text }, signal);
      if (!signal.aborted) viewer.navigate(questPath(updated.id));
    }, 'Собираем новую версию…'), 'Не получилось изменить приключение. Прежняя версия сохранена.');
  });

  root.append(header, marker, ruleNotice, notice, retry, arena, tools, sharing, understanding, edit, origin,
    link('Мои игры', '/mine', 'text-link', 'back'), link('Новая идея', '/', 'text-link', 'plus'));
  tools.append(finish, undo, reset);
  page.append(root);

  function report(work: Promise<void>, fallback: string) {
    void work.catch((error: unknown) => { if (!signal.aborted) notice.textContent = networkMessage(error, fallback); });
  }

  function draw() {
    root.setAttribute('aria-busy', String(busy));
    retry.hidden = !!run || busy;
    retry.disabled = busy;
    edit.hidden = !run;
    understanding.hidden = !run?.quest.understanding?.length;
    tools.hidden = sharing.hidden = !run;
    if (!run) return;
    const { quest, draft } = run;
    const active = quest.scenes[quest.currentIndex];
    const end = quest.completed;
    const wonScene = draft.state.end === 'win';
    const canPlay = !end && !wonScene;
    const last = quest.currentIndex === quest.scenes.length - 1;
    title.textContent = quest.title;
    badge.textContent = sourceText(quest.source);
    badge.hidden = false;
    ruleNotice.hidden = quest.customRule !== 'not-included';
    marker.hidden = false;
    const next = renderQuestJourney({
      current: { title: active.title, goal: active.goal, ordinal: quest.currentIndex + 1,
        total: quest.scenes.length, status: end ? 'completed' : wonScene ? 'cleared' : 'playing' },
      nextPending: busy,
      onNext: ({ ordinal }) => advance(ordinal),
    }, progress);
    if (next !== progress) marker.replaceChildren(...next ? [next] : []);
    progress = next;
    arena.hidden = false;
    const view = { world: draft.world, state: draft.state, busy: busy || end, message: boardMessage,
      winLabel: end ? undefined : 'Сцена пройдена!' };
    if (!board || boardId !== draft.id || boardSceneId !== active.id) {
      sceneArt?.abort();
      board?.destroy();
      const mounted = deps.mountAiWorldBoard(arena, view, direction => move({ action: 'move', direction }));
      board = mounted;
      boardId = draft.id;
      boardSceneId = active.id;
      // The board already takes moves with symbols. Art is optional and belongs to this private scene only.
      const kindIds = new Set(Object.keys(draft.world.kinds));
      const policy = questArtPolicy(quest.id, kindIds);
      const loadArt = deps.loadQuestSceneArt;
      if (policy && loadArt) {
        const loading = new AbortController();
        sceneArt = loading;
        void loadArt({ questId: quest.id, sceneId: active.id, kindIds }, loading.signal).then(manifest => {
          if (manifest && !signal.aborted && !loading.signal.aborted && board === mounted && boardSceneId === active.id)
            mounted.setArt(manifest, policy);
        }).catch(() => { /* Keep the same playable board with its original symbols. */ });
      }
    } else board.update(view);
    const field = arena.querySelector<HTMLElement>('.ai-world-board');
    if (field) applyQuestTheme(field, quest.themeId);
    finish.hidden = end || !last || !wonScene;
    finish.disabled = busy;
    undo.hidden = reset.hidden = !canPlay;
    undo.disabled = busy || !draft.canUndo;
    reset.disabled = busy;
    editSubmit.disabled = busy || !input.value.trim();
    input.readOnly = busy;
    const shown = [
      ...(quest.copyCredit ? ['Автор оригинала: ' + quest.copyCredit.originalAuthor +
        ' · Копию сделал: ' + quest.copyCredit.copyAuthor] : []),
      ...(quest.understanding ?? []),
    ];
    understanding.hidden = !shown.length;
    if (understandingText !== shown.join('\n')) {
      understandingText = shown.join('\n');
      understanding.replaceChildren(node('h2','Как я понял'), ...shown.map(line => node('p', line)));
    }
    const canShare = end || !!publication;
    sharing.hidden = !canShare;
    for (const control of sharing.querySelectorAll('button')) control.disabled = busy;
  }

  function drawShare() {
    sharing.replaceChildren();
    if (!run?.quest.completed) return;
    if (publication) {
      const path = questPublicPath(publication.id);
      sharing.append(link('Открыть в ленте', path, 'button outline'),
        deps.qrLink(new URL(path, location.origin).href));
      return;
    }
    const publish = button('Опубликовать', 'primary', () => {
      if (!run?.quest.completed || busy || publication) return;
      report(exclusive(async () => {
        const receipt = await deps.publishQuest(id, signal);
        if (signal.aborted) return;
        publication = receipt;
        drawShare();
        notice.textContent = 'Приключение в ленте! Покажи его другу.';
      }, 'Публикуем приключение…'), 'Не получилось опубликовать. Попробуй ещё раз.');
    }, 'launch');
    sharing.append(publish);
  }

  async function snapshot() {
    const quest = await deps.getQuest(id, signal);
    if (signal.aborted) throw signal.reason;
    if (quest.id !== id || quest.scenes.length !== 3 || !quest.scenes[quest.currentIndex] ||
        quest.completed && quest.currentIndex !== quest.scenes.length - 1) {
      throw new ApiError(502, 'Не удалось прочитать приключение.');
    }
    const draft = await deps.getDraft(quest.activeDraftId, signal);
    if (draft.id !== quest.activeDraftId) throw new ApiError(502, 'Не удалось прочитать сцену.');
    return { quest, draft };
  }

  function adopt(next: Run) {
    if (signal.aborted) return;
    const priorCompleted = run?.quest.completed;
    const priorParent = run?.quest.parentId;
    run = next;
    const parent = next.quest.parentId;
    if (parent !== priorParent) {
      origin.replaceChildren();
      if (parent) origin.append(link('Открыть исходное приключение', questPath(parent), 'text-link', 'back'));
      origin.hidden = !parent;
    }
    boardMessage = '';
    if (priorCompleted !== next.quest.completed) drawShare();
  }

  async function exclusive(task: () => Promise<void>, waiting = '') {
    if (busy || signal.aborted) return;
    busy = true;
    notice.textContent = waiting;
    draw();
    try { await task(); }
    finally {
      busy = false;
      if (!signal.aborted) {
        if (notice.textContent === waiting) notice.textContent = '';
        draw();
      }
    }
  }

  async function start() {
    if (busy || signal.aborted) return;
    try {
      await exclusive(async () => {
        const next = await snapshot();
        if (signal.aborted) return;
        adopt(next);
      }, 'Открываем приключение…');
      if (!signal.aborted && run) viewer.onReady?.();
    } catch (error) {
      if (!signal.aborted) notice.textContent = networkMessage(error, 'Не получилось открыть приключение. Попробуй ещё раз.');
    }
  }

  function move(input: AiTurn) {
    const prior = run;
    if (!prior || signal.aborted || busy || prior.quest.completed || prior.draft.state.end === 'win') return;
    if (input.action === 'move' && prior.draft.state.end) return;
    report(exclusive(async () => {
      try {
        const changed = await deps.changeAiTurn(prior.draft, input, signal);
        if (signal.aborted) return;
        run = { quest: prior.quest, draft: changed };
        boardMessage = input.action === 'move' ? changed.say?.join(' ') ?? '' : '';
      } catch (error) {
        if (signal.aborted) return;
        if (!(error instanceof ApiError) || ![0,409].includes(error.status)) throw error;
        // A lost response or another tab may have committed the move. Never replay it here.
        adopt(await snapshot());
        if (!signal.aborted) notice.textContent = 'Открыли последний сохранённый ход.';
      }
    }), 'Не получилось сохранить ход. Попробуй ещё раз.');
  }

  async function advance(ordinal: number) {
    const prior = run;
    if (!prior || signal.aborted || busy || prior.quest.completed || prior.draft.state.end !== 'win' ||
        ordinal !== prior.quest.currentIndex + 1) throw new ApiError(409, 'Сначала закончи эту сцену.');
    const { id: sceneId } = prior.quest.scenes[prior.quest.currentIndex];
    await exclusive(async () => {
      let failure: unknown;
      try { await deps.advanceQuest(id, sceneId, signal); }
      catch (error) { failure = error; }
      if (signal.aborted) return;
      // GET obtains the durable active draft after advance; never simulate a win or increment locally.
      const next = await snapshot();
      if (next.quest.currentIndex <= prior.quest.currentIndex && !next.quest.completed) {
        throw failure ?? new ApiError(409, 'Следующая сцена ещё не открылась.');
      }
      adopt(next);
    }, 'Открываем продолжение…');
  }

  void start();
  return () => { controller.abort(); sceneArt?.abort(); board?.destroy(); root.remove(); };
}

export function mountQuestPublicationPage(page: HTMLElement, id: string, viewer: PublicViewer, deps: PublicDeps = defaults) {
  const controller = new AbortController();
  const { signal } = controller;
  const root = node('section', undefined, 'ai-world-screen');
  const notice = statusLine();
  notice.textContent = 'Открываем приключение…';
  root.append(notice, link('Вернуться в ленту', '/feed', 'text-link', 'grid'));
  page.append(root);
  let busy = false;
  void deps.getQuestPublication(id, signal).then(publication => {
    if (signal.aborted) return;
    const start = viewer.signedIn ? button('Сыграть свою копию', 'primary', play, 'play')
      : link('Выбрать псевдоним и сыграть', questPublicPath(id) + '&join=1', 'button primary', 'play');
    root.prepend(node('h1', publication.title), node('p', 'Автор: ' + publication.author, 'ai-world-credit'),
      node('p', publication.goal, 'ai-world-goal'), start);
    notice.textContent = 'Три сцены. Твой ход и прогресс будут отдельными.';
    viewer.onReady?.();
  }).catch(error => {
    if (!signal.aborted) notice.textContent = networkMessage(error, 'Не получилось открыть приключение.');
  });
  async function play(control: HTMLButtonElement) {
    if (signal.aborted || busy) return;
    busy = control.disabled = true;
    notice.textContent = 'Готовим твою копию…';
    try {
      const own = await deps.playQuestPublication(id, signal);
      if (!signal.aborted) viewer.navigate(questPath(own.id));
    } catch (error) {
      if (!signal.aborted) {
        notice.textContent = networkMessage(error, 'Не получилось открыть копию. Попробуй ещё раз.');
        busy = control.disabled = false;
      }
    }
  }
  return () => { controller.abort(); root.remove(); };
}

