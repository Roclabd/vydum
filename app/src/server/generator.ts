import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { games, gameSchema, tuneGame, type Game, type Idea, type Obstacle } from '../shared/game.ts';
import { mixChoices, mixSchema, parseModelPlan, HEROES, type MixPlan } from '../shared/mix/index.ts';
import { ACT_INFO, ACT_MODE_TITLES, actSchema, parseActModelPlan, type ActPlan } from '../shared/act/index.ts';
import { HttpError } from './errors.ts';

const coreMessages=(data:string):Message[]=>[
 {role:'system',content:'Составь новую игру на русском. Только JSON {title,heroName,items,verbs,program:{rules:[{take:[0],give:2},{take:[2,1],give:3}],goal:3,count:1}}. items от 4 до 8 названий ресурсов, первые два берутся свободно. Цель последний индекс. Правило потребляет 1-3 индекса меньше give и создаёт один give. verbs содержит подпись на правило. Вырази действия и условия из данных. Победа за 4-14 ходов, нужны оба ресурса. При обмене индексов 0 и 1 прежнее решение должно перестать работать. Можно придумывать новые слова. Имена вымышленные. Только буквы, пробелы и дефисы, до 28 символов. Без контактов, личных данных, ссылок и общения с игроком. Если задача не выражается, верни {}.'},
 {role:'user',content:data}];
export type Generator = {
  worldChat?:(messages:Message[],signal:AbortSignal,maxTokens:number)=>Promise<{text:string;tokens?:number}>;
  core?:(data:string,signal:AbortSignal)=>Promise<string>;
  mode: 'local' | 'gigachat' | 'openai' | 'fable';
  generate: (idea: Idea, signal: AbortSignal) => Promise<unknown>;
  /** v2: короткий структурированный выбор плана. Ответ модели проходит отдельный строгий разбор parseModelPlan. */
  planMix?: (text: string, signal: AbortSignal, options?: readonly MixPlan[]) => Promise<MixPlan>;
  /** v4: выбор из короткого списка планов act1. Ответ проходит parseActModelPlan, сервер дополнительно требует план из списка. */
  planAct?: (text: string, signal: AbortSignal, options: readonly ActPlan[]) => Promise<ActPlan>;
};

const clarify = { clarify: true } as const;
export function needsInterpretation(value: unknown) {
  return value !== null && typeof value === 'object' && 'clarify' in value && value.clarify === true &&
    Object.keys(value).length === 1;
}

// All geometry and physical limits belong to the game, including in the offline mode.
function layoutFor(text: string) {
  let n = 0;
  for (const ch of text) n = (n * 31 + ch.charCodeAt(0)) % 10000;
  return n;
}

export function enrich(game: Game, idea: Idea): Game {
  const text = idea.kind === 'idea' ? idea.text : idea.preset;
  const layout = game.layout ?? layoutFor(text);
  const routes: Obstacle[][] = [['star','cloud'], ['cloud','star'], ['bounce','star'], ['star','wind']];
  const route = game.route ?? routes[layout % routes.length];
  const base = { ...game, layout, route };
  if (idea.kind === 'preset') return base;
  const changed = tuneGame(base, text) ?? base;
  if (changed.route) changed.route = [...new Set(changed.route)];
  return changed;
}

