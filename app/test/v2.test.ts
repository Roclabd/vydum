// Версия 2 (пошаговые игры mix) на сервере: разбор, полный цикл на временной БД, поставщики на моках.
// Живые API здесь не вызываются: все ответы моделей — заглушки.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { games } from '../src/shared/game.ts';
import { LAWS, editMixLaw, mixLevelIds, openMix, validateMix, type Mode } from '../src/shared/mix/index.ts';
import { defaultMeta, parseStored, proveMix } from '../src/shared/stored.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { compatibleGenerator, gigaGenerator, type Generator } from '../src/server/generator.ts';
import { playableMix, playableStored } from '../src/server/moderation.ts';

const sample = { version: 2, hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' } as const;
const record = { ...sample, ...defaultMeta(validateMix(sample)) };

async function fixture(root: string, options: { generator?: Generator; reserve?: Generator; localFallback?: boolean; mix?: boolean } = {}) {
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
      return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') ?? '' };
    },
  };
}

async function login(server: Awaited<ReturnType<typeof fixture>>, nickname: string) {
  const answer = await server.request('/session', { body: { nickname } });
  assert.equal(answer.status, 201);
  return answer.cookie.split(';')[0];
}

test('v2: строгий разбор хранимой записи и версий', () => {
  assert.deepEqual(parseStored(record), record);
  assert.deepEqual(playableStored(record), record);
  assert.equal(parseStored({ ...record, version: 3 }), undefined);
  assert.equal(parseStored({ ...record, script: 'alert(1)' }), undefined, 'лишнее поле');
  assert.equal(parseStored({ ...record, levelId: 'mix1-rain-relay-safe-999' }), undefined, 'чужое поле');
  assert.equal(parseStored({ ...record, levelId: 'mix1-walk-portal-key-4' }), undefined, 'levelId другого режима');
  assert.equal(parseStored({ ...record, law: 'step' }), undefined, 'закон другого режима');
  assert.equal(parseStored({ ...record, properties: ['relay', 'key'] }), undefined, 'запрещённая пара');
  assert.equal(parseStored({ ...record, title: '' }), undefined);
  assert.equal(playableMix({ ...record, title: 'Пиши в телеграм' }), undefined, 'фильтр текстов');
  // Порядок свойств канонизируется по каталогу.
  assert.deepEqual(parseStored({ ...record, properties: ['safe', 'relay'] })?.version === 2 &&
    (parseStored({ ...record, properties: ['safe', 'relay'] }) as typeof record).properties, ['relay', 'safe']);
  // v1 разбирается прежней схемой, как раньше.
  assert.deepEqual(parseStored(games.wake), games.wake);
  assert.equal(parseStored({ ...games.wake, version: 2 }), undefined);
});

test('v2: каждый снимок каталога проходит серверную проверку для обоих законов', () => {
  let checked = 0;
  for (const levelId of mixLevelIds()) {
    const [, mode, a, b] = levelId.split('-') as [string, Mode, string, string];
    const game = validateMix({ version: 2, hero: 'cat', mode, properties: [a, b], law: LAWS[mode][0], levelId });
    assert.ok(proveMix(game), levelId);
    assert.ok(proveMix(editMixLaw(game)), levelId + ' второй закон');
    checked++;
  }
  assert.equal(checked, 288);
});

