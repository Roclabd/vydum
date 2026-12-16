import { ApiError, api } from '../api.ts';
import { button, link, node } from '../ui.ts';
import { qrLink } from '../share.ts';
import './island.css';

export const savedGamePath = (id: string) => '/lab?world=shared&save=' + encodeURIComponent(id);
export const journeyPublicationPath = (id: string) => '/lab?world=journey&publication=' + encodeURIComponent(id);
export const journeyDraftPath = (id: string) => '/lab?world=journey&map=' + encodeURIComponent(id);

export async function removePublication(endpoint: string, id: string) {
  const path = endpoint + encodeURIComponent(id);
  try {
    await api(path, { method: 'DELETE' });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    // A previous attempt or another tab may already have removed the publication.
    try {
      await api(path);
    } catch (readError) {
      if (readError instanceof ApiError && readError.status === 404) return;
    }
    throw error;
  }
}

type Sharing = {
  path: (id: string) => string;
  publish?: () => Promise<{ id: string }>;
  remove?: (id: string) => Promise<unknown>;
  copy?: () => Promise<unknown>;
  publicView?: boolean;
  signIn?: string;
  changed?: (id: string | null) => void;
};

export function gameSharing(options: Sharing) {
  const panel = node('section', undefined, 'legacy-sharing');
  const actions = node('div', undefined, 'legacy-sharing-actions');
  const status = node('p', undefined, 'legacy-sharing-status');
  status.setAttribute('role', 'status');
  panel.append(actions, status);
  let publicationId: string | null = null;
  let busy = false;
  let enabled = false;
  let state = 0;
  let confirming = false;

  function update(id: string | null, canPublish = true) {
    if (id !== publicationId || canPublish !== enabled) {
      publicationId = id;
      enabled = canPublish;
      state++;
      confirming = false;
      status.replaceChildren();
    }
    render();
  }

  function render() {
    const id = publicationId;
    const { publish, remove, copy } = options;
    actions.replaceChildren();
    if (confirming && enabled && publish) {
      actions.append(button('Опубликовать', 'primary', () => void run(async current => {
        const receipt = await publish();
        if (current()) {
          options.changed?.(receipt.id);
          update(receipt.id);
          status.textContent = 'Игра опубликована. Теперь её можно открыть по ссылке.';
        }
      })), button('Отмена', 'quiet', () => {
        confirming = false;
        status.replaceChildren();
        render();
        actions.querySelector('button')?.focus();
      }));
    } else if (id) {
      if (!options.publicView) actions.append(link('Открыть публикацию', options.path(id), 'button quiet'));
      const address = new URL(options.path(id), location.origin).href;
      actions.append(qrLink(address), button('Скопировать ссылку', 'quiet', async () => {
        try {
          await navigator.clipboard.writeText(address);
          if (publicationId === id && panel.isConnected) status.textContent = 'Ссылка скопирована.';
        } catch {
          if (publicationId !== id || !panel.isConnected) return;
          const input = node('input');
          input.value = address;
          input.readOnly = true;
          input.setAttribute('aria-label', 'Ссылка на игру');
          status.replaceChildren(input);
          input.select();
        }
      }));
      if (remove) actions.append(button('Снять публикацию', 'quiet', () => void run(async current => {
        await remove(id);
        if (current()) {
          options.changed?.(null);
          update(null);
          status.textContent = 'Публикация снята.';
        }
      })));
      if (copy) actions.append(button('Сделать свою копию', 'primary', () => void run(async () => { await copy(); })));
      if (options.signIn) actions.append(link('Войти, чтобы сделать копию', options.signIn, 'button primary'));
    } else if (publish && enabled) {
      actions.append(button('Поделиться игрой', 'quiet', () => {
        confirming = true;
        status.textContent = 'Игра появится в ленте. Другие игроки смогут открыть её и сделать свою копию.';
        render();
        actions.querySelector('button')?.focus();
      }));
    }
    for (const control of actions.querySelectorAll('button')) control.disabled = busy;
    panel.hidden = !actions.childElementCount && !status.hasChildNodes();
  }

  async function run(task: (current: () => boolean) => Promise<void>) {
    if (busy) return;
    busy = true;
    confirming = false;
    const turn = state;
    const current = () => panel.isConnected && state === turn;
    status.textContent = 'Минутку…';
    render();
    try {
      await task(current);
    } catch (error) {
      if (current()) status.textContent = error instanceof Error ? error.message : 'Не получилось. Попробуй ещё раз.';
    } finally {
      busy = false;
      render();
    }
  }

  return { panel, update };
}
