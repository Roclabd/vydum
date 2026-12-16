import type { V6Draft } from '../../server/db.ts';
import { V6_LIMITS, type GameV6 } from '../../shared/v6/contract.ts';
import { puzzleOf, puzzleSequence, puzzleStages, type Puzzle } from '../../shared/mechanics/puzzles.ts';
import { ruleOptions, ruleState } from '../../shared/v6/rule-edit.ts';
import { run, startState, type SimState, type Trajectory } from '../../shared/v6/sim.ts';
import { api } from '../api.ts';
import { button, node } from '../ui.ts';
import { windMailEdits } from '../../shared/v6/wind-mail.ts';
import './starter-rule-edit.css';

type Preview = { game: GameV6; replay: { segments: Trajectory; ticks: number }; before: string; after: string };

export function ruleEditor(base: V6Draft, apply: (draft: V6Draft) => void, examples = ruleOptions(base.game),
  blocked?: () => string | undefined) {
  const starter = starterRuleChoices(base.game);
  if (starter) return starterEditor(base, apply, starter, blocked);
  const section = node('section', undefined, 'rule-editor');
  const form = node('form'), input = node('input');
  input.placeholder = examples[0] ?? 'Как изменить правило?';
  input.maxLength = 280;
  input.required = true;
  input.setAttribute('aria-label', 'Как изменить правило');
  form.append(input, button('Проверить правку', 'quiet'));
  const output = node('div');
  output.setAttribute('aria-live', 'polite');
  let version = 0;
  input.oninput = () => { version++; output.replaceChildren(); };
  const report = (error: unknown) => { output.textContent = error instanceof Error ? error.message : 'Не удалось изменить игру.'; };
  async function preview() {
    const text = input.value.trim(), request = ++version;
    if (!text) return;
    const reason = blocked?.();
    if (reason) { output.textContent = reason; return; }
    output.textContent = 'Проверяем ход в двух версиях…';
    try {
      const result = await api<Preview | { nothing: string }>('/v6/compose', { body: { baseId: base.id, text, preview: true } });
      if (!section.isConnected || version !== request) return;
      if ('nothing' in result) { output.textContent = result.nothing; return; }
      const snapshots = node('div', undefined, 'walk-pair');
      const draw = (before: string, after: string) => snapshots.replaceChildren(
        node('pre', 'Было\n' + before), node('pre', 'Станет\n' + after));
      draw(result.before, result.after);
      const replay = () => {
        const { segments, ticks } = result.replay;
        draw(ruleState(base.game, run(base.game, segments, ticks).state),
          ruleState(result.game, run(result.game, segments, ticks).state));
      };
      const puzzles = puzzleStages(base.game);
      const first = result.replay.segments.find(s => s.cell !== null);
      const action = first?.cell == null ? 'Подождать' : puzzles.length
        ? puzzleSequence(puzzles)?.states[0].puzzle.buttons[first.cell] ?? 'Нажать кнопку'
        : 'Клетка ' + (first.cell % base.game.world.w + 1) + ', ' + (Math.floor(first.cell / base.game.world.w) + 1);
      output.replaceChildren(node('p', 'Одинаковый ввод в обеих версиях. Первый ход — ' + action.toLowerCase() + '.'),
        snapshots, button('Повторить ход', 'quiet', replay), button('Применить', 'primary', async control => {
          if (blocked?.()) { output.textContent = blocked?.() ?? ''; return; }
          control.disabled = true;
          try {
            const draft = await api<V6Draft>('/v6/compose', { body: { baseId: base.id, text } });
            if (section.isConnected && version === request) apply(draft);
          } catch (error) {
            if (section.isConnected && version === request) report(error);
          } finally { control.disabled = false; }
        }));
    } catch (error) {
      if (section.isConnected && version === request) report(error);
    }
  }
  form.onsubmit = event => { event.preventDefault(); void preview(); };
  section.append(form, ...examples.map(example => button(example, 'quiet', () => { input.value = example; void preview(); })), output);
  return section;
}

