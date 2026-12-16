const localHosts: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function localOwnerKey(origin: URL, ownerKey: string | undefined) {
  return localHosts.has(origin.hostname) && ownerKey && ownerKey.length >= 24 ? ownerKey : undefined;
}
