import type { GameV6 } from '../../shared/v6/contract.ts';
import { ApiError, api } from '../api.ts';
import { button, link, node } from '../ui.ts';
import { gameSharing, removePublication, savedGamePath } from './publication.ts';
import { mountWithCopy, type Slot } from './sync.ts';

type SharedSave = {
  slot: Slot;
  snapshot: string | null;
  author: string;
  sourceId: string | null;
  gardenBase: GameV6 | null;
  owned: boolean;
  publicationId: string | null;
  revision: number | null;
};
type Options = { profile?: string; navigate: (path: string) => void; signIn?: string };
const endpoint = '/shared-saves/';

export function mountSharedSave(parent: HTMLElement, id: string, options: Options): () => void {
  const panel = node('section');
  const status = node('p', 'Открываем игру…');
  status.setAttribute('role', 'status');
  panel.append(status);
  parent.append(panel);
  const path = endpoint + encodeURIComponent(id);
  let live = true;
  let dispose: (() => void) | undefined;

  async function load() {
    status.textContent = 'Открываем игру…';
    try {
      const save = await api<SharedSave>(path);
      const mount = save.slot === 'garden'
        ? await import('../v6/index.ts').then(({ mountRainSnapshot }) =>
          (host: HTMLElement, snapshot: string | null, persist?: (snapshot: string | null) => void) =>
            mountRainSnapshot(host, save.gardenBase, snapshot, persist))
        : await import('./index.ts').then(({ mountIslandSnapshot }) =>
          (host: HTMLElement, snapshot: string | null, persist?: (snapshot: string | null) => void) =>
            mountIslandSnapshot(host, save.slot === 'volcanic', snapshot, persist));
      if (!live) return;
      if (save.revision !== null) {
        if (!options.profile) throw new ApiError(401, 'Войди, чтобы открыть свою копию.');
        const heading = node('div', undefined, 'legacy-sharing');
        heading.append(node('p', 'Твоя копия'));
        if (save.sourceId) heading.append(link('Оригинальная публикация', savedGamePath(save.sourceId), 'button quiet'));
        panel.replaceChildren(heading);
        dispose = mountWithCopy(panel, options.profile, id, mount);
      } else {
        const sharing = gameSharing({
          path: savedGamePath,
          publicView: true,
          copy: options.profile ? async () => {
            const copy = await api<{ id: string }>(path + '/copy', { body: {} });
            if (live) options.navigate(savedGamePath(copy.id));
          } : undefined,
          remove: save.owned ? publicationId => removePublication(endpoint, publicationId) : undefined,
          signIn: options.profile ? undefined : options.signIn ?? '/',
        });
        sharing.update(id);
        const author = node('p', 'Автор: ' + save.author, 'legacy-sharing');
        if (save.sourceId) author.append(' · ', link('Оригинальная публикация', savedGamePath(save.sourceId)));
        panel.replaceChildren(author, sharing.panel);
        dispose = mount(panel, save.snapshot);
      }
    } catch (error) {
      if (!live) return;
      if (error instanceof ApiError && error.status === 404) {
        status.textContent = 'Это сохранение недоступно.';
      } else {
        status.textContent = error instanceof Error ? error.message : 'Не удалось открыть игру.';
        panel.append(button('Повторить', 'quiet', retry => { retry.remove(); void load(); }));
      }
    }
  }

  void load();
  return () => {
    live = false;
    dispose?.();
    panel.remove();
  };
}