test('v2: полный цикл, два контекста, перезапуск, неизменный снимок, проверка владельца', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  let server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const author = await login(server, 'Лунный Кот 7');
  const reader = await login(server, 'Сонная Сова 8');

  const key = randomUUID();
  const generation = { body: { kind: 'mix', text: 'Ленивый дракон тушит деревню, но боится намочить пчёл' }, token: author, key };
  const draft = await server.request('/generate', generation);
  assert.equal(draft.status, 201);
  const game = draft.body.game;
  assert.equal(game.version, 2);
  assert.equal(game.hero, 'dragon');
  assert.equal(game.mode, 'rain');
  assert.ok(game.properties.includes('safe'), 'пчёлы попали в условие проигрыша');
  assert.equal(game.source, 'local');
  assert.equal(game.heroName, 'Дракон');
  assert.ok(proveMix(validateMix({ version: 2, hero: game.hero, mode: game.mode, properties: game.properties, law: game.law, levelId: game.levelId })));
  assert.equal((await server.request('/generate', generation)).body.id, draft.body.id, 'повтор клика — тот же черновик');

  const path = '/drafts/' + draft.body.id;
  assert.equal((await server.request(path, { token: reader })).status, 404, 'чужой черновик не виден');
  assert.equal((await server.request(path, { token: reader, body: { change: 'law' } })).status, 404);
  assert.equal((await server.request(path + '/publish', { body: {}, token: reader })).status, 404);

  const lawEdit = await server.request(path, { token: author, body: { change: 'law' } });
  assert.equal(lawEdit.status, 200);
  assert.notEqual(lawEdit.body.id, draft.body.id, 'правка — новый черновик');
  assert.equal(lawEdit.body.parentId, draft.body.id);
  assert.equal(lawEdit.body.game.levelId, game.levelId, 'при правке закона поле то же');
  assert.notEqual(lawEdit.body.game.law, game.law);
  assert.equal(lawEdit.body.game.title, game.title, 'метаданные сохранены');
  assert.deepEqual(lawEdit.body.game.properties, game.properties);

  const levelEdit = await server.request(path, { token: author, body: { change: 'level' } });
  assert.equal(levelEdit.status, 200);
  assert.notEqual(levelEdit.body.game.levelId, game.levelId, 'другой уровень — другое поле');
  assert.equal(levelEdit.body.game.mode, game.mode);
  assert.equal(levelEdit.body.game.law, game.law);
  assert.equal((await server.request(path, { token: author, body: { change: 'goal' } })).status, 422);
  assert.equal((await server.request(path, { token: author, body: { change: 'idea', text: 'Пиши мне в личку' } })).status, 422);

  const publicationKey = randomUUID();
  const published = await server.request(path + '/publish', { body: {}, token: author, key: publicationKey });
  assert.equal(published.status, 200);
  const url = '/published/' + published.body.id;
  const anonymous = await server.request(url);
  assert.equal(anonymous.status, 200, 'прямая ссылка без сессии');
  assert.deepEqual(anonymous.body.game, game);
  assert.equal(anonymous.body.author, 'Лунный Кот 7');

  // Старый клиент (без ?v=2) не получает v2 в списках, новый получает.
  assert.equal((await server.request('/feed')).body.games.length, 0);
  const feed = await server.request('/feed?v=2');
  assert.equal(feed.body.games.length, 1);
  assert.deepEqual(Object.keys(feed.body.games[0]).sort(), ['author', 'hero', 'id', 'mode', 'publishedAt', 'title', 'version']);
  assert.equal((await server.request('/drafts', { token: author })).body.drafts.length, 0);
  assert.equal((await server.request('/drafts?v=2', { token: author })).body.drafts.length, 3);

  await server.stop();
  server = await fixture(dir);
  const reopened = await server.request(url, { token: reader });
  assert.deepEqual(reopened.body.game, game, 'после перезапуска та же игра');
  const session = openMix(validateMix({ ...sample, ...{ hero: game.hero, mode: game.mode, properties: game.properties, law: game.law, levelId: game.levelId } }));
  let state = session.start;
  for (const action of session.solution) state = session.step(state, action).state;
  assert.ok(session.won(state), 'второй игрок проходит ту же версию эталонным путём');

  assert.equal((await server.request(url, { method: 'DELETE', token: reader })).status, 404);
  assert.equal((await server.request(url, { method: 'DELETE', token: author })).status, 200);
  assert.equal((await server.request(url)).status, 404);
  assert.equal((await server.request(path + '/publish', { body: {}, token: author, key: publicationKey })).body.withdrawn, true);
});

