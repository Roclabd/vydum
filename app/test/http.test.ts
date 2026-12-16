import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { games } from '../src/shared/game.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { gigaGenerator, type Generator } from '../src/server/generator.ts';

async function fixture(root: string, generator?: Generator, generationTimeout?: number, dist = 'dist') {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist, generator, generationTimeout });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  let closed = false;
  return {
    raw: (path: string, options: { method?: string; headers?: Record<string, string> } = {}) => new Promise<Response>((resolve, reject) => {
      const request = httpRequest(origin + path, options, response => {
        const chunks: Buffer[] = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => resolve(new Response(Buffer.concat(chunks), {
          status: response.statusCode, headers: response.headers as Record<string, string>,
        })));
      });
      request.on('error', reject);
      request.end();
    }),
    async stop() {
      if (closed) return;
      await new Promise<void>(resolve => app.close(() => resolve()));
      store.close();
      closed = true;
    },
    async request(path: string, options: {
      token?: string;
      key?: string;
      body?: object;
      method?: string;
      origin?: string;
    } = {}) {
      const response = await fetch(origin + '/api' + path, {
        method: options.method ?? (options.body ? 'POST' : 'GET'),
        body: options.body && JSON.stringify(options.body),
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': options.key ?? randomUUID(),
          Origin: options.origin ?? origin,
          ...(options.token && { Cookie: options.token }),
        },
      });
      return {
        status: response.status,
        body: await response.json(),
        cookie: response.headers.get('set-cookie') ?? '',
      };
    },
  };
}

test('404 HTML is restricted to document navigation without reflecting the request', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-404-'));
  const server = await fixture(dir, undefined, undefined, dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });
  const nav = { Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document' };
  const path = '/missing-%3Cscript%3E?marker=private-marker';
  const page = await server.raw(path, { headers: nav });
  assert.equal(page.status, 404);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(page.headers.get('vary') ?? '', /Accept/);
  assert.match(page.headers.get('content-security-policy') ?? '', /script-src 'self'/);
  const html = await page.text();
  for (const part of ['<html lang="ru">', '<h1>Такой страницы нет</h1>', '<img src="/assets/vydum-mark-v2.svg" alt="Выдум"', '<a href="/">На главную</a>']) assert.ok(html.includes(part), part);
  assert.doesNotMatch(html, /private-marker|%3Cscript|<script/);
  const head = await server.raw(path, { method: 'HEAD', headers: nav });
  assert.equal(head.status, 404);
  assert.equal(head.headers.get('content-type'), page.headers.get('content-type'));
  assert.equal(head.headers.get('content-length'), page.headers.get('content-length'));
  assert.equal(await head.text(), '');
  assert.equal((await server.raw(path, { headers: { Accept: 'text/html;q=0.5' } })).headers.get('content-type'), 'text/html; charset=utf-8');
  for (const [url, headers] of [
    [path, { Accept: '*/*' }], [path, { Accept: 'text/html;q=0, */*;q=1' }],
    [path, { Accept: 'application/json' }], [path, { Accept: 'text/html', 'Sec-Fetch-Mode': 'cors' }],
    [path, { Accept: 'text/html', 'Sec-Fetch-Dest': 'script' }],
    ['/api', nav], ['/api/not-present', nav], ['/assets/missing.svg', nav], ['/favicon.ico', nav],
    ['/owner', nav], ['/play/abc-def', nav],
  ] as const) {
    const response = await server.raw(url, { headers });
    assert.ok(response.status === 401 || response.status === 404, url);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/, url);
  }
  const post = await server.raw(path, { method: 'POST', headers: nav });
  assert.equal(post.status, 403);
  assert.match(post.headers.get('content-type') ?? '', /^application\/json/);
  const api = await server.raw('/api/not-present', { headers: nav });
  assert.equal(api.status, 401);
  assert.match(api.headers.get('content-type') ?? '', /^application\/json/);
  await writeFile(join(dir, 'index.html'), 'spa-dist');
  await mkdir(join(dir, 'assets'));
  const mark = await readFile(new URL('../public/assets/vydum-mark-v2.svg', import.meta.url));
  const lockup = await readFile(new URL('../public/assets/vydum-lockup-v2.svg', import.meta.url));
  assert.equal(createHash('sha256').update(mark).digest('hex'),
    '3fbe1d7d5e9d177a8a31f5c5dc24c7e6e6149fdd8fe7f1b09d16b80c5b3d84d3');
  assert.equal(createHash('sha256').update(lockup).digest('hex'),
    'a81eb23510ffad80363f5666a25584ed8baba542ec0dafaaee43b59a22233c51');
  await writeFile(join(dir, 'assets', 'vydum-mark-v2.svg'), mark);
  await writeFile(join(dir, 'assets', 'main.js'), 'asset-dist');
  for (const url of ['/', '/feed', '/create', '/lab?world=shared&save=abc&join=1', '/lab?world=island', '/play/abc-def#layout=x']) {
    const response = await server.raw(url, { headers: nav });
    assert.equal(response.status, 200, url);
    assert.equal(await response.text(), 'spa-dist', url);
  }
  const asset = await server.raw('/assets/main.js');
  assert.equal(asset.status, 200);
  assert.equal(await asset.text(), 'asset-dist');
  const logo = await server.raw('/assets/vydum-mark-v2.svg', { headers: { Accept: 'image/*' } });
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/svg+xml');
  assert.deepEqual(Buffer.from(await logo.arrayBuffer()), mark);
});

