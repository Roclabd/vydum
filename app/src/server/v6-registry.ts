// Реестр проверенных сочетаний правил v6 (STUDIO §1.5). Обезличенно: ни владельца, ни времени, ни названия,
// ни героя, ни id объектов и правил — только устройство игры и её доказательство. Совпавшее устройство
// не ищется заново: сохранённая траектория воспроизводится симуляцией (дёшево и так же строго).
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { certifyV6, replayWins, type Certificate, type GameV6 } from '../shared/v6/index.ts';
import { checkIsland } from '../shared/v6/island.ts';

export type V6Check = 'trajectory' | 'island' | 'sandbox';
export interface V6Proof {
  /** Ключ сочетания в реестре. */
  key: string;
  check: V6Check;
  /** Траектория выигрыша (только для 2D с целью). */
  certificate?: Certificate;
  /** Доказательство взято из реестра, поиск не запускался. */
  reused: boolean;
}

/** Устройство игры без личного: то, что определяет механику и проходимость. */
export function structureOf(g: GameV6): string {
  return JSON.stringify({
    controls: g.controls,
    // walk есть только у v6.1; у прежних игр ключ не меняется (undefined в JSON не попадает).
    world: { dim: g.world.dim, w: g.world.w, h: g.world.h, objects: g.world.objects.map(({ kind, x, y, vars }) => ({ kind, x, y, vars: vars ?? {} })), walk: g.world.walk },
    rules: g.rules.map(({ when, if: cond, then }) => ({ when, if: cond ?? [], then })),
    goal: g.goal,
    ...(g.limit ? { limit: g.limit } : {}),
  });
}

export const structureKey = (structure: string) => createHash('sha256').update(structure).digest('hex').slice(0, 32);

const checkOf = (g: GameV6): V6Check => (g.goal.type === 'free' ? 'sandbox' : g.world.dim === '3d' ? 'island' : 'trajectory');

export function openV6Registry(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS v6_mechanics (
    id TEXT PRIMARY KEY,
    structure TEXT NOT NULL CHECK (length(structure) <= 8192),
    check_kind TEXT NOT NULL CHECK (check_kind IN ('trajectory', 'island', 'sandbox')),
    proof TEXT,
    uses INTEGER NOT NULL
  ) STRICT`);
  const get = db.prepare('SELECT structure, proof FROM v6_mechanics WHERE id = ?');
  const upsert = db.prepare(
    'INSERT INTO v6_mechanics VALUES (?, ?, ?, ?, 1) ON CONFLICT(id) DO UPDATE SET uses = uses + 1 RETURNING uses',
  );
  const list = db.prepare('SELECT id, check_kind, uses FROM v6_mechanics ORDER BY uses DESC, id LIMIT 200');

  /**
   * Доказать игру: из реестра (повтор траектории) или заново. undefined — игра не проходима.
   * Реестр не меняется: учёт использования — record, после записи версии.
   */
  function prove(g: GameV6): V6Proof | undefined {
    const structure = structureOf(g);
    const key = structureKey(structure);
    const check = checkOf(g);
    if (check === 'sandbox') return { key, check, reused: Boolean(get.get(key)) };
    // Остров проверяется поиском в ширину по клеткам — дёшево, поэтому всегда заново (реестр только учитывает).
    if (check === 'island') return checkIsland(g).ok ? { key, check, reused: Boolean(get.get(key)) } : undefined;
    const row = get.get(key) as { structure: string; proof: string | null } | undefined;
    if (row && row.structure === structure && row.proof) {
      try {
        const certificate = JSON.parse(row.proof) as Certificate;
        // Запись в БД не принимается на веру: траектория воспроизводится на этой игре.
        if (replayWins(g, certificate)) return { key, check, certificate, reused: true };
      } catch {
        /* испорченная запись — ищем заново */
      }
    }
    const certificate = certifyV6(g);
    return certificate && { key, check, certificate, reused: false };
  }

  /** Учесть доказанное сочетание (вызывается в той же транзакции, что и запись версии). */
  function record(g: GameV6, proof: V6Proof): number {
    const row = upsert.get(proof.key, structureOf(g), proof.check, proof.certificate ? JSON.stringify(proof.certificate) : null) as { uses: number };
    return Number(row.uses);
  }

  return {
    prove,
    record,
    /** Обезличенный список: ключ, вид проверки, сколько раз встретилось. */
    list: () => (list.all() as { id: string; check_kind: V6Check; uses: number }[]).map((r) => ({ key: r.id, check: r.check_kind, uses: Number(r.uses) })),
  };
}

export type V6Registry = ReturnType<typeof openV6Registry>;
