import { configuredGeneratedProvider } from './generated-provider.ts';
import { loadQuestThemeCatalog } from './quest-themes/catalog.ts';
import type { QuestTheme } from './quest/routes.ts';
import { createVeniceQuestArt } from './quest-art/venice.ts';
import { aiWorldArtDailyLimit, createAiWorldBackgroundService } from './ai-world/background.ts';
import { createQuestArtService } from './quest-art/service.ts';
import { writeQuestArtPack, type QuestArtSlot } from './quest-art/files.ts';
import type { QuestArtOptions } from './quest-art/http.ts';
import { createAiWorldProvider } from './ai-world/provider.ts';
import { createVeniceAiWorldProvider, veniceCreateTimeoutMs } from './ai-world/venice.ts';
import { reviewAiWorld } from './ai-world/critic.ts';
import type { AiWorldCritic } from './ai-world/routes.ts';
import { veniceDailyLimit } from './ai-world/paid-budget.ts';
import { firstAvailableAiWorldProvider } from './ai-world/fallback.ts';
import { generatedDailyCap } from './generated-games.ts';
import {configuredSpaceModels} from './space-provider.ts';
import { strategy, initialSettings } from './strategy.ts';
import { existsSync,writeFileSync,renameSync,readFileSync,mkdirSync,realpathSync } from 'node:fs';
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
// The shipped one-scene route and deterministic catalogue are available by default.
// An explicit off is still useful for standalone or fallback-only runs.
const aiWorldEnabled = process.env.VYDUM_AI_WORLD !== 'off';
const questsEnabled = process.env.VYDUM_QUESTS !== 'off';
const questModelEnabled = questsEnabled && process.env.VYDUM_QUESTS_MODEL === 'on';
const questArtEnabled = questsEnabled && process.env.VYDUM_AI_ART === 'on';
const aiWorldArtEnabled = aiWorldEnabled && process.env.VYDUM_AI_WORLD_ART === 'on';
const aiWorldArtDailyAttempts = aiWorldArtEnabled ? aiWorldArtDailyLimit(process.env.VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS, () => {
  console.warn('Некорректный VYDUM_AI_WORLD_ART_DAILY_ATTEMPTS: новые фоны не будут генерироваться.');
}) : 0;

// An isolated secret avoids accidentally enabling Groq STT or another generator.
const aiGroqKey = aiWorldEnabled || questModelEnabled ? process.env.VYDUM_AI_WORLD_GROQ_KEY?.trim() : undefined;
const aiVeniceKey = aiWorldEnabled || questModelEnabled || questArtEnabled ? process.env.VYDUM_AI_WORLD_VENICE_KEY?.trim() : undefined;
const aiVeniceDailyCap = veniceDailyLimit(process.env.VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS, () => {
  console.warn('Некорректный VYDUM_AI_WORLD_VENICE_DAILY_ATTEMPTS: используется лимит по умолчанию.');
});
const aiWorldBackup = aiGroqKey ? createAiWorldProvider({ apiKey: aiGroqKey, tokensPerMinute: 8000, fitCompletionToMinuteBudget: true,
  model: process.env.VYDUM_AI_WORLD_GROQ_MODEL?.trim() || undefined }) : undefined;
const configuredCorrectionModel = process.env.VYDUM_AI_WORLD_VENICE_REPAIR_MODEL?.trim() ?? '';
const correctionModel = /^[a-z0-9][a-z0-9._:/-]{0,127}$/iu.test(configuredCorrectionModel) ? configuredCorrectionModel : undefined;
const venice = (apiKey: string, model?: string, defaultTimeoutMs = 4_000) => createVeniceAiWorldProvider({
  apiKey,
  endpoint: process.env.VYDUM_AI_WORLD_VENICE_ENDPOINT?.trim() || undefined,
  model,
  temperature: Number(process.env.VYDUM_AI_WORLD_VENICE_TEMPERATURE ?? .2),
  timeoutMs: Number(process.env.VYDUM_AI_WORLD_VENICE_TIMEOUT_MS ?? defaultTimeoutMs),
  maxCompletionTokens: Number(process.env.VYDUM_AI_WORLD_VENICE_MAX_COMPLETION_TOKENS ?? 2400),
  maxRequestsPerDay: aiVeniceDailyCap,
  reserve: () => store.takePaidAiWorldRequest(aiVeniceDailyCap),
});
const aiWorldPrimary = aiWorldEnabled && aiVeniceKey && aiVeniceDailyCap
  ? venice(aiVeniceKey,process.env.VYDUM_AI_WORLD_VENICE_MODEL?.trim() || undefined,veniceCreateTimeoutMs) : undefined;
