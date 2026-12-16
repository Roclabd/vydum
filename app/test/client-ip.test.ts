import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createServer } from 'node:net';
import { test, type TestContext } from 'node:test';
import { clientRateIp } from '../src/server/client-ip.ts';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import { strategy } from '../src/server/strategy.ts';

const forwarded = '192.0.2.10';
const second = '192.0.2.11';
const direct = '198.51.100.2';
const header = (value: string) => ['X-Real-IP', value];

test('proxy trust is opt-in and accepts a single address only from loopback', () => {
  assert.equal(clientRateIp('127.0.0.1', header(forwarded)), '127.0.0.1');
  for (const loopback of ['127.0.0.1', '127.0.0.2', '::1', '::ffff:127.0.0.1', '0:0:0:0:0:FFFF:7F00:1']) {
    assert.equal(clientRateIp(loopback, ['X-Forwarded-For', direct, ...header(forwarded)], true), forwarded);
  }
  for (const peer of [direct, '::ffff:198.51.100.2', '2001:db8::2', undefined]) {
    assert.equal(clientRateIp(peer, header('127.0.0.1'), true), peer ?? 'unknown');
  }
  assert.equal(clientRateIp('::1', ['X-Forwarded-For', forwarded], true), '::1');
});

test('reject duplicate, list, port, scope, bracket, and malformed proxy values', () => {
  assert.equal(clientRateIp('::1', [...header(forwarded), 'x-real-ip', forwarded], true), '::1');
  for (const value of [
    '', 'unknown', '192.0.2.999', '127.000.0.1', '127.0.0.1 :443',
    forwarded + ', ' + second, '[2001:db8::1]', '[::1]:443', 'fe80::1%12', '127.0.0.1 extra',
  ]) {
    assert.equal(clientRateIp('::1', header(value), true), '::1');
  }
});

test('normalize equivalent IPv6 and mapped client addresses into one rate bucket', () => {
  assert.equal(clientRateIp('::1', header('2001:0DB8:0000:0000:0000:0000:0000:0001'), true), '2001:db8::1');
  for (const value of ['::ffff:192.0.2.10', '::FFFF:C000:020A', '0:0:0:0:0:ffff:c000:20a']) {
    assert.equal(clientRateIp('127.0.0.1', header(value), true), forwarded);
  }
});

const ownerCredential = 'synthetic-owner-test-configuration';
async function fixture(t: TestContext, options: { trustProxy?: boolean; peer?: string; domain?: string } = {}) {
  const reserve = createServer();
  await new Promise<void>(resolve => reserve.listen(0, '127.0.0.1', resolve));
  const address = reserve.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>(resolve => reserve.close(() => resolve()));
  const host = (options.domain ?? '127.0.0.1') + ':' + address.port;
  const origin = (options.domain ? 'https://' : 'http://') + host;
  const store = openStore(':memory:');
  const app = createApp({ store, origin, dist: 'dist', strategy: strategy(),
    ownerKey: ownerCredential, trustProxy: options.trustProxy });
  // Simulate the transport peer inside the private loopback fixture; no LAN/public bind.
  if (options.peer) app.prependListener('request', req => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: options.peer });
  });
  t.after(async () => { await new Promise<void>(resolve => app.close(() => resolve())); store.close(); });
  await new Promise<void>((resolve, reject) => {
    app.once('error', reject);
    app.listen(address.port, '127.0.0.1', resolve);
  });
  return function send(path: string, value?: string | string[], extra: Record<string, string> = {}) {
    const post = path === '/api/session';
    const body = '{"nickname":"!"}'; // Reaches the login limit without creating a session.
    return new Promise<number>((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port: address.port, path, method: post ? 'POST' : 'GET',
        headers: { host, origin, ...(post ? { 'content-type': 'application/json' } : {}),
          ...(value === undefined ? {} : { 'x-real-ip': value }), ...extra },
      }, res => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); });
      req.on('error', reject);
      req.end(post ? body : undefined);
    });
  };
}

test('loopback proxy: independent client rate limits; aliases share; ambiguous headers fall back', async t => {
  const send = await fixture(t, { trustProxy: true });
  for (let i = 0; i < 60; i++) {
    assert.equal(await send('/api/session', forwarded), 422);
    assert.equal(await send('/api/session', [forwarded, second]), 422);
  }
  assert.equal(await send('/api/session', forwarded), 429);
  assert.equal(await send('/api/session', '::ffff:192.0.2.10'), 429);
  assert.equal(await send('/api/session', second), 422);
  assert.equal(await send('/api/session', undefined), 429);
  assert.equal(await send('/api/session', forwarded + ', ' + second), 429);
  assert.equal(await send('/api/session', 'invalid'), 429);
});

test('no forwarding by default or from a nonloopback socket', async t => {
  for (const options of [{}, { trustProxy: true, peer: direct }]) {
    const send = await fixture(t, options);
    for (let i = 0; i < 60; i++) assert.equal(await send('/api/session', forwarded), 422);
    assert.equal(await send('/api/session', second), 429);
  }
});

test('owner pages and limits use only the transport peer and configured local host', async t => {
  const auth = { authorization: 'Bearer ' + ownerCredential };
  const last = await fixture(t, { trustProxy: true, peer: '::ffff:127.0.0.1' });
  for (const path of ['/owner', '/owner.css', '/owner.js', '/api/owner/settings'])
    assert.equal(await last(path, undefined, auth), 200);
  for (const value of [direct, '127.0.0.1', '', 'invalid', [forwarded, second]]) {
    assert.equal(await last('/owner', value, auth), 404);
    assert.equal(await last('/api/owner/settings', value, auth), 404);
  }
  assert.equal(await last('/owner', '127.0.0.1', { host: 'nonlocal.example' }), 400);
  assert.equal(await last('/api/owner/settings'), 403);
  for (let i = 0; i < 88; i++) {
    assert.equal(await last('/api/owner/settings', undefined, auth), 200);
  }
  assert.equal(await last('/api/owner/settings', undefined, auth), 429);

  const distant = await fixture(t, { trustProxy: true, peer: direct });
  assert.equal(await distant('/owner', '127.0.0.1', auth), 404);
  assert.equal(await distant('/api/owner/settings', '127.0.0.1', auth), 404);
  assert.equal(await distant('/api/owner/settings', undefined, auth), 401);
  const publicHost = await fixture(t, { trustProxy: true, domain: 'vydum.example' });
  assert.equal(await publicHost('/owner', '127.0.0.1', auth), 404);
  assert.equal(await publicHost('/api/owner/settings', '127.0.0.1', auth), 404);
  assert.equal(await publicHost('/api/owner/settings', undefined, auth), 401);

  const normal = await fixture(t);
  assert.equal(await normal('/api/owner/settings', direct, auth), 200);
});
