// Стенд подбора шаблонов (TIM-STUDIO-200 §3.3) на неизменяемом наборе test/fixtures/requests-300-dev.json.
// Считает: верный выбор без вопроса, подмены (принят шаблон не из ожидаемых), вопросы, промахи по принятым T-ID.
// Набор не правится, строки не подгоняются. Вывод — только id запросов и шаблонов, без текстов.
import { readFileSync } from 'node:fs';
import { TEMPLATES, pickTemplate } from '../src/shared/templates.ts';

type Req = { id: string; group: string; text: string; expect: { response: string; templates?: string[] } };
const data = JSON.parse(readFileSync(new URL('../test/fixtures/requests-300-dev.json', import.meta.url), 'utf8')) as { requests: Req[] };
const accepted = new Set(TEMPLATES.filter((t) => t.status === 'accepted').map((t) => t.id as string));
let right = 0, wrong = 0, asked = 0, askedRight = 0, reachable = 0, missed: string[] = [], subs: string[] = [];
for (const r of data.requests) {
  const want = (r.expect.templates ?? []).filter((t) => accepted.has(t));
  if (want.length) reachable++;
  const p = pickTemplate(r.text);
  if (p.autoAccept) {
    if (want.includes(p.template!)) right++;
    else { wrong++; subs.push(r.id + '→' + p.template + ' (ждали ' + ((r.expect.templates ?? []).join('/') || r.expect.response) + ')'); }
  } else if (p.question) {
    asked++;
    if (p.question.options.some((o) => want.includes(o))) askedRight++;
  }
  if (want.length && !(p.autoAccept && want.includes(p.template!))) missed.push(r.id + ' ждали ' + want.join('/') + ', ' + (p.autoAccept ? 'принят ' + p.template : p.question ? 'вопрос ' + p.question.options.join('/') : 'нет'));
}
console.log('Принятых шаблонов:', accepted.size, '· запросов, где ожидается принятый шаблон:', reachable, 'из', data.requests.length);
console.log('Выбран верно без вопроса:', right, '· подмен (принят не тот):', wrong, '· вопросов:', asked, '(среди вариантов есть ожидаемый:', askedRight + ')');
console.log('Подмены:'); for (const s of subs) console.log('  ' + s);
console.log('Ожидаемый принятый шаблон не выбран сам:'); for (const m of missed) console.log('  ' + m);