test('две сессии, неизменяемая опубликованная версия, перезапуск, удаление ссылки', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-test-'));
  let server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const create = async () => {
    const login = await server.request('/session', { body: { nickname: 'Лунный Кот 7' } });
    assert.equal(login.status, 201);
    assert.match(login.cookie, /HttpOnly; SameSite=Strict/);
    return login.cookie.split(';')[0];
  };
  const author = await create();
  const reader = await create();
  assert.notEqual(author, reader);
  const key = randomUUID();
  const gen = { body: { kind: 'idea', text: 'Трёхухий кот на пицце будит Луну' }, token: author, key };
  const draft = await server.request('/generate', gen);
  assert.equal(draft.status, 201);
  assert.equal(draft.body.game.heroDetail, 'third-ear');
  assert.equal((await server.request('/generate', gen)).body.id, draft.body.id);

  const path = '/drafts/' + draft.body.id;
  const publicationKey = randomUUID();
  const publish = { body: {}, token: author, key: publicationKey };
  const original = await server.request(path + '/publish', publish);
  assert.equal(original.status, 200);
  assert.equal((await server.request(path + '/publish', publish)).body.id, original.body.id);
  const same = await server.request(path + '/publish', { ...publish, key: randomUUID() });
  assert.equal(same.body.id, original.body.id);
  assert.equal((await server.request(path, { token: reader })).status, 404);
  assert.equal((await server.request(path, { token: reader, body: { change: 'law' } })).status, 404);
  assert.equal((await server.request(path + '/publish', { body: {}, token: reader })).status, 404);

  const clone = await server.request(path, { token: author, body: { change: 'law' } });
  assert.equal(clone.status, 200);
  assert.equal(clone.body.parentId, draft.body.id);
  assert.equal(clone.body.game.law, 'shrink');
  assert.equal((await server.request('/published/' + clone.body.id)).status, 404);
  const v2 = await server.request('/drafts/' + clone.body.id + '/publish', { body: {}, token: author });
  assert.notEqual(v2.body.id, original.body.id);

  await server.stop();
  server = await fixture(dir);
  assert.equal((await server.request('/session', { token: reader })).body.nickname, 'Лунный Кот 7');
  const list = await server.request('/feed', { token: reader });
  assert.equal(list.body.games.length, 2);
  assert.deepEqual(Object.keys(list.body.games[0]).sort(), ['author', 'goal', 'id', 'publishedAt', 'theme', 'title']);
  const url = '/published/' + original.body.id;
  const opened = await server.request(url, { token: reader });
  assert.equal(opened.body.game.law, 'steady');
  assert.equal(opened.body.game.heroDetail, 'third-ear');
  assert.equal((await server.request('/published/' + v2.body.id, { token: reader })).body.game.law, 'shrink');
  assert.equal((await server.request(url, { method: 'DELETE', token: reader })).status, 404);
  assert.equal((await server.request(url, { method: 'DELETE', token: author })).status, 200);
  assert.equal((await server.request(url)).status, 404);
  assert.equal((await server.request(path + '/publish', publish)).body.withdrawn, true);
  assert.equal((await server.request(url)).status, 404);
});