const aiWorldCorrection = aiWorldEnabled && aiVeniceKey && aiVeniceDailyCap && correctionModel ? venice(aiVeniceKey,correctionModel) : undefined;
const aiWorldProvider = aiWorldPrimary
  ? firstAvailableAiWorldProvider(aiWorldPrimary,aiWorldBackup,aiWorldCorrection) : aiWorldEnabled ? aiWorldBackup : undefined;

const questModelId = process.env.VYDUM_QUESTS_VENICE_MODEL?.trim() || process.env.VYDUM_AI_WORLD_VENICE_MODEL?.trim();
const questPrimary = questModelEnabled && aiVeniceKey && aiVeniceDailyCap ? createVeniceAiWorldProvider({
  apiKey:aiVeniceKey,endpoint:process.env.VYDUM_AI_WORLD_VENICE_ENDPOINT?.trim() || undefined,
  model:questModelId,temperature:0.2,timeoutMs:2_800,maxCompletionTokens:1_400,
  maxRequestsPerDay:aiVeniceDailyCap,reserve:()=>store.takePaidAiWorldRequest(aiVeniceDailyCap),
}) : undefined;
const questProvider = questModelEnabled ? questPrimary ?? aiWorldBackup : undefined;
function configuredQuestThemes():readonly QuestTheme[] | undefined {
  if(!questsEnabled)return;
  try {
    const catalogue=loadQuestThemeCatalog();
    if(catalogue.themes.length) return catalogue.themes;
  } catch { /* Leave the existing app running if the optional catalog is invalid. */ }
  console.warn('Приключения выключены: нет корректного каталога тем.');
}
const questThemes=configuredQuestThemes();
const criticEnabled = aiWorldEnabled && process.env.VYDUM_AI_WORLD_CRITIC === 'on';
const requestedCriticModel = process.env.VYDUM_AI_WORLD_VENICE_CRITIC_MODEL?.trim() || 'deepseek-v4-1-flash-1017-ultrafast';
const criticProvider = criticEnabled && aiVeniceKey && aiVeniceDailyCap && /^[a-z0-9][a-z0-9._:/-]{0,127}$/iu.test(requestedCriticModel)
  ? createVeniceAiWorldProvider({
    apiKey:aiVeniceKey,endpoint:process.env.VYDUM_AI_WORLD_VENICE_ENDPOINT?.trim() || undefined,
    model:requestedCriticModel,temperature:0,timeoutMs:1700,maxCompletionTokens:256,
    maxRequestsPerDay:aiVeniceDailyCap,reserve:()=>store.takePaidAiWorldRequest(aiVeniceDailyCap),
  }) : undefined;
const aiWorldCritic: AiWorldCritic | undefined = !criticEnabled ? undefined
  : criticProvider ? input=>reviewAiWorld({...input,provider:criticProvider})
  : async ()=>({verdict:'uncertain',categories:[],reason:'unavailable'});
