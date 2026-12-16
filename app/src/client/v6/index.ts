import { applyCloudEdit, CLOUD_EDITS, CLOUD_EDIT_TITLES, cloudEditOf, cloudGarden } from '../../shared/v6/cloud.ts';
import { TICK_MS, type GameV6 } from '../../shared/v6/contract.ts';
import { rainView } from './rain.ts';
import { rainLayout, rainSession, type RainAttempt } from './session.ts';
import { mountWithSave, type StorageLink } from '../island/sync.ts';
import { rainEditStorage, rainSaveEdit, rainSaveKey } from './storage.ts';

export function mountRain(parent: HTMLElement, initial?: GameV6, saveProfile?: string): () => void {
  if (!initial && saveProfile) {
    return mountWithSave(parent, saveProfile, 'garden', rainSaveKey, raw => raw === rainSaveEdit ? raw : null,
      (host, snapshot, save) => mountRainGame(host, initial, { snapshot, save }), null);
  }
  return mountRainGame(parent, initial);
}

export function mountRainSnapshot(parent: HTMLElement, game: GameV6 | null, snapshot: string | null,
  save?: StorageLink['save']): () => void {
  return mountRainGame(parent, game ?? undefined, { snapshot, save: save ?? (() => {}), preview: !save });
}

function mountRainGame(parent: HTMLElement, initial?: GameV6, synced?: StorageLink & { preview?: boolean }): () => void {
  const original = initial ?? cloudGarden();
  const storage = synced ? {
    restore: (game: GameV6) => synced.snapshot === rainSaveEdit ? applyCloudEdit(game, rainSaveEdit, null) : game,
    save: () => { synced.save(rainSaveEdit); return true; },
    reset: () => { synced.save(null); return true; },
  } : initial === undefined ? rainEditStorage(() => window.localStorage) : undefined;
  const root = document.createElement('section');
  root.className = 'rain-game';
  root.innerHTML = `
    <h1></h1>
    <ul class="rain-hints"></ul>
    <div class="rain-playfield"></div>
    <p class="rain-progress"></p>
    <p class="rain-result" role="status"></p>
    <div class="rain-actions">
      <button type="button" class="rain-restart">Сыграть заново</button>
      <button type="button" class="rain-replay" hidden>Повторить прежние действия</button>
    </div>
    <form class="rain-edit">
      <label>Как изменить игру?
        <input name="edit" type="text" maxlength="120" autocomplete="off">
      </label>
      <button type="submit">Применить правку</button>
      <p class="rain-edit-hint"></p>
      <p class="rain-edit-result" role="status"></p>
      <p class="rain-storage-result" role="status"></p>
      <button type="button" class="rain-forget" hidden>Вернуть исходные правила</button>
    </form>`;
  const title = root.querySelector('h1')!;
  const hints = root.querySelector<HTMLUListElement>('.rain-hints')!;
  const field = root.querySelector<HTMLDivElement>('.rain-playfield')!;
  const progress = root.querySelector<HTMLParagraphElement>('.rain-progress')!;
  const result = root.querySelector<HTMLParagraphElement>('.rain-result')!;
  const restart = root.querySelector<HTMLButtonElement>('.rain-restart')!;
  const replay = root.querySelector<HTMLButtonElement>('.rain-replay')!;
  const editForm = root.querySelector('form')!;
  const editHint = root.querySelector<HTMLParagraphElement>('.rain-edit-hint')!;
  const editInput = root.querySelector('input')!;
  const editResult = root.querySelector<HTMLParagraphElement>('.rain-edit-result')!;
  const storageResult = root.querySelector<HTMLParagraphElement>('.rain-storage-result')!;
  const forget = root.querySelector<HTMLButtonElement>('.rain-forget')!;

  let game = storage?.restore(original) ?? original;
  let session = rainSession(game);
  let view: ReturnType<typeof rainView> | undefined;
  let previousAttempt: RainAttempt = [];

  const supportedEdit = CLOUD_EDITS['lakes-help'].applies(game) ? 'lakes-help'
    : CLOUD_EDITS['houses-float'].applies(game) ? 'houses-float' : undefined;
  editForm.hidden = supportedEdit === undefined || synced?.preview === true;
  if (supportedEdit) {
    editInput.placeholder = CLOUD_EDIT_TITLES[supportedEdit];
    editHint.textContent = 'Попробуй «' + CLOUD_EDIT_TITLES[supportedEdit] + '». После правки начнётся новая партия.';
  }

  if (storage) {
    const restored = game !== original;
    forget.hidden = !restored;
    storageResult.textContent = restored
      ? 'Правка «Пусть озёра помогают» восстановлена. Партия начинается заново.'
      : synced ? 'Правка сохраняется в твоём профиле.' : 'Правка сохраняется в этом браузере. При новом открытии партия начнётся заново.';
  }

  function render() {
    view?.paint(session.frame);
    if (game.goal.type === 'count') {
      const goal = game.goal;
      const count = session.state.objects.filter(object => object.kind === goal.kind).length;
      const label = goal.kind === 'house' ? 'Домов' : 'Цветков';
      const text = label + ' ' + count + ' из ' + goal.atLeast;
      if (progress.textContent !== text) progress.textContent = text;
    }
    const message = session.state.won ? 'Получилось! Цель выполнена.'
      : session.state.error ? 'Игра остановилась. Попробуй сыграть заново.'
      : session.finished() ? 'Партия закончилась. Можно сыграть заново.'
      : session.replaying ? 'Повторяем действия из прежней партии.' : '';
    if (result.textContent !== message) result.textContent = message;
  }

  function start(attempt?: RainAttempt) {
    view?.dispose();
    session = rainSession(game, attempt);
    view = rainView(rainLayout(game), input => session.send(input));
    field.append(view.root);
    render();
  }

  title.textContent = game.presentation.title;
  hints.replaceChildren(...(game.presentation.hints ?? []).map(text => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));

  restart.onclick = () => start();
  replay.onclick = () => start(previousAttempt);
  forget.onclick = () => {
    const removed = storage?.reset();
    game = original;
    previousAttempt = [];
    replay.hidden = true;
    forget.hidden = true;
    editResult.textContent = '';
    storageResult.textContent = removed
      ? synced ? 'Исходные правила восстановлены.' : 'Исходные правила восстановлены. Сохранённая правка удалена.'
      : 'Исходные правила восстановлены для этой игры. Не удалось удалить сохранённую правку из браузера.';
    start();
  };
  editForm.onsubmit = event => {
    event.preventDefault();
    const edit = cloudEditOf(editInput.value);
    if (!edit || edit !== supportedEdit) {
      editResult.textContent = 'Попробуй подсказку под полем.';
      return;
    }
    const updated = applyCloudEdit(game, edit, null);
    if (updated === game) {
      editResult.textContent = 'Это правило уже действует.';
      return;
    }
    previousAttempt = session.attempt();
    game = updated;
    editInput.value = '';
    editResult.textContent = edit === 'lakes-help'
      ? 'Когда появится озеро, на соседних пустых грядках вырастут цветы.'
      : 'После трёх секунд дождя дом станет лодкой.';
    if (storage && edit === 'lakes-help') {
      forget.hidden = false;
      storageResult.textContent = storage.save()
        ? synced ? 'Правка применена.' : 'Правка сохранена в этом браузере.'
        : 'Правка действует в этой игре. Браузер не смог её сохранить.';
    }
    replay.hidden = previousAttempt.length === 0;
    start();
  };

  function pause() {
    session.clearInput();
    render();
  }

  parent.append(root);
  start();
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', pause);
  const timer = window.setInterval(() => {
    if (!document.hidden && session.started && !session.finished()) {
      session.step();
      render();
    }
  }, TICK_MS);

  return () => {
    window.clearInterval(timer);
    window.removeEventListener('blur', pause);
    document.removeEventListener('visibilitychange', pause);
    view?.dispose();
    root.remove();
  };
}
