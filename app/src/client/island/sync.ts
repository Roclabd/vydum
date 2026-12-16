import { ApiError, api } from '../api.ts';
import { button } from '../ui.ts';
import { gameSharing, removePublication, savedGamePath } from './publication.ts';

export type Slot = 'island' | 'volcanic' | 'garden';
type Revision = { revision: number; snapshot: string | null; publicationId?: string | null };
type DeviceSave = Revision & { pending?: { snapshot: string | null } };
export type StorageLink = { snapshot: string | null; save: (snapshot: string | null) => void };
type Mount = (host: HTMLElement, snapshot: StorageLink['snapshot'], persist: StorageLink['save']) => () => void;

function stored(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function store(key: string, data: string): boolean {
  try { localStorage.setItem(key, data); return true; } catch { return false; }
}
function isRevision(value: unknown): value is Revision {
  if (!value || typeof value !== 'object' || !('revision' in value) || !('snapshot' in value)) return false;
  return typeof value.revision === 'number' && Number.isSafeInteger(value.revision) && value.revision >= 0
    && (value.snapshot === null || typeof value.snapshot === 'string' && value.snapshot.length <= 1024);
}
function readDevice(key: string): DeviceSave {
  try {
    const value = JSON.parse(stored(key) ?? 'null') as unknown;
    if (!isRevision(value)) return { revision: 0, snapshot: null };
    if ('pending' in value && value.pending && typeof value.pending === 'object'
        && 'snapshot' in value.pending && isRevision({ revision: 0, snapshot: value.pending.snapshot })) {
      return { revision: value.revision, snapshot: value.snapshot, pending: { snapshot: value.pending.snapshot as string | null } };
    }
    return { revision: value.revision, snapshot: value.snapshot };
  } catch {
    return { revision: 0, snapshot: null };
  }
}

export function mountWithSave(parent: HTMLElement, profile: string, slot: Slot, legacyKey: string,
  normalizeLegacy: (raw: string) => string | null, mount: Mount, initialSnapshot: string | null): () => void {
  return mountSyncedSave(parent, profile, '/private-saves/' + slot, slot, mount, { legacyKey, normalizeLegacy, initialSnapshot });
}

export function mountWithCopy(parent: HTMLElement, profile: string, id: string, mount: Mount): () => void {
  return mountSyncedSave(parent, profile, '/shared-saves/' + encodeURIComponent(id), id, mount);
}

type Legacy = { legacyKey: string; normalizeLegacy: (raw: string) => string | null; initialSnapshot: string | null };

function mountSyncedSave(parent: HTMLElement, profile: string, endpoint: string, saveId: string, mount: Mount, legacy?: Legacy): () => void {
  const key = 'vydum.private-save.' + profile + '.' + saveId;
  const ownershipKey = legacy && legacy.legacyKey + '.profile';
  const host = document.createElement('div');
  const controls = document.createElement('section');
  controls.className = 'private-save-controls';
  const status = document.createElement('p');
  const actions = document.createElement('div');
  status.setAttribute('role', 'status');
  controls.append(status, actions);
  let device = readDevice(key);
  let dispose: (() => void) | undefined;
  let live = true;
  let busy = false;
  let conflict: Revision | undefined;
  let onlineProfile = false;
  let cached = true;
  let skippedLegacy = false;
  let shownSnapshot: string | null;
  const sharing = gameSharing({
    path: savedGamePath,
    publish: async () => {
      try {
        return await api<{ id: string }>(endpoint + '/publish', { body: { revision: device.revision } });
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) void sync();
        throw error;
      }
    },
    remove: id => removePublication('/shared-saves/', id),
    changed: id => { device.publicationId = id; },
  });
  const publishControls = document.createElement('div');
  publishControls.className = 'private-save-controls';
  if (legacy) publishControls.append(button('Сохранить игру', 'quiet', () => persist(legacy.initialSnapshot)));
  parent.append(controls, publishControls, sharing.panel, host);
  function showSharing() {
    const ready = onlineProfile && !busy && !device.pending && !conflict;
    publishControls.hidden = !legacy || !ready || device.revision !== 0 || !skippedLegacy;
    sharing.update(ready ? device.publicationId ?? null : null, ready && device.revision > 0);
  }

  function say(message: string) {
    if (!live) return;
    status.textContent = message;
    controls.hidden = !message && !actions.childElementCount;
  }
  function choices(...items: [string, () => void][]) {
    if (!live) return;
    actions.replaceChildren(...items.map(([label, action]) => {
      const button = document.createElement('button');
      button.className = 'button quiet';
      button.type = 'button';
      button.textContent = label;
      button.onclick = action;
      return button;
    }));
    controls.hidden = !status.textContent && items.length === 0;
  }
  function remember() {
    cached = store(key, JSON.stringify(device));
  }
  function use(snapshot: string | null) {
    if (!live) return;
    dispose?.();
    dispose = mount(host, snapshot, persist);
    shownSnapshot = snapshot;
  }
  function persist(snapshot: string | null) {
    const old = device.pending ? device.pending.snapshot : device.snapshot;
    if (old === snapshot && (device.revision || device.pending)) return;
    shownSnapshot = snapshot;
    device = { revision: device.revision, snapshot: device.snapshot, pending: { snapshot } };
    remember();
    if (!conflict) {
      say('Сохраняем…');
      void sync();
    }
  }
  function discardLegacy() {
    if (!legacy || !ownershipKey || stored(ownershipKey) !== profile) return;
    try { localStorage.removeItem(legacy.legacyKey); } catch { /* Keep the original bound to its profile. */ }
  }
  function offerLegacy() {
    if (!legacy || !ownershipKey || !live || !onlineProfile || device.pending || skippedLegacy) return;
    const { legacyKey, normalizeLegacy } = legacy;
    const owner = stored(ownershipKey);
    const raw = owner && owner !== profile ? null : stored(legacyKey);
    const snapshot = raw && normalizeLegacy(raw);
    if (!snapshot) { skippedLegacy = true; return; }
    say(device.revision
      ? 'На устройстве есть прежнее сохранение. Перенос заменит сохранение этого профиля.'
      : 'На устройстве есть прежнее сохранение. Перенеси его, если ты его создал.');
    choices(['Перенести моё сохранение', () => {
      const currentOwner = stored(ownershipKey);
      const current = stored(legacyKey);
      if ((currentOwner && currentOwner !== profile) || current !== raw) {
        say('Прежнее сохранение изменилось. Открой игру заново.');
        choices();
        return;
      }
      if (!store(ownershipKey, profile)) {
        say('Браузер не смог перенести прежнее сохранение.');
        choices();
        return;
      }
      skippedLegacy = true;
      choices();
      use(snapshot);
      persist(snapshot);
      if (!device.pending) { discardLegacy(); showSharing(); }
    }], ['Продолжить', () => { skippedLegacy = true; say(''); choices(); showSharing(); }]);
  }

  function showConflict(remote: Revision) {
    conflict = remote;
    say('На другом устройстве есть другое сохранение. Какое оставить?');
    choices(['Оставить это', () => {
      device = { ...remote, pending: device.pending };
      conflict = undefined;
      remember();
      choices();
      void sync();
    }], ['Открыть серверное', () => {
      device = remote;
      conflict = undefined;
      remember();
      discardLegacy();
      use(remote.snapshot);
      say('Открыто сохранение профиля.');
      choices();
      void sync();
    }]);
  }

  async function request(pending?: NonNullable<DeviceSave['pending']>) {
    const path = '/api' + endpoint + (!pending && legacy ? '?profile=' + encodeURIComponent(profile) : '');
    const response = await fetch(path, {
      method: pending ? 'PUT' : 'GET',
      body: pending ? JSON.stringify({ profile, revision: device.revision, snapshot: pending.snapshot }) : undefined,
      headers: pending ? { 'Content-Type': 'application/json' } : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
    });
    if (!response.ok && response.status !== 409) throw new Error(String(response.status));
    const save: unknown = await response.json();
    if (!isRevision(save)) throw new Error('unexpected_response');
    return { save, conflict: response.status === 409 };
  }
  async function sync() {
    if (!live || busy || conflict) return;
    busy = true;
    showSharing();
    try {
      for (;;) {
        const pending = device.pending;
        const result = await request(pending);
        if (!live) break;
        onlineProfile = true;
        if (result.conflict) {
          if (!dispose) use(device.pending?.snapshot ?? null);
          showConflict(result.save);
          break;
        }
        if (pending && device.revision === result.save.revision) {
          result.save.publicationId = device.publicationId;
        }
        // An edit made while the request was in flight belongs to the accepted revision.
        device = { ...result.save, pending: device.pending === pending ? undefined : device.pending };
        remember();
        if (pending) discardLegacy();
        if (!dispose || !pending && !device.pending && shownSnapshot !== result.save.snapshot) use(result.save.snapshot);
        if (!device.pending) {
          choices();
          say(pending ? 'Сохранено в твоём профиле.' : '');
          offerLegacy();
          break;
        }
      }
    } catch {
      onlineProfile = false;
      if (!dispose) use(device.pending ? device.pending.snapshot : device.snapshot);
      say(device.pending && !cached
        ? 'Изменения пока открыты в игре. Не удалось сохранить их на устройстве.'
        : 'Нет связи с сохранениями профиля.');
      choices(['Повторить', () => void sync()]);
    } finally {
      busy = false;
      if (live) showSharing();
    }
  }

  const reconnect = () => void sync();
  window.addEventListener('online', reconnect);
  say('Открываем сохранение…');
  void sync();
  return () => {
    live = false;
    window.removeEventListener('online', reconnect);
    dispose?.();
    host.remove();
    controls.remove();
    publishControls.remove();
    sharing.panel.remove();
  };
}