export const localGenerator: Generator = {
  mode: 'local',
  async generate(idea) {
    if (idea.kind === 'preset') return enrich(games[idea.preset], idea);
    const text = idea.text.toLowerCase().replaceAll('ё', 'е');
    if (/морожен|ледян|льдин|рос[аыеу]|капл[яиюеь]|цвет(?:ок|ку|ка)|полив|пустын/.test(text)) {
      const ice = /морожен|ледян|льдин/.test(text);
      return enrich({
        ...games.flower, hero: ice ? 'ice' : 'drop',
        heroName: ice ? 'Льдинка' : 'Капля',
        title: ice ? 'Льдинка в пустыне' : games.flower.title,
        law: /сильн\p{L}* солнце|(?:забира|теря|убав|испаря)\p{L}*\s+(?:две|2)/u.test(text) ? 'sun-two' : 'sun-one',
        heroDetail: /полос/.test(text) ? 'stripe' : 'spark',
      }, idea);
    }
    const dragon = /дракон|динозавр/.test(text);
    const fox = /лис(а|иц|ен|у|ой|ка)/.test(text);
    if (!fox && !dragon && !/(?<!\p{L})(?:кот\p{L}*|кошк\p{L}*|пицц\p{L}*|лун\p{L}*|торт\p{L}*|звонк\p{L}*)(?!\p{L})/u.test(text)) return clarify;
    if (/пожар|туши|спаст|спаса|лечит|найти|отыска/.test(text)) return clarify;
    const game = games[/тих|не буд|не разбуд|не просн|не звен|без звон/.test(text) ? 'quiet' : 'wake'];
    const heroName = dragon ? (/динозавр/.test(text) ? 'Дино' : 'Дракон') : fox ? 'Лисёнок' : 'Кот';
    return enrich({
      ...game, heroName, hero: dragon ? 'dragon' : fox ? 'fox' : 'cat',
      title: dragon || fox ? heroName + (game.goal === 'quiet' ? ' и сонная Луна' : ' будит Луну') : game.title,
      law: /уменьш|сжим|суж|меньше/.test(text) ? 'shrink' : game.law,
      heroDetail: /бант/.test(text) ? 'bow' : /звезд/.test(text) ? 'star' :
        /тр[еи]ть|три уха|трехух/.test(text) ? 'third-ear' : 'plain',
    }, idea);
  },
};

const tokenSchema = z.object({ access_token: z.string().min(1).max(8192) });
import {allocate,account} from './meter.ts';
const responseSchema = z.object({
  usage:z.unknown().optional(),
  choices: z.array(z.object({ message: z.object({ content: z.string().max(12_000) }) })).min(1),
});
const endpoints = {
  auth: 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth',
  chat: 'https://api.giga.chat/v1/chat/completions',
  models: 'https://api.giga.chat/v1/models',
};
const prompt = [
  'Собери план аркады по детской фразе. Вход — только идея ребёнка. Верни строго один JSON, без разметки.',
  'Образец для кота: {"title":"Лунная доставка","heroName":"Уголёк","task":"Доставь торт на Луну, не задев звонки.","win":"Торт на крыше, Луна спит!","lose":"Луна проснулась.","theme":"cat","goal":"quiet","law":"steady","heroDetail":"third-ear","hero":"cat","route":["cloud","star"],"sky":"day"}.',
  'Образец для капли: {"title":"Роса в песках","heroName":"Капля","task":"Пройди щель и донеси четыре капли цветку.","win":"Цветок ожил!","lose":"Цветку нужно четыре капли.","theme":"drop","goal":"flower","law":"sun-one","heroDetail":"spark","hero":"drop","route":["wind","bounce"],"sky":"dusk"}.',
  'Выбери один образец. Придумай новые короткие русские тексты, сохрани суть желания. title до 44, heroName до 26, task до 110, win и lose до 85 знаков.',
  'theme строго cat или drop. Для cat герой hero из cat, fox, dragon; цель goal wake (разбудить звоном) или quiet (привезти торт тихо); law steady (обычная пицца) или shrink (уменьшение); heroDetail third-ear, bow, star или plain.',
  'Для drop герой drop или ice, цель flower, law sun-one или sun-two (солнце забирает одну или две капли); heroDetail spark, stripe или plain.',
  'route от 1 до 4 испытаний в твоём порядке из cloud (облако), wind (ветер), bounce (батут), star (необязательная звезда). sky из day, dusk, space.',
  'Не упоминай контакты, ссылки, персональные данные и взрослые темы. Если цель не подходит ни к одной игре, верни {"clarify":true}.',
].join('\\n');

class ProviderError extends Error {
  readonly retryable: boolean;

  constructor(retryable: boolean) {
    super('Ошибка ответа поставщика');
    this.retryable = retryable;
  }
}

async function providerJson(fetcher: typeof fetch, url: string, init: RequestInit): Promise<unknown> {
  const response = await fetcher(url, { ...init, redirect: 'error' });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ProviderError([500, 502, 503, 504].includes(response.status));
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderError(false);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32_768) throw new ProviderError(false);
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}

type Message = { role: 'system' | 'user'; content: string };

const mixGuide = new Map(mixChoices().map(c => [c.mode, c.guide]));

