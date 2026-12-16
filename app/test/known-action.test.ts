import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownAction } from '../src/shared/mechanics/known-action.ts';
import { puzzlePlan, requestIdea } from '../src/shared/fidelity.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { WIN } from '../src/shared/mechanics/turns.ts';

const examples = [
  ['Включи все лампы. Кнопки переключают свет в разных окнах.', 'turn-light'],
  ['Доставляю письма на движущиеся острова', 'turn-post'],
] as const;

test('typed actions keep their independent winning state transitions', () => {
  const wins: number[][] = [];
  for (const [text, id] of examples) {
    assert.equal(knownAction(text), id);
    const plan = puzzlePlan(requestIdea(text));
    assert.deepEqual(plan.map(p => p.id), [id]);
    const [p] = plan;
    const tokens: number[] = [];
    let state = 0;
    while (state !== WIN && tokens.length < 20) {
      const button = guide(p.next).advice(state);
      assert.equal(typeof button, 'number');
      tokens.push(button!);
      state = p.next[state][button!];
    }
    assert.equal(state, WIN);
    wins.push(tokens);
    assert.notEqual(p.view(p.start), p.labels[p.next[0][0]]);
    if (id === 'turn-post') {
      assert.ok(tokens.includes(0) && tokens.includes(1));
      assert.equal(p.buttons[0], 'Подождать');
      assert.deepEqual(p.states[p.next[0][0]], [1, 3, 0], 'wait moves both docks; it does not collect');
      assert.equal(p.states[p.next[0][1]], 'retry', 'flying before aligning is not a win');
    } else {
      assert.deepEqual(p.states[p.next[0][0]], [3], 'toggle changes two window states');
      const next = p.next[0][0];
      assert.equal(p.next[next][0], 0, 'same press reverses the lights');
    }
  }
  assert.notDeepEqual(wins[0], wins[1]);
});

test('paraphrases can qualify, but quotes, unsupported modifiers and other actions cannot', () => {
  assert.equal(knownAction('Хочу доставлять письма на дрейфующие острова'), 'turn-post');
  for (const [phrase,id] of [
    ['Хочу зажечь все фонари. Нажатие переключает свет.', 'turn-light'],
    ['Я нажимаю кнопки, они переключают свет в окнах. Цель: чтобы горели все лампы.', 'turn-light'],
    ['Я хочу, чтобы при нажатии на кнопку переключались лампы. Нужно зажечь все.', 'turn-light'],
    ['Доставка писем по островам, которые всё время движутся', 'turn-post'],
    ['Я почтальон: разношу письма по островам, а острова постоянно плывут.', 'turn-post'],
  ]) {
    assert.equal(knownAction(phrase),id,phrase);
    assert.deepEqual(puzzlePlan(requestIdea(phrase)).map(p=>p.id),[id]);
  }
  for (const text of [
    '«Доставляю письма на движущиеся острова»',
    'Доставляю письма на неподвижные острова',
    'Доставляю 3 письма на движущиеся острова',
    'Доставляю письма на движущиеся острова в 3D',
    'Доставляю письма на движущиеся острова и строю мост',
    'Письма движутся, но острова неподвижны',
    'Не хочу доставлять письма на движущиеся острова',
    'Зажги все фонари, но свет не переключай',
    'Фонари через секунду гаснут, переключи и зажги все',
    'Включи все лампы 4 на 4. Кнопки переключают свет.',
    'Включи все лампы, заодно собери две груши.',
    'Хочу доставлять письма на движущиеся острова, а на финише открыть сундук',
    'Собери две груши и открой ворота',
    'Дракон развозит мороженое по островам',
  ]) assert.equal(knownAction(text), undefined, text);
});
