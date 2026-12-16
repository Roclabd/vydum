import { generateSpace } from '../shared/space-gen.ts';
import type { SpaceModelProvider } from './space-model.ts';

type Behavior = 'structured' | 'repair' | 'substitute';
export function mockSpaceProvider(behavior: Behavior): SpaceModelProvider {
  return {
    name: 'mock-' + behavior,
    async complete({ text, seed, feedback, maxTokens }, signal) {
      signal.throwIfAborted();
      if (behavior === 'repair' && !feedback) return { json: '{"world":', tokens: 220 };
      const idea = behavior === 'substitute' ? 'Космическая станция с растениями' : text;
      const world = generateSpace(idea, seed, 'creative');
      const json = JSON.stringify({ world });
      // Мок моделирует отчёт об использовании, а не стоимость или токенизатор конкретного API.
      const tokens = 210 + Math.ceil(json.length / 3);
      if (tokens > maxTokens) return { json: '', tokens: maxTokens };
      return { json, tokens };
    },
  };
}
