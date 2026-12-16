#!/usr/bin/env bash
# Запуск локальной копии. Ключи передаются только процессу сервера по явному запросу.
set -euo pipefail
cd "$(dirname "$0")/app"

model=local
voice=off
for arg in "$@"; do
  case "$arg" in
    --model) model=chat ;;
    --messages) model=messages ;;
    --groq) voice=groq ;;
    *) echo 'Запуск: bash start.sh [--model | --messages] [--groq]' >&2; exit 2 ;;
  esac
done
# Установка и сборка не требуют ключей генерации и голоса.
(
  unset OPENAI_API_KEY FABLE_API_KEY GROQ_API_KEY GIGACHAT_AUTH_KEY VYDUM_OWNER_KEY
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm build
)

exec node --input-type=module - "$model" "$voice" <<'NODE'
const [, , mode, voice] = process.argv;
const port = Number(process.env.PORT || 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Проверьте PORT: 1024–65535.');
const host = '127.0.0.1';
const settings = {
  VYDUM_HOST: host, VYDUM_PORT: String(port), VYDUM_ORIGIN: 'http://' + host + ':' + port,
  VYDUM_V6: 'on', VYDUM_RULES: 'on', VYDUM_JOURNEYS: 'on',
  VYDUM_STT_URL: '', VYDUM_TTS_URL: '', LLM_PROVIDER: 'local',
};
function pick(names) {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (!value) throw Error('Не задана переменная ' + name);
    settings[name] = value;
  }
}
if (mode !== 'local') {
  const messages = mode === 'messages';
  const prefix = messages ? 'FABLE_' : 'OPENAI_';
  pick(['BASE_URL', 'MODEL', 'API_KEY'].map(name => prefix + name));
  if (!/^https:\/\//i.test(settings[prefix + 'BASE_URL'])) throw Error('Требуется адрес API с HTTPS.');
  settings.LLM_PROVIDER = messages ? 'fable' : 'openai';
  settings.VYDUM_SPEC_MODEL = 'on';
  settings.VYDUM_SPACE_MODEL = 'on';
}
if (voice === 'groq') {
  pick(['GROQ_API_KEY']);
  if (process.env.GROQ_STT_MODEL?.trim()) pick(['GROQ_STT_MODEL']);
}
// Не включаем другие адаптеры и панель владельца из фона терминала.
for (const name of Object.keys(process.env)) {
  if (!/^(PATH|HOME|TEMP|TMP|TMPDIR|LANG|SYSTEMROOT|USERPROFILE|WINDIR)$/i.test(name)) delete process.env[name];
}
Object.assign(process.env, settings);
await import('./src/server/index.ts');
NODE
