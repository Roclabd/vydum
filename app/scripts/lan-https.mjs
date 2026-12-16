// HTTPS для телефонов в той же Wi-Fi-сети: прокси с самоподписанным сертификатом → стенд на loopback.
// Телефону нужен HTTPS для микрофона и звука. Панель владельца через прокси закрыта (остаётся только на этом компьютере).
//
//
// У каждого IP своя пара в data/lan-cert, в Git не попадает. Нужен openssl в PATH
// (или LAN_OPENSSL с путём к openssl.exe). Телефону передавайте только сертификат;
// при его смене заново проверьте отпечаток и доверие на тестовом устройстве.
import { execFileSync } from 'node:child_process';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:https';
import { request } from 'node:http';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const privateIp = address => isIPv4(address) && /^(?:192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address);
const lan = process.env.LAN_IP ?? Object.values(networkInterfaces()).flat()
  .find(a => a && a.family === 'IPv4' && !a.internal && privateIp(a.address))?.address;
if (!lan) throw Error('Не нашёл адрес в локальной сети: задай LAN_IP');
if (!privateIp(lan) && !(isIPv4(lan) && lan.startsWith('127.')))
  throw Error('LAN_IP должен быть частным IPv4 или адресом loopback');
const listen = Number(process.env.LAN_PORT ?? 8443);
const target = Number(process.env.POLICY_PORT ?? 18809);
const dir = 'data/lan-cert';
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!lstatSync(dir).isDirectory()) throw Error('data/lan-cert должен быть обычным каталогом');
const keyFile = join(dir, 'key-' + lan + '.pem');
const certFile = join(dir, 'cert-' + lan + '.pem');

function readPem(file) {
  try {
    if (!lstatSync(file).isFile()) throw Error('Файл TLS должен быть обычным файлом: ' + file);
    return readFileSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function validPair(key, cert) {
  if (!key || !cert) return false;
  try {
    const x509 = new X509Certificate(cert);
    const now = Date.now();
    return x509.checkIP(lan) === lan && x509.validFromDate.getTime() <= now && now < x509.validToDate.getTime() &&
      x509.checkPrivateKey(createPrivateKey(key));
  } catch { return false; }
}

function credentials() {
  const key = readPem(keyFile), cert = readPem(certFile);
  if (validPair(key, cert)) return { key, cert };
  // Не берём старый общий key.pem. Два запуска для одного IP не должны
  // перемешать свои ключи и сертификаты при восстановлении неполной пары.
  const lock = join(dir, '.prepare-' + lan);
  try { mkdirSync(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error('Пара TLS для этого IP уже готовится: ' + lock);
    throw error;
  }
  const newKey = join(lock, 'key.pem'), newCert = join(lock, 'cert.pem');
  try {
    const previousKey = readPem(keyFile), previousCert = readPem(certFile);
    if (validPair(previousKey, previousCert)) return { key: previousKey, cert: previousCert };
    try {
      execFileSync(process.env.LAN_OPENSSL ?? 'openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30',
        '-keyout', newKey, '-out', newCert, '-subj', '/CN=Vydum LAN', '-addext', 'subjectAltName=IP:' + lan,
      ], { stdio: 'ignore' });
    } catch { throw Error('Не удалось создать пару TLS: проверь openssl или LAN_OPENSSL'); }
    chmodSync(newKey, 0o600);
    const key = readPem(newKey), cert = readPem(newCert);
    if (!validPair(key, cert)) throw Error('Новая пара TLS не прошла проверку');
    // Сохраняем старые части только этого IP, не удаляем их и чужие пары.
    if (previousKey || previousCert) {
      const backup = mkdtempSync(join(dir, 'previous-' + lan + '-'));
      if (previousKey) renameSync(keyFile, join(backup, 'key.pem'));
      if (previousCert) renameSync(certFile, join(backup, 'cert.pem'));
    }
    renameSync(newKey, keyFile);
    renameSync(newCert, certFile);
    return { key, cert };
  } finally {
    for (const file of [newKey, newCert]) {
      try { unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    rmdirSync(lock);
  }
}
const closed = /^\/(owner|api\/owner)(\/|$)/;
const server = createServer(credentials(), (req, res) => {
  if (closed.test(req.url ?? '')) { res.writeHead(404).end(); return; }
  const upstream = request({ host: '127.0.0.1', port: target, method: req.method, path: req.url, headers: req.headers }, answer => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Стенд не отвечает'); });
  req.pipe(upstream);
});
server.listen(listen, lan, () => {
  const port = server.address().port;
  console.log('Телефон: https://' + lan + ':' + port);
  console.log('Стенд запускать так: VYDUM_ORIGIN=https://' + lan + ':' + port + ' POLICY_PORT=' + target + ' node start-policy.mjs');
});
