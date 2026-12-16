import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';

test('диктовка: приложение не сохраняет аудио или промежуточную расшифровку', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vydum-stt-privacy-'));
  const db = join(dir, 'game.sqlite');
  const bytes = Buffer.from('synthetic-audio-marker-vydum');
  const transcript = 'Лиловая сова ищет янтарные колокольчики';
  const store = openStore(db);
  let forwarded = 0;
  let app: ReturnType<typeof createApp> | undefined;
  try {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const address = probe.address();
    assert.ok(address && typeof address !== 'string');
    const port = address.port;
    await new Promise<void>((done, fail) => probe.close(error => error ? fail(error) : done()));
    const origin = 'http://127.0.0.1:' + port;
    app = createApp({
      origin, store, dist: 'dist', specModels: [],
      sttUrl: 'http://127.0.0.1',
      sttFetch: async (_url, init) => {
        ++forwarded;
        assert.deepEqual(Buffer.from(await new Response(init?.body).arrayBuffer()), bytes);
        return Response.json({ text: transcript });
      },
    });
    app.listen(port, '127.0.0.1');
    await once(app, 'listening');
    const api = origin + '/api/';
    const nicknames = await fetch(api + 'nicknames').then(res => res.json());
    const profile = await fetch(api + 'session', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: nicknames.options[0] }),
    });
    assert.equal(profile.status, 201);
    const cookie = profile.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    await profile.arrayBuffer();
    const response = await fetch(api + 'listen', {
      method: 'POST', headers: { origin, cookie, 'content-type': 'audio/webm' }, body: bytes,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { text: transcript });
    assert.equal(forwarded, 1);
    const files = await readdir(dir);
    assert.ok(files.includes('game.sqlite'));
    for (const file of files) {
      assert.match(file, /^game\.sqlite(?:-shm|-wal)?$/);
      const data = await readFile(join(dir, file));
      assert.equal(data.includes(bytes), false, 'аудио не сохраняется');
      assert.equal(data.includes(Buffer.from(transcript)), false, 'текст диктовки до отправки идеи не сохраняется');
    }
  } finally {
    if (app?.listening) await new Promise<void>((done, fail) => app!.close(error => error ? fail(error) : done()));
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
