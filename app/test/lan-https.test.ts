import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { get } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const openssl = process.env.LAN_OPENSSL ?? 'openssl';
const hasOpenSsl = spawnSync(openssl, ['version'], {stdio:'ignore', windowsHide:true}).status === 0;
const a = '127.0.0.1', b = '127.0.0.2';

test('LAN HTTPS: A → B → A сохраняет SAN и пары; старые и битые файлы не мешают', {skip:!hasOpenSsl}, async t => {
  const tmp = realpathSync(tmpdir());
  const root = mkdtempSync(join(tmp, 'vydum-lan-test-'));
  t.after(() => {
    // Удаляем только нашу проверенную временную копию, не рабочие сертификаты.
    const resolved = realpathSync(root);
    assert.equal(dirname(resolved), tmp);
    rmSync(resolved, {recursive:true, force:true});
  });
  const scripts = join(root, 'scripts');
  mkdirSync(scripts);
  const entry = join(scripts, 'lan-https.mjs');
  copyFileSync(new URL('../scripts/lan-https.mjs', import.meta.url), entry);
  const dir = join(root, 'data', 'lan-cert');
  mkdirSync(dir, {recursive:true});
  const legacy = join(dir, 'key.pem');
  const certPath = (ip:string) => join(dir, 'cert-' + ip + '.pem');
  const keyPath = (ip:string) => join(dir, 'key-' + ip + '.pem');
  writeFileSync(legacy, 'legacy key stays untouched');
  writeFileSync(certPath(a), 'old exposed certificate, no per-IP key');

  const upstream = createServer((_req,res) => res.end('local fixture'));
  await new Promise<void>(resolve => upstream.listen(0, a, resolve));
  t.after(() => new Promise<void>(resolve => upstream.close(() => resolve())));
  const addr = upstream.address();
  assert.ok(addr && typeof addr === 'object');
  const ports = {LAN_PORT:'0', POLICY_PORT:String(addr.port), LAN_OPENSSL:openssl};

  function launch(ip:string) {
    const child = spawn(process.execPath, [entry], {
      env:{...process.env,...ports,LAN_IP:ip}, stdio:['ignore','pipe','pipe'], windowsHide:true,
    });
    const closed = new Promise<number|null>((resolve,reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    const output = {text:'', error:''};
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', data => { output.text += data; });
    child.stderr.on('data', data => { output.error += data; });
    return {child, closed, output};
  }
  async function proxy(ip:string, verify:(port:number)=>Promise<void>) {
    const {child,closed,output} = launch(ip);
    try {
      const port = await new Promise<number>((resolve,reject) => {
        const timer = setTimeout(() => reject(Error('Тестовый прокси не открыл HTTPS')), 10_000);
        const ready = () => {
          const m = /https:\/\/127\.0\.0\.[12]:(\d+)/u.exec(output.text);
          if (m) { clearTimeout(timer); resolve(Number(m[1])); }
        };
        child.stdout.on('data', ready);
        void closed.then(code => { clearTimeout(timer); reject(Error('Прокси завершился: ' + code + ' ' + output.error)); }, reject);
      });
      await verify(port);
    } finally {
      child.kill();
      await closed;
    }
  }
  const read = (ip:string, port:number, ca:Buffer) => new Promise<string>((resolve,reject) => {
    const req = get({host:ip, port, ca, rejectUnauthorized:true, agent:false}, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('error',reject);
      res.on('end', () => resolve(res.statusCode + ' ' + body));
    });
    req.on('error',reject);
  });
  const capture = async (ip:string) => {
    let result: {pem:Buffer; cert:X509Certificate} | undefined;
    await proxy(ip, async port => {
      const pem = readFileSync(certPath(ip));
      const cert = new X509Certificate(pem);
      assert.equal(cert.checkIP(ip), ip);
      assert.equal(cert.checkIP(ip === a ? b : a), undefined);
      assert.equal(await read(ip, port, pem), '200 local fixture');
      result = {pem, cert};
    });
    assert.ok(result);
    return result;
  };
  const first = await capture(a);
  const second = await capture(b);
  assert.notDeepEqual(first.cert.publicKey.export({type:'spki', format:'der'}), second.cert.publicKey.export({type:'spki', format:'der'}));
  await proxy(a, async port => {
    assert.deepEqual(readFileSync(certPath(a)), first.pem);
    assert.equal(await read(a, port, first.pem), '200 local fixture');
    await assert.rejects(read(a, port, second.pem));
  });

  // Перепутанная пара и потерянный ключ восстанавливаются только у B.
  copyFileSync(certPath(a), certPath(b));
  const repaired = await capture(b);
  assert.notEqual(repaired.cert.fingerprint256, second.cert.fingerprint256);
  renameSync(keyPath(b), join(dir, 'fixture-missing-key-b'));
  const missing = await capture(b);
  assert.notEqual(missing.cert.fingerprint256, repaired.cert.fingerprint256);
  assert.deepEqual((await capture(a)).pem, first.pem);
  assert.equal(readFileSync(legacy, 'utf8'), 'legacy key stays untouched');
  assert.ok(existsSync(join(dir, 'fixture-missing-key-b')));

  const invalid = launch('0.0.0.0');
  assert.notEqual(await invalid.closed, 0);
  assert.match(invalid.output.error, /LAN_IP должен быть частным IPv4/u);
});