/** Короткий выбор: модели передаётся только релевантный список вариантов, подобранный локально. */
const mixPrompt = (options?: readonly MixPlan[]) => [
  'Ты подбираешь пошаговую головоломку по детской фразе. Верни строго один JSON без разметки:',
  '{"hero":"...","mode":"...","properties":["...","..."],"law":"..."}.',
  'hero из: ' + HEROES.join(', ') + '.',
  ...(options?.length ? [
    'Варианты (mode: свойство+свойство, law — закон по умолчанию; второй закон допустим, если фраза его просит):',
    ...options.map(o => o.mode + ': ' + o.properties.join('+') + ' law=' + o.law + ' · ' + mixGuide.get(o.mode)),
  ] : [
    'Допустимые сочетания (mode: свойство+свойство [законы]; подсказка):',
    ...mixChoices().map(c => c.mode + ': ' + c.properties.join('+') + ' [' + c.laws.join('/') + '] ' + c.guide),
  ]),
  'Выбирай только из списка. Действие героя важнее свойств. Ничего, кроме JSON с четырьмя полями.',
].join('\n');

/** Модели уходит только фраза и короткий список вариантов act1, подобранный локальным разбором. */
const actPrompt = (options: readonly ActPlan[]) => [
  'Ты подбираешь пошаговую игру по детской фразе. Верни строго один JSON без разметки:',
  '{"hero":"...","mode":"...","act":"...","law":"..."}.',
  'hero из: ' + HEROES.join(', ') + '.',
  'Варианты (act mode law · смысл):',
  ...options.map(o => o.act + ' ' + o.mode + ' law=' + o.law + ' · ' + ACT_INFO[o.act][0] + ', ' + ACT_MODE_TITLES[o.mode][0] + ': ' + ACT_INFO[o.act][1]),
  'Выбирай только из списка, ближе всего к смыслу фразы. Ничего, кроме JSON с четырьмя полями.',
].join('\n');

const actMessages = (text: string, options: readonly ActPlan[]): Message[] =>
  [{ role: 'system', content: actPrompt(options) }, { role: 'user', content: text }];

function mixMessages(text: string, options?: readonly MixPlan[]): Message[] {
  return [{ role: 'system', content: mixPrompt(options) }, { role: 'user', content: text }];
}

function unfence(content: string) {
  return content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

function providerFailure(signal: AbortSignal): never {
  if (signal.aborted) throw new HttpError(504, 'generator_timeout', 'Генератор не успел ответить. Попробуй ещё раз.');
  throw new HttpError(502, 'generator_failed', 'Генератор не ответил корректно. Попробуй ещё раз.');
}

/** Токен доступа GigaChat по ключу авторизации. Ключ не логируется и не попадает в ответы. */
async function gigaToken(config: { key: string; scope?: string }, fetcher: typeof fetch, signal: AbortSignal): Promise<string> {
  const auth = tokenSchema.parse(await providerJson(fetcher, endpoints.auth, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + config.key,
      RqUID: randomUUID(),
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({ scope: config.scope ?? 'GIGACHAT_API_PERS' }),
    signal,
  }));
  return auth.access_token;
}

const modelsSchema = z.object({ data: z.array(z.object({ id: z.string().min(1).max(100) })).max(200) });
/** Модели, доступные аккаунту (GET /models, STUDIO §6A). Вызывается только вручную скриптом после согласия владельца:
 * анонс модели не подтверждает доступ, идентификатор для GIGACHAT_MODEL берётся из этого списка. */
export async function gigaModels(config: { key: string; scope?: string }, fetcher: typeof fetch = fetch, signal: AbortSignal = AbortSignal.timeout(20_000)): Promise<string[]> {
  const token = await gigaToken(config, fetcher, signal);
  const list = modelsSchema.parse(await providerJson(fetcher, endpoints.models, { method: 'GET', headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, signal }));
  return list.data.map((m) => m.id).sort();
}

const usageSchema = z.object({ usage: z.object({ total_tokens: z.number().int().min(0) }).optional() });
/** Один запрос к чату GigaChat для стенда оценки (§6A): текст ответа и число токенов. Модель — из config.model
 * (GIGACHAT_MODEL), по умолчанию GigaChat-2. Только по согласию владельца: вызывающий скрипт требует --consent. */
