import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openStore } from '../src/server/db.ts';
import { guide } from '../src/shared/mechanics/guidance.ts';
import { puzzles, puzzleGame, puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import { compile, WIN } from '../src/shared/mechanics/turns.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange, ruleOptions } from '../src/shared/v6/rule-edit.ts';
import { windMailTasks, windMailRuleTarget } from '../src/shared/v6/wind-mail.ts';

const up = 0, straight = 1, down = 2;
const calm = compile(windMailTasks.windmail), gust = compile(windMailTasks.windmailfast);
const ordinary = [up, straight, down, straight, straight, straight, straight, straight];
const express = [up, down, down, up];
const run = (p: typeof calm, buttons: number[]) => buttons.reduce((i, b) => p.next[i][b], 0);

test('Почта: три коридора, восемь клеток. Без пяти писем или мимо почты победы нет', () => {
  const grid = calm.labels[0].split('\n').slice(0, 3).map(row => [...row.split('│')[1].replace(/\ufe0f/gu, '')]);
  assert.deepEqual(grid.map(row => row.length), [8, 8, 8]);
  assert.equal(grid[1][7], '🏤');
  assert.equal(calm.labels[0], gust.labels[0]);
  const seven = ordinary.slice(0, 7);
  assert.deepEqual(calm.states[run(calm, seven)], [7, 1, 5, 1, 0]);
  assert.match(calm.labels[run(calm, [...seven, up])], /мимо почты/);
  assert.match(calm.labels[run(calm, Array(8).fill(straight))], /меньше пяти/);
  assert.equal(run(calm, ordinary), WIN);
});

test('Туча снимает одно письмо. Потеря последнего возвращает на старт, маршрут можно повторить', () => {
  const weather = [up, straight, straight];
  assert.deepEqual(calm.states[run(calm, weather)], [3, 0, 1, 1, 1]);
  assert.equal(run(calm, [...weather, down, down, straight, up, straight]), WIN);
  const lost = [straight, up, straight];
  assert.match(calm.labels[run(calm, lost)], /Сумка пуста.*Попробуй ещё раз/s);
  assert.equal(run(calm, [...lost, ...ordinary]), WIN);
});

test('Ветер: на втором касании старая траектория задевает тучу, ускоренный путь даёт победу', () => {
  const two = ordinary.slice(0, 2);
  assert.deepEqual(calm.states[run(calm, two)], [2, 0, 2, 1, 0]);
  assert.deepEqual(gust.states[run(gust, two)], [3, 0, 1, 3, 1]);
  assert.notEqual(run(gust, ordinary), WIN);
  assert.deepEqual(gust.states[run(gust, express.slice(0, 3))], [6, 2, 4, 5, 0]);
  assert.equal(run(gust, express), WIN);
  for (const [graph, min] of [[calm, 8], [gust, 4]] as const) {
    const plan = guide(graph.next);
    assert.equal(plan.left(0), min);
    assert.ok(graph.states.every((_, i) => Number.isFinite(plan.left(i))));
  }
});

test('Правка скорости меняет настоящий повтор, проходит проверку и остаётся у друга после отзыва', t => {
  const db = openStore(':memory:');
  t.after(() => db.close());
  const a = db.createSession('Мягкий Кот', 60_000).session;
  const b = db.createSession('Лесной Ёж', 60_000).session;
  const base = puzzleGame(puzzles.get('turn-windmail')!, 42);
  const first = db.saveV6(a.id, base, null, randomUUID());
  const label = 'Ветер дует быстрее после каждого письма';
  assert.ok(ruleOptions(base).includes(label));
  const game = changeRule(first.game, first.id, label);
  assert.ok(game && puzzleOf(game)?.id === 'turn-windmailfast');
  assert.deepEqual(game.world, base.world);
  const replay = replayRuleChange(base, game);
  assert.ok(replay && !replay.before.won && replay.after.won);
  const initial = certifyV6(base), proof = certifyV6(game);
  assert.ok(initial && replayWins(base, initial));
  assert.ok(proof && replayWins(game, proof));
  const edited = db.saveV6(a.id, game, first.id, randomUUID());
  const reverted = changeRule(game, edited.id, 'Снова по одной клетке за ход');
  assert.deepEqual(reverted?.rules, base.rules);
  const shared = db.publishV6(a, edited.id, randomUUID(), true)!;
  const publication = db.publishedV6(shared.id);
  assert.ok(publication?.allowCopy && replayWins(publication.game, proof));
  const copy = db.saveV6(b.id, { ...publication.game, revision: {
    ...publication.game.revision, parent: null, edit: 'copy',
  } }, null, randomUUID());
  assert.notEqual(copy.id, edited.id);
  assert.ok(db.withdraw(a.id, shared.id));
  const saved = db.v6Draft(b.id, copy.id);
  assert.ok(saved && !saved.parentId && replayWins(saved.game, proof));
});

test('Синонимы правки не поглощают отрицание, неизвестный порог и чужую просьбу', () => {
  for (const text of ['С каждым письмом облачко летит быстрее!', 'После каждого письма ускоряюсь',
    'Пусть каждое письмо ускоряет ветер']) {
    assert.equal(windMailRuleTarget('turn-windmail', text), 'turn-windmailfast');
  }
  for (const text of ['Ветер не дует быстрее после каждого письма', 'Быстрее после двух писем',
    'После каждого письма летим быстрее и открываем дверь', 'Без ускорения']) {
    assert.equal(windMailRuleTarget('turn-windmail', text), undefined);
  }
  assert.equal(windMailRuleTarget('turn-windmailfast', 'По одной клетке за ход и добавь поезд'), undefined);
});
