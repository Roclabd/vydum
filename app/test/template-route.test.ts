// TIM-STUDIO-200 §3/§6: шаблоны на входе создания /api/v6/compose. Economy и полное совпадение в Auto собирают игру
// по шаблону без модели; creative шаблоны не подставляет; вопрос шаблона — только когда библиотека не справилась,
// ответ узнаётся по точному названию. Создание, повтор, правка, публикация и копия — через настоящий HTTP-вход.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy, type Settings } from '../src/server/strategy.ts';
import { mockModel } from '../src/shared/mechanics/mock-model.ts';
import type { SpecProvider } from '../src/shared/mechanics/strategy.ts';
import { answeredTemplate, lawOf } from '../src/server/templates.ts';
import { TEMPLATES } from '../src/shared/templates.ts';

const ICE_CAFE = 'Дракон готовит мороженое и относит гостям через замёрзший ручей';

let counted = 0;
const countingModel: SpecProvider = { id: 'mock-count', mock: true, complete: (req, signal) => { counted++; return mockModel.complete(req, signal); } };

async function serve(t: { after: (f: () => Promise<void>) => void }, settings: Partial<Settings>) {
  const sock = createServer();
  await new Promise<void>((r) => sock.listen(0, '127.0.0.1', r));
  const addr = sock.address();
  assert.ok(addr && typeof addr === 'object');
  await new Promise<void>((r) => sock.close(() => r()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const control = strategy({ ...defaults, ...settings });
  const store = openStore(':memory:');
  const before = process.env.VYDUM_V6;
  process.env.VYDUM_V6 = 'on';
  const app = createApp({ origin, store, dist: 'dist', strategy: control, ownerKey: randomUUID(), specModels: [countingModel] });
  await new Promise<void>((r) => app.listen(addr.port, '127.0.0.1', r));
  t.after(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    store.close();
    if (before) process.env.VYDUM_V6 = before;
    else delete process.env.VYDUM_V6;
  });
  let cookie = '';
  const post = async (path: string, body: object, key: string = randomUUID()) => {
    const r = await fetch(origin + '/api/' + path, {
      method: 'POST', body: JSON.stringify(body),
      headers: { origin, cookie, 'content-type': 'application/json', 'idempotency-key': key },
    });
    return { status: r.status, header: r.headers.get('X-Vydum-Strategy'), body: await r.json(), cookie: r.headers.get('set-cookie') };
  };
  cookie = (await post('session', { nickname: 'Добрый Енот 3' })).cookie!.split(';')[0];
  const last = async (n = 1) => {
    for (let i = 0; i < 100 && control.recent().length < n; i++) await new Promise((r) => setTimeout(r, 5));
    return control.recent().at(-1)!;
  };
  return { post, control, last };
}

test('economy: полное совпадение — игра по шаблону T006, без модели; повтор, правка, публикация и копия', async (t) => {
  counted = 0;
  const { post, last, control } = await serve(t, { mode: 'economy' });
  const key = randomUUID();
  const made = await post('v6/compose', { text: ICE_CAFE, seed: 7 }, key);
  assert.equal(made.status, 201);
  assert.equal(made.header, 'economy');
  assert.equal(made.body.templateId, 'T006');
  assert.equal(made.body.law, 0);
  assert.ok(made.body.proofTicks > 0);
  const row = await last(1);
  assert.deepEqual([row.entry, row.path, row.calls, row.ok, row.reason], ['compose', 'economy', 0, true, 'Шаблон выполняет просьбу целиком']);
  assert.deepEqual(row.pick, { template: 'T006', version: 1, seed: 7, law: 0, how: 'auto', reasons: [] });
  assert.equal(row.coverage?.full, true);
  assert.match(row.template!, /freeze/);
  assert.equal(row.plan?.check, 'solver');
  // Фразы ребёнка в журнале нет.
  assert.ok(!JSON.stringify(control.recent()).includes('мороженое'));
  // Повтор: тот же ключ — та же версия, без новой сборки.
  const again = await post('v6/compose', { text: ICE_CAFE, seed: 7 }, key);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, made.body.id);
  assert.equal((await last(2)).entry, 'replay');
  // Тот же seed с новым ключом — та же карта (сборка детерминирована).
  const twin = await post('v6/compose', { text: ICE_CAFE, seed: 7 });
  assert.equal(twin.status, 201);
  assert.notEqual(twin.body.id, made.body.id);
  assert.deepEqual(twin.body.game.map, made.body.game.map);
  // Правка шаблонной игры: закон 1 «лёд тает на солнце» добавляется словами, игра снова доказана.
  const edited = await post('v6/compose', { baseId: made.body.id, text: 'пусть лёд тает на солнце' });
  assert.equal(edited.status, 201);
  const er = await last(4);
  assert.equal(er.entry, 'compose-edit');
  assert.match(er.template!, /melt-in-sun/);
  assert.ok(er.plan?.diff);
  // Публикация с разрешением копии и копия опубликованной версии.
  const pub = await post('drafts/' + edited.body.id + '/publish', { allowCopy: true });
  assert.equal(pub.status, 200);
  const copy = await post('remix', { publication: pub.body.id });
  assert.equal(copy.status, 201);
  assert.deepEqual(copy.body.game.map, edited.body.game.map);
  assert.equal(copy.body.game.revision.edit, 'copy');
  assert.equal(counted, 0);
});