type Starter = {
  kind: 'hedgehog' | 'mail'; prompt: string;
  picks: { label: string; text?: string }[];
};

const needOf = (game: GameV6) => game.rules.find(r => r.id === 'hedgehog-open')?.if?.[0]?.value;

export function starterRuleChoices(game: GameV6): Starter | undefined {
  const need = needOf(game);
  if (game.world.walk && game.rules.some(r => r.id === 'hedgehog-home') && (need === 2 || need === 3 || need === 4)) {
    return { kind: 'hedgehog', prompt: 'Сколько светлячков откроют клетку?',
      picks: [2, 3, 4].map(n => n === need
        ? { label: n + ' · сейчас' }
        : { label: String(n), text: 'Нужно ' + n + ' светлячка' }) };
  }
  const id = puzzleOf(game)?.id;
  if (!game.limit && !game.difficulty && (id === 'turn-windmail' || id === 'turn-windmailfast')) {
    return { kind: 'mail', prompt: 'Как летит облачко?',
      picks: [ { label: id === 'turn-windmail' ? 'Ровно · сейчас' : 'Быстрее с каждым письмом · сейчас' },
        { label: id === 'turn-windmail' ? 'Быстрее с каждым письмом' : 'По одной клетке за ход', text: windMailEdits[id].label }] };
  }
}

/** A read-only comparison can be replaced or canceled. A save cannot be started twice. */
export function starterEditRequests() {
  let active: AbortController | undefined;
  let saving = false;
  function cancel() {
    if (saving) return;
    active?.abort();
    active = undefined;
  }
  function isCurrent(signal: AbortSignal) {
    return active?.signal === signal && !signal.aborted;
  }
  return {
    preview() {
      if (saving) return;
      cancel();
      active = new AbortController();
      return active.signal;
    },
    cancel, isCurrent,
    save(signal: AbortSignal) {
      if (saving || !isCurrent(signal)) return false;
      saving = true;
      return true;
    },
    settled(committed: boolean) {
      saving = false;
      if (committed) cancel();
    },
  };
}

export function matchesStarterSave(base: V6Draft, predicted: GameV6, saved: V6Draft) {
  return typeof saved.id === 'string' && saved.id !== base.id && saved.parentId === base.id &&
    predicted.revision.parent === base.id && JSON.stringify(saved.game) === JSON.stringify(predicted);
}

type Snapshot = { status: string; progress: string; won: boolean };
type Frame = { action: string; before: Snapshot; after: Snapshot };

