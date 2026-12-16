import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bench3Markdown, runBench3 } from '../src/server/world3d-bench.ts';
import { world3dIntent, type Intent3 } from '../src/shared/v6/world3d-gen/index.ts';

test('стенд 3D: локальный разбор понимает темы, честно отказывает, правки сохраняют карту и «оставь …»', () => {
  const r = runBench3();
  assert.deepEqual(r.intent.wrong, []);
  assert.equal(r.intent.unsupportedHonest, r.intent.unsupportedTotal);
  assert.equal(r.worlds.proven, r.worlds.built);
  assert.ok(r.worlds.minShapeDiff >= 5, 'темы различаются устройством, а не декорациями');
  for (const [theme, n] of Object.entries(r.worlds.routes)) assert.ok(n >= 8, `${theme}: ${n} маршрутов`);
  assert.deepEqual(r.edits.wrong, []);
  assert.equal(r.edits.geographyKept, r.edits.total);
  assert.equal(r.edits.parentKept, r.edits.total);
  assert.equal(r.edits.keepHonoured, r.edits.total);
  assert.match(bench3Markdown(r), /Тема понята: 18\/18/);
});

test('стенд 3D ловит порчу разборщика: подмену темы и молчаливую замену неподдерживаемого', () => {
  // Разборщик, который всё сводит к вулканам: стенд обязан это увидеть.
  const lazy = (t: string): Intent3 => { const i = world3dIntent(t); return i.outcome === 'clarify' ? i : { outcome: 'theme', theme: 'volcano' }; };
  const r = runBench3(lazy);
  assert.ok(r.intent.wrong.length >= 8);
  assert.equal(r.intent.unsupportedHonest, 0, 'молчаливая замена «копать» на вулканы — не честный отказ');
  assert.equal(r.worlds.minShapeDiff, 0, 'один мир на всё — различий нет');
  assert.match(bench3Markdown(r), /Ошибка: «Хочу копать норы» → volcano, ждали unsupported/);
});

test('разбор 3D: «плавать» — не лава, «над лавой» — вулканы', () => {
  assert.deepEqual(world3dIntent('Буду плавать под водой'), { outcome: 'theme', theme: 'dive' });
  assert.deepEqual(world3dIntent('Дракон летает над лавой'), { outcome: 'theme', theme: 'volcano' });
});
