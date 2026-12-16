import { isIP } from 'node:net';

const realIpHeader = 'x-real-ip';

export function hasRealIpHeader(rawHeaders: readonly string[]): boolean {
  for (let i = 0; i < rawHeaders.length; i += 2)
    if (rawHeaders[i].toLowerCase() === realIpHeader) return true;
  return false;
}

function canonicalIp(address: string): string | undefined {
  // A zone belongs to the proxy interface, not to the client's address.
  if (address.includes('%')) return;
  const version = isIP(address);
  if (version === 4) return address;
  if (version !== 6) return;
  const value = new URL('http://[' + address + ']/').hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(value);
  if (!mapped) return value;
  const high = Number.parseInt(mapped[1], 16), low = Number.parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

/** Opt in only behind a loopback proxy that replaces, not forwards, X-Real-IP. */
export function clientRateIp(socketIp: string | undefined, rawHeaders: readonly string[], trustProxy = false): string {
  const direct = socketIp ?? 'unknown';
  if (!trustProxy || !socketIp) return direct;
  const peer = canonicalIp(socketIp);
  if (peer !== '::1' && !peer?.startsWith('127.')) return direct;
  // Node's merged header values would hide whether a duplicate was present.
  let found: string | undefined;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (rawHeaders[i].toLowerCase() !== realIpHeader) continue;
    if (found !== undefined) return direct;
    found = rawHeaders[i + 1];
  }
  return (found === undefined ? undefined : canonicalIp(found)) ?? direct;
}
