import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, initialSettings, decide } from '../src/server/strategy.ts';
import { configuredSpecProviders } from '../src/server/spec-provider.ts';

test('Новый стенд с разрешённым разбором механик предпочитает Creative даже для простой идеи', () => {
  const env = { VYDUM_SPEC_MODEL: 'on', GIGACHAT_MODEL: 'test', GIGACHAT_AUTH_KEY: 'test' };
  const mode = (e: NodeJS.ProcessEnv) => initialSettings(configuredSpecProviders(e).length > 0);
  assert.equal(decide(mode(env), 'Собираю ягоды', true).path, 'creative');
  assert.equal(mode({ ...env, LLM_PROVIDER: 'local' }).mode, 'auto');
  assert.equal(mode({ ...env, VYDUM_SPEC_MODEL: 'off' }).mode, 'auto');
  assert.equal(mode({}).mode, 'auto');
});

test('Явный выбор владельца сохраняется при включении модели', () => {
  for (const mode of ['economy', 'auto', 'creative']) {
    const saved = { ...defaults, mode, maxCalls: 1 };
    assert.deepEqual(initialSettings(true, saved), saved);
  }
});
