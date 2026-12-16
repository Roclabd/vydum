// O1 (защита 16.12), D-02: главная форма (/api/generate, invent) и фразы со стаей. Если разбор v1–v5 уводит в выбор
// посторонних игр, а сборщик механик узнаёт названное действие, игра собирается сборщиком (шаблоны, стратегия,
// доказательство). Отрицание («а не убегать») — запрет: шаблон отгона T041 не подставляется вместо «идти за мной».
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { defaults, strategy, type Settings } from '../src/server/strategy.ts';
import { mockModel } from '../src/shared/mechanics/mock-model.ts';
import type { SpecProvider } from '../src/shared/mechanics/strategy.ts';
import { pickTemplate } from '../src/shared/templates.ts';
import { specFromWords } from '../src/shared/mechanics/phrase.ts';
import { solveWalk } from '../src/shared/mechanics/solve.ts';

const FOLLOW = 'Овечки должны идти за мной, а не убегать';
const DRIVE = 'Хочу гнать стадо овец к загону, а они убегают от меня';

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

test('отрицание — запрет: «а не убегать» не подбирает отгон T041, «гнать … убегают» — подбирает', () => {
  const follow = pickTemplate(FOLLOW);
  assert.equal(follow.autoAccept, false);
  assert.ok(follow.rejected.some((r) => r.id === 'T041' && r.ids.includes('rule:drive')));
  assert.deepEqual(specFromWords(FOLLOW), { action: 'herd', rules: [] });
  // Перефразировка с отрицанием отгона: стая идёт за героем, правила отгона нет.
  assert.deepEqual(specFromWords('Овцы не убегают от меня, а идут за мной'), { action: 'herd', rules: [] });
  const drive = pickTemplate(DRIVE);
  assert.equal(drive.template, 'T041');
  assert.equal(drive.autoAccept, true);
  // Конфликт запрета и шаблона: «не готовит» не подбирает кафе T006.
  assert.ok(pickTemplate('Дракон не готовит, а гонит овечек в загон').candidates.every((c) => c.id !== 'T006'));
});

for (const mode of ['economy', 'auto'] as const) test(mode + ': главная форма — «овечки идут за мной» открывает стаю за героем, не отгон', async (t) => {
  counted = 0;
  const { post, last, control } = await serve(t, { mode });
  const key = randomUUID();
  const made = await post('generate', { kind: 'invent', text: FOLLOW }, key);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.game.version, 6);
  assert.equal(made.body.templateId, undefined);
  assert.equal(made.body.action, 'herd');
  assert.ok(made.body.proofTicks > 0);
  const kinds = made.body.game.world.objects.map((o: { kind: string }) => o.kind);
  assert.ok(made.body.game.rules.some((r: { id: string }) => /herd|follow/.test(r.id)) || kinds.some((k: string) => /baby|flock/.test(k)), 'стая за героем');
  assert.ok(!JSON.stringify(made.body.game.rules).includes('drive'), 'не отгон');
  // Успех — по событию игры: решатель доводит всех домой.
  assert.ok(solveWalk(made.body.game), 'игра проходима');
  const row = await last(1);
  assert.equal(row.entry, 'generate');
  assert.equal(row.ok, true);
  assert.equal(row.via?.entry, 'compose');
  // Economy — только библиотека. Auto: «идти» не знает ни один движок — пробел покрытия, модель зовётся один раз;
  // мок действие не узнаёт, и игра собирается резервом по библиотеке (замысел сохранён).
  if (mode === 'economy') assert.deepEqual([row.calls, row.via?.path], [0, 'economy']);
  else { assert.deepEqual([row.calls, row.via?.path], [1, 'fallback']); assert.match(row.via!.reason, /не узнала действие/); }
  assert.match(row.template!, /herd/);
  assert.ok(!JSON.stringify(control.recent()).includes('овечк'.toLowerCase()) && !JSON.stringify(control.recent()).includes('Овечки'));
  // Повтор того же запроса — та же версия.
  const again = await post('generate', { kind: 'invent', text: FOLLOW }, key);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, made.body.id);
  // Правка игры из главной формы — общим входом правки сборщика.
  const edited = await post('v6/compose', { baseId: made.body.id, text: 'пусть ручей замерзает' });
  assert.ok([201, 200, 422].includes(edited.status));
  assert.equal(counted, mode === 'economy' ? 0 : 1);
});

test('economy: главная форма — «гнать к загону» собирает шаблон T041 (отгон); прочее не трогается', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, { mode: 'economy' });
  const made = await post('generate', { kind: 'invent', text: DRIVE });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.templateId, 'T041');
  const row = await last(1);
  assert.match(row.template!, /drive/);
  assert.equal(row.pick?.template, 'T041');
  assert.equal(row.via?.reason, 'Шаблон выполняет просьбу целиком');
  // Фраза без действия сборщика остаётся прежним выбором из двух игр.
  const other = await post('generate', { kind: 'invent', text: 'Хочу игру про кота' });
  assert.notEqual(other.body.game?.version, 6);
  assert.equal(counted, 0);
});

test('creative: главная форма идёт в творческий путь сборщика (мок модели)', async (t) => {
  counted = 0;
  const { post, last } = await serve(t, { mode: 'creative' });
  const made = await post('generate', { kind: 'invent', text: FOLLOW });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.action, 'herd');
  assert.ok(!JSON.stringify(made.body.game.rules).includes('drive'));
  const row = await last(1);
  assert.equal(row.mode, 'creative');
  assert.deepEqual([row.calls, row.via?.path], [1, 'fallback']);
  assert.equal(counted, 1);
});

// O1: «остров» в фразе не должен уводить главную форму в вопрос студии «искать малыша или строить?», если сборщик
// узнал действие: путь A (кафе с заморозкой) и D5 (мост из льдин) собираются и доказываются, в economy без модели.
test('главная форма: путь A и D5 с «островом» собирают игру механик, а не вопрос про остров (все режимы)', async (t) => {
  const A = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
  const D5 = 'Складываю льдины дорожкой через речку, чтобы дойти до острова';
  for (const mode of ['economy', 'auto', 'creative'] as const) {
    counted = 0;
    const { post } = await serve(t, { mode });
    for (const [text, title] of [[A, 'Кафе дракона на островах'], [D5, 'Ледяной мост']] as const) {
      const made = await post('generate', { kind: 'invent', text });
      assert.equal(made.status, 201, mode + ': ' + JSON.stringify(made.body).slice(0, 160));
      assert.equal(made.body.game.revision.engine, 'v6.1');
      assert.equal(made.body.game.presentation.title, title);
      assert.ok(made.body.proofTicks > 0, 'есть доказанное решение');
    }
    if (mode === 'economy') assert.equal(counted, 0, 'economy не обращается к модели');
  }
});
