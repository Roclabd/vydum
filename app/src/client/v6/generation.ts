import type { V6Draft } from '../../server/db.ts';
import { parseV6 } from '../../shared/v6/contract.ts';
import { rendererFor } from '../../shared/v6/board.ts';
import { api, ApiError } from '../api.ts';
import { button, node } from '../ui.ts';
import { pollUpgrade } from './upgrade-poll.ts';
import './generation.css';

type Mode = 'draft' | 'rules';
type Attempts = { left: number; total: number };
export type GenerationAccount = { aiQuota?: unknown; legacyModes?: boolean };
type Fields = Record<string, unknown>;
const fields = (x: unknown): Fields | undefined =>
  x !== null && typeof x === 'object' && !Array.isArray(x) ? x as Fields : undefined;
const phrase = (x: unknown) => typeof x === 'string' && x.length <= 280 ? x.trim() : '';
const id = (x: unknown): x is string => typeof x === 'string' && /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(x);

function attempts(x: unknown): Attempts | undefined {
  const { left, total } = fields(x) ?? {};
  if (typeof left === 'number' && Number.isSafeInteger(left) && left >= 0 &&
      typeof total === 'number' && Number.isSafeInteger(total) && total >= left) return { left, total };
}

function updateQuota(account: GenerationAccount, response: unknown) {
  const data = fields(response);
  const next = attempts(data?.aiQuota);
  if (next) account.aiQuota = next; // aiAttempts — расход операции, не остаток.
  return next ?? attempts(account.aiQuota);
}

function remaining(n: number) {
  const few = n % 100 < 11 || n % 100 > 14;
  if (few && n % 10 === 1) return 'Осталась ' + n + ' волшебная попытка на сегодня';
  const unit = few && n % 10 >= 2 && n % 10 <= 4 ? 'волшебные попытки' : 'волшебных попыток';
  return 'Осталось ' + n + ' ' + unit + ' на сегодня';
}

export function generationModes(account: GenerationAccount, submit: HTMLButtonElement) {
  const element = node('div', undefined, 'ai-modes');
  const choices = node('div', undefined, 'ai-mode-buttons');
  choices.setAttribute('role', 'tablist');
  choices.setAttribute('aria-label', 'Как сделать игру');
  const example = node('p', 'Например: ворота откроются, только когда все овечки в загоне.', 'ai-mode-example');
  const quota = node('p', undefined, 'ai-quota');
  quota.setAttribute('role', 'status');
  let selected: Mode = 'draft';
  const quick = button('Играть сразу', 'quiet', () => select('draft'));
  const smart = button('Сложные правила', 'quiet', () => select('rules'));
  const quickPanel = node('div');
  const smartPanel = node('div');
  smartPanel.append(example);
  for (const [tab, panel, key] of [[quick, quickPanel, 'quick'], [smart, smartPanel, 'rules']] as const) {
    panel.id = 'idea-mode-' + key;
    panel.setAttribute('role', 'tabpanel');
    tab.id = panel.id + '-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('aria-labelledby', tab.id);
  }
  choices.append(quick, smart);
  function select(mode: Mode) {
    const balance = attempts(account.aiQuota);
    selected = mode === 'rules' && !element.hidden ? 'rules' : 'draft';
    const complex = selected === 'rules';
    for (const [tab, active] of [[quick, !complex], [smart, complex]] as const) {
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    quickPanel.hidden = complex;
    smartPanel.hidden = !complex;
    quota.textContent = complex && balance ? remaining(balance.left) + '.' : '';
    submit.querySelector('span:last-child')!.textContent = complex ? 'Сыграть и добавить правило' : 'Сделать игру';
  }
  choices.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    select(event.key === 'Home' ? 'draft' : event.key === 'End' ? 'rules' : selected === 'rules' ? 'draft' : 'rules');
    (selected === 'rules' ? smart : quick).focus();
  });
  function accept(response: unknown) {
    const received = fields(response);
    if (received && 'aiQuota' in received && !attempts(received.aiQuota)) account.aiQuota = undefined;
    const balance = updateQuota(account, response);
    const hadFocus = choices.contains(document.activeElement);
    const enabled = !account.legacyModes && !!balance && balance.total > 0 && balance.left > 0;
    element.hidden = !enabled;
    if (enabled && !element.contains(choices)) element.append(choices, quickPanel, smartPanel, quota);
    if (!enabled) element.replaceChildren();
    select(selected);
    if (!enabled && hadFocus) submit.focus();
  }
  function unavailable() {
    account.legacyModes = true;
    accept(account);
  }
  accept(account);
  return { element, accept, unavailable, get mode(): Mode | undefined {
    // The local route without mode preserves known scenes and /api/spaces.
    if (!element.hidden) return selected;
  } };
}

