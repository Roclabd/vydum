// Version 4 (взаимодействия act1) на сервере и разбор по смыслу. Живые API не вызываются.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ACT_LAWS, createAct, editActLaw, openAct, validateAct } from '../src/shared/act/index.ts';
import { inventAny } from '../src/shared/act/intent.ts';
import { parseStored, defaultActMeta } from '../src/shared/stored.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { playableStored } from '../src/server/moderation.ts';
import { compatibleGenerator, type Generator } from '../src/server/generator.ts';
import { HttpError } from '../src/server/errors.ts';
import type { ActPlan } from '../src/shared/act/index.ts';

async function fixture(root: string, options: { mix?: boolean; generator?: Generator; reserve?: Generator; localFallback?: boolean; planTimeout?: number; generationTimeout?: number } = {}) {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist', ...options });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  let closed = false;
  return {
    async stop() {
      if (closed) return;
      await new Promise<void>(resolve => app.close(() => resolve()));
      store.close();
      closed = true;
    },
    async request(path: string, init: { token?: string; key?: string; body?: object; method?: string } = {}) {
      const response = await fetch(origin + '/api' + path, {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        body: init.body && JSON.stringify(init.body),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': init.key ?? randomUUID(),
          Origin: origin,
          ...(init.token && { Cookie: init.token }),
        },
      });
      return { status: response.status, body: await response.json() };
    },
    async login(nickname: string) {
      const response = await fetch(origin + '/api/session', {
        method: 'POST', body: JSON.stringify({ nickname }),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin },
      });
      assert.equal(response.status, 201);
      return (response.headers.get('set-cookie') ?? '').split(';')[0];
    },
  };
}

const core = (g: Record<string, unknown>) => validateAct({ version: g.version, hero: g.hero, mode: g.mode, act: g.act, law: g.law, levelId: g.levelId });

test('v4: строгий разбор хранимой записи', () => {
  const game = createAct({ hero: 'hamster', mode: 'walk', act: 'sleep', law: 'step' });
  const record = { ...game, ...defaultActMeta(game) };
  assert.deepEqual(parseStored(record), record);
  assert.deepEqual(playableStored(record), record);
  assert.equal(record.title, 'Хомяк: Не разбуди');
  assert.equal(parseStored({ ...record, extra: 1 }), undefined);
  assert.equal(parseStored({ ...record, version: 2 }), undefined);
  assert.equal(parseStored({ ...record, version: 3 }), undefined);
  assert.equal(parseStored({ ...record, act: 'carry' }), undefined, 'поле другого взаимодействия');
  assert.equal(parseStored({ ...record, missing: ['key'] }), undefined, 'missing у act1 не бывает');
  assert.equal(parseStored({ ...record, levelId: 'mix1-walk-portal-key-4' }), undefined);
  assert.equal(playableStored({ ...record, title: 'Пиши в телеграм' }), undefined, 'фильтр текстов');
});