test('v2: неузнанная фраза — две интерпретации на выбор, затем выбранный план', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  const server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await login(server, 'Добрый Ёжик 12');
  const unclear = await server.request('/generate', { token, body: { kind: 'mix', text: 'хочу что-нибудь интересное' } });
  assert.equal(unclear.status, 200);
  assert.equal(unclear.body.mixChoices.length, 2);
  assert.notDeepEqual(unclear.body.mixChoices[0], unclear.body.mixChoices[1]);
  const chosen = await server.request('/generate', { token, body: { kind: 'mix-plan', plan: unclear.body.mixChoices[1], level: 2 } });
  assert.equal(chosen.status, 201);
  assert.equal(chosen.body.game.mode, unclear.body.mixChoices[1].mode);
  for (const plan of [
    { hero: 'dragon', mode: 'rain', properties: ['relay', 'key'], law: 'cross' },
    { hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'cross', levelId: 'mix1-rain-relay-safe-4' },
    { hero: 'shark', mode: 'rain', properties: ['relay', 'safe'], law: 'cross' },
    '{"hero":"cat"}',
  ]) {
    assert.equal((await server.request('/generate', { token, body: { kind: 'mix-plan', plan } })).status, 422);
  }
  assert.equal((await server.request('/generate', { token, body: { kind: 'mix', text: 'дракон, пиши на www.example.ru' } })).status, 422);
  assert.equal((await server.request('/generate', { token, body: { kind: 'mix', text: 'кот', extra: 1 } })).status, 422);
});

test('v2: ответ модели проходит отдельный разбор; сбой — честный резерв без бесконечных повторов', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  const plans: unknown[] = [];
  let calls = 0;
  const model: Generator = {
    mode: 'openai',
    async generate() { throw new Error('v1 не вызывается'); },
    async planMix(text) {
      calls++;
      plans.push(text);
      if (calls === 1) return { hero: 'cat', mode: 'echo', properties: ['magnet', 'moon'], law: 'invert' };
      const { HttpError } = await import('../src/server/errors.ts');
      throw new HttpError(502, 'generator_failed', 'сбой');
    },
  };
  let server = await fixture(dir, { generator: model, localFallback: true });
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await login(server, 'Тихий Хомяк 9');
  const first = await server.request('/generate', { token, body: { kind: 'mix', text: 'Кот и тень собирают звёзды и летят к Луне' } });
  assert.equal(first.status, 201);
  assert.equal(first.body.game.mode, 'echo');
  assert.equal(first.body.game.law, 'invert');
  assert.equal(first.body.game.source, 'openai');
  assert.deepEqual(plans, ['Кот и тень собирают звёзды и летят к Луне'], 'модели уходит только фраза');

  const second = await server.request('/generate', { token, body: { kind: 'mix', text: 'Пингвин скользит по льду к ключу' } });
  assert.equal(second.status, 201);
  assert.equal(second.body.game.source, 'fallback', 'резерв помечен честно');
  assert.equal(calls, 2, 'один вызов модели на запрос');

  await server.stop();
  server = await fixture(dir, { generator: model, localFallback: false });
  const third = await server.request('/generate', { token, body: { kind: 'mix', text: 'Пингвин скользит по льду' } });
  assert.equal(third.status, 502);
  assert.equal(calls, 3);
});