export function starterRuleFrames(starter: Starter, base: GameV6, { game, replay }: Preview): Frame[] {
  const { segments, ticks } = replay;
  const { w, h } = base.world;
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > V6_LIMITS.ticks || !Array.isArray(segments) ||
    !segments.length || segments.length > ticks ||
    segments.some((s, i) => !Number.isInteger(s.from) || s.from < 0 || s.from >= ticks ||
      i > 0 && s.from <= segments[i - 1].from ||
      (s.cell !== null && (!Number.isInteger(s.cell) || s.cell < 0 || s.cell >= w * h)))) return [];
  const left = puzzleOf(base), right = puzzleOf(game);
  const numberOf = (state: SimState) => state.objects[state.heroIndex].vars.count ?? 0;
  function describe(version: GameV6, state: SimState, puzzle?: Puzzle): Snapshot {
    if (state.error) return { status: state.error === 'limit' ? version.limit?.by === 'moves' ? 'Ходы закончились' : 'Время вышло' : 'Ход не получился', progress: '', won: false };
    if (starter.kind === 'hedgehog') {
      return { status: state.won ? 'Ёжик в норке!' : state.objects.some(o => o.id === 'cage' && o.kind === 'bridge')
        ? 'Клетка открыта' : 'Клетка закрыта', progress: 'Светлячки: ' + numberOf(state) + ' из ' + needOf(version), won: state.won };
    }
    if (state.won) return { status: 'Письма доставлены!', progress: '', won: true };
    const position = puzzle?.states[numberOf(state)];
    return Array.isArray(position)
      ? { status: position[4] < 0 ? 'Полетели сначала' : 'Ещё в пути',
          progress: 'Писем: ' + position[2] + ' · Клеток пути: ' + position[0], won: false }
      : { status: ruleState(version, state), progress: '', won: false };
  }
  let a = startState(base), b = startState(game);
  const frames: Frame[] = [{ action: 'В начале', before: describe(base, a, left), after: describe(game, b, right) }];
  const presses = segments.filter(s => s.down && s.cell !== null);
  presses.forEach((s, i) => {
    const end = presses[i + 1]?.from ?? ticks;
    a = run(base, segments, end, a).state;
    b = run(game, segments, end, b).state;
    const x = s.cell! % w, y = Math.floor(s.cell! / w);
    const action = starter.kind === 'hedgehog'
      ? ['Светлячок', x < w / 3 ? 'слева' : x >= 2 * w / 3 ? 'справа' : '',
          y < h / 3 ? 'вверху' : y >= 2 * h / 3 ? 'внизу' : 'посередине'].filter(Boolean).join(' ')
      : left?.buttons[s.cell!] ?? 'Следующий ход';
    frames.push({ action, before: describe(base, a, left), after: describe(game, b, right) });
  });
  const result = frames.at(-1)!;
  // A new label alone is not proof: the same inputs must actually open the cage / reach the post office.
  return frames.length > 1 && (result.before.status !== result.after.status ||
    starter.kind === 'mail' && result.before.progress !== result.after.progress) ? frames : [];
}

