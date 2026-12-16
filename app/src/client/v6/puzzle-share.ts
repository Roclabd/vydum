import type { V6Draft, V6Published } from '../../server/db.ts';
import { node, button, link } from '../ui.ts';
import { api } from '../api.ts';
import { qrLink } from '../share.ts';

export function puzzleShare(item: V6Draft | V6Published, open: (draft: V6Draft) => void, signedIn: boolean) {
  const panel = node('div', undefined, 'turn-share');
  const controls = node('div', undefined, 'turn-actions');
  const report = node('p');
  report.setAttribute('role', 'status');
  panel.append(controls, report);
  async function submit(action: () => Promise<void>) {
    if (controls.inert) return;
    controls.inert = true;
    report.textContent = 'Сохраняем…';
    try {
      await action();
    } catch (e) {
      report.textContent = e instanceof Error ? e.message : 'Не получилось сохранить. Попробуй ещё раз.';
    } finally { controls.inert = false; }
  }
  if ('author' in item) {
    controls.append(node('span', 'Автор — ' + item.author));
    if (item.allowCopy && signedIn) controls.append(button('Сделать свою копию', 'quiet', () => void submit(async () => {
      const copy = await api<V6Draft>('/remix', {body:{publication:item.id}});
      open(copy);
    })));
    return panel;
  }
  const permission = node('label');
  const allow = node('input');
  allow.type = 'checkbox';
  permission.append(allow, ' Разрешить копирование');
  function draw(id?: string) {
    if (!id) {
      controls.replaceChildren(permission, button('Опубликовать', 'quiet', () => void submit(async () => {
        const receipt = await api<{id:string;withdrawn:boolean}>('/drafts/' + item.id + '/publish', {body:{allowCopy:allow.checked}});
        if (!receipt.id || receipt.withdrawn) throw Error('Публикация не подтверждена.');
        draw(receipt.id);
        report.textContent = 'Игра в ленте.';
      })));
    } else {
      const path = '/play/' + id;
      controls.replaceChildren(link('Открыть игру', path, 'button quiet'), qrLink(new URL(path, location.origin).href),
        button('Убрать из ленты', 'quiet', () => void submit(async () => {
          await api('/published/' + id, {method:'DELETE'});
          draw();
          report.textContent = 'Игра осталась у тебя.';
        })));
    }
  }
  draw(item.publicationId);
  return panel;
}