test('v2: поставщики на моках — невалидный JSON, 429, 503, недопустимое сочетание, отмена', async () => {
  const reply = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
  const scenario = (responses: Array<() => Response>) => {
    let index = 0;
    const seen: string[] = [];
    const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(String(init?.body ?? ''));
      return responses[Math.min(index++, responses.length - 1)]();
    }) as typeof fetch;
    return { fetcher, seen, count: () => index };
  };
  const config = { base: 'http://127.0.0.1:9/v1', key: 'test-key', model: 'mock' };
  const signal = new AbortController().signal;

  const ok = scenario([() => reply('```json\n{"hero":"dragon","mode":"rain","properties":["safe","relay"],"law":"diagonal"}\n```')]);
  const plan = await compatibleGenerator(config, ok.fetcher).planMix!('дракон тушит пожар', signal);
  assert.deepEqual(plan, { hero: 'dragon', mode: 'rain', properties: ['relay', 'safe'], law: 'diagonal' });
  const sent = JSON.parse(ok.seen[0]);
  assert.equal(sent.messages.at(-1).content, 'дракон тушит пожар');
  assert.equal(sent.response_format.json_schema.schema.required.length, 4);
  assert.ok(!JSON.stringify(sent).includes('Лунный'), 'никнейм не уходит модели');

  for (const content of ['не json', '{"hero":"dragon","mode":"rain","properties":["relay","key"],"law":"cross"}',
    '{"hero":"dragon","mode":"rain","properties":["relay","safe"],"law":"cross","html":"<b>"}']) {
    const bad = scenario([() => reply(content)]);
    await assert.rejects(compatibleGenerator(config, bad.fetcher).planMix!('x', signal), { status: 502 });
  }
  const limited = scenario([() => new Response('{}', { status: 429 })]);
  await assert.rejects(compatibleGenerator(config, limited.fetcher).planMix!('x', signal), { status: 502 });
  assert.equal(limited.count(), 1);

  const token = () => new Response(JSON.stringify({ access_token: 'mock-token' }), { status: 200 });
  const unavailable = scenario([token, () => new Response('{}', { status: 503 })]);
  await assert.rejects(gigaGenerator({ key: 'test' }, unavailable.fetcher).planMix!('x', signal), { status: 502 });
  assert.equal(unavailable.count(), 3, 'токен + две попытки, не больше');
  const giga = scenario([token, () => reply('{"hero":"cat","mode":"walk","properties":["portal","key"],"law":"leap"}')]);
  assert.equal((await gigaGenerator({ key: 'test' }, giga.fetcher).planMix!('кот прыгает', signal)).law, 'leap');

  const aborted = new AbortController();
  aborted.abort();
  const cancelled = scenario([() => { throw new DOMException('aborted', 'AbortError'); }]);
  await assert.rejects(compatibleGenerator(config, cancelled.fetcher).planMix!('x', aborted.signal), { status: 504 });
});

test('v1 не ломается: «другой уровень» для старой игры отклоняется, старые черновики открываются', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  const server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await login(server, 'Смелый Енот 4');
  const draft = await server.request('/generate', { token, body: { kind: 'preset', preset: 'wake' } });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.game.version, 1);
  assert.equal((await server.request('/drafts/' + draft.body.id, { token, body: { change: 'level' } })).status, 422);
  assert.equal((await server.request('/drafts/' + draft.body.id, { token, body: { change: 'law' } })).body.game.law, 'shrink');
  const both = await server.request('/drafts?v=2', { token });
  assert.equal(both.body.drafts.length, 2);
});

test('v2 §2: слова ребёнка важнее модели, запреты из фразы отсекают план, модели — короткий список', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  const seen: { text: string; options: number }[] = [];
  const model: Generator = {
    mode: 'openai',
    async generate() { throw new Error('v1 не вызывается'); },
    async planMix(text, _signal, options) {
      seen.push({ text, options: options?.length ?? 0 });
      return text.includes('скользит') ? { hero: 'cat', mode: 'walk', properties: ['portal', 'key'], law: 'step' }
        : { hero: 'robot', mode: 'rain', properties: ['relay', 'safe'], law: 'cross' };
    },
  };
  const server = await fixture(dir, { generator: model, localFallback: true });
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await login(server, 'Тихий Хомяк 9');
  const dragon = await server.request('/generate', { token, body: { kind: 'mix', text: 'Ленивый дракон тушит деревню, но боится намочить пчёл' } });
  assert.equal(dragon.status, 201);
  assert.equal(dragon.body.game.hero, 'dragon', 'герой из слов ребёнка, а не из ответа модели');
  assert.equal(dragon.body.game.source, 'openai');
  assert.equal(dragon.body.game.title, 'Ленивый дракон: Ливень');
  assert.equal(dragon.body.game.detail, 'ленивый');
  const parts = Object.fromEntries(dragon.body.game.because.map((b: { word: string; part: string }) => [b.word, b.part]));
  assert.equal(parts['тушит'], 'action');
  assert.equal(parts['пчёл'] ?? parts['боится'], 'condition');
  assert.ok(seen.every(s => s.options > 0 && s.options <= 6), 'модели уходит релевантный список');

  const slide = await server.request('/generate', { token, body: { kind: 'mix', text: 'кот не прыгает, он скользит' } });
  assert.equal(slide.status, 201);
  assert.equal(slide.body.game.mode, 'slide', 'план модели с запрещённым «прыгает» отклонён');
  assert.equal(slide.body.game.source, 'fallback');

  const shadow = await server.request('/generate', { token, body: { kind: 'mix', text: 'тень не должна меня повторять' } });
  assert.equal(shadow.status, 200);
  assert.equal(shadow.body.reason, 'hero', 'без героя — уточнение, не подмена котом');
  assert.equal(shadow.body.mixChoices[0].mode, 'echo');
  assert.equal(shadow.body.mixChoices[0].law, 'invert');
  assert.equal(seen.filter(s => s.text.startsWith('тень')).length, 0, 'модель не вызывается, если нужно уточнить героя');
});