function starterEditor(base: V6Draft, apply: (draft: V6Draft) => void, starter: Starter, blocked?: () => string | undefined) {
  const section = node('section', undefined, 'rule-editor starter-rule-editor');
  const controls = node('div', undefined, 'starter-rule-picks');
  const status = node('p');
  status.setAttribute('role', 'status');
  const output = node('div', undefined, 'starter-rule-output');
  const details = node('details');
  const form = node('form'), input = node('input');
  input.placeholder = starter.kind === 'hedgehog' ? 'Нужно два светлячка' : 'Каждое письмо ускоряет облачко';
  input.maxLength = 280;
  input.required = true;
  input.setAttribute('aria-label', 'Как изменить правило');
  form.append(input, button('Проверить правку', 'quiet'));
  details.append(node('summary', 'Своими словами'), form);
  const requests = starterEditRequests();
  const report = (error: unknown) => error instanceof Error ? error.message.replace(/ ?Можно сказать:\s*$/u, '') : 'Не удалось изменить игру.';
  const current = (signal: AbortSignal) => section.isConnected && requests.isCurrent(signal);
  function reset() {
    requests.cancel();
    status.textContent = '';
    output.replaceChildren();
    controls.querySelectorAll('[aria-pressed]').forEach(control => control.setAttribute('aria-pressed', 'false'));
  }
  function cancel() {
    reset();
    controls.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  async function preview(text: string, selection?: HTMLButtonElement) {
    if (!text || output.inert) return;
    reset();
    const reason = blocked?.();
    if (reason) { status.textContent = reason; return; }
    const nextSignal = requests.preview();
    if (!nextSignal) return;
    const signal: AbortSignal = nextSignal;
    selection?.setAttribute('aria-pressed', 'true');
    status.textContent = 'Проверяем одинаковые ходы…';
    output.append(button('Отменить просмотр', 'quiet', cancel));
    try {
      const result = await api<Preview | { nothing: string }>('/v6/compose', { body: { baseId: base.id, text, preview: true }, signal });
      if (!current(signal)) return;
      if ('nothing' in result) { status.textContent = result.nothing; return; }
      if (result.game.revision.parent !== base.id) throw Error('Эта правка для другой версии. Выбери вариант ещё раз.');
      const predicted = result.game;
      const frames = starterRuleFrames(starter, base.game, result);
      if (!frames.length) throw Error('Не получилось показать разницу на тех же ходах. Попробуй другую правку.');
      status.textContent = 'Сравнение готово. Ничего ещё не сохранено.';
      drawComparison();

      function drawComparison(focus = false) {
        const last = frames.at(-1)!;
        const summary = starter.kind === 'hedgehog'
          ? 'В обеих версиях ловим тех же светлячков: ' + frames.slice(1).map(f => f.action.toLowerCase()).join(' → ') + '.'
          : 'Летим одинаково: ' + frames.slice(1).map(f => f.action.toLowerCase()).join(' → ') + '.';
        const tryIt = button('Попробовать', 'quiet', () => drawTrial(0));
        output.replaceChildren(node('p', summary), pair(last), tryIt,
          button('Сохранить новую версию', 'primary', () => void save()), button('Отменить просмотр', 'quiet', cancel));
        if (focus) tryIt.focus({ preventScroll: true });
        const drawer = section.closest<HTMLDetailsElement>('details.turn-editor');
        if ((!drawer || drawer.open) && (section.contains(document.activeElement) || document.activeElement === document.body))
          output.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }

      function drawTrial(step: number) {
        const frame = frames[step];
        const last = step === frames.length - 1;
        const title = node('p', step ? 'Ход ' + step + ' из ' + (frames.length - 1) + ': ' + frame.action : 'Проба без сохранения. Сделай один и тот же ход в обеих версиях.');
        title.setAttribute('role', 'status');
        const next = last
          ? button('К сравнению', 'quiet', () => drawComparison(true))
          : button(starter.kind === 'hedgehog' ? 'Поймать ' + frames[step + 1].action.replace('Светлячок', 'светлячка') : frames[step + 1].action,
              'primary', () => drawTrial(step + 1));
        output.replaceChildren(title, pair(frame), next,
          ...(last ? [button('Сохранить новую версию', 'primary', () => void save())] : []),
          button('Отменить просмотр', 'quiet', cancel));
        next.focus({ preventScroll: true });
      }

      async function save() {
        const reason = blocked?.();
        if (reason) { status.textContent = reason; return; }
        if (!current(signal) || !requests.save(signal)) return;
        controls.inert = output.inert = details.inert = true;
        status.textContent = 'Сохраняем новую версию…';
        let committed = false;
        try {
          const saved = await api<V6Draft>('/v6/compose', { body: { baseId: base.id, text } });
          if (!current(signal)) return;
          if (!matchesStarterSave(base, predicted, saved))
            throw Error('Не удалось подтвердить новую версию. Исходная игра осталась.');
          committed = true;
          status.textContent = 'Открываем новую версию…';
          apply(saved);
        } catch (error) {
          if (current(signal)) status.textContent = report(error);
        } finally {
          requests.settled(committed);
          controls.inert = output.inert = details.inert = committed;
        }
      }
    } catch (error) {
      if (current(signal)) status.textContent = report(error);
    }
  }

  function pair(frame: Frame) {
    const group = node('div', undefined, 'starter-rule-pair');
    for (const [label, snapshot] of [['Было', frame.before], ['Станет', frame.after]] as const) {
      const card = node('div', undefined, 'starter-rule-frame' + (snapshot.won ? ' won' : ''));
      card.append(node('strong', label), node('p', snapshot.status));
      if (snapshot.progress) card.append(node('small', snapshot.progress));
      group.append(card);
    }
    return group;
  }

  input.oninput = reset;
  form.onsubmit = event => { event.preventDefault(); void preview(input.value.trim()); };
  for (const pick of starter.picks) {
    const b = button(pick.label, 'quiet', control => { if (pick.text) void preview(pick.text, control); });
    b.disabled = !pick.text;
    if (pick.text) b.setAttribute('aria-pressed', 'false');
    if (starter.kind === 'hedgehog') b.setAttribute('aria-label', pick.label[0] + ' светлячка' + (pick.text ? '' : ', сейчас'));
    controls.append(b);
  }
  section.append(node('h2', starter.prompt), controls, status, output, details);
  return section;
}
