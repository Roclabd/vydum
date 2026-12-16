// TEMPLATES.md из реестра src/shared/templates.ts: карточки не расходятся с кодом. `node scripts/templates-md.ts`
// пишет файл; тест test/templates.test.ts сверяет, что файл свежий.
import { writeFileSync } from 'node:fs';
import { TEMPLATES, type TemplateCard } from '../src/shared/templates.ts';

const re = (r: RegExp) => '`' + r.source.replace(/^\(\?<!\[а-я\]\)\(\?:/, '').replace(/\)$/, '') + '`';

function card(t: TemplateCard): string {
  const head = `## ${t.id} · ${t.title} (v${t.version}, ${t.status === 'accepted' ? 'принят' : 'кандидат'})`;
  if (t.status !== 'accepted') return [head, '', `- Направление: ${t.family}; движок: ${t.engine}; M-ID: ${t.mids.join(', ')}`, `- Чего не хватает: ${t.missing}`, `- Пример: «${t.examples[0]}»`].join('\n');
  return [
    head, '',
    `- Направление: ${t.family}; движок: \`${t.engine}\`; M-ID: ${t.mids.join(', ')}`,
    `- ID движка: ${t.engineIds.map((x) => '`' + x + '`').join(', ')}`,
    `- Смыслы замысла: ${t.meanings.join(', ')}; правила: ${t.rules.join(', ') || '—'}; использует: ${t.uses.join(', ') || '—'}`,
    `- Определяющее: ${(t.requires ?? []).map((r) => r.id + ' ' + re(r.words)).join('; ') || '—'}; поглощает: ${t.absorbs.join(', ') || '—'}`,
    `- Глаголы шаблона: ${re(t.verbs)}; признаки: ${t.cues.map(re).join(', ')}`,
    `- Примеры: ${t.examples.map((e) => '«' + e + '»').join('; ')}`,
    `- Не этот шаблон: ${t.negatives.map((e) => '«' + e + '»').join('; ')}`,
    `- Роли и предметы: ${t.roles.join(', ')}`,
    `- Генератор: ${t.generator}; пределы: ${Object.entries(t.limits).map(([k, [a, b]]) => `${k} ${a}–${b}`).join(', ')}`,
    `- Первое действие: ${t.firstAction}`,
    `- Решения: (1) ${t.decisions[0]}; (2) ${t.decisions[1]}`,
    `- Финал: ${t.finale}. Повтор: ${t.replay}`,
    `- Законы: 0 — ${t.laws[0].title}; 1 — ${t.laws[1].title}`,
    `- Проверка: \`${t.check}\`, тест \`${t.test}\``,
  ].join('\n');
}

export function templatesMarkdown(): string {
  const ok = TEMPLATES.filter((t) => t.status === 'accepted').length;
  return [
    '# Карточки шаблонов «Выдума» (T001–T200)', '',
    '<!-- Файл создаётся командой `node scripts/templates-md.ts` из src/shared/templates.ts. Не править вручную. -->', '',
    `Принято: ${ok} из ${TEMPLATES.length} заведённых карточек. Подбор — \`pickTemplate\` (src/shared/templates.ts), сборка с доказательством проходимости — \`buildTemplate\` (src/server/templates.ts), стенд на 240 запросах — \`node scripts/templates-report.ts\`.`, '',
    'Подбор: (1) отсев шаблонов, которые используют запрещённое; (2) отсев невозможных — шаблон не выполняет ни одного названного действия и его глагол не назван; (3) ранг по покрытию действий, правил и признаков задачи. Потеря обязательного действия, правила, определяющей детали шаблона или неизвестный глагол запрещают автопринятие. Если шаблон выполняет названное действие, задаётся один вопрос (после ответа — без вопроса). Неизвестное действие прогулкой не подменяется.', '',
    ...TEMPLATES.map((t) => card(t) + '\n'),
  ].join('\n');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/templates-md.ts')) {
  writeFileSync(new URL('../TEMPLATES.md', import.meta.url), templatesMarkdown());
  console.log('TEMPLATES.md:', TEMPLATES.length, 'карточек');
}
