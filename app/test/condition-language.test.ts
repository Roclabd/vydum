import assert from 'node:assert/strict';
import test from 'node:test';
import {puzzleMatches, preferPuzzle} from '../src/shared/mechanics/puzzles.ts';
import {conditionIntent as composeCondition} from '../src/server/clarification.ts';
import {conditionIntent} from '../src/shared/mechanics/conditions.ts';

test('closed clauses allow synonyms and flexible order without dropping conditions',()=>{
  const examples = [
    ['Как только я найду 2 ключика, тогда дверь распахнётся','turn-keygate2'],
    ['Пока я не подберу три ключа, ворота не откроются','turn-keygate3'],
    ['Дверца откроется только после двух ключей','turn-keygate2'],
    ['Нужно отыскать один ключ, чтобы ворота открылись','turn-keygate1'],
    ['Короче, коробка сдвинется как только наступлю на кнопку на полу','turn-crateplate'],
    ['Пока не встану на плиту, ящик не поедет','turn-crateplate'],
    ['Сперва включу лампочку, потом игрушки подберу','turn-toylamp'],
    ['Игрушки нельзя взять, пока не зажгу фонарик','turn-toylamp'],
    ['Пока рельсы не починю, паровозик не тронется','turn-trainfix'],
    ['Как только восстановлю путь, тогда тронется поезд','turn-trainfix'],
  ];
  for (const [phrase,id] of examples) assert.deepEqual(conditionIntent(phrase),{mode:'play',id},phrase);
  for (const phrase of [
    'Пока я не найду три ключа и сапоги, ворота не откроются',
    'Ящик едет, пока держу кнопку',
    'Когда зажгу лампу или подберу фонарик, соберу игрушки',
    'Если я починю рельсы, поезд взлетит',
    'Починим рельсы и мост, тогда паровоз поедет',
    'Как только починю рельсы, пущу поезда',
    'Не открывай ворота, когда возьму два ключа',
    'Ящики толкать только когда наступлю на кнопку',
    'Коробка движется, только пока держу кнопку',
  ]) assert.notEqual(conditionIntent(phrase)?.mode,'play',phrase);
  assert.deepEqual(conditionIntent('Когда найду ключики, дверь откроется'),{mode:'choose',family:'keys',missing:'count'});
});

test('обычная форма не отдаёт полную просьбу про поезд и маяки 3D или песочнице',()=>{
  const examples = [
    ['Пока я не починю железную дорогу, поезд не поедет', 'turn-trainfix'],
    ['Как только восстановлю железную дорогу, поезд тронется', 'turn-trainfix'],
    ['Когда загорятся 4 маяка на островах, тогда там же построю домики', 'turn-beacon-build'],
  ];
  for (const [phrase,id] of examples) {
    assert.ok(puzzleMatches(phrase).some(p=>p.id===id&&preferPuzzle(p.id,phrase)),phrase);
    assert.deepEqual(composeCondition(phrase), {mode:'play',id},phrase);
  }
  assert.ok(!puzzleMatches('Плыву к островку с маяком и там строю башню').some(p=>p.id==='turn-beacon-build'));
});
