import { createSpaceModel } from '../src/server/space-model.ts';
import { mockSpaceProvider } from '../src/server/space-model-mock.ts';
import { validSpace } from '../src/shared/space-gen.ts';
import type { Job, Theme } from '../src/shared/space.ts';

const cases: Array<{ text: string; theme: Theme; jobs: Job[] }> = [
  { text: 'Хочу летать на драконе и разносить почту в городе на облаках', theme: 'cloud', jobs: ['deliver'] },
  { text: 'Я маленький муравей в огромной квартире, ищу сахар', theme: 'flat', jobs: ['collect'] },
  { text: 'Хочу подводный город, где я спасаю потерявшихся рыбок', theme: 'reef', jobs: ['rescue'] },
  { text: 'Я управляю космической станцией и выращиваю растения', theme: 'orbit', jobs: ['grow'] },
  { text: 'Хочу парк аттракционов, который я сам строю', theme: 'park', jobs: ['build'] },
  { text: 'Я кот, который ночью исследует огромный супермаркет', theme: 'market', jobs: ['explore'] },
  { text: 'Хочу кафе на летающих островах и доставлять мороженое драконам', theme: 'cloud', jobs: ['deliver', 'cook'] },
  { text: 'Дракон ест мороженое и замораживает воду', theme: 'ice', jobs: ['freeze'] },
];

export async function runSpaceModelBench() {
  const providers = (['structured', 'repair', 'substitute'] as const).map(mockSpaceProvider);
  return Promise.all(providers.map(async (provider) => {
    const planner = createSpaceModel(provider);
    const rows = await Promise.all(cases.map(async ({ text, theme, jobs }, index) => {
      const started = performance.now();
      const { world, source, stats } = await planner.plan(text, 17 + index, 'creative');
      return {
        valid: Boolean(world && validSpace(world)), source,
        match: Boolean(world && world.theme === theme && jobs.every((job) => world.jobs.includes(job))),
        calls: stats.calls, tokens: stats.tokens, ms: Math.round(performance.now() - started),
      };
    }));
    return {
      provider: provider.name, prompts: rows.length,
      accepted: rows.filter((row) => row.source === 'model').length,
      fallback: rows.filter((row) => row.source === 'local').length,
      valid: rows.filter((row) => row.valid).length,
      intentMatches: rows.filter((row) => row.match).length,
      requests: rows.reduce((sum, row) => sum + row.calls, 0),
      mockTokens: rows.reduce((sum, row) => sum + row.tokens, 0),
      elapsedMs: rows.reduce((peak, row) => Math.max(peak, row.ms), 0),
    };
  }));
}

if (import.meta.main) console.table(await runSpaceModelBench());