// Исходный текст живёт только вместе с этим объектом ответа. Ни в URL,
// ни в локальное хранилище, ни в опубликованную версию он не попадает.
const ideas = new WeakMap<V6Draft, string>();
export function rememberIdea(draft: V6Draft, text: string) {
  if (phrase(text) && fields(fields(draft)?.generated)?.canUpgrade === true) ideas.set(draft, text);
}

function explanation(info: Fields, trial: boolean) {
  const view = node('details', undefined, 'ai-brief');
  view.append(node('summary', 'Как я понял'));
  const kept = Array.isArray(info.kept) ? info.kept.map(phrase).filter(Boolean) : [];
  const changes = Array.isArray(info.changed) ? info.changed.flatMap(entry => {
    if (typeof entry === 'string') return phrase(entry) ? [phrase(entry)] : [];
    const change = fields(entry);
    const was = phrase(change?.was), now = phrase(change?.now);
    return was && now && was !== now ? ['Вместо «' + was + '» — «' + now + '»'] : [];
  }) : [];
  const difference = trial && changes[0] ? node('p', changes[0], 'ai-difference') : undefined;
  if (Array.isArray(info.kept) && info.kept.length === 0) kept.push('Совпадения пока не подтверждены.');
  if (Array.isArray(info.changed) && info.changed.length === 0) changes.push('Ничего не меняли.');
  for (const [heading, rows] of [['Сделали как ты просил', kept], ['Сделали по-другому', changes]] as const) {
    if (!rows.length) continue;
    const list = node('ul');
    for (const row of rows) list.append(node('li', row));
    view.append(node('h2', heading), list);
  }
  if (!kept.length && !changes.length) view.append(node('p', 'Подробного разбора нет. Посмотри на правила игры.'));
  return difference ? [difference, view] : [view];
}

function improved(result: unknown, parent: string): V6Draft | undefined {
  const data = fields(result);
  if (!data || !id(data.id) || data.id === parent || data.parentId !== parent || 'author' in data) return;
  const game = parseV6(data.game);
  return game && rendererFor(game) ? { ...data, id: data.id, parentId: parent, game } : undefined;
}