test('v4: полный цикл — фраза, правка закона, другой уровень, публикация, второй контекст, перезапуск', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v4-'));
  let server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const author = await server.login('Тихий Хомяк 1');
  const reader = await server.login('Сонная Сова 8');
  assert.deepEqual((await server.request('/session', { token: author })).body.versions, [1, 2, 4]);

  const key = randomUUID();
  const generation = { body: { kind: 'invent', text: 'Хомяк спит, а лиса должна пройти на цыпочках' }, token: author, key };
  const draft = await server.request('/generate', generation);
  assert.equal(draft.status, 201);
  const game = draft.body.game;
  assert.equal(game.version, 4);
  assert.equal(game.act, 'sleep', '«спит» — это «не разбудить», а не пчела');
  assert.equal(game.hero, 'hamster');
  assert.ok(game.because.some((b: { word: string; part: string }) => b.word === 'спит' && b.part === 'action'));
  assert.equal(game.source, 'local');
  assert.equal((await server.request('/generate', generation)).body.id, draft.body.id, 'повтор клика — тот же черновик');

  const path = '/drafts/' + draft.body.id;
  assert.equal((await server.request(path, { token: reader })).status, 404);
  const lawEdit = await server.request(path, { token: author, body: { change: 'law' } });
  assert.equal(lawEdit.status, 200);
  assert.equal(lawEdit.body.game.levelId, game.levelId, 'то же поле');
  assert.notEqual(lawEdit.body.game.law, game.law);
  assert.equal(lawEdit.body.game.title, game.title);
  assert.deepEqual(lawEdit.body.game.because, game.because, 'основания сохранены');
  const levelEdit = await server.request(path, { token: author, body: { change: 'level' } });
  assert.equal(levelEdit.status, 200);
  assert.notEqual(levelEdit.body.game.levelId, game.levelId);
  assert.equal(levelEdit.body.game.act, 'sleep');
  assert.equal(levelEdit.body.game.law, game.law);
  assert.equal((await server.request(path, { token: author, body: { change: 'goal' } })).status, 422);

  const published = await server.request('/drafts/' + lawEdit.body.id + '/publish', { body: {}, token: author });
  assert.equal(published.status, 200);
  const url = '/published/' + published.body.id;
  const anonymous = await server.request(url);
  assert.equal(anonymous.status, 200);
  assert.deepEqual(anonymous.body.game, lawEdit.body.game);

  // Старые клиенты не получают v4 в списках: без v — только v1, ?v=2 — v1 и v2.
  assert.equal((await server.request('/feed')).body.games.length, 0);
  assert.equal((await server.request('/feed?v=2')).body.games.length, 0);
  const feed = await server.request('/feed?v=4');
  assert.equal(feed.body.games.length, 1);
  assert.deepEqual(Object.keys(feed.body.games[0]).sort(), ['act', 'author', 'hero', 'id', 'mode', 'publishedAt', 'title', 'version']);
  assert.equal((await server.request('/drafts?v=2', { token: author })).body.drafts.length, 0);
  assert.equal((await server.request('/drafts?v=4', { token: author })).body.drafts.length, 3);

  await server.stop();
  server = await fixture(dir);
  const reopened = await server.request(url, { token: reader });
  assert.deepEqual(reopened.body.game, lawEdit.body.game, 'после перезапуска та же игра');
  const session = openAct(core(reopened.body.game));
  let state = session.start;
  for (const action of session.solution) state = session.step(state, action).state;
  assert.ok(session.won(state), 'второй игрок проходит эталонным путём');
  assert.equal((await server.request(url, { method: 'DELETE', token: author })).status, 200);
  assert.equal((await server.request(url)).status, 404);
});

test('v4: неподдержанное слово — выбор из двух вариантов, затем выбранный план', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v4u-'));
  const server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await server.login('Весёлая Рыбка 2');
  const answer = await server.request('/generate', { token, body: { kind: 'invent', text: 'Кот поёт песню на сцене' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.reason, 'unsupported');
  assert.equal(answer.body.inventChoices.length, 2);
  assert.equal(answer.body.unsupported[0].word, 'поёт');
  assert.ok(answer.body.because.some((b: { part: string }) => b.part === 'unsupported'));
  const choice = answer.body.inventChoices.find((o: { family: string }) => o.family === 'act');
  assert.ok(choice);
  const made = await server.request('/generate', { token, body: { kind: 'act-plan', plan: choice.plan } });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.version, 4);
  assert.equal(made.body.game.act, choice.plan.act);
  const mixChoice = answer.body.inventChoices.find((o: { family: string }) => o.family === 'mix');
  assert.equal((await server.request('/generate', { token, body: { kind: 'mix-plan', plan: mixChoice.plan } })).status, 201);
  const bad = await server.request('/generate', { token, body: { kind: 'act-plan', plan: { ...choice.plan, act: 'teleport' } } });
  assert.equal(bad.status, 422);
  const extra = await server.request('/generate', { token, body: { kind: 'act-plan', plan: { ...choice.plan, levelId: 'act1-sleep-walk-234' } } });
  assert.equal(extra.status, 422, 'levelId назначает сервер');
  const guest = await server.login('Мятный Енот 4');
  const music = await server.request('/generate', { token:guest, body: { kind: 'invent', text: 'Хочу оркестр с мороженым' } });
  assert.equal(music.body.unsupported[0].word, 'оркестр');
  assert.equal(music.body.inventChoices.length, 2);
  const unknown = await server.request('/generate', { token:guest, body: { kind: 'invent', text: 'Хочу приключение' } });
  assert.equal(new Set(unknown.body.inventChoices.map((o:{title:string})=>o.title)).size,2);
  const noHero = await server.request('/generate', { token, body: { kind: 'invent', text: 'надо спасти щенка' } });
  assert.equal(noHero.status, 200);
  assert.equal(noHero.body.reason, 'hero');
  assert.equal((await server.request('/generate', { token, body: { kind: 'invent', text: 'Кот пиши мне в телеграм' } })).status, 422);
});