// Opt-in games try the deterministic catalogue first without sending the idea to any legacy model.
// Outside this experiment the old pilot and provider selection stay unchanged.
const generatedPilot = !aiWorldEnabled && process.env.VYDUM_GENERATED_PLAN === 'on';
const legacyEnv = generatedPilot || aiWorldEnabled ? {...process.env, LLM_PROVIDER:'local'} : process.env;
const generatedProvider = !aiWorldEnabled ? configuredGeneratedProvider(process.env) : undefined;
const providers = configuredProviders(legacyEnv);
const [generator, reserve] = providers;
if ((generator.mode !== 'local' || generatedProvider || aiWorldProvider || aiWorldArtEnabled && aiWorldArtDailyAttempts && aiVeniceKey || questThemes && (questProvider || questArtEnabled && aiVeniceKey)) && process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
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
function configuredQuestArt():QuestArtOptions | undefined {
  if(!questThemes || !questArtEnabled)return;
  try {
    const dir=resolve(process.env.VYDUM_AI_ART_DIR || 'data/quest-art');
    mkdirSync(dir,{recursive:true});
    const root=realpathSync(dir);
    const port=()=>store.questArt;
    const provider=aiVeniceKey?createVeniceQuestArt({apiKey:aiVeniceKey}):undefined;
    const service=provider?createQuestArtService({store:port(),provider,files:{async write(hash,assets,clock){
      const files=Object.fromEntries(assets) as Record<QuestArtSlot,Buffer>;
      const result=await writeQuestArtPack(root,hash,files,clock);
      return {sheet:result.sheetHash,backdrop:result.backdropHash};
    }}}):undefined;
    return {root,store:port,...(service?{service:()=>service}:{})};
  } catch {
    console.warn('Иллюстрации приключений недоступны; игры используют значки.');
    return;
  }
}
const questArt=configuredQuestArt();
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
const specModels = aiWorldProvider ? [] : configuredSpecProviders(legacyEnv);
const initial = initialSettings(specModels.length > 0,
  ownerKey && existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile,'utf8')) : undefined);
const control=ownerKey?strategy(initial,s=>{
  writeFileSync(settingsFile+'.tmp',JSON.stringify(s));
  renameSync(settingsFile+'.tmp',settingsFile);
}):specModels.length ? strategy({ ...initial, images: !!imagesConfig }) : undefined;
const voice = createVoice({ dir: resolve(process.env.VYDUM_VOICE_DIR ?? 'data/voice'), url: process.env.VYDUM_TTS_URL || undefined });
const sttUrl = (process.env.VYDUM_STT_URL ?? 'http://127.0.0.1:18862') || undefined;
const aiWorldArt = aiWorldArtEnabled && aiVeniceKey ? createAiWorldBackgroundService(store.aiWorldBackground,
  createVeniceQuestArt({apiKey:aiVeniceKey}), {dailyAttempts:aiWorldArtDailyAttempts}) : undefined;
const app = createApp({ voice, sttUrl, aiWorldEnabled, aiWorldProvider, aiWorldCritic, aiWorldArt,
  quests:questThemes?{themes:questThemes,provider:questProvider,art:questArt}:undefined,
  trustProxy: process.env.VYDUM_TRUST_PROXY === 'on',
  aiWorldObserve: process.env.VYDUM_AI_WORLD_DIAGNOSTICS === 'on' ? value => console.info('AI_WORLD_DIAG ' + JSON.stringify(value)) : undefined,
  generatedProvider, generatedEnabled:generatedPilot, generatedDrafts:generatedPilot && process.env.VYDUM_GENERATED_DRAFTS==='on',
  generatedDailyCalls: generatedDailyCap(process.env),
  generatedTimeoutMs: process.env.VYDUM_GENERATED_TIMEOUT_MS?.trim() ? Number(process.env.VYDUM_GENERATED_TIMEOUT_MS) : undefined,
  groqKey: process.env.GROQ_API_KEY?.trim(), groqModel: process.env.GROQ_STT_MODEL?.trim(),
  spaceModels:aiWorldProvider ? [] : configuredSpaceModels(legacyEnv),specModels,strategy:control,ownerKey,store, origin, generator, reserve, localFallback: generator.mode !== 'local' && process.env.LLM_FALLBACK !== 'off', dist: resolve('dist'), mix: process.env.VYDUM_MIX !== 'off', images,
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
