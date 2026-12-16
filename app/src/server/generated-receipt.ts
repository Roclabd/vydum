import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { safeText } from './text-policy.ts';

// Только подписи сервера. Ни исходной фразы, ни ответа модели в этой схеме нет.
const labels = z.array(z.string().min(1).max(256).refine(safeText)).max(16);
const output = z.strictObject({
  source: z.enum(['model', 'cache', 'card', 'draft']),
  kept: labels,
  changed: labels,
  aiAttempts: z.number().int().nonnegative(),
  canUpgrade: z.boolean(),
});
export type GeneratedOutput = z.infer<typeof output>;

/** Привязка к личной версии, не к игре: публикация, копия и общий кэш
 * не наследуют пояснение и историю вызовов другого ребёнка. */
export function openGeneratedReceipts(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS generated_receipts_v1 (
      version_id TEXT PRIMARY KEY REFERENCES versions(id) ON DELETE CASCADE,
      details TEXT NOT NULL CHECK(json_valid(details))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS generated_upgrade_claims_v1 (
      owner TEXT NOT NULL REFERENCES sessions(id),
      request_key TEXT NOT NULL,
      base_id TEXT NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
      ai_attempts INTEGER CHECK(ai_attempts >= 0),
      PRIMARY KEY (owner, request_key)
    ) STRICT;
  `);
  const add = db.prepare('INSERT INTO generated_receipts_v1 (version_id, details) VALUES (?, ?)');
  const read = db.prepare('SELECT details FROM generated_receipts_v1 WHERE version_id = ?');
  const reserve = db.prepare(`
    INSERT INTO generated_upgrade_claims_v1 (owner, request_key, base_id)
    SELECT v.owner, ?, v.id FROM versions v JOIN generated_receipts_v1 r ON r.version_id = v.id
    WHERE v.owner = ? AND v.id = ? AND json_extract(r.details, '$.canUpgrade') = 1
      AND NOT EXISTS (SELECT 1 FROM versions p WHERE p.owner = v.owner AND p.request_key = ?)
    ON CONFLICT(owner, request_key) DO NOTHING
  `);
  const result = db.prepare(`
    SELECT ai_attempts FROM generated_upgrade_claims_v1
    WHERE owner = ? AND base_id = ? AND request_key = ?
  `);
  const attempt = db.prepare(`
    UPDATE generated_upgrade_claims_v1 SET ai_attempts = coalesce(ai_attempts, 0) + 1
    WHERE owner = ? AND base_id = ? AND request_key = ?
  `);
  const finish = db.prepare(`
    UPDATE generated_upgrade_claims_v1 SET ai_attempts = ?
    WHERE owner = ? AND base_id = ? AND request_key = ? AND ai_attempts IS NULL
  `);
  return {
    // Вызывать внутри транзакции saveV6 только для действительно новой версии.
    record(id: string, value: GeneratedOutput) {
      const generated = output.parse(value);
      add.run(id, JSON.stringify(generated));
      return { generated, aiAttempts: generated.aiAttempts };
    },
    lookup(id: string) {
      const text = read.get(id)?.details;
      if (typeof text !== 'string') return {};
      const details = output.safeParse(JSON.parse(text));
      if (!details.success) return {};
      return { generated: details.data, aiAttempts: details.data.aiAttempts };
    },
    // Отдельный атомарный INSERT до вызова модели. Даже если процесс завершится
    // до записи результата, тот же запрос не станет платным второй раз.
    claim(owner: string, baseId: string, key: string): boolean {
      return !db.isTransaction && reserve.run(key, owner, baseId, key).changes === 1;
    },
    hasUpgrade(owner: string, baseId: string, key: string): boolean {
      return !!result.get(owner, baseId, key);
    },
    // Для фоновой работы счётчик фиксируем до ожидания внешней сети.
    countAttempt(owner: string, baseId: string, key: string): void {
      attempt.run(owner, baseId, key);
    },
    // При неудаче новой версии нет: сохраняем лишь счётчик для повтора ответа.
    // NULL означает незавершённое улучшение, ноль — завершённое без модели.
    upgradeResult(owner: string, baseId: string, key: string): number | undefined {
      const n = result.get(owner, baseId, key)?.ai_attempts;
      return typeof n === 'number' ? n : undefined;
    },
    finishUpgrade(owner: string, baseId: string, key: string, attempts: number): void {
      if (!Number.isSafeInteger(attempts) || attempts < 0) throw new RangeError('Неверный счётчик улучшения');
      finish.run(attempts, owner, baseId, key);
    },
  };
}
