// Подсчёт по набору STUDIO-50: точное выполнение, уточнение, честная замена, ошибочная подмена (п. 5 ТЗ).
import { readFileSync } from 'node:fs';
import { studioIntent, type StudioIntent } from '../../src/shared/v6/intent.ts';

export interface StudioPhrase {
  id: number; group: string; pair?: number; text: string; forbidden: string[];
  expect: { outcome: 'exact'; mechanic: string } | { outcome: 'clarify'; options: string[] } | { outcome: 'replace'; word: string };
}
export type Verdict = 'точно' | 'уточнение' | 'честная замена' | 'ошибочная подмена';
export interface Row { p: StudioPhrase; got: StudioIntent; verdict: Verdict; ok: boolean; forbiddenOk: boolean; shown: string }

export const loadPhrases = (file: string): StudioPhrase[] =>
  JSON.parse(readFileSync(new URL('./' + file, import.meta.url), 'utf8')).phrases;
export const loadStudio50 = (): StudioPhrase[] => loadPhrases('phrases-studio50.json');

export function scoreOne(p: StudioPhrase): Row {
  const got = studioIntent(p.text);
  const shown = got.outcome === 'exact' ? got.mechanic : got.outcome === 'clarify' ? got.options.map((o) => o.key).join(' / ') : got.word + ' → ' + got.options.join(', ');
  let verdict: Verdict;
  if (got.outcome === 'clarify') verdict = 'уточнение';
  else if (got.outcome === 'replace') verdict = 'честная замена';
  else verdict = p.expect.outcome === 'exact' && got.mechanic === p.expect.mechanic ? 'точно' : 'ошибочная подмена';
  const e = p.expect;
  const ok = e.outcome === 'exact' ? verdict === 'точно'
    : e.outcome === 'clarify' ? got.outcome === 'clarify'
    : got.outcome === 'replace';
  const forbiddenOk = [...p.forbidden].sort().join() === [...got.forbidden].filter((f) => f !== 'darkness' && f !== 'falling').sort().join();
  return { p, got, verdict, ok, forbiddenOk, shown };
}

export function scoreAll(list = loadStudio50()) {
  const rows = list.map(scoreOne);
  const count = (v: Verdict) => rows.filter((r) => r.verdict === v).length;
  // Пары: «тот же герой» — разные механики получились у обеих; «одна механика» — обе фразы дали ожидаемую.
  const pairs = new Map<number, Row[]>();
  for (const r of rows) if (r.p.pair) pairs.set(r.p.pair, [...(pairs.get(r.p.pair) ?? []), r]);
  const pairOk = [...pairs.values()].filter((ps) => ps.every((r) => r.ok)).length;
  return {
    rows, ok: rows.filter((r) => r.ok).length, total: rows.length,
    exact: count('точно'), clarify: count('уточнение'), replace: count('честная замена'), wrong: count('ошибочная подмена'),
    forbidden: rows.filter((r) => r.p.forbidden.length && r.forbiddenOk).length, forbiddenTotal: rows.filter((r) => r.p.forbidden.length).length,
    falseForbidden: rows.filter((r) => !r.p.forbidden.length && r.got.forbidden.length).length,
    pairOk, pairs: pairs.size,
  };
}