test('v4: VYDUM_MIX=off выключает и новые игры v4', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v4off-'));
  const server = await fixture(dir, { mix: false });
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await server.login('Ясный Филин 3');
  assert.equal((await server.request('/generate', { token, body: { kind: 'invent', text: 'Кот кидает снежки' } })).status, 422);
  assert.equal((await server.request('/generate', { token, body: { kind: 'act-plan', plan: { hero: 'cat', mode: 'walk', act: 'throw', law: 'step' } } })).status, 422);
});

/** Слово ребёнка → своё взаимодействие (подмены из night/ACTIONS.md). */
const MEANING: [string, string][] = [
  ['Хомяк спит, а лиса должна пройти на цыпочках', 'sleep'],
  ['Привидение боится света и хочет выключить все лампы в замке', 'light'],
  ['Лягушка скачет по кувшинкам через одну, чтобы не утонуть', 'bridge'],
  ['Кот стреляет из пушки по звёздам', 'throw'],
  ['Котёнок несёт рыбку маме', 'carry'],
  ['Пингвин спасает утят и ведёт их домой', 'follow'],
  ['Робот нажимает кнопку и открывает дверь', 'lever'],
  ['Дракон превратился в мышку и пролез в щель', 'shape'],
  ['Лиса раскрашивает сад радугой', 'paint'],
  ['Пингвин плывёт по течению к острову', 'swim'],
  ['Лиса прячется от сторожа в кустах', 'hide'],
  ['Кролик сажает морковку на грядке и ждёт, когда вырастет', 'plant'],
  ['Робот убирает игрушки по коробкам', 'sort'],
  ['Кот раскладывает носки по цветам', 'sort'],
  ['помоги дракону прибраться в комнате', 'sort'],
  ['Хомяк летит на воздушном шаре над речкой', 'fly'],
];

test('смысл: каждое слово выбирает своё взаимодействие и объясняет его', () => {
  for (const [text, act] of MEANING) {
    const r = inventAny(text);
    assert.equal(r.kind, 'act', text);
    if (r.kind !== 'act') continue;
    assert.equal(r.game.act, act, text);
    assert.ok(r.because.some((b) => b.part === 'action'), text + ': есть связь слово → действие');
    assert.ok(r.options.length >= 1, text + ': есть варианты');
    const session = openAct(r.game);
    let s = session.start;
    for (const a of session.solution) s = session.step(s, a).state;
    assert.ok(session.won(s), text);
  }
});

test('смысл: движение и закон из фразы, проигравшая сторона не теряется молча', () => {
  const frog = inventAny('Лягушка скачет по кувшинкам через одну, чтобы не утонуть');
  assert.ok(frog.kind === 'act' && frog.game.mode === 'walk' && frog.game.law === ACT_LAWS.walk[1], 'через одну — прыжок');
  const penguin = inventAny('Пингвин спасает утят и ведёт их домой');
  assert.ok(penguin.kind === 'act' && penguin.game.mode === 'slide', 'пингвин скользит');
  const robot = inventAny('Робот-уборщик тащит тяжёлую коробку к двери, но там спит хомяк');
  assert.equal(robot.kind, 'mix', 'тащит коробку — сильнее');
  assert.ok(robot.because.some((b) => b.word === 'спит' && b.part === 'missing'), '«спит» честно не вошло, а не стало пчёлкой');
  assert.ok(!robot.because.some((b) => b.word === 'спит' && b.part === 'condition'));
  assert.ok(robot.options.some((o) => o.family === 'act' && o.plan.act === 'sleep'), 'игра «Не разбуди» предложена');
  const garden = inventAny('Единорог выращивает радужный сад до самого неба');
  assert.ok(garden.kind === 'mix' && garden.invention.game.mode === 'flood', 'выращивает — это «Сад»');
  assert.ok(garden.because.some((b) => b.word === 'радужный' && b.part === 'missing'), '«радужный» не потерян молча');
  assert.ok(garden.options.some((o) => o.family === 'act' && o.plan.act === 'paint'), '«Раскраска» предложена');
  const boomerang = inventAny('Лягушка кидает бумеранг влево');
  assert.ok(boomerang.kind === 'mix' && boomerang.invention.game.mode === 'boomerang', 'бумеранг остаётся бумерангом');
  const snow = inventAny('Зайчик кидает снежки');
  assert.ok(snow.kind === 'act' && snow.game.act === 'throw');
  const dragon = inventAny('Ленивый дракон тушит деревню, но боится намочить пчёл');
  assert.ok(dragon.kind === 'mix' && dragon.invention.game.mode === 'rain', 'старые замыслы mix не сломаны');
  assert.deepEqual(inventAny('Кот плавает в море').kind, 'act', '«плавать» теперь своя игра «Течение»');
  assert.deepEqual(inventAny('Кот поёт песню').kind, 'unsupported');
  const fight = inventAny('Рыцарь дерётся мечом');
  assert.equal(fight.kind, 'unsupported');
  if (fight.kind === 'unsupported') assert.equal(fight.options.length, 2);
  const neg = inventAny('Кот не кидает снежки, а прыгает');
  assert.ok(neg.kind !== 'act' || neg.game.act !== 'throw', 'отрицание отменяет бросок');
});

