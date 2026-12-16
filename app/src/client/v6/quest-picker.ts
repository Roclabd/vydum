import { button, node } from '../ui.ts';
import './quest-picker.css';

type Choice = { id: string; label: string };
export type QuestSelection = { themeId: string; heroId: string; goalId: string };
export type QuestCatalog = {
  themes: readonly Choice[];
  heroes: readonly Choice[];
  goals: readonly Choice[];
  links: readonly QuestSelection[];
};
type Options = {
  catalog: QuestCatalog;
  choose: (selection: QuestSelection) => void | Promise<void>;
  typeIdea?: () => void;
  initiallyOpen?: boolean;
};

export function questPicker({ catalog, choose, typeIdea, initiallyOpen = true }: Options) {
  const panel = node('details', undefined, 'quest-picker');
  panel.open = initiallyOpen;
  const summary = node('summary', 'Собрать приключение');
  const prompt = node('h2', undefined, 'quest-picker-prompt');
  prompt.tabIndex = -1;
  const choices = node('div', undefined, 'quest-picker-choices');
  const tools = node('div', undefined, 'quest-picker-tools');
  const message = node('p', undefined, 'quest-picker-status');
  message.setAttribute('role', 'status');
  panel.append(summary, prompt, choices, tools, message);

  const fields = ['themeId', 'heroId', 'goalId'] as const;
  const lists = [catalog.themes, catalog.heroes, catalog.goals] as const;
  const ids = lists.map(items => new Set(items.map(item => item.id)));
  const links = catalog.links.filter(link => fields.every((key, index) => ids[index].has(link[key])));
  const prompts = ['Выбери тему', 'Выбери героя', 'Выбери цель'];
  const selected: string[] = [];
  let busy = false;

  function redraw(focus = false) {
    const step = selected.length;
    const field = fields[step];
    const valid = links.filter(link => selected.every((id, i) => link[fields[i]] === id));
    prompt.textContent = valid.length ? prompts[step] : 'Можно придумать свою игру';
    choices.replaceChildren();
    tools.replaceChildren();
    const available = new Set(valid.map(link => link[field]));
    const options = lists[step].filter(option => available.delete(option.id));
    const extra = node('div', undefined, 'quest-picker-choices');
    if (options.length > 4) {
      const more = node('details', undefined, 'quest-picker-more');
      more.append(node('summary', 'Ещё варианты'), extra);
      tools.append(more);
    }
    for (const [index, option] of options.entries()) {
      const key = button(option.label, 'outline', () => {
        if (busy) return;
        message.textContent = '';
        if (step < 2) {
          selected.push(option.id);
          redraw(true);
        } else {
          busy = true;
          for (const control of [...choices.querySelectorAll('button'), ...tools.querySelectorAll('button')]) control.disabled = true;
          const [themeId, heroId] = selected;
          void Promise.resolve().then(() => choose({ themeId, heroId, goalId: option.id }))
            .catch(() => { message.textContent = 'Не получилось открыть игру. Можно попробовать ещё раз.'; })
            .finally(() => { busy = false; if (panel.isConnected) redraw(true); });
        }
      });
      (index < 4 ? choices : extra).append(key);
    }
    if (step) tools.append(button('Назад', 'quiet', () => {
      if (busy) return;
      selected.pop();
      message.textContent = '';
      redraw(true);
    }, 'back'));
    if (typeIdea) tools.append(button('Сказать или написать идею', 'text-button', () => {
      if (busy) return;
      panel.open = false;
      typeIdea();
    }));
    else if (!valid.length) message.textContent = 'Напиши или скажи идею в обычной форме.';
    if (focus) prompt.focus({ preventScroll: true });
  }
  redraw();
  return panel;
}