test('валидация, просрочка, отказ модели, лимит и повтор', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-test-'));
  let calls = 0;
  const generator: Generator = {
    mode: 'gigachat',
    async generate(_idea, signal) {
      switch (++calls) {
        case 1: return { ...games.wake, sections: ['roof', 'unavailable', 'delivery'] };
        case 2: return { ...games.wake, win: 'Пиши мне в личку' };
        case 3: return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
        default: return calls % 2 ? games.flower : games.wake;
      }
    },
  };
  const server = await fixture(dir, generator, 45);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const login = await server.request('/session', { body: { nickname: 'Рыжая Лиса 3' } });
  const token = login.cookie.split(';')[0];
  assert.equal(login.status, 201);
  assert.equal((await server.request('/session', { body: { nickname: 'напиши мне' } })).status, 422);
  const rejected = await server.request('/generate', { token, body: { kind: 'idea', text: 'Кот на t.me' } });
  assert.equal(rejected.status, 422);
  const body = { kind: 'idea', text: 'Капля прыгает к цветку' };
  assert.equal((await server.request('/generate', { token, body, origin: 'https://example.invalid' })).status, 403);
  const generate = () => server.request('/generate', { token, body });
  assert.equal((await generate()).body.error, 'invalid_game');
  assert.equal((await generate()).body.error, 'invalid_game');
  assert.equal((await generate()).body.error, 'generator_timeout');
  assert.equal((await generate()).body.game.theme, 'cat');
  assert.equal((await generate()).body.game.theme, 'drop');
  assert.equal((await generate()).status, 201);
  assert.equal((await generate()).status, 429);
  assert.deepEqual((await server.request('/feed')).body.games, []);
  assert.equal(calls, 6);
});

test('адаптер GigaChat: OAuth, серверный ключ, повтор после 503 и JSON по контракту', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async (endpoint, config) => {
    calls++;
    const headers = new Headers(config?.headers);
    assert.equal(config?.redirect, 'error');
    if (calls === 1) {
      assert.match(String(endpoint), /\/oauth$/);
      assert.equal(headers.get('Authorization'), 'Basic test-only');
      return Response.json({ access_token: 'fake-token' });
    }
    assert.equal(String(endpoint), 'https://api.giga.chat/v1/chat/completions');
    assert.equal(headers.get('Authorization'), 'Bearer fake-token');
    if (calls === 2) return new Response(null, { status: 503 });
    return Response.json({ choices: [{ message: { content: JSON.stringify(games.quiet) } }] });
  };
  const generator = gigaGenerator({ key: 'test-only' }, fetcher);
  assert.deepEqual(await generator.generate({ kind: 'preset', preset: 'quiet' }, new AbortController().signal), games.quiet);
  assert.equal(calls, 3);
});
test('правки фразами, перенос детали и сохранение публикации после обновления', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-edit-'));
  const server = await fixture(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const session = await server.request('/session',{body:{nickname:'Лесная Лиса 5'}});
  const token = session.cookie.split(';')[0];
  const create = (text: string) => server.request('/generate',{token,body:{kind:'idea', text}});
  const first = (await create('Лисёнок на пицце хочет разбудить Луну')).body;
  assert.equal(first.game.hero, 'fox');
  const edit = async (id: string, text: string) => {
    const changed = await server.request('/drafts/'+id,{token,body:{change:'idea',text}});
    assert.equal(changed.status,200);
    assert.equal(changed.body.parentId,id);
    return changed.body;
  };
  const high = await edit(first.id, 'Пусть кот прыгает в два раза выше');
  assert.equal(high.game.jump,2);
  const clouds = await edit(high.id, 'Добавь больше облаков');
  assert.equal(clouds.game.route.length,high.game.route.length+1);
  const hard = await edit(clouds.id, 'Сделай игру сложнее');
  assert.equal(hard.game.difficulty,'hard');
  const large = await edit(hard.id,'Пусть пицца становится огромной');
  assert.equal(large.game.giant,true);
  const detail = (await server.request('/drafts/'+large.id,{token,body:{change:'detail',detail:'bow'}})).body;
  assert.equal(detail.game.jump,2);
  assert.equal(detail.game.heroDetail,'bow');
  assert.equal((await server.request('/drafts/'+large.id,{token,body:{change:'detail',detail:'stripe'}})).status,422);
  const published = (await server.request('/drafts/'+detail.id+'/publish',{token,body:{}})).body;
  assert.equal((await server.request('/drafts/'+detail.id,{token})).body.publicationId,published.id);
  assert.deepEqual((await server.request('/published/'+published.id)).body.game,detail.game);
  assert.equal((await server.request('/drafts/'+first.id,{token})).body.game.jump,undefined);
  const hot = (await create('Капля и сильное солнце')).body;
  assert.equal(hot.game.law,'sun-two');
  assert.equal((await edit(hot.id,'Сделай солнце слабее')).game.law,'sun-one');
  assert.ok((await create('Хочу спасти котёнка с Луны')).body.choices);
});
