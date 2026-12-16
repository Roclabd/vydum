import {configuredSpaceModels} from './space-provider.ts';
import { strategy, initialSettings } from './strategy.ts';
import { existsSync,writeFileSync,renameSync,readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { resolve } from 'node:path';
import { openStore } from './db.ts';
import { configuredProviders } from './generator.ts';
import { createApp } from './http.ts';
import { createImageService, fileSpriteStore, imageConfig } from './images.ts';
import { createVoice } from './voice.ts';
import { configuredSpecProviders } from './spec-provider.ts';

const host = process.env.VYDUM_HOST ?? '127.0.0.1';
const port = Number(process.env.VYDUM_PORT ?? 8787);
const origin = process.env.VYDUM_ORIGIN ?? 'http://127.0.0.1:' + port;
const providers = configuredProviders(process.env);
const [generator, reserve] = providers;
if (generator.mode !== 'local' && process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
  throw new Error('Для подключения к генератору нужна проверка TLS.');
}
if (generator.mode === 'gigachat') console.log('Основной генератор — GigaChat.');
if (providers.some(p => p.mode === 'gigachat') && !process.env.NODE_EXTRA_CA_CERTS) {
  const root = new X509Certificate(readFileSync(new URL('../../certs/russian_trusted_root_ca.pem', import.meta.url)));
  if (root.fingerprint256 !== 'D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31') {
    throw new Error('Проверь сертификат НУЦ для GigaChat.');
  }
  setDefaultCACertificates([...getCACertificates(), root.toString()]);
}
const store = openStore(process.env.VYDUM_DB === ':memory:' ? ':memory:' : resolve(process.env.VYDUM_DB ?? 'data/vydum.sqlite'));
// Дорисовка (часть C): выключена без IMAGE_PROVIDER=openai-compatible и ключа. Спрайты — data/sprites, общий кэш.
// IMAGE_REVIEW=trusted одобряет спрайт без ручной проверки (только осознанно, на демо); по умолчанию — manual.
const imagesConfig = imageConfig(process.env);
const styleReference = process.env.IMAGE_STYLE_REFERENCE ? readFileSync(resolve(process.env.IMAGE_STYLE_REFERENCE)) : null;
const images = createImageService({
  config: imagesConfig, store: fileSpriteStore(resolve(process.env.VYDUM_SPRITES ?? 'data/sprites')), styleReference,
  review: process.env.IMAGE_REVIEW === 'trusted' ? 'trusted' : 'manual',
});
const ownerKey=process.env.VYDUM_OWNER_KEY;
const settingsFile=resolve((process.env.VYDUM_DB??'data/vydum.sqlite')+'.strategy.json');
if(ownerKey&&(ownerKey.length<24||host!=='127.0.0.1'))throw Error('Панель доступна только локально с ключом от 24 символов');
const specModels = configuredSpecProviders(process.env);
const initial = initialSettings(specModels.length > 0,
  ownerKey && existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile,'utf8')) : undefined);
const control=ownerKey?strategy(initial,s=>{
  writeFileSync(settingsFile+'.tmp',JSON.stringify(s));
  renameSync(settingsFile+'.tmp',settingsFile);
}):specModels.length ? strategy({ ...initial, images: !!imagesConfig }) : undefined;
const voice = createVoice({ dir: resolve(process.env.VYDUM_VOICE_DIR ?? 'data/voice'), url: process.env.VYDUM_TTS_URL || undefined });
const sttUrl = (process.env.VYDUM_STT_URL ?? 'http://127.0.0.1:18862') || undefined;
const app = createApp({ voice, sttUrl,
  groqKey: process.env.GROQ_API_KEY?.trim(), groqModel: process.env.GROQ_STT_MODEL?.trim(),
  spaceModels:configuredSpaceModels(process.env),specModels,strategy:control,ownerKey,store, origin, generator, reserve, localFallback: generator.mode !== 'local' && process.env.LLM_FALLBACK !== 'off', dist: resolve('dist'), mix: process.env.VYDUM_MIX !== 'off', images,
  // Срок выбора плана v4 моделью, мс (по умолчанию 6000).
  planTimeout: Number(process.env.VYDUM_PLAN_TIMEOUT_MS) > 0 ? Number(process.env.VYDUM_PLAN_TIMEOUT_MS) : undefined });

app.listen(port, host, () => console.log('Выдум · ' + origin + ' · генератор ' + generator.mode + ' · дорисовка ' + (imagesConfig ? 'включена' : 'выключена')));
app.on('error', () => {
  console.error('Не удалось открыть порт приложения.');
  store.close();
  process.exitCode = 1;
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => app.close(() => store.close()));
}
