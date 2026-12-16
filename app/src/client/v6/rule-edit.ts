import type { V6Draft } from '../../server/db.ts';
import type { GameV6 } from '../../shared/v6/contract.ts';
import { puzzleSequence, puzzleStages } from '../../shared/mechanics/puzzles.ts';
import { ruleOptions, ruleState } from '../../shared/v6/rule-edit.ts';
import { run, type Trajectory } from '../../shared/v6/sim.ts';
import { api } from '../api.ts';
import { button, node } from '../ui.ts';

type Preview = { game: GameV6; replay: { segments: Trajectory; ticks: number }; before: string; after: string };

export function ruleEditor(base: V6Draft, apply: (draft: V6Draft) => void, examples = ruleOptions(base.game),
  blocked?: () => string | undefined) {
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
