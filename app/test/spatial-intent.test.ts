import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legacyLocalAiCoverage, localAiCoverage } from '../src/server/ai-world/local-coverage.ts';
import { starterCardGame } from '../src/shared/v6/starter-card-games.ts';
import { generateSpace } from '../src/shared/space-gen.ts';
import { requestsFlightDelivery, requestsThreeDimensions, spatialMismatch } from '../src/shared/spatial-intent.ts';

const real = generateSpace('Я лечу между парящими островами и развожу письма в 3D-игре', 1, 'auto')!;
const flat = starterCardGame('Почта по ветру')!.game;

test('asks for a 3D world, not a quoted title, 3D prop or a negated format', () => {
  for (const phrase of ['Сделай 3D-игру о почте', 'Хочу доставлять посылки в 3D.',
    'Собери трёхмерный мир', 'Пусть игра будет в формате ３Ｄ', 'В 3д я собираю звёзды']) {
    assert.equal(requestsThreeDimensions(phrase), true, phrase);
  }
  for (const phrase of ['Сделай игру «Почта в 3D».', 'Игра называется «Архипелаг 3D».',
    'Игра называется 3D-мир.', 'Собери 3D-модели кораблей.', 'Хочу 2D, не 3D.',
    'Не хочу, чтобы игра была в 3D.', 'Сделай игру без 3D.', 'Нарисуй мир. В 3D не надо.']) {
    assert.equal(requestsThreeDimensions(phrase), false, phrase);
  }
});

test('positive flight plus delivery must survive even without a dimension marker', () => {
  for (const phrase of ['Я летаю и доставляю книги между островами.',
    'Хочу лететь над рекой и отвезти письмо.', 'Лечу между облаками и развожу открытки.']) {
    assert.equal(requestsFlightDelivery(phrase), true, phrase);
    assert.equal(spatialMismatch(phrase), 'flight-delivery');
  }
  for (const phrase of ['Почта на летающих островах', 'Доставляю письма на летающие острова',
    'Не хочу летать, но развожу открытки пешком', 'Лечу и не развожу посылки',
    'Игра «Лечу и развожу открытки» про фонари', 'У летающих островов зажги фонари.']) {
    assert.equal(requestsFlightDelivery(phrase), false, phrase);
  }
});

test('actual spatial game preserves dimension and only meets actions it executes', () => {
  const phrase = 'Я лечу между парящими островами и развожу письма в 3D-игре';
  assert.ok(real);
  assert.equal(real.move, 'fly');
  assert.ok(real.jobs.includes('deliver'));
  assert.equal(spatialMismatch(phrase, real), undefined);
  assert.equal(spatialMismatch(phrase, {...real, move: 'walk'}), 'flight-delivery');
  assert.equal(spatialMismatch(phrase, {...real, jobs: ['explore']}), 'flight-delivery');
  assert.equal(spatialMismatch('Придумай 3D-мир', real), undefined);
});

test('server does not certify stock or a 3D-labelled tile board for a spatial request', () => {
  const draft = { game: flat, generated:{source:'card'}, localCoverage:'covered', proofTicks:9 };
  assert.equal(localAiCoverage('Почта по ветру', draft), 'covered');
  assert.equal(localAiCoverage('Сделай 3D-игру «Почта по ветру»', draft), 'unverified');
  assert.equal(localAiCoverage('Хочу лететь и доставлять посылки.', draft), 'unverified');
  assert.equal(legacyLocalAiCoverage('Развожу письма в 3D', draft), 'unverified');
  assert.equal(localAiCoverage('Доставляю письма в 3D', {game:{...flat,world:{...flat.world,dim:'3d'}}}), 'unverified');
  assert.equal(legacyLocalAiCoverage('Несу письмо в дом', draft), undefined);
  assert.equal(legacyLocalAiCoverage('Несу одно письмо в дом', draft), 'unverified');
  assert.equal(legacyLocalAiCoverage('Несу одну посылку в дом', draft), 'unverified');
});
