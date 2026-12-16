import { api, ApiError } from '../api.ts';
import { button, link, node } from '../ui.ts';
import { qrLink } from '../share.ts';
import { sound } from '../sound/runtime.ts';
import {
  aiDraftPath, aiPublicPath, changeAiTurn, copyAiWorld, editAiWorld, getAiWorld,
  publishAiWorld, withdrawAiWorld, type AiTurn, type AiWorldDraft, type AiWorldPublication,
} from './ai-world-api.ts';
import { mountAiWorldBoard } from './ai-world-board.ts';
import { decodeAiWorldArt } from './ai-world-art.ts';
import { advance, compile } from '../../shared/ai-world/engine.ts';
import { aiWorldKindChange } from '../../shared/ai-world/presentation.ts';
import { publicRun } from './ai-world-public.ts';
import './ai-world-screen.css';

// Ephemeral hand-off between two SPA screens only. Never rebuild a past
// result from an idea, a nickname, or a stale public game.
type Comparison = { profile: string; target: string; turn: number; prior: AiWorldDraft };
let comparison: Comparison | undefined;

function compareTurn(previous: AiWorldDraft, checkpoint: AiWorldDraft, result: AiWorldDraft) {
  const { replayDirection, state } = checkpoint;
  if (!replayDirection || previous.id !== checkpoint.parentId || state.end ||
    state.obj.some(([id]) => !Object.hasOwn(previous.world.kinds, id))) return;
  const game = compile(previous.world);
  if ('err' in game) return;
  const old = advance(game, state, replayDirection).state;
  const signature = (s: AiWorldDraft['state']) => JSON.stringify([s.hero, s.end, s.obj, Object.entries(s.vars).sort()]);
  // Never claim a controlled comparison if the prior trajectory diverged already.
  if (signature(old) !== signature(previous.state)) return;
  const now = result.state;
  if (old.end !== now.end) {
    const labels = { '': 'игра продолжается', win: 'победа', lose: 'проигрыш' };
    return 'Было: ' + labels[old.end] + '. Теперь: ' + labels[now.end] + '.';
  }
  // Several things may share a cell. Subtract the multiset of unchanged
  // (kind, cell) pairs before attributing an observed transformation.
  const added = now.obj.slice(), removed: typeof old.obj = [];
  for (const [id, pos] of old.obj) {
    const index = added.findIndex(([kind, cell]) => cell === pos && kind === id);
    if (index < 0) removed.push([id, pos]);
    else added.splice(index, 1);
  }
  if (removed.length !== 1 || added.length !== 1 || removed[0][1] !== added[0][1]) return;
  const a = previous.world.kinds[removed[0][0]], b = result.world.kinds[added[0][0]];
  if(a&&b)return aiWorldKindChange(a,b);
}

type Viewer = { navigate: (path: string) => void; nickname?: string | null; saveProfile?: string; canEdit?: boolean; art?:boolean };

function understandingLines(item: AiWorldDraft) {
  // A just-created copy has no request of its own to summarize.
  if (item.copyCredit && !item.parentId) return [];
  const value = (item as AiWorldDraft & { understanding?: unknown }).understanding;
  if (!Array.isArray(value) || value.length === 0 || value.length > 3) return [];
  const lines: string[] = [];
  for (const line of value) {
    if (typeof line !== 'string' || line.length > 200 || !line.trim()) return [];
    lines.push(line.trim());
  }
  return lines;
}

