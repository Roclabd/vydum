import assert from 'node:assert/strict';
import test from 'node:test';
import { aiWorldUnderstanding, describeAiWorldForCritic } from '../src/server/ai-world/understanding.ts';
import { buildPairedGate } from '../src/server/ai-world/paired-gate.ts';
import type { AiWorld } from '../src/shared/ai-world/engine.ts';

const world = (): AiWorld => ({
  title: 'Не показывать заголовок', goal: 'Не обещать этот результат', hero: { name: 'Лиса', emoji: '🦊' },
  kinds: {
    star: { name: 'Звезда', emoji: '⭐', char: 's' },
    nut: { name: 'Орех', emoji: '🌰', char: 'n' },
    gate: { name: 'Ворота', emoji: '🔒', char: 'g' },
    open: { name: 'Открытые ворота', emoji: '🚪' },
    yard: { name: 'Сад', emoji: '🟩', char: 'z' },
  },
  ground: ['......z'], things: ['@ssnng.'],
  rules: [
    { when: 'touch star', if: [], do: ['alpha+1', 'remove it'] },
    { when: 'touch nut', if: [], do: ['beta+1', 'remove it'] },
    { when: 'auto', if: ['alpha>=2','beta>=2'], do: ['turn all gate open'], say: 'Не цитировать реплику' },
    { when: 'enter yard', if: ['any open'], do: ['win'] },
  ], main: 2,
});

test('critic sees distinct counters and exact rules, never narrative; proof requires a winning replay', () => {
  const w = world();
  const a = describeAiWorldForCritic(w, 'RRRRRR');
  assert.ok(a?.proof?.mainNecessary);
  assert.equal(a.proof.final.end, 'win');
  assert.deepEqual(a.zones[0].cells, [6]);
  assert.deepEqual(a.rules[2].checks, [
    { t: 'counter', v: 'alpha', op: '>=', n: 2 }, { t: 'counter', v: 'beta', op: '>=', n: 2 },
  ]);
  assert.equal(describeAiWorldForCritic(w, 'RRR')?.proof, undefined);
  assert.doesNotMatch(JSON.stringify(a), /Не показывать|Не обещать|Не цитировать/);
});

test('visible understanding names distinct resources, on/auto/touch/enter and outcomes without IDs', () => {
  const w = world();
  const lines = aiWorldUnderstanding(w);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /После хода.*не меньше 2 предметов «Звезда».*не меньше 2 предметов «Орех»/);
  assert.match(lines[1], /При входе.*победа/);
  assert.doesNotMatch(lines.join(' '), /alpha|beta|touch|gate/);
  w.rules[2] = { when: 'gate on yard', if: [], do: ['turn it open'] };
  w.rules[3] = { when: 'touch open', if: [], do: ['win'] };
  assert.match(aiWorldUnderstanding(w)[0], /Когда «Ворота» на участке «Сад»/);
  assert.match(aiWorldUnderstanding(w)[1], /При касании.*победа/);
  assert.deepEqual(describeAiWorldForCritic(w)?.rules[2].event, { t: 'on', k: 'gate', z: 'yard' });
});

test('fails closed on unsafe labels, unknown counter origin and first-match ambiguity', () => {
  const w = world();
  w.rules[0].do[0] = 'alpha=2';
  assert.deepEqual(aiWorldUnderstanding(w), []);
  const ordered = world();
  ordered.rules.splice(1,0,{when:'touch star',if:[],do:['lose']});
  assert.deepEqual(aiWorldUnderstanding(ordered), []);
  const bad = world();
  bad.kinds.gate.name = 'Мой номер телефона';
  assert.deepEqual(aiWorldUnderstanding(bad), []);
  assert.equal(describeAiWorldForCritic(bad), undefined);
});


test('paired gate explanation does not omit current occupancy or its inverse', () => {
  const idea = 'Мост открыт, только пока два камня стоят на двух плитах.';
  const recipe = { kind: 'paired_gate', hero: { name: 'Сова', emoji: '🦉' },
    cargo: { name: 'Камень', emoji: '🪨' }, plates: { name: 'Плита', emoji: '⬜' },
    gate: { name: 'Мост', emoji: '🌉' } };
  const result = buildPairedGate(recipe, idea, Date.now() + 1000);
  assert.ok(result.ok);
  const lines = aiWorldUnderstanding(result.world);
  assert.match(lines[0], /грузы одновременно.*Верхняя Плита.*Нижняя Плита/u);
  assert.match(lines[1], /хотя бы один из участков.*без груза/u);
  assert.match(lines[2], /победа/u);
});
