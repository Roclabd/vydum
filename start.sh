#!/usr/bin/env bash
# Локальная демонстрация. Внешние вызовы можно включить только явно.
set -euo pipefail

usage() {
  printf '%s\n' 'Запуск: bash start.sh [--live [--art]]' \
    'Без параметров: локальный генератор, внешний ИИ отключён.' \
    '--live: ключ VYDUM_AI_WORLD_VENICE_KEY и суточный предел VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS.' \
    '--art: также задайте VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS; требуется Python с Pillow и WebP.'
}
live=0
art=0
for arg in "$@"; do
  case "$arg" in
    --live) live=1 ;;
    --art) art=1 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
if [[ "$art" == 1 && "$live" != 1 ]]; then
  printf '%s\n' 'Для --art сначала укажите --live.' >&2
  exit 2
fi
if [[ "$live" == 1 ]]; then
  key=${VYDUM_AI_WORLD_VENICE_KEY:-}
  if [[ -z "${key//[[:space:]]/}" ]]; then
    printf '%s\n' 'Задайте VYDUM_AI_WORLD_VENICE_KEY в окружении. Не сохраняйте ключ в репозитории.' >&2
    exit 2
  fi
  unset key
  (
    cd "$(dirname "$0")/app"
    node --input-type=module - "$art" <<'NODE'
import { veniceDailyLimit } from './src/server/ai-world/paid-budget.ts';

function selectedQuota(name) {
  const raw = process.env[name]?.trim() ?? '';
  const count = Number(raw);
  return /^[0-9]+$/u.test(raw) && Number.isSafeInteger(count) && count > 0 ? count : 0;
}
const text = selectedQuota('VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS');
if (!text || text !== veniceDailyLimit(text)) {
  console.error('Укажите поддерживаемый положительный суточный предел VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS.');
  process.exit(2);
}
if (process.argv[2] === '1' && !selectedQuota('VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS')) {
  console.error('Укажите положительный целый суточный предел VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS для --art.');
  process.exit(2);
}
NODE
  )
fi
if [[ "$art" == 1 ]]; then
  if ! python -c "from PIL import features; import sys; sys.exit(not features.check('webp'))" >/dev/null 2>&1; then
    printf '%s\n' 'Для --art требуется команда python с Pillow (поддержка WebP).' >&2
    exit 2
  fi
fi
port=${PORT:-8787}
if ! [[ "$port" =~ ^[0-9]{1,5}$ ]] || (( 10#$port < 1024 || 10#$port > 65535 )); then
  printf '%s\n' 'Проверьте PORT: 1024–65535.' >&2
  exit 2
fi

cd "$(dirname "$0")/app"
(
  # Сборка клиента не наследует переменные провайдеров, серверные ключи или переменные Vite.
  while IFS= read -r name; do
    case "$name" in
      VYDUM_*|VITE_*|OPENAI_*|FABLE_*|ANTHROPIC_*|GROQ_*|GIGACHAT_*|IMAGE_*|VENICE_*|DEEPSEEK_*|LLM_*) unset "$name" ;;
    esac
  done < <(compgen -e)
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm build
)

exec node --input-type=module - "$live" "$art" "$port" <<'NODE'
const [, , live, art, inputPort] = process.argv;
const port = String(Number(inputPort));
const host = '127.0.0.1';
const settings = {
  VYDUM_HOST: host, VYDUM_PORT: port, VYDUM_ORIGIN: 'http://' + host + ':' + port,
  VYDUM_V6: 'on', VYDUM_RULES: 'on', VYDUM_JOURNEYS: 'on',
  VYDUM_AI_WORLD: live === '1' ? 'on' : 'off',
  VYDUM_AI_WORLD_PAIR_GATE: live === '1' ? 'on' : 'off',
  VYDUM_AI_WORLD_ART: art === '1' ? 'on' : 'off',
  VYDUM_QUESTS: 'off', VYDUM_AI_ART: 'off', VYDUM_GENERATED_PLAN: 'off',
  VYDUM_STT_URL: '', VYDUM_TTS_URL: '', LLM_PROVIDER: 'local',
};
if (live === '1') {
  settings.VYDUM_AI_WORLD_VENICE_KEY = process.env.VYDUM_AI_WORLD_VENICE_KEY.trim();
  settings.VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS =
    String(Number(process.env.VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS.trim()));
  if (art === '1') {
    settings.VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS =
      String(Number(process.env.VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS.trim()));
  }
}
// На локальном сервере нет фоновых интеграций, пользовательских TLS-исключений или панели владельца.
for (const name of Object.keys(process.env)) {
  if (!/^(PATH|HOME|TEMP|TMP|TMPDIR|LANG|LC_ALL|SYSTEMROOT|USERPROFILE|WINDIR)$/i.test(name)) delete process.env[name];
}
Object.assign(process.env, settings);
await import('./src/server/index.ts');
NODE
