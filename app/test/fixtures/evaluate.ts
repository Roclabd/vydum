// Сверка результата разборщика со смысловым ожиданием фразы.
import { inventMix } from '../../src/shared/mix/index.ts';
import { defaultMeta } from '../../src/shared/stored.ts';
import type { PhraseCase } from './phrases-dev.ts';

export function evaluatePhrase(c: Pick<PhraseCase, 'text' | 'expect'>) {
  const r = inventMix(c.text);
  // При уточнении сравниваем с первым вариантом выбора: его покажут первым.
  const shown = r.fallback ? r.options[0] : r.game;
  const e = c.expect;
  const problems: string[] = [];
  if (e.hero !== undefined && (r.intent.hero ?? null) !== e.hero) problems.push('герой ' + (r.intent.hero ?? '—'));
  if (e.mode !== undefined && !([] as string[]).concat(e.mode).includes(shown.mode)) problems.push('режим ' + shown.mode);
  if (e.notMode && shown.mode === e.notMode) problems.push('запрещённый режим ' + shown.mode);
  if (e.law && shown.law !== e.law) problems.push('закон ' + shown.law);
  for (const p of e.has ?? []) if (!shown.properties.includes(p as never)) problems.push('нет ' + p);
  for (const p of e.missing ?? []) if (!r.missing.includes(p as never)) problems.push('не отмечено отсутствие ' + p);
  if (e.fallback !== undefined && r.fallback !== e.fallback) problems.push('уточнение ' + r.fallback);
  if (e.unsupported && !r.unsupported.length) problems.push('не отмечено неподдержанное');
  const title = defaultMeta(r.game, { heroPhrase: r.intent.heroPhrase }).title;
  if (e.title && title !== e.title) problems.push('название ' + title);
  return {
    ok: problems.length === 0, problems, title,
    got: { hero: r.intent.hero, mode: shown.mode, law: shown.law, properties: shown.properties, missing: r.missing, fallback: r.fallback, unsupported: r.unsupported, alternatives: r.alternatives },
    because: r.because,
  };
}