test('v2 §2: в запрос модели уходит только фраза и релевантные варианты', async () => {
  const bodies: string[] = [];
  const fetcher = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"hero":"cat","mode":"slide","properties":["portal","key"],"law":"glide"}' } }] }));
  }) as typeof fetch;
  const options = [
    { hero: 'cat', mode: 'slide', properties: ['portal', 'key'], law: 'glide' },
    { hero: 'cat', mode: 'slide', properties: ['portal', 'ice'], law: 'glide' },
  ] as const;
  await compatibleGenerator({ base: 'http://127.0.0.1:9/v1', key: 'k', model: 'm' }, fetcher)
    .planMix!('кот скользит', new AbortController().signal, options.map(o => ({ ...o, properties: [...o.properties] as never })));
  const sent = JSON.parse(bodies[0]);
  assert.deepEqual(sent.messages.map((m: { role: string }) => m.role), ['system', 'user']);
  assert.equal(sent.messages[1].content, 'кот скользит');
  const lines = sent.messages[0].content.split('\n').filter((l: string) => /^\w+: \w+\+\w+ law=/.test(l));
  assert.equal(lines.length, 2);
});

test('§5: отклонённые значения не попадают в публичные ошибки; полная игра в правку не принимается', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  const server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const secretish = 'пиши мне в личку 89001234567';
  const nick = await server.request('/session', { body: { nickname: 'Котик vk.com' } });
  assert.equal(nick.status, 422);
  assert.ok(!JSON.stringify(nick.body).includes('vk.com'));
  const token = await login(server, 'Тихий Хомяк 9');
  const gen = await server.request('/generate', { token, body: { kind: 'mix', text: 'Дракон тушит, ' + secretish } });
  assert.equal(gen.status, 422);
  assert.ok(!JSON.stringify(gen.body).includes('8900'), 'ввод не возвращается в ошибке');
  const draft = await server.request('/generate', { token, body: { kind: 'mix', text: 'Дракон тушит пожар' } });
  assert.equal(draft.status, 201);
  const path = '/drafts/' + draft.body.id;
  const edit = await server.request(path, { token, body: { change: 'idea', text: secretish } });
  assert.equal(edit.status, 422);
  assert.ok(!JSON.stringify(edit.body).includes('8900'));
  const forged = await server.request(path, { token, body: { ...draft.body.game, title: 'Пиши в телеграм' } });
  assert.equal(forged.status, 422, 'произвольную игру через правку не записать');
  const plan = await server.request('/generate', { token, body: { kind: 'mix-plan', plan: { hero: 'cat', mode: 'walk', properties: ['portal', 'key'], law: 'step', title: 'vk.com' } } });
  assert.equal(plan.status, 422, 'в план нельзя протащить текст');
});

test('VYDUM_MIX=off: новые v2 не создаются, опубликованные открываются, v1 работает', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-v2-'));
  let server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const token = await login(server, 'Тихий Хомяк 9');
  const draft = await server.request('/generate', { token, body: { kind: 'mix', text: 'Дракон тушит пожар' } });
  const published = await server.request('/drafts/' + draft.body.id + '/publish', { token, body: {} });
  await server.stop();
  server = await fixture(dir, { mix: false });
  assert.deepEqual((await server.request('/session', { token })).body.versions, [1]);
  assert.equal((await server.request('/generate', { token, body: { kind: 'mix', text: 'Кот скользит' } })).status, 422);
  assert.equal((await server.request('/published/' + published.body.id)).status, 200);
  assert.equal((await server.request('/generate', { token, body: { kind: 'preset', preset: 'wake' } })).status, 201);
});
