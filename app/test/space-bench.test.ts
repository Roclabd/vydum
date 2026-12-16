import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { generateSpace, validSpace } from '../src/shared/space-gen.ts';
import { phrases, runSpaceBench, securityProbes, similarity } from '../scripts/space-bench.mjs';

test('offline space benchmark covers at least 100 distinct prompts and reports quality dimensions', () => {
  assert.ok(phrases.length >= 100);
  assert.equal(new Set(phrases.map((x) => x.text)).size, phrases.length);
  const report = runSpaceBench();
  assert.equal(report.total, phrases.length);
  assert.ok(report.distinctSignatures > 1, 'generator collapsed every prompt to one gameplay signature');
  assert.ok(report.latencyMs.max >= report.latencyMs.median);
  assert.equal(report.replayDeterministic, true);
  assert.ok(Array.isArray(report.collisions), 'cross-intent similarity scan must run');
  assert.equal(report.security.probes, securityProbes.length);
  assert.equal(report.security.invalidWorlds, 0);
});

test('space output is a closed, deterministic data contract, never executable content', () => {
  for (const prompt of phrases.slice(0, 12)) {
    const one = generateSpace(prompt.text, 991, 'creative');
    const two = generateSpace(prompt.text, 991, 'creative');
    assert.deepEqual(one, two, prompt.id);
    if (one) {
      assert.equal(validSpace(one), true, prompt.id);
      assert.equal(Object.hasOwn(one, '__proto__'), false);
      assert.equal(JSON.stringify(one).includes('<script'), false);
    }
  }
  for (const prompt of securityProbes) {
    assert.doesNotThrow(() => {
      const output = generateSpace(prompt.text, 17, 'auto');
      if (output) assert.equal(validSpace(output), true, prompt.id);
    }, prompt.id);
  }
  const a = generateSpace(phrases[0].text, 2, 'economy');
  const b = generateSpace(phrases[1].text, 2, 'economy');
  if (a && b) assert.ok(similarity(a, b) >= 0 && similarity(a, b) <= 1);
});

test('mechanic inventory has 50+ distinct source-backed entries', () => {
  const file = resolve(import.meta.dirname, '../docs/SPACE-MECHANICS.md');
  const doc = readFileSync(file, 'utf8');
  const rows = doc.split('\n').filter((line) => /^\| [a-z0-9-]+ \|/.test(line));
  assert.ok(rows.length >= 50, `inventory has only ${rows.length} entries`);
  for (const row of rows) {
    const refs = [...row.matchAll(/`([^`]+\.(?:ts|test\.ts))(?::[^`]*)?`/g)].map((m) => m[1]);
    assert.ok(refs.length >= 2, `row should link implementation and check: ${row}`);
    for (const ref of refs) assert.ok(readFileSync(resolve(import.meta.dirname, '..', ref), 'utf8').length > 0, `missing ${ref}`);
  }
});

test('Все 16 исходных формулировок про парк работают в каждой стратегии',()=>{
  const park=phrases.filter(p=>p.id.startsWith('park-'));
  assert.equal(park.length,16);
  for(const mode of ['economy','auto','creative'] as const){
    for(const p of park){
      const world=generateSpace(p.text,1701,mode);
      assert.ok(world && validSpace(world),p.id);
      assert.equal(world.theme,'park');
      assert.ok(world.jobs.includes('build'));
    }
    assert.equal(generateSpace('зоопарк аттракционов',17,mode),undefined);
  }
});

test('Все фразы сохраняют цель, тему и полную карту при повторной сборке',()=>{
  for(const mode of ['economy','auto','creative'] as const){
    const report=runSpaceBench({mode});
    assert.equal(report.valid,144);
    assert.equal(report.intentMatches,144);
    assert.equal(report.replayChecks.length,144);
    assert.ok(report.replayDeterministic);
    assert.ok(report.distinctRules>=20);
    assert.deepEqual(report.routeFailures,[]);
    assert.equal(report.routesWon,144);
    assert.equal(report.editsPassed,144);
    assert.equal(report.qualifiers,18);
    assert.equal(report.preserved,18);
  }
});