export function mountAiWorld(page: HTMLElement, item: AiWorldDraft | AiWorldPublication, viewer: Viewer) {
  const { world, copyCredit } = item;
  const reference = viewer.saveProfile && comparison?.target === item.id && comparison.profile === viewer.saveProfile
    ? comparison : undefined;
  comparison = undefined;
  const controller = new AbortController();
  const { signal } = controller;
  let draft = 'parentId' in item ? item : undefined;
  const friend = 'author' in item ? publicRun(item, viewer.nickname ? viewer.saveProfile : 'guest') : undefined;
  const state = () => draft?.state ?? friend!.state;
  let busy = false, say = '';

  const root = node('section', undefined, 'ai-world-screen');
  const heading = node('header');
  heading.append(node('h1', world.title));
  if (item.source === 'ai') heading.append(node('span', 'Собрал ИИ', 'ai-world-source'));
  const credit = copyCredit ? 'Автор оригинала: ' + copyCredit.originalAuthor + ' · Копию сделал: ' + copyCredit.copyAuthor
    : 'author' in item ? 'Автор: ' + item.author : '';
  const goal = node('div', undefined, 'ai-world-goal');
  const goalText = node('span', world.goal);
  goalText.id = 'ai-world-goal-' + item.id;
  goal.setAttribute('role', 'group');
  goal.setAttribute('aria-label', 'Описание игры');
  goal.append(node('strong', 'Описание игры: '), goalText);
  const message = node('p', undefined, 'ai-world-notice');
  message.setAttribute('role', 'status');
  const arena = node('div', undefined, 'ai-world-arena');
  const priority = node('div', undefined, 'ai-world-priority');
  const tools = node('div', undefined, 'ai-world-tools');
  const sharing = node('div', undefined, 'ai-world-sharing');
  const undo = button('Отменить ход', 'outline', () => move({ action: 'undo' }), 'back');
  const reset = button('Сначала', 'outline', () => move({ action: 'reset' }), 'reset');
  const directions = { U: 'вверх', D: 'вниз', L: 'влево', R: 'вправо' };
  const replay = button('Повторить ход', 'primary ai-world-replay', () => {
    if (draft?.replayDirection) move({ action: 'move', direction: draft.replayDirection }, true);
  }, 'play');
  replay.hidden = true;
  priority.append(replay);
  tools.append(undo, reset);
  root.append(heading, goal);
  if (credit) root.append(node('p', credit, 'ai-world-credit'));
  root.append(message, priority, arena);
  if (draft && viewer.canEdit) {
    const { details } = editor();
    const lines = understandingLines(draft);
    if (lines.length) {
      const summary = node('section', undefined, 'ai-world-understanding');
      summary.setAttribute('aria-label', 'Как я понял');
      summary.append(node('h2', 'Как я понял'),
        node('p', 'Что получилось: ' + lines[0]));
      const finish = lines.slice(1).find(line => /[:,] победа\.$/u.test(line));
      if (finish) summary.append(node('p', finish));
      arena.before(summary);
    }
    root.append(details);
  }
  root.append(tools, sharing);
  if (draft?.parentId) root.append(link('Открыть исходную игру', aiDraftPath(draft.parentId), 'text-link', 'back'));
  root.append(link('Новая идея', '/', 'text-link', 'plus'));
  page.append(root);
  sound.setWorld('island');
  const board = mountAiWorldBoard(arena, { world, state: state() }, direction => move({ action: 'move', direction }), goalText.id);
  let artTimer:number|undefined;
  if(viewer.art){
    const scope=draft?'owner':'public';
    const report=node('p',undefined,'ai-world-art-notice');report.setAttribute('role','status');report.hidden=true;
    root.insertBefore(report,arena);
    const statusPath='/ai-world-art/'+scope+'/'+encodeURIComponent(item.id);
    let waits=0;
    async function backdrop(){
      try{
        const status=await api<{status?:unknown;background?:unknown}>(statusPath,{method:'GET',signal});
        if(signal.aborted)return;
        if(status.status==='ready'){
          const policy={worldId:item.id,scope,kindIds:new Set(Object.keys(world.kinds))} as const;
          const manifest=decodeAiWorldArt({background:status.background},policy);
          if(manifest)board.setArt(manifest,policy);
          report.hidden=true;return;
        }
        if((status.status==='pending'||status.status==='review')&&waits++<18){
          report.textContent=status.status==='pending'?'Готовим фон. Уже можно играть.':'Фон на проверке. Уже можно играть.';
          report.hidden=false;artTimer=window.setTimeout(()=>void backdrop(),1600);return;
        }
      }catch{/* Existing board stays usable. */}
      if(!signal.aborted)report.hidden=true;
    }
    void backdrop();
  }

  function render() {
    const current = state();
    board.update({ world, state: current, busy, message: say });
    undo.disabled = busy || !(draft ? draft.canUndo : friend!.canUndo);
    reset.disabled = busy;
    replay.hidden = !(draft?.parentId && draft.replayDirection && !current.end);
    if (!replay.hidden && draft?.replayDirection) {
      replay.querySelector('span:last-child')!.textContent = 'Повторить ход: ' + directions[draft.replayDirection];
    }
    replay.disabled = busy;
    priority.hidden = replay.hidden;
    root.dataset.outcome = current.end || 'playing';
    root.setAttribute('aria-busy', String(busy));
    sharing.inert = busy;
  }

  // At most one command is in flight. A stale turn is reloaded, never applied twice.
  async function run(task: () => Promise<void>, report: HTMLElement = message) {
    if (busy || signal.aborted) return;
    busy = true;
    message.textContent = report.textContent = '';
    render();
    try {
      await task();
    } catch (error) {
      if (signal.aborted) return;
      const status = error instanceof ApiError ? error.status : 0;
      if (draft && status === 409) {
        try {
          const latest = await getAiWorld(draft.id, false, signal);
          if ('parentId' in latest && !signal.aborted) {
            draft = latest;
            say = '';
            drawShare();
            report.textContent = 'Открыли последний сохранённый ход. Проверь карту.';
            return;
          }
        } catch { /* Leave the last confirmed board in place. */ }
      }
      report.textContent = error instanceof ApiError && error.code === 'different_map'
        ? 'Получилась другая карта. Оставили прежнюю. Попробуй изменить только правило.'
        : error instanceof ApiError && error.code === 'same_rule' ? 'Правило не изменилось. Попробуй сказать иначе.'
        : status === 429 ? 'Сейчас много желающих. Попробуй чуть позже.'
        : status === 404 ? 'Не нашли игру. Вернись в ленту.'
        : status === 422 ? 'Так изменить игру не получилось. Попробуй сказать иначе.'
        : 'Не получилось сохранить. Проверь связь и попробуй снова.';
    } finally {
      busy = false;
      if (!signal.aborted) render();
    }
  }

  function move(input: AiTurn, replaying = false) {
    if (busy || signal.aborted || (state().end && input.action === 'move')) return;
    const before = state();
    const update = () => {
      const now = state();
      if (input.action === 'move') {
        sound.cue(now.end || (now.obj.length < before.obj.length ? 'pickup' : now.hero === before.hero ? 'obstacle' : 'step'));
      }
      if (now.end !== before.end) drawShare();
    };
    if (friend) {
      say = friend.apply(input);
      message.textContent = '';
      update();
      render();
    } else if (draft) {
      const prior = draft;
      void run(async () => {
        const next = await changeAiTurn(prior, input, signal);
        if (signal.aborted) return;
        draft = next;
        say = input.action === 'move' ? next.say?.join(' ') ?? '' : '';
        if (replaying && reference?.turn === prior.turn) {
          message.textContent = compareTurn(reference.prior, prior, next) ?? '';
        }
        update();
      });
    }
  }

  function editor() {
    const details = node('details', undefined, 'ai-world-editor');
    const form = node('form');
    const input = node('textarea');
    input.rows = 2;
    input.maxLength = 280;
    input.required = true;
    input.placeholder = 'Что теперь должно происходить?';
    input.setAttribute('aria-label', 'Как изменить правило');
    const apply = button('Применить', 'primary');
    const result = node('div');
    result.setAttribute('role', 'status');
    input.oninput = () => { result.replaceChildren(); apply.disabled = false; };
    form.onsubmit = event => {
      event.preventDefault();
      const text = input.value.trim(), original = draft;
      if (!original || busy || apply.disabled || !text) return;
      void run(async () => {
        apply.disabled = input.readOnly = true;
        result.textContent = 'Проверяем новое правило…';
        try {
          const next = await editAiWorld(original, text, AbortSignal.any([signal, AbortSignal.timeout(12000)]));
          if (signal.aborted) return;
          const show = link('Открыть новую версию', aiDraftPath(next.id), 'button primary', 'arrow');
          const before = original.world.goal.trim(), after = next.world.goal.trim();
          show.onclick = () => {
            if (viewer.saveProfile && next.replayDirection) comparison = { profile: viewer.saveProfile, target: next.id, turn: next.turn, prior: original };
          };
          result.replaceChildren(node('strong', 'Та же карта. Новое правило.'));
          if (before !== after) result.append(node('p', 'Было: ' + before), node('p', 'Теперь: ' + after));
          if (next.replayDirection) result.append(node('p', 'Повтори ход и сравни, что изменилось.'));
          else if (next.state.vars.step === 0) result.append(node('p', 'С новым правилом начнём сначала. Прошлая игра сохранена.'));
          result.append(show);
          show.focus();
        } catch (error) {
          apply.disabled = false;
          throw error;
        } finally { input.readOnly = false; }
      }, result);
    };
    form.append(input, apply);
    details.append(node('summary', 'Изменить правило'), form, result);
    return { details, input };
  }

  function drawShare() {
    sharing.replaceChildren();
    if ('author' in item) {
      if (viewer.nickname && item.allowCopy) {
        sharing.append(button('Сделать свою копию', 'outline', () => void run(async () => {
          const copy = await copyAiWorld(item.id, signal);
          if (!signal.aborted) viewer.navigate(aiDraftPath(copy.id));
        })));
      }
    } else if (draft?.publicationId) {
      const id = draft.publicationId, path = aiPublicPath(id);
      sharing.append(link('Открыть игру в ленте', path, 'button outline'), qrLink(new URL(path, location.origin).href),
        button('Убрать из ленты', 'outline', () => void run(async () => {
          await withdrawAiWorld(id, signal);
          if (signal.aborted || !draft) return;
          delete draft.publicationId;
          drawShare();
          message.textContent = 'В ленте игры больше нет. Твоя игра сохранена.';
        })));
    } else if (draft?.state.end === 'win') {
      sharing.append(button('Опубликовать', 'primary', () => void run(async () => {
        const id = await publishAiWorld(item.id, signal);
        if (signal.aborted || !draft) return;
        draft.publicationId = id;
        drawShare();
        sound.cue('publish');
        message.textContent = 'Игра в ленте! Покажи её другу.';
      }), 'launch'));
    }
    sharing.hidden = !sharing.childElementCount;
    if (state().end === 'win') root.insertBefore(sharing, arena);
    else root.insertBefore(sharing, tools.nextSibling);
  }

  drawShare();
  render();
  return () => { controller.abort(); if(artTimer!==undefined)clearTimeout(artTimer); board.destroy(); root.remove(); };
}