export function mountGeneration(page: HTMLElement, draft: V6Draft, account: GenerationAccount, open: (next: V6Draft) => void) {
  const data = fields(draft)!;
  const info = fields(data.generated);
  const pending = fields(data.pending);
  const rulesJob = id(pending?.id) ? pending.id : undefined;
  const trial = !!rulesJob || info?.source === 'draft' || data.draft === true;
  const job = fields(data.upgrade);
  // Фоновая работа принадлежит конкретному черновику. Игра остаётся открытой.
  const queued = trial && id(job?.id) && job.id === draft.id &&
    (job.status === 'pending' || job.status === 'ready' || job.status === 'failed' ||
      job.status === 'improved' || job.status === 'unchanged') ? job.id : undefined;
  const legacyJob = data.draft === true && id(job?.id) &&
    (!job?.status || job.status === 'pending') ? job.id : undefined;
  const background = rulesJob ?? queued ?? legacyJob;
  if (!info && !trial) return;
  const controller = new AbortController();
  const panel = node('section', undefined, 'ai-result');
  panel.setAttribute('aria-label', 'Об игре');
  const header = node('div', undefined, 'ai-result-head');
  if (trial) header.append(node('span', 'Пробная игра', 'ai-trial'));
  else if (info?.source === 'card') header.append(node('span', 'Готовая игра', 'ai-saved'));
  else if (info?.source === 'cache') header.append(node('span', 'Из готовых правил', 'ai-saved'));
  let text = ideas.get(draft);
  ideas.delete(draft);
  const upgrade = button('Улучшить', 'primary ai-upgrade', () => {
    if (text) void run();
    else {
      recovery.hidden = false;
      input.focus();
    }
  });
  const recovery = node('form', undefined, 'ai-recover');
  const label = node('label', 'Напиши исходную идею ещё раз или уточни её.');
  const input = node('textarea');
  input.required = true;
  input.rows = 2;
  input.maxLength = 280;
  label.append(input);
  recovery.append(label, button('Улучшить по этой идее', 'quiet'));
  recovery.hidden = true;
  recovery.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !input.value.trim()) return;
    text = input.value.trim();
    input.value = '';
    recovery.hidden = true;
    void run();
  });
  const spinner = node('span', undefined, 'ai-spinner');
  spinner.setAttribute('aria-hidden', 'true');
  const status = node('p', undefined, 'ai-status');
  status.setAttribute('role', 'status');
  const quota = node('p', undefined, 'ai-quota');
  header.append(upgrade);
  panel.append(header, recovery, ...explanation(info ?? {}, trial), quota, status);
  page.append(panel);
  const live = () => !controller.signal.aborted && panel.isConnected;
  let busy = false;
  let possible = trial && id(draft.id) && info?.canUpgrade === true;
  function refresh(response: unknown) {
    const balance = updateQuota(account, response);
    if (fields(fields(response)?.generated)?.canUpgrade === false) possible = false;
    upgrade.hidden = !!background || !possible || balance?.left === 0;
    quota.textContent = (possible || trial) && balance ? 'Попыток ИИ: ' + balance.left + ' из ' + balance.total : '';
    header.hidden = !trial && info?.source !== 'cache' && info?.source !== 'card' && upgrade.hidden;
  }
  refresh(data);

  const waiting = 'Сложное правило ещё готовится. Пока можно играть';
  const notReady = 'Пока не получилось — играй в эту версию';
  async function run(jobId?: string) {
    if (busy || !live() || !jobId && (!text || upgrade.hidden)) return;
    busy = upgrade.disabled = true;
    status.replaceChildren(spinner, jobId ? waiting : 'ИИ дорабатывает твою игру…');
    try {
      const result = jobId ? await pollUpgrade(
        signal => api<Fields>('/v6/upgrade/' + encodeURIComponent(jobId), {method:'GET', signal}),
        response => (fields(response.upgrade) ?? response).status === 'pending',
        error => error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500),
        controller.signal,
        rulesJob ? 'rules' : 'legacy',
      ) : await api<Fields>('/v6/upgrade/' + encodeURIComponent(draft.id), {body:{text}, signal:controller.signal});
      if (!live()) return;
      refresh(result);
      const outcome = fields(result.upgrade) ?? result;
      const next = jobId ? fields(result.draft) ?? result : result;
      const ready = outcome.status === 'improved' || !!jobId && outcome.status === 'ready';
      const version = ready ? improved(next, draft.id) : undefined;
      if (!version) {
        status.textContent = jobId ? notReady :
          (outcome.status === 'unchanged' && phrase(outcome.reason) || 'Сейчас улучшить не получилось.') +
          ' Твой ход на месте, можно играть дальше.';
        return;
      }
      possible = false;
      refresh(result);
      const adopt = button(jobId ? 'Попробовать новую версию' : 'Готово! Начнём заново с новой версией',
        'primary ai-adopt', () => { if (live()) open(version); }, 'play');
      status.replaceChildren(adopt);
    } catch {
      if (live()) status.textContent = jobId ? notReady :
        'Не дождались новой версии. Твоя игра осталась, продолжай с того же хода.';
    } finally {
      spinner.remove();
      busy = upgrade.disabled = false;
    }
  }
  if (background) void run(background);
  return () => { controller.abort(); panel.remove(); };
}

