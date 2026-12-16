// Только для generated-plan-check.py: временная SQLite, счётчик вызовов и тестовый провайдер.
// Нет HTTP-заглушки и специальных маршрутов: браузер проходит через штатный createApp.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApp } from '../src/server/http.ts';
import { openStore } from '../src/server/db.ts';

const dir = process.argv[2];
const port = Number(process.argv[3]);
const budget = process.argv[4] ?? '6';
if (!/^(?:off|[0-9]{1,2})$/.test(budget)) throw Error('Некорректная тестовая квота');
if (!dir || ![18890, 18893, 18894, 18895, 18896, 18897, 18898, 18899].includes(port)) throw Error('Запусти generated-plan-check.py');
const configuration = JSON.parse(readFileSync(join(dir, 'responses.json'), 'utf8')) as unknown[];
const delayMs = configuration.some(x => typeof x === 'object' && x !== null && 'delayMs' in x) ? 25000 : 1500;
const store = openStore(join(dir, 'fixture.sqlite'));
const app = createApp({
  store, origin: 'http://127.0.0.1:' + port, dist: resolve('dist'),
  generatedDailyCalls: budget === 'off' ? 0 : Number(budget), generatedTimeoutMs: delayMs,
  generatedProvider: budget === 'off' ? undefined : {
    mock: true,
    async complete(idea, format, signal) {
      appendFileSync(join(dir, 'calls'), '+');
      signal.throwIfAborted();
      if (!idea.trim() || !format.includes('when')) throw Error('В запросе нет идеи или формата');
      const entry = configuration.shift();
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object' && 'delayMs' in entry && 'answer' in entry &&
          entry.delayMs === 19000 && typeof entry.answer === 'string') {
        await import('node:timers/promises').then(t => t.setTimeout(19000,undefined,{signal}));
        return entry.answer;
      }
      throw Error('Лишний вызов провайдера');
    },
  },
});

app.listen(port, '127.0.0.1', () => writeFileSync(join(dir, 'ready'), 'ready'));
process.stdin.resume();
process.stdin.on('end', () => {
  app.close(() => store.close());
  app.closeAllConnections();
});