export function gigaChat(config: { key: string; scope?: string; model?: string }, fetcher: typeof fetch = fetch) {
  let token: { value: string; until: number } | undefined;
  return async (messages: Message[], signal: AbortSignal, maxTokens = 400): Promise<{ text: string; tokens: number }> => {
    if (!token || token.until < Date.now()) token = { value: await gigaToken(config, fetcher, signal), until: Date.now() + 25 * 60_000 };
    const raw = await providerJson(fetcher, endpoints.chat, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token.value, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model ?? 'GigaChat-2', temperature: 0.1, max_tokens: maxTokens, messages }),
      signal,
    });
    return { text: responseSchema.parse(raw).choices[0].message.content, tokens: usageSchema.parse(raw).usage?.total_tokens ?? 0 };
  };
}

export function gigaGenerator(config: {
  key: string;
  scope?: string;
  model?: string;
}, fetcher: typeof fetch = fetch): Generator {
  let token: { value: string; until: number } | undefined;
  async function complete(messages: Message[], signal: AbortSignal, maxTokens: number) {
    allocate();
    if (!token || token.until < Date.now()) {
      token = { value: await gigaToken(config, fetcher, signal), until: Date.now() + 25 * 60_000 };
    }
    const answer = responseSchema.parse(await providerJson(fetcher, endpoints.chat, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token.value, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model ?? 'GigaChat-2', temperature: 0.15, max_tokens: maxTokens, messages }),
      signal,
    }));
    account(answer);
    return answer.choices[0].message.content;
  }
  // Одна повторная попытка только при 5xx поставщика; иначе сразу ошибка, без бесконечных повторов.
  async function attempt<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
    for (let index = 0; index < 2; index++) {
      try {
        return await run();
      } catch (error) {
        if (index === 0 && !signal.aborted && error instanceof ProviderError && error.retryable) continue;
        providerFailure(signal);
      }
    }
    return providerFailure(signal);
  }
  return {
    mode: 'gigachat',
    worldChat:gigaChat(config,fetcher),
    core:async(data,signal)=>unfence(await complete(coreMessages(data),signal,600)),
    generate: (idea, signal) => attempt(signal, async () => parseAnswer(await complete([
      { role: 'system', content: prompt },
      { role: 'user', content: idea.kind === 'idea' ? idea.text : games[idea.preset].task },
    ], signal, 700), idea)),
    planMix: (text, signal, options) => attempt(signal, async () => parseModelPlan(unfence(await complete(mixMessages(text, options), signal, 120)))),
    planAct: (text, signal, options) => attempt(signal, async () => parseActModelPlan(unfence(await complete(actMessages(text, options), signal, 120)))),
  };
}

