import type { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { center, heroRaster, isReadyHero, type ReviewState } from '../shared/hero-art.ts';
import { parseV6 } from '../shared/v6/contract.ts';
import { HttpError } from './errors.ts';

const digest = (id: string, pixels: string) =>
  createHash('sha256').update('vydum.hero.v1:' + id + ':' + pixels).digest('hex');

// A decision is attached to one immutable version AND its exact indexed pixels.
// A new version never inherits review rights and a player cannot set the status.
export function openHeroReview(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS hero_reviews (
    version_id TEXT PRIMARY KEY REFERENCES versions(id),
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected'))
  ) STRICT`);
  const query = db.prepare('SELECT status FROM hero_reviews WHERE version_id=? AND fingerprint=?');
  const insert = db.prepare("INSERT INTO hero_reviews VALUES (?, ?, 'pending') ON CONFLICT(version_id) DO NOTHING");
  const waiting = db.prepare(`SELECT h.version_id AS id, h.fingerprint, v.game FROM hero_reviews h
    JOIN versions v ON v.id=h.version_id WHERE h.status='pending' ORDER BY h.rowid LIMIT 20`);
  const decide = db.prepare("UPDATE hero_reviews SET status=? WHERE version_id=? AND fingerprint=? AND status='pending'");
  function status(id: string, pixels: string): ReviewState {
    if (!heroRaster.safeParse(pixels).success || center(pixels) !== pixels) return 'private';
    if (isReadyHero(pixels)) return 'approved';
    const value = query.get(id, digest(id, pixels))?.status;
    return value === 'approved' || value === 'rejected' || value === 'pending' ? value : 'private';
  }
  function mayShow(id: string, pixels: string | undefined) {
    return pixels === undefined || status(id, pixels) === 'approved';
  }
  return {
    mayShow,
    request(id: string, pixels: string, submit: boolean) {
      if (submit && status(id, pixels) === 'private') insert.run(id, digest(id, pixels));
      return { status: status(id, pixels) };
    },
    queue() {
      return waiting.all().flatMap(row => {
        try {
          const id = String(row.id), pixels = parseV6(JSON.parse(String(row.game)))?.presentation.heroArt;
          if (!pixels || digest(id, pixels) !== row.fingerprint || status(id, pixels) !== 'pending') return [];
          return [{ id, pixels, fingerprint: row.fingerprint }];
        } catch { return []; }
      });
    },
    decide(id: string, fingerprint: string, decision: 'approved' | 'rejected') {
      if (!decide.run(decision, id, fingerprint).changes) {
        throw new HttpError(409, 'review_changed', 'Рисунок уже проверен или изменился. Обнови список.');
      }
      return { status: decision };
    },
  };
}