test('смысл: «Придумай иначе» меняет поле, но не замысел; повтор устойчив', () => {
  const text = 'Котёнок несёт рыбку маме';
  const a = inventAny(text, 0), b = inventAny(text, 1);
  assert.ok(a.kind === 'act' && b.kind === 'act');
  if (a.kind !== 'act' || b.kind !== 'act') return;
  assert.equal(a.game.act, b.game.act);
  assert.notEqual(a.game.levelId, b.game.levelId);
  assert.deepEqual(inventAny(text, 0), a);
  assert.equal(editActLaw(a.game).levelId, a.game.levelId);
});

/** Контрольные наборы написаны субагентом без доступа к словарю. Порог ловит регрессии, итог пишется честно. */
function controlRun(t: { diagnostic(msg: string): void }, file: string) {
  const { phrases } = JSON.parse(readFileSync(new URL('./fixtures/' + file, import.meta.url), 'utf8')) as {
    phrases: { text: string; expect: { kind: string; act?: string; noHero?: boolean } }[];
  };
  let ok = 0;
  for (const p of phrases) {
    const r = inventAny(p.text);
    const pass = p.expect.kind === 'unsupported' ? r.kind === 'unsupported'
      : r.kind === 'act' && r.game.act === p.expect.act && Boolean(r.fallback) === Boolean(p.expect.noHero);
    if (pass) ok++;
    else t.diagnostic('✗ ' + p.text + ' → ' + (r.kind === 'act' ? r.game.act : r.kind === 'mix' ? 'mix ' + r.invention.game.mode : r.kind));
    // Подмены нет: если игра не та, что ждали, слово ребёнка видно в because как «не вошло» или «нет в играх».
    if (!pass && r.kind !== 'unsupported') assert.ok(r.because.length > 0, p.text);
  }
  t.diagnostic(file + ': ' + ok + '/' + phrases.length);
  return { ok, total: phrases.length };
}

test('контроль 1 (35 фраз, первый прогон 28/35 до общих правок словаря)', t => {
  const { ok, total } = controlRun(t, 'phrases-act-control.json');
  assert.equal(total, 35);
  assert.ok(ok >= 32, 'регрессия разбора: ' + ok);
});

test('контроль 2 (40 фраз, первый прогон 29/40 до общих правок словаря)', t => {
  const { ok, total } = controlRun(t, 'phrases-act-control2.json');
  assert.equal(total, 40);
  assert.ok(ok >= 37, 'регрессия разбора: ' + ok);
});