function parseAnswer(content: string, idea: Idea) {
  const parsed = JSON.parse(content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  if (needsInterpretation(parsed)) return parsed;
  if (parsed?.theme !== 'cat' && parsed?.theme !== 'drop') return parsed;
  const preset = parsed.theme === 'cat' ? games.wake : games.flower;
  if (parsed.sky === 'night') parsed.sky = 'space';
  if (idea.kind === 'idea') {
    const text = idea.text.toLowerCase().replaceAll('ё', 'е');
    if (parsed.theme === 'drop' && /капл[аяюие]/.test(text)) parsed.hero = 'drop';
    if (parsed.theme === 'cat') {
      if (/лисен|лисиц|лиса/.test(text)) parsed.hero = 'fox';
      else if (/дракон|динозавр/.test(text)) parsed.hero = 'dragon';
      else if (/кот|кошк/.test(text)) parsed.hero = 'cat';
      if (/бант/.test(text)) parsed.heroDetail = 'bow';
      if (/трехух|три уха|третье ухо/.test(text)) parsed.heroDetail = 'third-ear';
    }
  }
  const validated = gameSchema.safeParse({ ...parsed, version: 1, sections: preset.sections });
  if (!validated.success) return parsed;
  if (idea.kind === 'preset') return validated.data;
  return enrich(validated.data, idea);
}
export function compatibleGenerator(config: {base: string; key: string; model: string; fable?: boolean}, fetcher: typeof fetch = fetch): Generator {
  const url = new URL(config.base);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) {
    throw new Error('Для основного API нужен HTTPS или локальный адрес.');
  }
  if (!url.pathname.endsWith('/chat/completions')) url.pathname = url.pathname.replace(/\/+$/, '') + '/chat/completions';
  async function requestChat(messages: Message[], signal: AbortSignal, extra: object = {}) {
    allocate();
    if (config.fable) {
      const { max_tokens = 1024, response_format } = extra as {max_tokens?:number;response_format?:unknown};
      const system = messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')
        + (response_format ? '\nВерни JSON по схеме: '+JSON.stringify(response_format) : '');
      const raw = await providerJson(fetcher, config.base.replace(/\/+$/, '') + '/v1/messages', {
        method:'POST', signal, headers:{Authorization:'Bearer '+config.key,'anthropic-version':'2023-06-01','Content-Type':'application/json'},
        body:JSON.stringify({model:config.model,max_tokens,system,messages:messages.filter(m=>m.role==='user')})
      });
      const reply=z.object({content:z.array(z.object({type:z.string(),text:z.string().optional()})),
        usage:z.object({input_tokens:z.number(),output_tokens:z.number()}).optional()}).parse(raw);
      const content=reply.content.filter(c=>c.type==='text').map(c=>c.text).join('').trim();
      if (!content) throw new ProviderError(false);
      const answer=responseSchema.parse({choices:[{message:{content:unfence(content)}}],
        usage:reply.usage && {total_tokens:reply.usage.input_tokens+reply.usage.output_tokens}});
      account(answer);
      return answer;
    }
    const answer = responseSchema.parse(await providerJson(fetcher, url.href, {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, stream: false, messages, ...extra }),
    }));
    account(answer);
    return answer;
  }
  async function complete(messages:Message[],signal:AbortSignal,extra:object={}){
    return (await requestChat(messages,signal,extra)).choices[0].message.content;
  }
  return {
    mode: config.fable ? 'fable' : 'openai',
    async worldChat(messages,signal,maxTokens){
      const answer=await requestChat(messages,signal,{max_tokens:maxTokens});
      return {text:answer.choices[0].message.content,tokens:usageSchema.parse(answer).usage?.total_tokens};
    },
    core:async(data,signal)=>unfence(await complete(coreMessages(data),signal,{max_tokens:600})),
    async generate(idea, signal) {
      try {
        return parseAnswer(await complete([
          { role: 'system', content: prompt },
          { role: 'user', content: idea.kind === 'idea' ? idea.text : games[idea.preset].task },
        ], signal), idea);
      } catch {
        return providerFailure(signal);
      }
    },
    async planMix(text, signal, options) {
      try {
        const content = await complete(mixMessages(text, options), signal, {
          max_tokens: 120,
          response_format: { type: 'json_schema', json_schema: { name: 'mix_plan', strict: true, schema: mixSchema() } },
        });
        return parseModelPlan(unfence(content));
      } catch {
        return providerFailure(signal);
      }
    },
    async planAct(text, signal, options) {
      try {
        const content = await complete(actMessages(text, options), signal, {
          max_tokens: 120,
          response_format: { type: 'json_schema', json_schema: { name: 'act_plan', strict: true, schema: actSchema() } },
        });
        return parseActModelPlan(unfence(content));
      } catch {
        return providerFailure(signal);
      }
    },
  };
}

export function configuredProviders(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch): Generator[] {
  if (env.LLM_PROVIDER === 'local') return [localGenerator];
  if (env.LLM_PROVIDER === 'fable') {
    const key=env.FABLE_API_KEY?.trim();
    if (!key) throw Error('Для FableAI нужен FABLE_API_KEY');
    return [compatibleGenerator({base:env.FABLE_BASE_URL?.trim()||'https://api.fableaiapi.com',key,model:env.FABLE_MODEL?.trim()||'claude-opus-5-5',fable:true},fetcher)];
  }
  const providers: Generator[] = [];
  const base = env.OPENAI_BASE_URL?.trim();
  const key = env.OPENAI_API_KEY?.trim();
  const model = env.OPENAI_MODEL?.trim();
  if (base && key && model) providers.push(compatibleGenerator({base, key, model}, fetcher));
  const reserve = env.GIGACHAT_AUTH_KEY?.trim();
  if (reserve && env.LLM_FALLBACK !== 'off') {
    providers.push(gigaGenerator({key: reserve, scope: env.GIGACHAT_SCOPE, model: env.GIGACHAT_MODEL}, fetcher));
  }
  return providers.length ? providers : [localGenerator];
}