test('auto: шаблон выполняет просьбу целиком — модель не зовётся; creative — шаблон не подставляется', async (t) => {
  counted = 0;
  const auto = await serve(t, { mode: 'auto' });
  const made = await auto.post('v6/compose', { text: ICE_CAFE });
  assert.equal(made.status, 201);
  assert.equal(made.body.templateId, 'T006');
  assert.equal((await auto.last(1)).calls, 0);
  assert.equal(counted, 0);
  const creative = await serve(t, { mode: 'creative' });
  const own = await creative.post('v6/compose', { text: ICE_CAFE });
  assert.equal(own.status, 201);
  assert.equal(own.body.templateId, undefined);
  const row = await creative.last(1);
  assert.equal(row.pick, undefined);
  assert.equal(row.path, 'creative');
  assert.equal(counted, 1);
});

test('закон шаблона берётся из слов: «тает» / «не тает»; T022 собирается и доказывается', async (t) => {
  const { post, last } = await serve(t, { mode: 'economy' });
  const melt = await post('v6/compose', { text: 'Дракон строит ледяную дорожку, лёд тает на солнце' });
  assert.equal(melt.status, 201);
  assert.deepEqual([melt.body.templateId, melt.body.law], ['T022', 0]);
  assert.match((await last(1)).template!, /melt-in-sun/);
  const hold = await post('v6/compose', { text: 'Дракон строит ледяную дорожку, лёд не тает' });
  assert.equal(hold.status, 201);
  assert.deepEqual([hold.body.templateId, hold.body.law], ['T022', 1]);
  assert.doesNotMatch((await last(2)).template!, /melt-in-sun/);
});

test('законы и ответы: признаки закона и точное название шаблона', () => {
  assert.equal(lawOf('T006', 'лёд тает на солнце'), 1);
  assert.equal(lawOf('T006', 'лёд не тает'), 0);
  assert.equal(lawOf('T041', 'гоню стаю, ручей можно заморозить'), 1);
  assert.equal(lawOf('T041', 'гоню стаю в обход ручья'), 0);
  assert.equal(lawOf('T011', 'острова стоят на месте'), 1);
  for (const card of TEMPLATES.filter((c) => c.status === 'accepted')) {
    assert.equal(answeredTemplate(card.title), card.id);
    assert.equal(answeredTemplate('Дракон хочет ' + card.title.toLowerCase() + '!'), card.id);
  }
  // Кандидат и похожие слова не считаются ответом.
  assert.equal(answeredTemplate('Освободить рыбок переключением потоков'), null);
  assert.equal(answeredTemplate('Хочу доставить мороженое через речку'), null);
  assert.equal(answeredTemplate('Доставить мороженое через лёд', ['T022']), null);
});

test('ответ на вопрос шаблона собирает выбранный шаблон без модели', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, { mode: 'auto' });
  const made = await post('v6/compose', { text: 'Дракон хочет Ледяная дорожка в тени' });
  assert.equal(made.status, 201);
  assert.equal(made.body.templateId, 'T022');
  const row = await last(1);
  assert.deepEqual([row.pick?.how, row.reason, row.calls], ['answer', 'Ответ на вопрос шаблона', 0]);
  assert.equal(counted, 0);
});

test('библиотека не справилась, шаблон выполняет действие — один вопрос шаблона; ответ собирает игру', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, { mode: 'economy' });
  const asked = await post('v6/compose', { text: 'Хочу морозить речку' });
  assert.equal(asked.status, 200);
  assert.deepEqual(asked.body.clarify.templates, ['T022']);
  assert.deepEqual(asked.body.clarify.options, ['Ледяная дорожка в тени']);
  assert.equal(asked.body.clarify.question, 'Сделаем «Ледяная дорожка в тени»?');
  const row = await last(1);
  assert.equal(row.pick?.how, 'asked');
  assert.deepEqual(row.pick?.options, ['T022']);
  // Клиент присылает «Дракон хочет » + вариант.
  const answer = await post('v6/compose', { text: 'Дракон хочет ' + asked.body.clarify.options[0] });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.templateId, 'T022');
  assert.equal(counted, 0);
});

test('«отгоняет стаю через ручей» — T041 без вопроса: глагол из названия шаблона и ручей — его часть', async () => {
  const { pickTemplate } = await import('../src/shared/templates.ts');
  const p = pickTemplate('Дракон отгоняет стаю овечек к загону через ручей');
  assert.deepEqual([p.template, p.autoAccept], ['T041', true]);
  assert.equal(lawOf('T041', 'Дракон отгоняет стаю овечек к загону через ручей'), 0);
});
