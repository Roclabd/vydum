import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, safeV6 } from '../src/server/db.ts';
import { safeText } from '../src/server/moderation.ts';
import { boardMove, rendererFor, startBoard } from '../src/shared/v6/board.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';
import { GENERATED_CARDS, generatedCardFor, isGeneratedCard } from '../src/shared/v6/generated-cards.ts';
import { generatedPlanFitsIdea } from '../src/shared/v6/generated-plan.ts';

const play = (game: GameV6, cells: number[]) =>
  cells.reduce((board, cell) => boardMove(board, cell), startBoard(game)).state;

// Путь написан отдельно от решателя. Включает выбор порядка для независимых
// ходов и все обязательные клетки: повтор любой другой не восполняет пропуск.
const paths = {
  'cat-tracks': [5, 1, 3, 7],
  'robot-bridge': [4, 6, 2, 7],
  'cloud-garden': [1, 8, 6],
  'fox-melody': [5, 3, 1, 7],
  'dragon-islands': [5, 1, 8, 3, 7, 4],
};

test('Карточки: уникальные подписи, без перехвата правок текста и свободных фраз', () => {
  assert.equal(GENERATED_CARDS.length, 5);
  assert.equal(new Set(GENERATED_CARDS.map(c => c.id)).size, 5);
  for (const card of GENERATED_CARDS) {
    assert.ok(isGeneratedCard(card.text));
    assert.equal(generatedCardFor('  ' + card.text.toUpperCase() + ' ')?.id, card.id);
    assert.equal(generatedCardFor(card.text + ' Но только ночью.'), undefined);
  }
  assert.equal(isGeneratedCard(GENERATED_CARDS[0].text.replace('три', 'два')), false);
  assert.equal(isGeneratedCard(GENERATED_CARDS[1].text.replace('соберу', 'не соберу')), false);
  assert.equal(generatedCardFor('Я робот и хочу построить мост между планетами.'), undefined);
});

for (const card of GENERATED_CARDS) test(card.title + ': условие, победа, игра друга после отзыва оригинала', t => {
  const match = generatedCardFor(card.text);
  assert.ok(match);
  const { game, plan, proof } = match.compiled;
  assert.equal(game.presentation.title, card.title);
  assert.equal(rendererFor(game), 'tap');
  assert.ok(safeV6(game) && safeText(card.text) && match.kept.every(safeText));
  assert.ok(generatedPlanFitsIdea(plan, card.text));
  const path = paths[card.id];
  assert.equal(play(game, path).won, true);
  assert.equal(play(game, proof.certificate.trajectory.map(m => m.cell)).won, true);
  for (const cell of path) {
    const incomplete = path.filter(c => c !== cell);
    const failed = play(game, [...incomplete, ...incomplete]);
    assert.ok(!failed.won && !failed.error);
  }
  assert.equal(proof.witnesses.length, plan.rules.flatMap(r => r.if).length);
  for (const { cell, blocked, allowed } of proof.witnesses) {
    const kindAfter = (moves: number[]) => play(game, moves).objects.find(o =>
      o.kind !== 'hero' && o.y * game.world.w + o.x === cell)?.kind;
    assert.equal(kindAfter(blocked), kindAfter([]));
    assert.notEqual(kindAfter(allowed), kindAfter([]));
  }

  const store = openStore(':memory:');
  t.after(() => store.close());
  const a = store.createSession('Мягкий Кот', 60_000).session;
  const b = store.createSession('Лесной Ёж', 60_000).session;
  const own = store.saveV6(a.id, game, null, 'me');
  const sent = store.publishV6(a, own.id, 'publish', true);
  assert.ok(sent && store.feed([], true).some(i => i.id === sent.id));
  const shared = store.publishedV6(sent.id);
  assert.ok(shared?.allowCopy && play(shared.game, path).won);
  const copy = store.saveV6(b.id, { ...shared.game, revision: { ...shared.game.revision, edit: 'copy' } }, null, 'friend');
  assert.notEqual(copy.id, own.id);
  assert.ok(store.withdraw(a.id, sent.id));
  assert.equal(store.publishedV6(sent.id), undefined);
  const saved = store.v6Draft(b.id, copy.id);
  assert.ok(saved && !saved.parentId && play(saved.game, path).won);
});
