// Часть E: псевдоним и имя героя только из готовых наборов. Живые API не вызываются.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  HERO_GIVEN_NAMES, NICK_ADJECTIVES, NICK_CREATURES, canonicalHeroName, canonicalNickname, generateNickname,
  heroNameOptions, nicknameOptions,
} from '../src/shared/nickname.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { safeText } from '../src/server/moderation.ts';

test('словари: каждое сочетание — согласованный, безопасный ник до 20 знаков; генератор даёт только их', () => {
  const all = new Set<string>();
  for (const [m, f] of NICK_ADJECTIVES) {
    for (const [noun, g] of NICK_CREATURES) {
      for (const n of [1, 9, 42, 99]) {
        const nick = (g === 'm' ? m : f) + ' ' + noun + ' ' + n;
        assert.ok(nick.length <= 20, nick);
        assert.ok(safeText(nick), nick);
        assert.equal(canonicalNickname(nick), nick);
        all.add(nick);
      }
    }
  }
  assert.equal(all.size, NICK_ADJECTIVES.length * NICK_CREATURES.length * 4);
  let x = 7;
  const pick = (k: number) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return x % k; };
  for (let i = 0; i < 500; i++) {
    const nick = generateNickname(pick);
    assert.equal(canonicalNickname(nick), nick, nick);
  }
  const three = nicknameOptions(pick);
  assert.equal(new Set(three).size, 3);
  assert.ok(three.every((n) => canonicalNickname(n) === n));
  for (const name of HERO_GIVEN_NAMES) { assert.ok(safeText(name)); assert.ok(name.length <= 12); }
});

test('свободный текст не ник: «Бебра», имена, чужой род, число вне 1–99, лишние слова', () => {
  for (const bad of ['Бебра', 'Тим', 'Вадим Петров', 'Храбрый Бебра 5', 'Храбрая Ёжик 17', 'Храбрый Ёжик', 'Храбрый Ёжик 0',
    'Храбрый Ёжик 017', 'Храбрый Ёжик 100', 'Храбрый Ёжик 17 vk', 'Храбрый  Ёжик  17 89001234567', 'храбрый ёжик 17', '', null, 17, {}]) {
    assert.equal(canonicalNickname(bad), null, String(bad));
  }
  assert.equal(canonicalNickname('Храбрый Ежик 17'), 'Храбрый Ёжик 17', 'е вместо ё');
  assert.equal(canonicalNickname('  Лунная Сова 42 '), 'Лунная Сова 42');
  assert.equal(canonicalHeroName('Бублик'), 'Бублик');
  assert.equal(canonicalHeroName('Звездочка'), 'Звёздочка');
  assert.equal(canonicalHeroName('Бебра'), null);
  const names = heroNameOptions();
  assert.equal(names.length, 3);
  assert.ok(names.every((n) => HERO_GIVEN_NAMES.includes(n)));
});

async function fixture(root: string) {
  const reservation = createServer();
  await new Promise<void>(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist' });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  return {
    store,
    async stop() { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); },
    async request(path: string, init: { token?: string; body?: object; method?: string } = {}) {
      const response = await fetch(origin + '/api' + path, {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        body: init.body && JSON.stringify(init.body),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin, ...(init.token && { Cookie: init.token }) },
      });
      return { status: response.status, body: await response.json(), cookie: (response.headers.get('set-cookie') ?? '').split(';')[0] };
    },
  };
}

test('сервер: новый вход только с ником из генератора; старые аккаунты работают; ник не подменить', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-nick-'));
  const server = await fixture(dir);
  t.after(async () => { await server.stop(); await rm(dir, { recursive: true, force: true }); });

  for (const nickname of ['Бебра', 'Тим', 'Храбрая Ёжик 17', 'Котик vk.com', 'x'.repeat(50)]) {
    const answer = await server.request('/session', { body: { nickname } });
    assert.ok(answer.status === 422 || answer.status === 400, nickname + ' ' + answer.status);
    assert.equal(answer.cookie, '', 'сессия не создана');
    assert.ok(!JSON.stringify(answer.body).includes(nickname.slice(0, 10)) || nickname.length < 3, 'ник не эхом в ошибке');
  }
  assert.equal((await server.request('/session', { body: { nickname: 'Бебра' } })).body.error, 'nickname_not_generated');

  const offered = await server.request('/nicknames');
  assert.equal(offered.status, 200);
  assert.equal(offered.body.options.length, 3);
  assert.ok(offered.body.options.every((n: string) => canonicalNickname(n) === n));
  const more = await server.request('/nicknames');
  assert.equal(more.body.options.length, 3, '«ещё» — новый запрос');
  const heroNames = await server.request('/hero-names');
  assert.ok(heroNames.body.options.every((n: string) => HERO_GIVEN_NAMES.includes(n)));

  const login = await server.request('/session', { body: { nickname: 'Храбрый Ежик 17' } });
  assert.equal(login.status, 201);
  assert.equal(login.body.nickname, 'Храбрый Ёжик 17', 'сервер канонизирует');
  const token = login.cookie;
  // Повторный вход с другой сессией не меняет ник: возвращается прежний.
  const again = await server.request('/session', { token, body: { nickname: 'Лунная Сова 42' } });
  assert.equal(again.body.nickname, 'Храбрый Ёжик 17');

  // Старый аккаунт со свободным ником (создан до изменения) продолжает работать.
  const legacy = server.store.createSession('Бебра', 60_000);
  const legacyToken = 'vydum_local=' + legacy.secret;
  assert.equal((await server.request('/session', { token: legacyToken })).body.nickname, 'Бебра');
  const draft = await server.request('/generate', { token: legacyToken, body: { kind: 'invent', text: 'Котёнок несёт рыбку маме' } });
  assert.equal(draft.status, 201);

  // Ник нельзя подменить при правке и публикации: лишние поля отклоняются, автор — из сессии.
  const mine = await server.request('/generate', { token, body: { kind: 'invent', text: 'Зайчик кидает снежки' } });
  assert.equal(mine.status, 201);
  const path = '/drafts/' + mine.body.id;
  assert.ok([400, 422].includes((await server.request(path, { token, body: { change: 'law', nickname: 'Бебра' } })).status));
  assert.ok([400, 422].includes((await server.request(path + '/publish', { token, body: { nickname: 'Бебра' } })).status));
  const published = await server.request(path + '/publish', { token, body: {} });
  assert.equal(published.status, 200);
  const opened = await server.request('/published/' + published.body.id);
  assert.equal(opened.body.author, 'Храбрый Ёжик 17');
  assert.ok(!JSON.stringify(opened.body.game).includes('Бебра'));
  assert.ok([400, 422].includes((await server.request('/generate', { token, body: { kind: 'invent', text: 'Зайчик кидает снежки', nickname: 'Бебра' } })).status));
});
