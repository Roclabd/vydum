// §5: фильтр текстов на всех входах v2 и ложные срабатывания на обычных детских фразах.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { createServer } from 'node:net';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';
import { playableMix, safeText } from '../src/server/moderation.ts';
import { LAWS, mixLevelIds, openMix, validateMix, type Mode } from '../src/shared/mix/index.ts';
import { solve, board } from '../src/shared/mix/engine.ts';
import { defaultMeta } from '../src/shared/stored.ts';
import { createWorld, moonWorld, solve as solve3d } from '../src/shared/world3d/index.ts';
import { devPhrases } from './fixtures/phrases-dev.ts';

const childPhrases = [
  ...devPhrases.map((c) => c.text),
  'Кот прыгнул 10 раз и устал', 'Мне 8 лет, хочу игру про дракона', 'Лиса.Луна.Звёзды', 'Пчёлка жжёт? Нет, жужжит!',
  'Хомяк Пончик ест 3 морковки', 'Сделай уровень посложнее, пожалуйста', 'Единорог-сластёна ищет торт',
  'Робот R2 собирает 5 звёзд', 'Привидение по имени Бу', 'Кот, который гуляет сам по себе',
];
const unsafe = [
  'пиши мне в личку', 'мой номер 8 900 123 45 67', '+7(900)123-45-67', 'заходи на t.me/drakon', 'vk.com/id1', 'кот@почта',
  'www.game', 'сайт котики.рф', 'мой телеграм котик', 'го в дискорд', 'добавь меня в чате', 'https://x.y', 'ссылка: игры.ru',
];

test('позитив: обычные детские фразы не режутся фильтром', () => {
  const blocked = childPhrases.filter((p) => !safeText(p));
  assert.deepEqual(blocked, []);
});

test('негатив: контакты, ссылки и приглашения в личку режутся', () => {
  const passed = unsafe.filter((p) => safeText(p));
  assert.deepEqual(passed, []);
});

test('обход: запись в обход фильтра (прямо в БД) не открывается и не публикуется', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-mod-'));
  const store = openStore(join(dir, 'db.sqlite'));
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const { session, secret } = store.createSession('Тест', 60_000);
  const core = validateMix({ version: 2, hero: 'cat', mode: 'walk', properties: ['portal', 'key'], law: 'step', levelId: 'mix1-walk-portal-key-4' });
  const bad = { ...core, ...defaultMeta(core), title: 'Пиши в телеграм' };
  assert.equal(playableMix(bad), undefined);
  const saved = store.save(session.id, bad, null, randomUUID());
  assert.equal(store.draft(session.id, saved.id), undefined, 'небезопасная запись не читается');
  assert.equal(store.publish(session, saved.id, randomUUID()), undefined, 'и не публикуется');
  const socket = createServer();
  await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
  const addr = socket.address();
  assert.ok(addr && typeof addr !== 'string');
  await new Promise<void>(resolve => socket.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + addr.port;
  const app = createApp({ origin, store, dist: 'dist' });
  await new Promise<void>(resolve => app.listen(addr.port, '127.0.0.1', resolve));
  try {
    const publish = await fetch(origin + '/api/drafts/' + saved.id + '/publish', {
      method: 'POST', body: '{}', headers: {origin, cookie: 'vydum_local=' + secret,
        'content-type': 'application/json', 'idempotency-key': randomUUID()},
    });
    assert.equal(publish.status, 404);
    const viewer = store.createSession('Другой игрок', 60_000);
    const feed = await fetch(origin + '/api/feed?v=2', { headers: { cookie: 'vydum_local=' + viewer.secret } });
    assert.equal(feed.status, 200);
    assert.deepEqual((await feed.json()).games, []);
  } finally {
    await new Promise<void>(resolve => app.close(() => resolve()));
  }
  const forged = { ...core, ...defaultMeta(core), because: [{ word: 'vk', part: 'hero', effect: 'пиши на vk.com' }] };
  assert.equal(playableMix(forged), undefined, 'пояснения тоже фильтруются');
  const tampered = store.save(session.id, { ...core, ...defaultMeta(core), levelId: 'mix1-walk-portal-key-999' } as never, null, randomUUID());
  assert.equal(store.draft(session.id, tampered.id), undefined, 'чужой levelId не читается');
});

test('лимиты поиска: подсказка ограничена состояниями и глубиной; HTTP не перебирает каталог', () => {
  const g = validateMix({ version: 2, hero: 'cat', mode: 'walk', properties: ['portal', 'key'], law: 'step', levelId: 'mix1-walk-portal-key-4' });
  const s = openMix(g);
  const w = { ...board({ version: 2, hero: 'cat', mode: 'walk', mods: ['portal', 'key'], law: 0, seed: 4 }), cells: s.cells };
  assert.equal(solve(w as never, 0, s.start, { states: 3, depth: 10 }), undefined, 'лимит состояний соблюдается');
  assert.equal(solve(w as never, 0, s.start, { states: 3500, depth: 2 }), undefined, 'лимит глубины соблюдается');
  assert.equal(solve3d(createWorld(moonWorld, 'sink'), undefined, { states: 2, depth: 6 }), null);
  // Проверка игры при записи/чтении — только воспроизведение предвычисленного пути, без поиска.
  const started = performance.now();
  let n = 0;
  for (const levelId of mixLevelIds()) {
    const [, mode, a, b] = levelId.split('-') as [string, Mode, string, string];
    const core = validateMix({ version: 2, hero: 'cat', mode, properties: [a, b], law: LAWS[mode][0], levelId });
    assert.ok(playableMix({ ...core, ...defaultMeta(core) }));
    n++;
  }
  const perGame = (performance.now() - started) / n;
  assert.ok(perGame < 5, 'проверка одной игры ' + perGame.toFixed(2) + ' мс');
});

test('Автопроверка не требует знания каждого детского слова',()=>{
 for(const text of ['Облакозавр выращивает сахарные луногруши','Космохомяк в замке из мармелада','Кот Матроскин варит компот','Щенок ищет табличку','Волшебное перо отправляет телеграмму','Торт на 10 гостей','Рыцарь открывает дверь паролем','Задай мне задачку','Кот по имени Шуршик'])assert(safeText(text),text);
 for(const text of ['Пришли свой номер','Пoзвони мне','Введи свой пароль','Где-то т.ме, напиши в личку','игры точка ру. Напиши мне','Отправь свое фото','Напиши свой адрес','т е л е г р а м канал','Покажи где живёшь'])assert(!safeText(text),text);
});
