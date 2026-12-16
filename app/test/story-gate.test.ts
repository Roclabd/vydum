import assert from 'node:assert/strict';
import test from 'node:test';
import { matchStoryGate, storyGates } from '../src/shared/v6/story-gate.ts';
import { compile, WIN, type State, type Task } from '../src/shared/mechanics/turns.ts';

function play(task: Task, labels: string[], start: State = task.start) {
  let state: ReturnType<Task['step']> = start;
  for (const label of labels) {
    assert(Array.isArray(state), 'sequence continued after a terminal state');
    const button = task.buttons.indexOf(label);
    assert.notEqual(button, -1, label);
    state = task.step(state, button);
  }
  return state;
}
function state(task: Task, labels: string[], start?: State): State {
  const end = play(task, labels, start);
  assert(Array.isArray(end), 'expected a visible nonterminal state');
  return end;
}

test('игровые правила выбираются по полной фразе, не по похожим существительным', () => {
  for (const [phrase, id] of [
    ['в общем я строю дом на острове и надо перед этим открыть ворота', 'islandgate'],
    ['На острове сначала открою ворота, а дом сперва поставлю на берегу', undefined],
    ['На острове сначала открою ворота, потом построю дом.', 'islandgate'],
    ['Если письмо мокрое, сушу его, а сухое сразу несу адресату', 'dryletter'],
    ['Мокрое письмо надо высушить, а сухое сразу нести адресату.', 'dryletter'],
    ['Если письмо мокрое, НЕ сушу его, а сухое сразу несу адресату', undefined],
    ['Пеку десерт, потом везу его мимо горячих камней, чтобы не растаял', 'dessertheat'],
    ['Пеку десерт, потом везу его мимо горячих камней, чтобы не растаял, и ловлю рыбку', undefined],
    ['Сначала построю дом, потом открою ворота на острове', undefined],
    ['Когда письмо влажное, высушу его, а сухое сразу доставлю получателю', 'dryletter'],
    ['Сначала открою ворота на острове, затем построю домик', 'islandgate'],
    ['Я приготовлю десерт и отвезу его мимо раскалённых камней, чтобы он не растаял', 'dessertheat'],
    ['Я не пеку десерт, потом везу его мимо горячих камней, чтобы не растаял', undefined],
    ['Робот доставляет письма по следам', undefined],
  ] as const) assert.equal(matchStoryGate(phrase), id, phrase);
});

test('ворота блокируют доступ; дом строится на том же острове', () => {
  const task = storyGates.islandgate;
  const closed = state(task, ['К участку', 'Строить дом']);
  assert.match(task.view(closed), /ты на берегу/);
  assert.match(task.view(closed), /ворота закрыты/);
  assert.match(task.view(closed), /Участок: пустой/);
  const shore = state(task, ['Открыть ворота', 'Строить дом']);
  assert.match(task.view(shore), /ворота открыты/);
  assert.match(task.view(shore), /к дому надо пройти через ворота/i);
  const plot = state(task, ['К участку'], shore);
  assert.match(task.view(plot), /ты у участка/);
  const foundation = state(task, ['Строить дом', 'Проверить дом'], plot);
  assert.match(task.view(foundation), /готов фундамент/);
  assert.match(task.view(foundation), /дом не готов/);
  const roof = state(task, ['Строить дом', 'Строить дом'], foundation);
  assert.match(task.view(roof), /Остров.*участка/);
  assert.match(task.view(roof), /дом с крышей готов/);
  assert.equal(play(task, ['Проверить дом'], roof), 'win');
});

test('мокрое письмо остаётся у сушилки, а сухое не обязано проходить сушку', () => {
  const task = storyGates.dryletter;
  const wet = state(task, ['Взять мокрое', 'Нести адресату', 'Вручить', 'Взять сухое']);
  assert.match(task.view(wet), /на почте/);
  assert.match(task.view(wet), /Письмо: мокрое/);
  const dry = state(task, ['Высушить'], wet);
  assert.match(task.view(dry), /на почте/);
  assert.match(task.view(dry), /Письмо: сухое/);
  assert.equal(play(task, ['Нести адресату', 'Вручить'], dry), 'win');
  assert.match(task.view(state(task, ['Взять сухое', 'Вручить'])), /Сначала отнеси письмо/);
  const atDoor = state(task, ['Взять сухое', 'Нести адресату']);
  assert.match(task.view(atDoor), /у адресата/);
  assert.equal(play(task, ['Вручить'], atDoor), 'win');
});

test('две горячие секции плавят десерт, тень охлаждает: одинаковое вручение даёт разные исходы', () => {
  const task = storyGates.dessertheat;
  const tray = state(task, ['Положить на тележку', 'Испечь десерт', 'Положить на тележку']);
  assert.match(task.view(tray), /первого горячего камня/);
  const hot = state(task, ['Ехать у камня'], tray);
  assert.match(task.view(hot), /второго горячего камня/);
  assert.match(task.view(hot), /жар 1\/2/);
  const melted = state(task, ['Ехать у камня', 'Отдать десерт'], hot);
  assert.match(task.view(melted), /десерт растаял/);
  const safe = state(task, ['Ехать в тени'], hot);
  assert.match(task.view(safe), /места доставки/);
  assert.match(task.view(safe), /жар 0\/2/);
  assert.equal(play(task, ['Отдать десерт'], safe), 'win');
  assert.equal(play(task, [
    'Начать заново', 'Испечь десерт', 'Положить на тележку', 'Ехать в тени', 'Ехать у камня', 'Отдать десерт',
  ], melted), 'win');
});

test('все достижимые состояния помещаются в таблицу v6 и допускают восстановление до победы', () => {
  for (const [key, task] of Object.entries(storyGates)) {
    const { states, next, labels } = compile(task);
    assert(task.buttons.length >= 2 && task.buttons.length <= 8);
    assert(task.hint.length <= 80);
    assert(states.length > 1 && states.length <= 256, key);
    assert(JSON.stringify(next).length <= 6000, key);
    assert.equal(next.length, labels.length);
    assert(next.every(row => row.length === task.buttons.length));
    const canWin = new Set([WIN]);
    for (let changes = true; changes;) {
      changes = false;
      for (let i = 0; i < next.length; i++) {
        if (!canWin.has(i) && next[i].some(to => canWin.has(to))) {
          canWin.add(i);
          changes = true;
        }
      }
    }
    assert.equal(canWin.size, next.length + 1, key);
  }
});