test('v4: модель выбирает только из короткого списка; чужой ответ и сбой — честный резерв', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v4m-'));
  const seen: { text: string; options: readonly ActPlan[] }[] = [];
  let answer: (options: readonly ActPlan[]) => ActPlan = (o) => o[1];
  const model: Generator = {
    mode: 'openai',
    async generate() { throw new Error('v1 не вызывается'); },
    async planAct(text, _signal, options) {
      seen.push({ text, options });
      return answer(options);
    },
  };
  let server = await fixture(dir, { generator: model, localFallback: true });
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await server.login('Мудрый Робот 6');
  const text = 'Хомяк спит, а лиса должна пройти на цыпочках';
  const local = inventAny(text);
  assert.ok(local.kind === 'act');
  // 1. Модель выбрала второй закон того же поля из списка, вернув чужого героя: герой — из слов ребёнка.
  answer = (o) => ({ ...o[1], hero: 'robot' });
  const first = await server.request('/generate', { token, body: { kind: 'invent', text } });
  assert.equal(first.status, 201);
  assert.equal(first.body.game.source, 'openai');
  assert.equal(first.body.game.hero, 'hamster');
  assert.equal(first.body.game.act, 'sleep');
  assert.equal(first.body.game.levelId, local.kind === 'act' ? local.game.levelId : '');
  assert.notEqual(first.body.game.law, local.kind === 'act' ? local.game.law : '');
  assert.deepEqual(seen.map(x => x.text), [text], 'модели уходит только фраза');
  assert.ok(seen[0].options.length >= 2 && seen[0].options.length <= 6, 'короткий список');
  assert.ok(seen[0].options.every(o => o.hero === 'hamster'));
  // 2. Ответ не из списка — резерв, помечен честно.
  answer = () => ({ hero: 'cat', mode: 'walk', act: 'paint', law: 'step' });
  const second = await server.request('/generate', { token, body: { kind: 'invent', text } });
  assert.equal(second.status, 201);
  assert.equal(second.body.game.source, 'fallback');
  assert.equal(second.body.game.act, 'sleep');
  // 3. Сбой поставщика — резерв; без резерва — 502.
  answer = () => { throw new HttpError(502, 'generator_failed', 'сбой'); };
  assert.equal((await server.request('/generate', { token, body: { kind: 'invent', text } })).body.game.source, 'fallback');
  await server.stop();
  server = await fixture(dir, { generator: model, localFallback: false });
  assert.equal((await server.request('/generate', { token, body: { kind: 'invent', text } })).status, 502);
  // 4. Без героя модель не вызывается: экран выбора.
  const calls = seen.length;
  assert.equal((await server.request('/generate', { token, body: { kind: 'invent', text: 'надо спасти щенка' } })).body.reason, 'hero');
  assert.equal(seen.length, calls);
});

test('v4: в запрос модели уходит только фраза и варианты из списка, ответ — строгая схема act_plan', async () => {
  const bodies: string[] = [];
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"hero":"frog","mode":"walk","act":"bridge","law":"leap"}' } }] }));
  }) as typeof fetch;
  const options: ActPlan[] = [
    { hero: 'frog', mode: 'walk', act: 'bridge', law: 'leap' },
    { hero: 'frog', mode: 'walk', act: 'bridge', law: 'step' },
    { hero: 'frog', mode: 'slide', act: 'bridge', law: 'glide' },
  ];
  const plan = await compatibleGenerator({ base: 'http://127.0.0.1:9/v1', key: 'k', model: 'm' }, fetcher)
    .planAct!('лягушка не хочет утонуть', new AbortController().signal, options);
  assert.deepEqual(plan, options[0]);
  const sent = JSON.parse(bodies[0]);
  assert.deepEqual(sent.messages.map((m: { role: string }) => m.role), ['system', 'user']);
  assert.equal(sent.messages[1].content, 'лягушка не хочет утонуть');
  assert.equal(sent.messages[0].content.split('\n').filter((l: string) => /^\w+ \w+ law=\w+ · /.test(l)).length, 3);
  assert.equal(sent.response_format.json_schema.name, 'act_plan');
  const bad = (async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"hero":"frog","mode":"walk","act":"bridge","law":"leap","levelId":"act1-x"}' } }] }))) as typeof fetch;
  await assert.rejects(compatibleGenerator({ base: 'http://127.0.0.1:9/v1', key: 'k', model: 'm' }, bad)
    .planAct!('x', new AbortController().signal, options), (e: unknown) => e instanceof HttpError && e.status === 502);
});

test('контроль 3 (48 фраз, половина с опечатками; первый прогон 33/48, затем только общие правила)', t => {
  const { ok, total } = controlRun(t, 'phrases-act-control3.json');
  assert.equal(total, 48);
  assert.ok(ok >= 36, 'регрессия разбора: ' + ok);
});

test('контроль 4 (60 фраз, 16 тем «нет в играх»; первый прогон 35/60, затем только общие правила)', t => {
  const { ok, total } = controlRun(t, 'phrases-act-control4.json');
  assert.equal(total, 60);
  assert.ok(ok >= 51, 'регрессия разбора: ' + ok);
});

test('контроль 5 (52 фразы: «Огород», «Уборка», 16 тем «нет в играх»; первый прогон 37/52, затем только общие правила)', t => {
  const { ok, total } = controlRun(t, 'phrases-act-control5.json');
  assert.equal(total, 52);
  assert.ok(ok >= 42, 'регрессия разбора: ' + ok);
});

test('смысл: целиком другая тема не подменяется ходилкой, «замок» и «великан» без рычага и превращения', () => {
  for (const text of ['дракон играет в футбол', 'кот решает задачки', 'лиса лечит зайчика в больнице', 'единорог продаёт мороженое в магазине']) {
    const r = inventAny(text);
    assert.equal(r.kind, 'unsupported', text);
    assert.ok(r.because.some((b) => b.part === 'unsupported'), text);
  }
  // Явное взаимодействие сильнее темы: школа рядом с мостиком не отменяет мостик.
  const bridge = inventAny('зайчик идёт в школу и кладёт доску через речку');
  assert.equal(bridge.kind === 'act' && bridge.game.act, 'bridge');
  assert.ok(bridge.because.some((b) => b.word === 'школу' && b.part === 'unsupported'), 'слово видно, не потеряно');
  assert.notEqual(inventAny('кот строит замок из кубиков').kind === 'act' && 'lever', 'lever');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('робот дёргает рычак и дверь открывается')), 'lever', 'оглушение на конце');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('кролик ведёт за собой зайчат, чтобы они не заблудились')), 'follow');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('привидение пролетает мимо задремавшего великана')), 'sleep');
  // Точное слово сильнее нечёткого: «прибраться» — не опечатка «превратиться», «порядок» — не «попадать».
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('лиса наводит порядок в комнате')), 'sort');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('единорог раскрашивает радугу по порядку')), 'paint', 'по порядку — очерёдность');
  assert.equal((r => r.kind === 'mix' && r.invention.game.mode)(inventAny('кот толкает коробки')), 'crate', 'толкать ящики — не уборка');
  // «Принцесса» не опечатка «принесла»; «выросла тыква» у посадки — не превращение; «плывёт по речке» — не мостик.
  assert.notEqual((r => r.kind === 'act' && r.game.act)(inventAny('принцесса танцует на балу')), 'carry');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('мышка садит тыкву и поливает, чтобы она выросла большая')), 'plant');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('пингвин плывёт по речке')), 'swim');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('лягушка кладёт доску через речку')), 'bridge');
  // «Раздулся как шар» — не полёт; «на шаре» — полёт.
  assert.notEqual((r => r.kind === 'act' && r.game.act)(inventAny('дракон раздувается как шар')), 'fly');
  assert.equal((r => r.kind === 'act' && r.game.act)(inventAny('пингвин улетает на шарике через речку')), 'fly');
});

test('v4: зависшая модель не задерживает старт дольше срока плана — локальный план (часть D)', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v4t-'));
  let aborted = 0;
  const hanging: Generator = {
    mode: 'openai',
    async generate() { throw new Error('v1 не вызывается'); },
    planAct: (_text, signal) => new Promise<ActPlan>((_, reject) => signal.addEventListener('abort', () => { aborted++; reject(signal.reason); })),
  };
  const server = await fixture(dir, { generator: hanging, localFallback: true, planTimeout: 150, generationTimeout: 10_000 });
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const token = await server.login('Мудрый Робот 6');
  const started = performance.now();
  const made = await server.request('/generate', { token, body: { kind: 'invent', text: 'Хомяк спит, а лиса должна пройти на цыпочках' } });
  const elapsed = performance.now() - started;
  assert.equal(made.status, 201);
  assert.equal(made.body.game.source, 'fallback');
  assert.equal(made.body.game.act, 'sleep');
  assert.ok(elapsed < 2_000, 'срок плана, а не общий срок генерации: ' + Math.round(elapsed) + ' мс');
  assert.equal(aborted, 1, 'запрос к модели отменён');
});
