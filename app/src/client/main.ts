import { requestsRobotMailAi, robotMailRefinement, robotProgramAlternative, robotProgramCard } from '../shared/robot-intent.ts';
import { spatialMismatch, type SpatialMismatch } from '../shared/spatial-intent.ts';
import { spaceSchema } from '../shared/space.ts';
import { knownAction, type KnownAction } from '../shared/mechanics/known-action.ts';
import { unconfirmedTrialFeature } from './v6/fallback-explanation.ts';
import {missingPromise,walkRequest} from './v6/request.ts';
import { clarificationMenu, isSpaceChoice, type ClarificationReply } from './v6/clarification.ts';
import {specFromWords} from '../shared/mechanics/phrase.ts';
import { puzzleChanges, puzzleStages, preferPuzzle, puzzleMatches } from '../shared/mechanics/puzzles.ts';
import { ruleOptions } from '../shared/v6/rule-edit.ts';
import {activityForIdea} from '../shared/activity.ts';
import { wantsSpace } from '../shared/space-gen.ts';
import { ideas, scenery } from './space-catalog.ts';
import {books,themeFor} from './delivery/fixture.ts';
import { prefersWorld } from '../shared/studio-path.ts';
import {mountCore,portrait as studioPortrait} from './core.ts';
import {adventure} from './adventure.ts';
import {worlds as studioWorlds} from '../shared/core.ts';
function coreCard(title:string,author:string,url:string){const card=mixCard(title,author,url);card.querySelector('.card-picture')!.append(node('span','✦ '+title,'core-stamp'));return card}
import {askWhileCreating,applyAnswers} from './author.ts';
import {detailsCaption} from '../shared/details.ts';
import {hushVoice,nickIcon,say,voiceToggle} from './names.ts';
import '@fontsource-variable/montserrat';
import { api, ApiError } from './api.ts';
import { mountOfflineGame } from './offline-game.ts';
import { aiRequestMs, blocksTemplate, cafeRequest, deliveryExample, ideaDeadlineMs as aiUiDeadlineMs, ideaRoute, requestsCarRace, withinDeadline } from './v6/idea-route.ts';
import { rendererFor } from '../shared/v6/board.ts';
import { aiDraftPath, aiPublicPath, getAiWorld, requestAiWorld, type AiWorldDraft, type AiWorldListing } from './v6/ai-world-api.ts';
import { generationModes, mountGeneration, rememberIdea, type GenerationAccount } from './v6/generation.ts';
import { drawPortrait, play } from './player.ts';
import { listen, voiceAvailable, type Listening } from './voice.ts';
import { sound as audioMixer } from './sound/runtime.ts';
import { soundControls } from './sound/controls.ts';
import { honestMenu } from './v6/honest-menu.ts';
import { starterGallery } from './starter-gallery.ts';
import { starterCardFromText } from '../shared/v6/starter-card-list.ts';
import { ideaStarters, kidUiEnabled } from './kid-ui.ts';
import { qrLink } from './share.ts';
import { button, icon, link, node, picture, type Picture } from './ui.ts';
import { stageCount, stageHint, type Attempt } from '../shared/arcade.ts';
import { settingsLabel, type Game, type Idea } from '../shared/game.ts';
import { parseV6, type GameV6 } from '../shared/v6/contract.ts';
import { reasons } from './mix/reasons.ts';
import type { AnyOption, UnsupportedWord } from '../shared/act/intent.ts';
import type { ActPlan } from '../shared/act/index.ts';
import { HERO_NAMES, parseStored, type MixMeta, type ActRecord } from '../shared/stored.ts';
type ActDraft = AnyDraft & {game:ActRecord};
type ActPublished = AnyPublished & {game:ActRecord};
import type { V6Draft,V6Published,V6Listing,AnyDraft, AnyPublished, AnyListing, Draft, Published, MixDraft, MixPublished } from '../server/db.ts';
import art from './assets/login-reference.png';
import './style.css';
import './paper.css';
import './kid-ui.css';
import { sentence } from './mix/words.ts';
import { names } from './mix/art.ts';
import { MODE_TITLES, LAWS as lawPair } from '../shared/mix/rules.ts';
import type { MixPlan } from '../shared/mix/index.ts';
type MixSource={kind:'act-plan';plan:ActPlan}|{kind:'invent'|'mix';text:string}|{kind:'mix-plan';plan:MixPlan};
const draftUrl = (id:string)=>'/lab?draft='+encodeURIComponent(id);
async function showAct(page:HTMLElement,item:ActDraft|ActPublished){
  const {mount}=await import('./act/play.ts');
  if(page.isConnected)onLeave.push(mount(page,item,navigate));
}
async function showMix(page:HTMLElement, item:MixDraft|MixPublished){
  const {mount}=await import('./mix/play.ts');
  if(page.isConnected)onLeave.push(mount(page,item,navigate));
}

type Session = GenerationAccount & { aiWorld?: boolean; aiWorldArt?: boolean; quests?: boolean; aiWorldLibrary?: boolean; saveProfile?: string; journeys?:boolean; versions?:number[]; stt?: boolean; nickname: string | null; generator: 'local' | 'gigachat' | 'openai' | 'fable' };
type Preset = Extract<Idea, { kind: 'preset' }>['preset'];
type PlayableDraft = AnyDraft | V6Draft;
type LocalCoverage = 'covered' | 'unverified';
const localCoverage = (reply: object): LocalCoverage | undefined => {
  const value = (reply as { localCoverage?: unknown }).localCoverage;
  return value === 'covered' || value === 'unverified' ? value : undefined;
};
// The compose endpoint may return a saved game from this or an older engine.
function isComposedDraft(reply: unknown): reply is PlayableDraft {
  if (!reply || typeof reply !== 'object' || Array.isArray(reply) ||
      !('id' in reply) || typeof reply.id !== 'string' || !reply.id.trim() || !('game' in reply)) return false;
  const game = reply.game;
  if (!game || typeof game !== 'object' || Array.isArray(game) || !('version' in game)) return false;
  return game.version === 6 ? Boolean(parseV6(game)) : Boolean(parseStored(game));
}
function isV6(draft:PlayableDraft):draft is V6Draft { return draft.game.version===6 }
const v6Path=(draft:V6Draft)=>draft.game.world.walk?'/lab?walk='+encodeURIComponent(draft.id):draftPath(draft.id)+'&v=6';
type Generation = PlayableDraft | ClarificationReply | {inventChoices:AnyOption[];because:MixMeta['because'];unsupported:UnsupportedWord[];reason:string;replacementTopic?:string} | {mixChoices:MixPlan[]} | { choices: Preset[] };
type Restart = { stage: number; ghost?: ReturnType<ReturnType<typeof play>['getGhost']> };
type Edit = { change: 'law' | 'goal' } | { change: 'idea'; text: string } |
  { change: 'detail'; detail: Game['heroDetail'] };

const root = document.querySelector<HTMLElement>('#app')!;
const draftPath = (id: string) => '/lab?draft=' + encodeURIComponent(id);
const playPath = (id: string) => '/play/' + encodeURIComponent(id);
const examples = {
  wake: ['Звонки для Луны', 'Разбуди Луну звонками'],
  quiet: ['Торт для Луны', 'Доставь торт в тишине'],
  flower: ['Капля ищет цветок', 'Донеси воду до цветка'],
} satisfies Record<Preset, [string, string]>;
const exampleIds = ['wake', 'flower', 'quiet'] as const;
let session: Session | undefined;
let routeToken = 0;
let ideaVisibilityEpoch = 0;
document.addEventListener('visibilitychange', () => { ideaVisibilityEpoch++; });
let onLeave: (() => void)[] = [];
const victories = new Set<string>();
// The hand-off contains no idea text and cannot label a different version.
type TrialReason = 'no-model' | 'unverified' | 'unavailable' | 'timeout' | 'busy';
function isProvenTrialTask(line: unknown): line is string {
  return typeof line === 'string' && line.startsWith('Вместо всей идеи пока одно задание: ') && line.length <= 200;
}
type TrialReceipt = { reason: TrialReason; replacement: boolean; requested?: string };
const templateDrafts = new WeakMap<V6Draft, TrialReceipt>();
const latestTrialReceipt = 'vydum:trial-receipt:v1';
function saveTrialReceipt(draft: V6Draft, trial: TrialReceipt, profile?: string) {
  templateDrafts.set(draft, trial);
  // One receipt per tab, no prompt or arbitrary provider content. Scope
  // to the current account and draft so regular templates never inherit it.
  if (!profile) return;
  try { sessionStorage.setItem(latestTrialReceipt, JSON.stringify({ id: draft.id, profile, ...trial })); }
  catch { /* The in-memory receipt still works when storage is disabled. */ }
}
function trialReceipt(draft: V6Draft, profile?: string): TrialReceipt | undefined {
  const local = templateDrafts.get(draft);
  if (local || !profile) return local;
  try {
    const saved = JSON.parse(sessionStorage.getItem(latestTrialReceipt) ?? 'null');
    if (!saved || saved.id !== draft.id || saved.profile !== profile ||
        typeof saved.reason !== 'string' || !Object.hasOwn(trialReasonText, saved.reason) || typeof saved.replacement !== 'boolean') return;
    const requested = typeof saved.requested === 'string' &&
      /^(?:заданный порядок действий|перемещение предмета по полю|сбор в указанном количестве \(\d{1,2}\))$/u.test(saved.requested)
      ? saved.requested : undefined;
    return {reason:saved.reason, replacement:saved.replacement, requested};
  } catch { return; }
}
const trialReasonText: Record<TrialReason, string> = {
  'no-model': 'ИИ сейчас недоступен.',
  unverified: 'Не получилось проверить правило из твоей идеи.',
  unavailable: 'Не получилось связаться с генератором.',
  timeout: 'Генератор не успел собрать игру.',
  busy: 'Генератор занят.',
};
type ReadyAi = { draft: AiWorldDraft; mountAiWorld: typeof import('./v6/ai-world-screen.ts')['mountAiWorld'] };
// Старые платформенные игры не доказывают произвольную связку условий.
// Не выдаём готовую карту за выполнение нового, явно названного правила.
const explicitAiRule = /(?<![\p{L}\p{N}-])(?:если|когда|тогда|как\s+только|пока\s+не|(?:только|лишь)\s+после|после\s+того\s+как)(?![\p{L}\p{N}-])/iu;
// Opt in on initial load. Never persist the switch, the snapshot, or the user's input.
const demoMode = new URLSearchParams(location.search).get('demo') === 'on';
let lastDemo: { profile: string; draftId: string; game: GameV6 } | undefined;

function demoCafe(input: GameV6): GameV6 | undefined {
  const game = parseV6(input);
  if (!game) return;
  const { presentation, revision } = game;
  if (revision.engine !== 'v6.1' || game.world.dim !== '2d' || !game.world.walk || presentation.heroArt ||
      presentation.hero !== 'dragon' || presentation.names?.source !== 'кафе' ||
      !game.rules.some(rule => rule.id === 'give' || rule.id === 'give-day')) return;
  // Keep the accepted map and rules; omit author-entered labels, tips, art and ancestry.
  return structuredClone({
    ...game,
    presentation: {
      hero: 'dragon', title: 'Кафе дракона', camera: presentation.camera,
      ...(presentation.time ? { time: presentation.time } : {}),
      names: { source: 'кафе', client: 'гость' },
    },
    revision: { engine: revision.engine, seed: revision.seed, parent: null, edit: null },
  });
}


async function readDemo<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch('/api' + path, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok) throw new ApiError(response.status, 'Не удалось проверить доступ к игре.');
  return await response.json() as T;
}

function reportLine(id?: string) {
  const element = node('p', undefined, 'notice');
  if (id) element.id = id;
  element.setAttribute('role', 'status');
  return element;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Попробуй ещё раз.';
}

function showReserveOrigin(page: HTMLElement, game: PlayableDraft['game']) {
  if (!('source' in game) || game.source !== 'fallback') return;
  const notice = reportLine();
  notice.classList.add('load-notice');
  notice.dataset.generationSource = 'fallback';
  notice.textContent = 'Запасной вариант. Игру собрал встроенный генератор; ответ внешней модели не использован.';
  page.append(notice);
}

function current(token: number) {
  return token === routeToken;
}

function resetPage() {
  routeToken++;
  for (const dispose of onLeave) dispose();
  onLeave = [];
  root.className = '';
  root.replaceChildren();
  return routeToken;
}

function navigate(path: string, value?: PlayableDraft, restart?: Restart, generationReady = false, demoProfile?: string, readyAi?: ReadyAi, onGameOpened?: () => void) {
  if (location.pathname + location.search !== path) history.pushState(null, '', path);
  window.scrollTo(0, 0);
  void render(value, restart, generationReady, demoProfile, readyAi, onGameOpened);
}

function shell(active?: 'create' | 'mine' | 'feed') {
  const header = node('header', undefined, 'app-header');
  const top = node('div', undefined, 'topbar');
  const brand = link('Выдум', '/', 'brand');
  const mark = node('img', undefined, 'brand-mark');
  mark.src = '/assets/vydum-mark-v2.svg'; mark.alt = ''; mark.width = 32; mark.height = 32;
  brand.prepend(mark);
  const nav = node('nav', undefined, 'nav');
  nav.setAttribute('aria-label', 'Разделы');
  const pages = [
    ['create', 'Создать', '/', 'plus'],
    ['mine', 'Мои игры', '/mine', 'album'],
    ['feed', 'Лента', '/feed', 'grid'],
  ] as const;
  for (const [page, label, href, glyph] of pages) {
    const item = link(label, href, 'nav-link', glyph);
    if (active === page) item.setAttribute('aria-current', 'page');
    nav.append(item);
  }
  const account = node('div', undefined, 'topbar-account');
  top.append(brand, nav, account);
  if (session?.nickname) {
    const name = node('div', undefined, 'nickname');
    const initial = node('span', Array.from(session.nickname)[0].toLocaleUpperCase('ru'), 'nickname-initial');
    initial.setAttribute('aria-hidden', 'true');
    name.append(initial, node('span', session.nickname, 'nickname-text'));
    account.append(name);
  } else {
    account.append(link('Войти', '/', 'guest-signin', 'person'));
  }
  const audioSettings = soundControls();
  onLeave.push(audioSettings.dispose);
  account.append(audioSettings.element);
  header.append(top);
  const page = node('div', undefined, 'page');
  page.id = 'page';
  page.tabIndex = -1;
  root.append(link('К содержанию', '#page', 'skip-link'), header, page);
  return page;
}

function login(token: number) {
  audioMixer.setWorld('menu');
  root.className = 'welcome';
  const illustration = node('div', undefined, 'login-art');
  const image = node('img');
  image.src = art;
  image.alt = '';
  image.width = 852;
  image.height = 1846;
  illustration.append(image);
  const panel = node('section', undefined, 'login-panel');
  const heading = node('header');
  const title = node('h1');
  const lockup = node('img', undefined, 'login-lockup');
  lockup.src = '/assets/vydum-lockup-v2.svg'; lockup.alt = 'Выдум'; lockup.width = 698; lockup.height = 252;
  title.append(lockup);
  heading.append(title, node('p', 'Придумай игру. Сыграй в неё'));
  const form = node('form');
  const prompt=node('h2','Выбери псевдоним');
  const choices=node('div',undefined,'nick-options');
  const report=reportLine('login-error');
  const submit=button('Начать','primary',undefined,'arrow');
  const more=button('Ещё варианты','text-button',()=>void refresh(),'reset');
  const audio=voiceToggle(()=>selected,'text-button');
  const controls=node('div',undefined,'nick-tools');
  controls.append(more,audio);
  let selected='';
  function lock(busy:boolean){
    more.disabled=busy;submit.disabled=audio.disabled=busy||!selected;
    for(const card of choices.querySelectorAll('button'))card.disabled=busy;
  }
  async function refresh(){
    lock(true);report.textContent='Подбираем имена…';
    try{
      const {options}=await api<{options:string[]}>('/nicknames');
      if(!current(token))return;
      selected=options[0];
      choices.replaceChildren(...options.map((name,i)=>{
        const card=button(name,'nick-card',el=>{
          selected=name;
          for(const c of choices.children)c.setAttribute('aria-pressed',String(c===el));
          say(name);
        });
        card.setAttribute('aria-pressed',String(i===0));
        card.prepend(nickIcon(name.split(' ')[1]));
        return card;
      }));
      report.textContent='';
    }catch(error){report.textContent=errorMessage(error)}
    finally{lock(false)}
  }
  form.append(prompt,choices,controls,report,submit);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(submit.disabled||!selected)return;
    lock(true);report.textContent='Входим…';
    try{
      const next=await api<Session>('/session',{body:{nickname:selected}});
      if(!current(token))return;
      if (lastDemo && next.saveProfile !== lastDemo.profile) lastDemo = undefined;
      session={...session,aiQuota:undefined,legacyModes:undefined,...next};
      // Старый POST сессии не возвращает возможности профиля.
      if (session.versions?.includes(6) && !session.aiQuota) {
        const profile = await api<Session>('/session').catch(() => undefined);
        if (!current(token)) return;
        if (profile && profile.saveProfile === session.saveProfile) {
          session.aiQuota = profile.aiQuota;
          session.aiWorld = profile.aiWorld;
          session.aiWorldArt = profile.aiWorldArt;
          session.aiWorldLibrary = profile.aiWorldLibrary;
        }
      }
      void render();
    }catch(error){report.textContent=errorMessage(error);lock(false)}
  });
  void refresh();
  onLeave.push(()=>hushVoice());
  const audioSettings = soundControls();
  onLeave.push(audioSettings.dispose);
  panel.append(heading, form, link('Заглянуть в ленту', '/feed', 'text-link login-feed', 'grid'), audioSettings.element);
  root.append(illustration, panel);
}

function microphone(input: HTMLTextAreaElement, report: HTMLElement, label = 'Голосом', creator = false) {
  const local = session?.stt === true;
  if (!voiceAvailable(local)) return;
  let recording: Listening | undefined;
  let lastVoice: { base: string; value: string } | undefined;
  let writingVoice = false;
  if (creator) input.addEventListener('input', () => { if (!writingVoice) lastVoice = undefined; });
  const control = button(label, 'outline mic', trigger => {
    if (recording) {
      recording.stop();
      return;
    }
    let finished = false;
    function finish() {
      finished = true;
      recording = undefined;
      trigger.setAttribute('aria-pressed', 'false');
      if (['Слушаем…', 'Распознаём…'].includes(report.textContent ?? '')) report.textContent = '';
    }
    trigger.setAttribute('aria-pressed', 'true');
    report.textContent = 'Слушаем…';
    try {
      const next = listen(text => {
        const base = creator && lastVoice?.value === input.value ? lastVoice.base : input.value.trim();
        input.value = (base ? base + ' ' + text : text).slice(0, input.maxLength);
        if (creator) lastVoice = { base, value: input.value };
        writingVoice = true;
        try { input.dispatchEvent(new Event('input')); } finally { writingVoice = false; }
        if (kidUiEnabled()) {
          report.textContent = 'Фразу можно поправить перед запуском.';
          input.focus();
        }
      }, message => {
        report.textContent = message;
        if (kidUiEnabled()) input.focus();
        finish();
      }, finish, local, () => { report.textContent = 'Распознаём…'; });
      if (!finished) recording = next;
    } catch (error) {
      report.textContent = errorMessage(error);
      if (kidUiEnabled()) input.focus();
      finish();
    }
  }, 'mic');
  control.setAttribute('aria-pressed', 'false');
  const cancel = () => recording?.cancel();
  onLeave.push(cancel);
  return { control, cancel };
}

function submitArea(id: string, labelText: string, placeholder: string, message: string, rows = 3, kid = false, create = false) {
  const label = node('label', labelText);
  label.htmlFor = id;
  const input = node('textarea');
  input.id = id;
  input.rows = rows;
  input.maxLength = 280;
  input.placeholder = placeholder;
  const report = reportLine(id + '-message');
  input.setAttribute('aria-describedby', report.id);
  const form = node('form', undefined, 'idea-form');
  const voice = microphone(input, report, create ? 'Сказать' : undefined, create);
  const actions = node('div', undefined, 'form-actions');
  const submit = button(message, 'primary', undefined, 'star');
  submit.id = id + '-submit';
  const mic = voice?.control ?? (kid || create ? button(create ? 'Сказать' : 'Голосом', 'outline mic', () => {
    report.textContent = 'Микрофон недоступен. Напиши здесь.';
    input.focus();
  }, 'mic') : undefined);
  actions.append(submit);
  if (mic) {
    if (create) actions.prepend(mic);
    else actions.append(mic);
  }
  form.append(label, input, actions, report);
  if (!kid && !create) actions.before(report);
  if (create) {
    form.classList.add('creator-idea');
    const privacy = node('p', 'Голос может уйти в интернет. Не называй имя и адрес.', 'input-note');
    privacy.id = id + '-voice-note';
    mic?.setAttribute('aria-describedby', privacy.id);
    actions.after(privacy);
  } else if (voice) {
    const privacy = node('p', kid ? 'Голос может уйти через интернет. Не называй имя и адрес.' :
      'Запись может обрабатываться облачным сервисом. Не называй имя и контакты. Можно писать текстом.', 'input-note');
    privacy.id = id + '-voice-note';
    voice.control.setAttribute('aria-describedby', privacy.id);
    form.append(privacy);
  }
  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
    report.textContent = '';
  });
  function read() {
    const text = input.value.trim();
    if (text) return text;
    input.setAttribute('aria-invalid', 'true');
    report.textContent = 'Напиши или скажи пару слов.';
    input.focus();
  }
  function disable(disabled: boolean) {
    input.readOnly = disabled;
    submit.disabled = disabled;
    if (mic) mic.disabled = disabled;
    if (disabled) voice?.cancel();
  }
  return { form, input, report, submit, read, disable };
}

function exampleButton(preset: Preset, action: () => void) {
  const [title, description] = examples[preset];
  const control = node('button', undefined, 'example example-' + preset);
  control.type = 'button';
  const text = node('span', undefined, 'example-text');
  text.append(node('strong', title), node('small', description));
  control.append(picture(preset, 'example-picture'), text, icon('arrow'));
  control.addEventListener('click', action);
  return control;
}

let pendingWorld = '';
function creator(token: number) {
  const kid = kidUiEnabled();
  audioMixer.setWorld('menu');
  const page = shell('create');
  const hero = node('section', undefined, 'creator-hero');
  const intro = node('div', undefined, 'creator-intro');
  intro.append(node('h1', 'Придумай игру'), node('p', 'Собери фразу или напиши свою.'));
  hero.append(intro, picture('hero', 'hero-picture'));
  const layout = node('div', undefined, 'creator-layout');
  const editor = node('section', undefined, 'idea-paper');
  const questMode = session?.quests === true && !!session.nickname;
  const idea = submitArea('game-idea', kid ? 'Во что хочешь сыграть?' : 'Твоя идея',
    questMode ? 'Кто герой, где он и что хочет сделать?' :
      kid ? 'Я хочу быть… и…' : 'Кот летит на пицце и везёт торт Луне…', 'Сделать игру', 3, kid, true);
  // Only this tab and this signed-in profile can resume the unsent idea.
  // Never include it in URLs, history state, or the game record.
  const profile = session?.saveProfile;
  const key = profile ? 'vydum.idea.v1.' + profile : undefined;
  let ideaRevision = 0;
  if (key) {
    try { idea.input.value = (sessionStorage.getItem(key) ?? '').slice(0, idea.input.maxLength); } catch { /* Optional. */ }
  }
  idea.input.addEventListener('input', () => {
    ideaRevision++;
    if (key) try {
      if (idea.input.value) sessionStorage.setItem(key, idea.input.value.slice(0, idea.input.maxLength));
      else sessionStorage.removeItem(key);
    } catch { /* The form works with storage blocked. */ }
  });
  const submittedIdeas = new WeakMap<AbortController, { value: string; revision: number; visibility: number }>();
  function confirmOpen(run: AbortController) {
    return confirmIdea(submittedIdeas.get(run));
  }
  function confirmIdea(snapshot?: { value: string; revision: number; visibility: number }) {
    return () => {
      if (!key || !snapshot?.value.trim() || session?.saveProfile !== profile || document.hidden ||
        snapshot.revision !== ideaRevision || snapshot.visibility !== ideaVisibilityEpoch ||
        snapshot.value !== idea.input.value) return;
      try {
        if (sessionStorage.getItem(key) === snapshot.value) sessionStorage.removeItem(key);
      } catch { /* Optional. */ }
    };
  }
  function savedOption(anchor: HTMLAnchorElement, run: AbortController, keepIdea = false) {
    anchor.onclick = event => {
      if (!current(token) || run.signal.aborted || generating || event.button || event.altKey ||
        event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      navigate(anchor.pathname + anchor.search, undefined, undefined, false, undefined, undefined, keepIdea ? undefined : confirmOpen(run));
    };
    return anchor;
  }
  const generatorName = session?.generator === 'gigachat' ? 'GigaChat' : session?.generator === 'openai' ? 'OpenAI' : session?.generator === 'fable' ? 'Claude · FableAI' : '';
  if (generatorName || session?.aiWorld || questMode) {
    const privacy = node('p', session?.aiWorld || questMode
      ? 'Если игру собирает ИИ, идея передаётся сервису. Не пиши имя, телефон или адрес.'
      : 'Идея может быть передана в ' + generatorName + '. Не указывай имя, телефон или адрес.', 'input-note');
    privacy.id = 'generation-note';
    idea.input.setAttribute('aria-describedby', idea.report.id + ' ' + privacy.id);
    idea.form.append(privacy);
  }
  const enabled=session?.versions?.includes(2);
  const arcade=button('Играть с прыжками','quiet',()=>{
    const text=idea.read();if(text)void generate({kind:'idea',text});
  });
  if(enabled){
    editor.append(sentence(idea.input,!kid));
    if(!kid&&session?.versions?.includes(4)){
      const preview=node('div',undefined,'draft-preview');
      idea.input.after(preview);
      let timer=0,revision=0;
      const update=()=>{
        clearTimeout(timer);
        const turn=++revision,text=idea.input.value.trim();
        preview.replaceChildren();
        if(text.length<3)return;
        timer=window.setTimeout(async()=>{
          try {
            const theme=themeFor(text);
            const wish=session?.versions?.includes(6)?walkRequest(text,!!theme):undefined;
            if(wish&&wish.action!=='serve'){
              const effect=wish.action==='build'?'взять материал и дойти до флага':'привести малышей домой';
              preview.replaceChildren(reasons([{word:wish.word,part:'action',effect}]));
              return;
            }
            if(theme){
              const {names,use}=books[theme];
              preview.replaceChildren(reasons([{word:names.source,part:'action',effect:use+' → '+names.ice}]));
              return;
            }
            const {inventAny}=await import('../shared/act/intent.ts');
            if(!current(token)||turn!==revision)return;
            const parsed=inventAny(text);
            const important=parsed.because.filter(b=>b.part==='action'||b.part==='unsupported'||b.part==='rule');
            if(important.length)preview.replaceChildren(reasons(important.slice(0,2)));
          }catch{/* При отсутствии локального разбора выбор покажет сервер. */}
        },280);
      };
      idea.input.addEventListener('input',update);update();
      onLeave.push(()=>{clearTimeout(timer);revision++});
    }
    idea.input.rows=2;
    idea.form.append(arcade);
  }
  const modes = !questMode && !session?.aiWorld && session?.versions?.includes(6) ? generationModes(session, idea.submit) : undefined;
  if (modes) idea.form.querySelector('.form-actions')!.before(modes.element);
  editor.append(idea.form);
  const presets = node('section', undefined, 'presets');
  const presetTitle = node('h2', 'Или возьми готовую идею');
  presetTitle.tabIndex = -1;
  const list = node('div', undefined, 'examples');
  const options = node('section', undefined, 'presets kid-choices');
  const more = node('details', undefined, 'kid-more');
  const secondary = node('div', undefined, 'kid-secondary');
  const fillIdea = (text: string) => {
    idea.input.value = text;
    idea.input.dispatchEvent(new Event('input'));
    idea.input.focus();
  };
  const hints = session?.aiWorld === true && session.nickname ? node('div', undefined, 'idea-hints') : undefined;
  if (hints) {
    const examples = [
      ['🦊 Лисёнок', 'Когда лисёнок зажигает три фонаря, мост появляется сам'],
      ['🐝 Пчела', 'Пчела несёт нектар в улей, но под дождём летать нельзя'],
    ];
    hints.setAttribute('role', 'group');
    hints.setAttribute('aria-label', 'Примеры идей');
    hints.append(node('span', 'Идеи:'));
    for (const [label, text] of examples) {
      const chip = button(label, 'outline', () => fillIdea(text));
      chip.setAttribute('aria-label', 'Подставить идею: ' + text);
      hints.append(chip);
    }
    // Let children switch examples, but don't overwrite their own draft.
    const refresh = () => {
      hints.hidden = !!idea.input.value.trim() && !examples.some(([, text]) => text === idea.input.value);
    };
    idea.input.addEventListener('input', refresh);
    refresh();
    idea.input.after(hints);
  }
  const starters = starterGallery({ v6: !!session?.versions?.includes(6), spaces: !!(enabled && session?.journeys),
    choose: id => void openAnswer(id), flat: () => navigate('/lab?starter=flat'),
    launch: card => { fillIdea(card.text); idea.form.requestSubmit(); } });
  const galleryTitle = starters.querySelector('h2');
  if (galleryTitle) galleryTitle.textContent = 'Готовые игры';
  presets.append(presetTitle, list);
  layout.append(editor, presets);
  page.append(hero, layout);
  if(session?.versions?.includes(5)) {
    const sample=button('Попробуй кафе дракона','primary',()=>{
      idea.input.value='Кафе дракона, который ест только холодные облака';
      idea.input.dispatchEvent(new Event('input'));void generate({kind:'invent',text:idea.input.value})
    });
    presets.append(sample);
    const delivery=button(session?.versions?.includes(6)?'Доставка мороженого':'Доставка мороженого · проба','quiet',()=>{
      idea.input.value = deliveryExample;
      idea.input.dispatchEvent(new Event('input'));
      idea.form.requestSubmit();
    });
    presets.append(delivery);
  }
  if (enabled && session?.journeys) {
    const examples = node('section',undefined,'sp-examples');
    examples.append(node('h2','Миры для исследования'));
    const shelf=node('div');
    for(const [i,label] of ['Кафе в небе','Почта','Муравей','Рыбки','Орбита','Мой парк','Ночной кот','Лёд'].entries()){
      const card=button(label,'sp-example',()=>{
        idea.input.value=ideas[i];
        idea.input.dispatchEvent(new Event('input'));
        idea.input.focus();
      });
      card.prepend(node('b',['🍦','✉','🐜','🐠','🪐','🎡','🐈','❄'][i]));
      shelf.append(card);
    }
    const extra=node('div',undefined,'sp-activities');
    for(const [label,symbol,text] of [
      ['Робот','🤖',robotProgramCard],
      ['Гонки','🌤️','Гонки на облаках'],
      ['Питомцы','🐾','Магазин необычных питомцев'],
      ['Поезда','🚂','Управление железной дорогой'],
      ['Великаны','🏙️','Строительство города для великанов'],
      ['Гравитация','🧭','Экспедиция в мир с изменяемой гравитацией'],
    ]){
      const card=button(label,'sp-example',()=>{
        idea.input.value=text;
        idea.input.dispatchEvent(new Event('input'));
        idea.input.focus();
      });
      card.prepend(node('b',symbol));
      extra.append(card);
    }
    examples.append(shelf,node('h2','Управляй и строй · 2D'),extra);
    editor.append(examples);
    const island = link(kid ? 'Готовый мир 3D: полёт над островом' : 'Полёт над островом',
      '/lab?world=island', kid ? 'text-link' : 'button quiet');
    if (kid) {
      const note = node('p', 'Из текста или голоса обычно получается 2D-игра. ', 'input-note');
      note.append(island);
      idea.form.querySelector('.form-actions')!.after(note);
    }
    presets.append(
      link('Придумай мир · 3D', '/lab?world=journey', 'button primary'),
      ...(kid ? [] : [island]),
      link('Гонка у вулканов', '/lab?world=island&terrain=volcano', 'button quiet'),
      link('Сад облачка', '/lab?world=garden', 'button quiet'),
    );
    idea.form.append(button('Собрать мир по моей идее', 'quiet', () => {
      const text = idea.read();
      if (!text) return;
      if (requestsCarRace(text)) { showUnsupportedCarRace(); return; }
      if (showRobotMailRefinement(text)) return;
      // Keep the child's text out of URLs and browser history.
      if ((activityForIdea(text)||wantsSpace(text))) { void createSpace(text); return; }
      pendingWorld = text;
      navigate('/lab?world=journey');
    }));
  }
  if(enabled && worldEnabled('moon'))presets.append(link('Луна под столом · 3D','/lab?world=moon','button primary'));
  if(enabled && worldEnabled('rain'))presets.append(link('Лифт для дождя','/lab?world=rain','button quiet'));

  if (kid) {
    page.classList.add('kid-create');
    hero.remove();
    for (const child of [...editor.children, ...idea.form.querySelectorAll(':scope > button')]) {
      if (child !== idea.form) secondary.append(child);
    }
    more.append(node('summary', 'Ещё игры и идеи'), secondary);
    secondary.append(ideaStarters(fillIdea), presets);
    options.hidden = true;
    editor.append(starters, options, more);
  } else { editor.append(starters); }
  function showChoices() {
    if (!kid) return;
    options.append(presetTitle, list);
    options.inert = options.hidden = false;
  }

  let generating = false;
  let pending: AbortController | undefined;
  const questHost = node('div');
  let closeOffline: (() => void) | undefined;
  onLeave.push(() => closeOffline?.());
  let startedAt = 0;
  let expiresAt = 0;
  let aiDeadline: AbortSignal | undefined;
  let waiting = 0;
  let replayCheck: AbortController | undefined;
  let disposeReplay: (() => void) | undefined;
  const replayArea = node('section');
  replayArea.hidden = true;
  const replayBody = node('div');
  const replayStatus = reportLine();
  const replayButton = button('Последняя игра', 'quiet', () => void openLastDemo(), 'play');
  replayButton.hidden = !demoMode || !lastDemo || session?.saveProfile !== lastDemo.profile;
  const replayBack = button('К форме', 'quiet', () => closeDemoReplay(true), 'back');
  if (demoMode) {
    idea.form.before(node('p', 'Демо запоминает последнюю сборку «Кафе дракона» в этой вкладке.', 'input-note'), replayButton, replayStatus);
    replayArea.append(node('h2', 'Последняя игра'), node('p', 'Открыта уже собранная игра, а не ответ на новую идею.'), replayBack, replayBody);
    page.append(replayArea);
    const hideReplay = () => { if (document.hidden && disposeReplay) closeDemoReplay(false); };
    document.addEventListener('visibilitychange', hideReplay);
    onLeave.push(() => {
      replayCheck?.abort();
      disposeReplay?.();
      document.removeEventListener('visibilitychange', hideReplay);
    });
  }

  function openGeneratedV6(draft: V6Draft, opened?: () => void) {
    navigate(v6Path(draft), draft, undefined, true, demoMode ? session?.saveProfile : undefined, undefined, opened);
  }

  function closeDemoReplay(focus: boolean) {
    disposeReplay?.();
    disposeReplay = undefined;
    replayBody.replaceChildren();
    replayArea.hidden = true;
    layout.hidden = hero.hidden = false;
    if (focus) replayButton.focus();
  }

  async function openLastDemo() {
    const saved = lastDemo;
    if (!demoMode || !saved || session?.saveProfile !== saved.profile || generating || replayCheck) return;
    const run = new AbortController();
    replayCheck = run;
    replayButton.disabled = true;
    replayStatus.textContent = 'Проверяем профиль и доступ к игре…';
    const currentReplay = () => current(token) && replayCheck === run && saved === lastDemo && !run.signal.aborted;
    try {
      const active = await readDemo<Session>('/session', run.signal);
      if (!currentReplay()) return;
      if (!active.nickname || active.saveProfile !== saved.profile) {
        lastDemo = undefined;
        replayButton.hidden = true;
        replayStatus.textContent = 'Профиль сменился. Последняя игра недоступна.';
        return;
      }
      // A fresh read confirms that this private version still belongs to the active session.
      const owned = await readDemo<V6Draft>('/drafts/' + encodeURIComponent(saved.draftId) + '/v6', run.signal);
      if (!currentReplay()) return;
      if (owned.id !== saved.draftId) throw Error('Не удалось подтвердить игру.');
      const { mountWalk } = await import('./v6/walk.ts');
      if (!currentReplay()) return;
      layout.hidden = hero.hidden = true;
      replayArea.hidden = false;
      disposeReplay = mountWalk(replayBody, { game: saved.game, kind: 'demo-replay' }, navigate, null);
      replayStatus.textContent = '';
      replayBack.focus();
    } catch (error) {
      if (!currentReplay()) return;
      closeDemoReplay(false);
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        lastDemo = undefined;
        replayButton.hidden = true;
      }
      replayStatus.textContent = 'Последняя игра недоступна. Проверь связь и войди в свой профиль.';
    } finally {
      if (replayCheck === run) replayCheck = undefined;
      if (current(token)) replayButton.disabled = generating;
    }
  }
  // The preset request contains only a catalog ID. It never uses the child's text or the external model.
  const recovery = node('div', undefined, 'form-actions');
  recovery.hidden = true;
  recovery.append(button('Открыть готовую игру «Капля ищет цветок»', 'quiet', () =>
    void generate({ kind: 'preset', preset: 'flower' }), 'play'));
  idea.form.after(recovery);

  function showGenerationError(error: unknown, offerExample = true) {
    recovery.hidden = !offerExample || !(error instanceof ApiError && [502, 503, 504].includes(error.status));
    idea.report.textContent = errorMessage(error) + (recovery.hidden ? '' : ' Твоя идея осталась в поле.');
    if (error instanceof ApiError && error.status === 422) idea.input.setAttribute('aria-invalid', 'true');
    idea.report.scrollIntoView({ block: 'nearest' });
  }
  let waitingCue = 0;
  const cancel = button('Отменить', 'quiet kid-cancel', () => {
    if (!pending) return;
    pending.abort();
    stopGeneration(pending);
    delete idea.report.dataset.aiWorld;
    idea.report.textContent = 'Сборка отменена. Твоя идея здесь.';
    idea.input.focus();
  });
  cancel.hidden = true;
  if (kid || demoMode || session?.aiWorld) idea.form.querySelector('.form-actions')!.append(cancel);
  onLeave.push(() => { pending?.abort(); clearTimeout(waiting); clearTimeout(waitingCue); });

  function startGeneration(progress: string, bounded = false) {
    const run = new AbortController();
    pending = run;
    submittedIdeas.set(run, { value: idea.input.value, revision: ideaRevision, visibility: ideaVisibilityEpoch });
    startedAt = performance.now();
    expiresAt = Date.now() + aiUiDeadlineMs;
    aiDeadline = bounded || session?.aiWorld ? AbortSignal.timeout(aiUiDeadlineMs) : undefined;
    questHost.inert = true;
    generating = true;
    replayCheck?.abort();
    replayStatus.textContent = '';
    replayButton.disabled = true;
    recovery.hidden = true;
    idea.disable(true);
    if (hints) hints.inert = true;
    if (modes) modes.element.inert = true;
    arcade.disabled = true;
    if (kid) {
      starters.inert = more.inert = options.inert = true;
    }
    if (kid || demoMode || session?.aiWorld) cancel.hidden = false;
    delete idea.report.dataset.aiWorld;
    idea.report.textContent = demoMode ? 'Запрашиваем игру…' : progress;
    if (demoMode) waiting = window.setTimeout(() => {
      if (accepts(run)) idea.report.textContent = 'Ждём ответ сервера. Можно отменить.';
    }, 750);
    void audioMixer.unlock().then(() => { if (accepts(run)) audioMixer.cue('generate'); });
    waitingCue = window.setTimeout(() => { if (accepts(run)) audioMixer.cue('wait'); }, 1_200);
    return run;
  }
  function accepts(run: AbortController) {
    return current(token) && pending === run && !run.signal.aborted;
  }
  function stopGeneration(run: AbortController) {
    if (pending !== run) return;
    clearTimeout(waitingCue);
    clearTimeout(waiting);
    replayButton.disabled = false;
    pending = undefined;
    aiDeadline = undefined;
    questHost.inert = false;
    generating = false;
    idea.disable(false);
    if (hints) hints.inert = false;
    if (modes) modes.element.inert = false;
    arcade.disabled = false;
    starters.inert = more.inert = options.inert = false;
    cancel.hidden = true;
    editor.classList.remove('assembling', 'sp-loading');
    for (const control of list.querySelectorAll('button')) control.disabled = false;
  }

  const generationSignal = (run: AbortController) => aiDeadline
    ? AbortSignal.any([run.signal, aiDeadline]) : run.signal;

  // A server coverage verdict overrides legacy client heuristics. Old servers
  // and routes without a verdict (for example 3D spaces) keep their old path.
  function legacyDraftNeedsAi(text: string, result: PlayableDraft) {
    if (isV6(result)) return result.generated?.source === 'draft';
    const game = result.game;
    // Some old drafts have no coverage verdict but name exactly what did not
    // survive. Do not silently accept the substitute or parse UI prose.
    return explicitAiRule.test(text) || ((game.version === 2 || game.version === 4) &&
      game.because?.some(reason => reason.part === 'missing' || reason.part === 'unsupported') === true);
  }
  function needsAi(text: string, result: object, legacy: boolean) {
    if (!session?.aiWorld || starterCardFromText(text)) return false;
    const coverage = localCoverage(result);
    return coverage === 'unverified' || (coverage === undefined && legacy);
  }
  // Never send a rejected/moderated request or an exact authored card to a second generator.
  async function tryAiWorld(text: string, run: AbortController, showLocal: (reason?: TrialReason) => void | Promise<void>, primary = false) {
    const spatial = spatialMismatch(text);
    if (spatial) { showSpatialMismatch(spatial); return; }
    if (!session?.aiWorld || starterCardFromText(text)) { await showLocal(); return; }
    clearTimeout(waiting);
    idea.report.dataset.aiWorld = 'waiting';
    idea.report.textContent = 'Придумываем карту и проверяем, можно ли выиграть…';
    waiting = window.setTimeout(() => {
      if (accepts(run) && idea.report.dataset.aiWorld === 'waiting')
        idea.report.textContent = 'Ещё немного… Твоя идея на месте.';
    }, 5_000);
    const focusReport = () => {
      idea.report.tabIndex = -1;
      idea.report.focus({ preventScroll: true });
      idea.report.scrollIntoView({ block: 'center' });
    };
    async function failed(message: string, offerExample = true, reason: TrialReason = 'unavailable') {
      await showLocal(reason);
      if (primary || !accepts(run)) return;
      if (kid && !options.hidden) idea.form.after(options);
      recovery.hidden = !offerExample || (kid && !options.hidden);
      idea.report.textContent = message + ' Твоя идея осталась в поле.';
      idea.report.dataset.aiWorld = 'failed';
      focusReport();
    }
    // AbortSignal.timeout counts active time. A suspended tab may resume after
    // the wall deadline, before the timeout event has had a chance to run.
    const limit = primary ? aiRequestMs : aiUiDeadlineMs;
    const expired = () => aiDeadline?.aborted || Date.now() >= expiresAt - (aiUiDeadlineMs - limit) ||
      performance.now() - startedAt >= limit;
    const loading = new AbortController();
    try {
      if (expired()) return await failed('Собрать игру вовремя не получилось.', true, 'timeout');
      const signal = AbortSignal.any([generationSignal(run), loading.signal, AbortSignal.timeout(limit)]);
      const [draft, { mountAiWorld }] = await withinDeadline(signal, () =>
        Promise.all([requestAiWorld(text, signal), import('./v6/ai-world-screen.ts')]));
      if (!accepts(run)) return;
      if (expired()) return await failed('Собрать игру вовремя не получилось.', true, 'timeout');
      navigate(aiDraftPath(draft.id), undefined, undefined, true, undefined, { draft, mountAiWorld }, confirmOpen(run));
    } catch (error) {
      if (!accepts(run)) return;
      if (blocksTemplate(error)) {
        reportRejection(error);
        focusReport();
        return;
      }
      if (expired() || error instanceof ApiError && error.status === 504)
        return await failed('Собрать игру вовремя не получилось.', true, 'timeout');
      await failed(error instanceof ApiError && error.status === 429
        ? 'Сейчас собираем другие игры. Попробуй чуть позже или выбери готовую.'
        : 'Эту игру пока не удалось собрать. Можно выбрать готовую.', true,
        error instanceof ApiError && error.status === 429 ? 'busy' :
        error instanceof ApiError && error.code === 'ai_world_unverified' ? 'unverified' : 'unavailable');
    } finally {
      loading.abort();
      if (accepts(run) && idea.report.dataset.aiWorld === 'waiting') delete idea.report.dataset.aiWorld;
    }
  }

  function showSpatialMismatch(reason: SpatialMismatch, draft?: PlayableDraft, run?: AbortController) {
    clearTimeout(waiting);
    recovery.hidden = true;
    delete idea.report.dataset.aiWorld;
    showChoices();
    idea.report.textContent = (reason === 'flight-delivery'
      ? 'Не получилось собрать игру, в которой можно летать и доставлять.'
      : 'Не получилось собрать игру в 3D.') + ' Твоя идея осталась в поле.';
    presetTitle.textContent = 'Готовая игра другого типа';
    if (draft && run) {
      const path = isV6(draft) ? v6Path(draft) : draftPath(draft.id);
      const title = isV6(draft) ? draft.game.presentation.title : draft.game.title;
      list.replaceChildren(savedOption(link('Открыть пробную игру: ' + title, path, 'button primary'), run, true));
    } else {
      list.replaceChildren(button('Открыть готовую 2D-игру «Капля ищет цветок»', 'quiet', () =>
        void generate({ kind: 'preset', preset: 'flower' }), 'play'));
    }
    presetTitle.focus();
  }

  function showLocalDraft(draft: PlayableDraft, text: string, run: AbortController) {
    const path = isV6(draft) ? v6Path(draft) : draftPath(draft.id);
    if (isV6(draft)) rememberIdea(draft, text);
    showChoices();
    idea.report.textContent = 'Не удалось подтвердить, что игра выполняет твою идею. Твой текст остался в поле.';
    presetTitle.textContent = 'Пробный вариант';
    const title = isV6(draft) ? draft.game.presentation.title : draft.game.title;
    list.replaceChildren(savedOption(link('Открыть пробную игру: ' + title, path, 'button primary'), run, true));
    presetTitle.focus();
  }

  function hasCatalogueProof(draft: PlayableDraft) {
    return isV6(draft) && draft.generated?.source !== 'draft' &&
      localCoverage(draft) === 'covered' && 'proofTicks' in draft &&
      typeof draft.proofTicks === 'number' && draft.proofTicks > 0;
  }

  function showExamples(presetsToShow: readonly Preset[]) {
    list.replaceChildren(...presetsToShow.map(preset => exampleButton(preset, () => {
      void generate({ kind: 'preset', preset });
    })));
  }

  async function openAnswer(choiceId: string) {
    if (generating) return;
    const run = startGeneration('Собираем выбранную игру…');
    for (const control of list.querySelectorAll('button')) control.disabled = true;
    try {
      const space = isSpaceChoice(choiceId);
      const result = await api<PlayableDraft | {id: string} | ClarificationReply>(space ? '/spaces' : '/v6/compose', {
        body: { choiceId }, signal: run.signal,
      });
      if (!accepts(run)) return;
      // Never replace a chosen plan with another question or submit the input again.
      if ('clarify' in result || typeof result.id !== 'string' || !result.id) {
        throw Error('Этот вариант пока не открылся. Выбери другой или поправь идею.');
      }
      if (space) { navigate('/lab?space=' + encodeURIComponent(result.id)); return; }
      if (!isComposedDraft(result)) throw Error('Не удалось открыть выбранную игру.');
      if (isV6(result)) openGeneratedV6(result, confirmOpen(run));
      else navigate(draftPath(result.id), result, undefined, false, undefined, undefined, confirmOpen(run));
    } catch (error) {
      if (accepts(run)) showGenerationError(error);
    } finally {
      if (current(token)) stopGeneration(run);
    }
  }

  function showClarification(reply: ClarificationReply | {refine: string}) {
    if ('refine' in reply) {
      list.replaceChildren();
      presetTitle.textContent = '';
      if (kid) options.hidden = true;
      idea.report.textContent = reply.refine;
      idea.input.focus();
      return;
    }
    const menu = clarificationMenu(reply.clarify);
    if (!menu) {
      idea.report.textContent = 'Не удалось прочитать варианты. Попробуй уточнить свою идею.';
      return;
    }
    showChoices();
    idea.report.textContent = 'Выбери действие.';
    presetTitle.textContent = menu.question;
    list.replaceChildren(...menu.answers.map(answer =>
      button(answer.label, 'interpret clarification-option', () => void openAnswer(answer.id), 'play')));
    presetTitle.focus();
  }

  async function generate(source: Idea|MixSource) {
    if (generating) return;
    const run = startGeneration('Собираем твою игру…');
    editor.classList.add('assembling');
    for (const control of list.querySelectorAll('button')) control.disabled = true;
    const question=!kid&&source.kind==='invent'?askWhileCreating(idea.report):undefined;
    if(question)onLeave.push(question.finish);
    try {
      const canUseAi = !!session?.aiWorld && (source.kind === 'invent' || source.kind === 'mix');
      const result = await api<Generation>('/generate', { body: source, signal: canUseAi ? generationSignal(run) : run.signal });
      if (!accepts(run)) return;
      const spatial = 'text' in source && source.text && spatialMismatch(source.text);
      if (spatial && 'game' in result) return showSpatialMismatch(spatial, result, run);
      modes?.accept(result);
      const covered = canUseAi && localCoverage(result) === 'covered';
      const menu = source.kind === 'invent' && !covered &&
        honestMenu(source.text, result, !!session?.versions?.includes(6));
      const showLocal = () => showGeneration(result, menu);
      if (canUseAi && 'text' in source && source.text && 'game' in result &&
          needsAi(source.text, result, legacyDraftNeedsAi(source.text, result))) {
        const text = source.text;
        await tryAiWorld(text, run, () => showLocalDraft(result, text, run));
        return;
      }
      if (canUseAi && 'text' in source && source.text && needsAi(source.text, result, !!menu || !('id' in result))) {
        await tryAiWorld(source.text, run, showLocal);
        return;
      }
      await showGeneration(result, menu, true);

      async function showGeneration(result: Generation, fallback: ReturnType<typeof honestMenu> | false, canNavigate = false) {
        if (fallback) return showClarification(fallback);
        if ('inventChoices' in result) {
          showChoices();
          const word = result.unsupported[0]?.word?.trim() || result.replacementTopic?.trim();
          idea.report.textContent=word?'Так пока не умею. Выбери замену.':result.reason==='hero'?'Выбери героя и игру.':'Выбери действие.';
          presetTitle.textContent=word?'Что попробуем вместо этого?':'Что будет делать герой?';
          const variants = [...result.inventChoices];
          if(variants.length===1 && result.reason==='hero'){
            const first=variants[0];
            variants.push(first.family==='act'
              ? {family:'act',title:first.title,plan:{...first.plan,hero:'rabbit'}}
              : {family:'mix',title:first.title,plan:{...first.plan,hero:'rabbit'}});
          }
          list.replaceChildren(...variants.slice(0,2).map(o=>{
            const title = o.family === 'mix' ? [
              o.plan.mode === 'walk' && o.plan.law === 'step' ? 'Шагать за звёздами' : o.title,
              ...o.plan.properties.map(k=>names[k]),
            ].join(' · ') : o.title;
            const hero = !word || result.reason === 'hero' ? HERO_NAMES[o.plan.hero] + ' · ' : '';
            const label = word ? 'Вместо «'+word+'» сделаем «'+hero+title+'»' : hero+title;
            return button(label,'interpret',()=>void generate(o.family==='act'?{kind:'act-plan',plan:o.plan}:{kind:'mix-plan',plan:o.plan}),'play');
          }));
          presetTitle.focus();return;
        }
        if ('mixChoices' in result) {
          showChoices();
          idea.report.textContent='Выбери, как сыграть';
          presetTitle.textContent='Два близких варианта';
          list.replaceChildren(...result.mixChoices.map(plan=>{
            const title=MODE_TITLES[plan.mode];
            const rule=title[plan.law===lawPair[plan.mode][0]?1:2];
            return button([title[0],rule,...plan.properties.map(k=>names[k])].join(' · '),'quiet',()=>void generate({kind:'mix-plan',plan}));
          }));
          presetTitle.focus();return;
        }
        if ('choices' in result) {
          showChoices();
          idea.report.textContent = '';
          presetTitle.textContent = 'Выбери, что ближе к твоей идее';
          showExamples(result.choices);
          presetTitle.focus();
          return;
        }
        if ('clarify' in result) return showClarification(result);
        if (!canNavigate) return;
        // A 201 proves a draft was saved, not that the requested action was built.
        // Authored choices above are already explicit; only a typed request needs this gate.
        const ordinary = source.kind === 'idea' || source.kind === 'mix' || source.kind === 'invent';
        if (ordinary && !hasCatalogueProof(result)) return showLocalDraft(result, source.text, run);
        const opened = 'text' in source && source.text.trim() === idea.input.value.trim() ? confirmOpen(run) : undefined;
        if (kid) idea.report.textContent = 'Игра собрана. Открываем поле…';
        if (isV6(result)) {
          if ('text' in source && typeof source.text === 'string') rememberIdea(result, source.text);
          openGeneratedV6(result, opened); return;
        }
        const answers=question?.finish();
        if(answers && result.game.version!==1&&result.game.version!==5){
          try {
            const saved=await applyAnswers(result,answers);
            if(accepts(run))navigate(draftPath(saved.id),saved,undefined,true,undefined,undefined,opened);
          } catch {
            if(!accepts(run))return;
            idea.report.replaceChildren(node('span','Не удалось добавить детали. '),savedOption(link('Открыть сохранённую игру',draftPath(result.id)), run));
            audioMixer.cue('error');
          }
          return;
        }
        navigate(draftPath(result.id), result, undefined, true, undefined, undefined, opened);
      }
    } catch (error) {
      if (accepts(run)) {
        const typed = source.kind === 'invent' || source.kind === 'mix';
        if (typed && aiDeadline?.aborted) showGenerationError(new ApiError(504, 'Собрать игру вовремя не получилось.'));
        else showGenerationError(error, source.kind !== 'preset');
        audioMixer.cue('error');
      }
    } finally {
      question?.finish();
      if (current(token)) stopGeneration(run);
    }
  }

  function showRobotMailAlternative(refine: string) {
    recovery.hidden = true;
    delete idea.report.dataset.aiWorld;
    showChoices();
    idea.report.textContent = refine;
    presetTitle.textContent = 'Готовая игра другого типа';
    list.replaceChildren(button(robotProgramAlternative, 'quiet', () => void openAnswer('space:robot'), 'play'));
    presetTitle.focus();
  }

  function showRobotMailRefinement(text: string) {
    const refine = robotMailRefinement(text);
    if (!refine) return false;
    showRobotMailAlternative(refine);
    return true;
  }

  async function createSpace(text:string) {
    if(generating || showRobotMailRefinement(text))return;
    const run=startGeneration(kid?'Собираем мир по твоей идее…':'Собираем рельеф и проверяем задания…');
    editor.classList.add('sp-loading');
    try {
      const result = await api<{id:string;world?:unknown}|ClarificationReply|{refine:string}>('/spaces',{body:{text},signal:generationSignal(run)});
      if (!accepts(run)) return;
      if ('refine' in result) return showRobotMailAlternative(result.refine);
      if (spatialMismatch(text) && !('clarify' in result)) {
        const world = spaceSchema.safeParse(result.world);
        const mismatch = spatialMismatch(text, world.success ? world.data : undefined);
        if (mismatch) { showSpatialMismatch(mismatch); return; }
      }
      if ('clarify' in result) return await tryAiWorld(text, run, () =>
        showClarification(honestMenu(text, result, !!session?.versions?.includes(6)) ?? result));
      if(kid)idea.report.textContent="Мир собран. Открываем игру…";
      navigate('/lab?space='+result.id);
    }catch(error){
      if (accepts(run)) {
        showGenerationError(aiDeadline?.aborted ? new ApiError(504, 'Собрать игру вовремя не получилось.') : error);
        audioMixer.cue('error');
      }
    }finally{
      if(current(token))stopGeneration(run);
    }
  }
  function showUnsupportedCarRace() {
    recovery.hidden = true;
    delete idea.report.dataset.aiWorld;
    idea.report.textContent = 'Гонки на машинках пока не умеем собирать. Твоя идея осталась в поле.';
    idea.report.scrollIntoView({ block: 'nearest' });
  }

  async function openKnownAction(text: string, action: KnownAction) {
    const run = startGeneration('Проверяем правила игры…', true);
    const notProved = () => {
      idea.report.textContent = 'Не удалось проверить эту игру. Твоя идея осталась в поле.';
      idea.report.scrollIntoView({ block: 'nearest' });
    };
    try {
      const result = await api<unknown>('/v6/compose', { body: { text, generationMode: 'draft' }, signal: generationSignal(run) });
      if (!accepts(run)) return;
      if (aiDeadline?.aborted || !isComposedDraft(result) || !isV6(result) ||
        !('action' in result) || result.action !== action ||
        !('proofTicks' in result) || typeof result.proofTicks !== 'number' || result.proofTicks <= 0 ||
        rendererFor(result.game) !== 'turn' || puzzleStages(result.game).map(p => p.id).join(',') !== action) {
        notProved();
        return;
      }
      rememberIdea(result, text);
      openGeneratedV6(result, confirmOpen(run));
    } catch (error) {
      if (!accepts(run)) return;
      if (blocksTemplate(error)) return reportRejection(error);
      notProved();
    } finally {
      if (current(token)) stopGeneration(run);
    }
  }

  function reportRejection(error: unknown) {
    if (error instanceof ApiError && error.status === 422) {
      idea.input.setAttribute('aria-invalid', 'true');
      idea.report.textContent = error.code === 'out_of_scope'
        ? 'Опиши игру: кто герой и что он делает?'
        : 'Попробуй описать игру без личных данных и неподходящих слов.';
    } else idea.report.textContent = 'Не удалось проверить вход. Обнови страницу и войди снова.';
    idea.report.dataset.aiWorld = 'failed';
  }

  function offlineTemplate(cafe: boolean) {
    const host = node('div');
    host.dataset.generationSource = 'offline';
    const dispose = mountOfflineGame(host, () => {
      closeOffline?.();
      layout.hidden = hero.hidden = false;
      idea.input.focus();
      audioMixer.setWorld('menu');
    }, cafe);
    closeOffline = () => { dispose(); host.remove(); closeOffline = undefined; };
    layout.hidden = hero.hidden = true;
    idea.report.textContent = 'Идея на месте. Можно попробовать ещё раз.';
    page.append(host);
    window.scrollTo(0, 0);
    host.querySelector<HTMLButtonElement>('button.primary')?.focus({ preventScroll: true });
  }

  async function singleGame(text: string, route: 'single' | 'template' | 'cafe') {
    const run = startGeneration('Собираем твою игру…', true);
    const cafe = route === 'cafe';
    async function template(reason: TrialReason = 'no-model') {
      if (!accepts(run)) return;
      clearTimeout(waiting);
      delete idea.report.dataset.aiWorld;
      // A replacement is an explicit choice, not a speculative draft.
      // Do not POST compose or open a sample until the player chooses it.
      if (!cafe) {
        showGenerationError(new ApiError(503, 'Игру по твоей идее собрать не получилось.'));
        return;
      }
      idea.report.textContent = cafe ? 'Открываем кафе…' : 'Открываем игру по шаблону…';
      const signal = generationSignal(run);
      const expired = () => signal.aborted || Date.now() >= expiresAt || performance.now() - startedAt >= aiUiDeadlineMs;
      if (expired() || !navigator.onLine) return offlineTemplate(cafe);
      try {
        // draft is local-only. The proven café must use its original full recipe instead.
        const body = cafe ? cafeRequest(text) : { text, generationMode: 'draft' };
        const result = await withinDeadline(signal, () => api<unknown>('/v6/compose', { body, signal }));
        if (!accepts(run)) return;
        if (!cafe && !expired() && result && typeof result === 'object' && 'clarify' in result && clarificationMenu(result.clarify)) {
          showClarification(result as ClarificationReply);
          return;
        }
        if (expired() || !isComposedDraft(result) || !isV6(result) ||
            cafe && !demoCafe(result.game)) return offlineTemplate(cafe);
        // Keep the idea until the renderer chunk, too, fits in this request's wall time.
        const renderer = rendererFor(result.game);
        if (!renderer) return offlineTemplate(cafe);
        await withinDeadline(signal, () => Promise.all([
          import('./v6/walk.ts'),
          renderer === 'turn' ? import('./v6/puzzle.ts') : renderer === 'mail' ? import('./v6/mail.ts') :
            renderer === 'rain' ? import('./v6/index.ts') : renderer !== 'walk' ? import('./v6/board.ts') : undefined,
        ]));
        if (!accepts(run)) return;
        if (expired()) return offlineTemplate(cafe);
        if (!cafe) {
          const task = result.generated?.source === 'draft' ? result.generated.changed?.find(isProvenTrialTask) : undefined;
          saveTrialReceipt(result, { reason, replacement: localCoverage(result) === 'unverified',
            requested: unconfirmedTrialFeature(text, task) }, session?.saveProfile);
        }
        openGeneratedV6(result, cafe ? confirmOpen(run) : undefined);
      } catch (error) {
        if (!accepts(run)) return;
        if (blocksTemplate(error)) return reportRejection(error);
        offlineTemplate(cafe);
      }
    }
    try {
      if (route === 'single' && navigator.onLine) await tryAiWorld(text, run, template, true);
      else await template();
    } finally {
      if (current(token)) stopGeneration(run);
    }
  }

  if (questMode || session?.aiWorld) idea.input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey ||
        event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && !generating) idea.form.requestSubmit(idea.submit);
  });
  idea.form.addEventListener('submit', event => {
    event.preventDefault();
    if (generating || closeOffline || questHost.querySelector('[aria-busy="true"]')) return;
    const text = idea.read();
    if (!text) return;
    const spatial = spatialMismatch(text);
    const liveRobotMail = !!session?.aiWorld && !spatial && requestsRobotMailAi(text);
    if (!liveRobotMail && showRobotMailRefinement(text)) return;
    const activity = liveRobotMail ? undefined : activityForIdea(text);
    // An explicit program or authored robot choice is locally playable even
    // when the AI library is enabled. Keep the existing turn-puzzle routes.
    const robotPuzzle = activity === 'robot' && session?.versions?.includes(6) &&
      puzzleMatches(text).some(p => preferPuzzle(p.id, text));
    if (!spatial && activity === 'robot' && !robotPuzzle && enabled && session?.journeys) {
      void createSpace(text);
      return;
    }
    // Only the spatial route can honour these requirements; it also checks the
    // returned renderer contract before opening. Do not mix in 2D activities.
    if (spatial && enabled && session?.journeys && !activity && wantsSpace(text)) {
      void createSpace(text);
      return;
    }
    const action = !spatial && !liveRobotMail && session?.versions?.includes(6) ? knownAction(text) : undefined;
    if (action) { void openKnownAction(text, action); return; }
    // Typed and dictated ideas go through one game. Only the picker creates a quest.
    const route = ideaRoute(text, session);
    if (route === 'unsupported-car-race') { showUnsupportedCarRace(); return; }
    if (spatial && route !== 'catalogue') { showSpatialMismatch(spatial); return; }
    if (route !== 'catalogue') {
      if (text.length < 2) { idea.report.textContent = 'Напиши или скажи пару слов.'; return; }
      void singleGame(text, route);
      return;
    }
    const generationMode = modes?.mode;
    const scene = text && session?.versions?.includes(6) && puzzleMatches(text).some(p => preferPuzzle(p.id, text));
    const deliveryTheme=text&&themeFor(text);
    const wish=text&&session?.versions?.includes(6)&&walkRequest(text,!!deliveryTheme);
    const walkSpec=text&&session?.versions?.includes(6)?specFromWords(text):undefined;
    const iceBridge=walkSpec?.action==='build'&&walkSpec.rules.some(rule=>rule==='freeze'||rule==='melt-in-sun');
    const frozenDelivery=text && deliveryTheme==='cafe'&&/замороз|замораж|тает/i.test(text)&&/достав|разво[зж]|отво[зж]|курьер/i.test(text);
    if (text && (!generationMode || generationMode === 'draft' && starterCardFromText(text)?.dimension === '3d') && enabled && session?.journeys && (activity||wantsSpace(text)) && !frozenDelivery && !iceBridge && !scene) {
      void createSpace(text);
      return;
    }
    if(text&&session?.versions?.includes(6)&&
      (generationMode||scene||wish||iceBridge||(kid&&walkSpec?.action==='herd')||deliveryTheme||(/дракон/i.test(text)&&/готов|кафе|мост|стаю|стаей|стая|пастух/i.test(text)&&!/не (хочу |надо )?(стро|готов|вест)/i.test(text)))){
      const run=startGeneration(kid?'Собираем правила и карту…':'Проверяем маршрут…');
      const body = generationMode ? { text, generationMode } : { text };
      void api<unknown>('/v6/compose',{body,signal:generationSignal(run)}).then(async result=>{
        if(!accepts(run))return;
        if (!result || typeof result !== 'object' || Array.isArray(result) ||
            !('clarify' in result) && !isComposedDraft(result)) {
          throw new ApiError(502, 'Не удалось прочитать ответ игры. Попробуй ещё раз.');
        }
        modes?.accept(result);
        if ('clarify' in result) {
          const showLocal = () => showClarification(honestMenu(text, result, !!session?.versions?.includes(6)) ?? result);
          return needsAi(text, result, true) ? tryAiWorld(text, run, showLocal) : showLocal();
        }
        if (spatial) return showSpatialMismatch(spatial, result, run);
        if (needsAi(text, result, legacyDraftNeedsAi(text, result)))
          return tryAiWorld(text, run, () => showLocalDraft(result, text, run));
        if (localCoverage(result) === 'unverified' || (isV6(result) && result.generated?.source === 'draft') ||
            ('source' in result.game && result.game.source === 'fallback')) return showLocalDraft(result, text, run);
        if (!isV6(result)) {
          navigate(draftPath(result.id), result, undefined, true, undefined, undefined, confirmOpen(run));
          return;
        }
        rememberIdea(result, text);
        const path=v6Path(result);
        if (!result.game.world.walk) { navigate(path, result, undefined, true, undefined, undefined, confirmOpen(run)); return; }
        const covered = session?.aiWorld && localCoverage(result) === 'covered';
        const missing=!covered && wish && !('generated' in result) ? missingPromise(wish,result.game):'';
        if(missing) return tryAiWorld(text, run, () => {
          showChoices();
          idea.report.textContent=missing;
          presetTitle.textContent='Выбери, как сыграть';
          const alternative = wish && wish.action === 'build'
            ? { id: 'action:frozen-cafe', label: 'Дракон готовит мороженое и замораживает воду' }
            : { id: 'action:build', label: 'Дракон строит мосты' };
          list.replaceChildren(savedOption(link(result.game.presentation.title, path, 'button primary'), run),
            button(alternative.label, 'quiet', () => void openAnswer(alternative.id)));
          presetTitle.focus();
        });
        if (kid || demoMode) idea.report.textContent = 'Игра получена. Открываем карту…';
        openGeneratedV6(result, confirmOpen(run));
      }).catch(e=>{
        if (!accepts(run)) return;
        // На старом сервере строгая схема отклоняет лишнее поле до создания игры.
        // Не повторяем запрос без явного выбора, в том числе при сетевом сбое.
        if (generationMode && modes && text.length <= 280 &&
            e instanceof ApiError && e.status === 422 && e.code === 'invalid_input') {
          modes.unavailable();
          showChoices();
          idea.report.textContent = 'Здесь ИИ пока недоступен. Можно сыграть в быструю игру.';
          presetTitle.textContent = 'Попробовать обычный режим?';
          list.replaceChildren(button('Попробовать без выбора режима', 'primary', () => {
            if (generating) return;
            list.replaceChildren();
            if (kid) options.hidden = true;
            idea.form.requestSubmit();
          }));
          presetTitle.focus();
          return;
        }
        showGenerationError(aiDeadline?.aborted ? new ApiError(504, 'Собрать игру вовремя не получилось.') : e);
        audioMixer.cue('error');
      }).finally(()=>{
        if(current(token))stopGeneration(run);
      });
      return;
    }
    if (spatial) { showSpatialMismatch(spatial); return; }
    if(deliveryTheme&&session?.versions?.includes(5)){
      showChoices();
      idea.report.textContent='Нашлась пробная карта с драконом. Путь и правила сохранятся в этом браузере.';
      presetTitle.textContent=books[deliveryTheme].title;
      list.replaceChildren(node('p',books[deliveryTheme].start),
        link('Играть в доставку','/lab?world=delivery&theme='+deliveryTheme,'button primary'));
      presetTitle.focus();return;
    }
    if (text && enabled && session?.journeys && prefersWorld(text)) {
      pendingWorld = text;
      navigate('/lab?world=journey');
      return;
    }
    if (text) void generate(enabled?{kind:session?.versions?.includes(4)?'invent':'mix',text}:{kind:'idea',text});
  });
  idea.input.addEventListener('input', () => {
    recovery.hidden = true;
    if (kid && !options.hidden) {
      presets.prepend(presetTitle, list);
      options.hidden = true;
      if (options.previousElementSibling !== starters) starters.after(options);
    }
    if (presetTitle.textContent !== 'Или возьми готовую идею') {
      presetTitle.textContent = 'Или возьми готовую идею';
      showExamples(exampleIds);
    }
  });
  showExamples(exampleIds);
  if (questMode) {
    idea.form.after(questHost);
    const lifetime = new AbortController();
    onLeave.push(() => lifetime.abort());
    void import('./v6/quest-creator.ts').then(({ mountQuestCreator }) => {
      if (!current(token) || lifetime.signal.aborted) return;
      return mountQuestCreator({
        host: questHost, input: idea.input, signal: lifetime.signal,
        navigate: (path, opened) => {
          if (current(token) && !lifetime.signal.aborted) navigate(path, undefined, undefined, true, undefined, undefined, opened);
        },
      });
    }).catch(() => undefined);
  }
}

function gamePicture(game: Pick<Game, 'goal' | 'theme'>): Picture {
  return game.theme === 'drop' ? 'flower' : game.goal === 'quiet' ? 'quiet' : 'wake';
}

function mixCard(title:string,caption:string,href:string){
  const card=node('article',undefined,'game-card'),a=link('',href,'card-link');
  const copy=node('div',undefined,'card-copy');copy.append(node('h2',title),node('p',caption));
  a.replaceChildren(node('div',undefined,'card-picture mix-thumbnail'),copy);card.append(a);return card;
}
function coverCard(title: string, caption: string, href: string, cover: Picture, published = false) {
  const card = node('article', undefined, 'game-card');
  const anchor = node('a', undefined, 'card-link');
  anchor.href = href;
  const visual = picture(cover, 'card-picture');
  const action = node('span', undefined, 'card-action');
  action.setAttribute('aria-hidden', 'true');
  action.append(icon(published ? 'play' : 'arrow'));
  visual.append(action);
  const copy = node('div', undefined, 'card-copy');
  copy.append(node('h2', title), node('p', caption));
  anchor.append(visual, copy);
  card.append(anchor);
  return card;
}

function blankState(parent: HTMLElement, title: string, description: string, href: string, action: string) {
  const empty = node('section', undefined, 'blank-state');
  empty.append(picture('hero', 'empty-picture'));
  const copy = node('div');
  copy.append(node('h2', title), node('p', description), link(action, href, 'button primary', 'arrow'));
  empty.append(copy);
  parent.append(empty);
}

function libraryTitle(kind: 'mine' | 'feed') {
  const mine = kind === 'mine';
  const block = node('header', undefined, 'library-title ' + kind + '-title');
  const copy = node('div');
  const badge = node('span', undefined, 'library-icon');
  badge.append(icon(mine ? 'album' : 'grid'));
  copy.append(badge, node('h1', mine ? 'Мои игры' : 'Лента игр'),
    node('p', mine ? 'Открой игру, чтобы сыграть или что-нибудь в ней изменить.' : 'Сыграй в игры, которые придумали другие.'));
  block.append(copy, picture(mine ? 'hero' : 'flower', 'library-art'));
  return block;
}

function setLoadError(report: HTMLElement, error: unknown) {
  report.replaceChildren(node('span', errorMessage(error)), button('Повторить', 'outline', () => void render(), 'reset'));
}

async function library(kind: 'mine' | 'feed', token: number) {
  audioMixer.setWorld('menu');
  const page = shell(kind);
  page.append(libraryTitle(kind));
  const content = node('div', undefined, 'content');
  const report = reportLine();
  report.classList.add('load-notice');
  report.textContent = 'Загружаем игры…';
  content.append(report);
  page.append(content);
  try {
    const cards = node('div', undefined, 'games-grid');
    const aiCards = kind === 'mine' && (session?.aiWorldLibrary || session?.aiWorld) ? addAiCards() : undefined;
    const questCards = kind === 'mine' && session?.nickname && session.quests ? ownQuestCards() : undefined;
    async function ownQuestCards() {
      const request = new AbortController();
      onLeave.push(() => request.abort());
      try {
        const { getOwnedQuests } = await import('./v6/quest-owned.ts');
        if (request.signal.aborted) return;
        const owned = await getOwnedQuests(request.signal);
        if (!current(token) || !owned.length) return;
        const section = node('section', undefined, 'content');
        section.setAttribute('aria-label', 'Мои приключения');
        const grid = node('div', undefined, 'games-grid');
        for (const quest of owned) grid.append(coreCard(quest.title,
          quest.completed ? 'Квест завершён' : 'Сцена ' + (quest.currentIndex + 1) + ' из 3',
          '/lab?quest=' + encodeURIComponent(quest.id)));
        section.append(node('h2', 'Мои приключения'), grid);
        return section;
      } catch { /* Older servers and optional quest failures leave the normal library alone. */ }
    }
    async function addAiCards() {
      const request = new AbortController();
      onLeave.push(() => request.abort());
      try {
        const { aiDraftPath, getAiDrafts } = await import('./v6/ai-world-api.ts');
        if (request.signal.aborted) return;
        const drafts = await getAiDrafts(request.signal);
        if (!current(token)) return;
        for (const draft of drafts)
          cards.append(coreCard(draft.world.title, draft.parentId ? 'Правка правила' : 'Мой мир', aiDraftPath(draft.id)));
      } catch {
        if (current(token)) content.append(node('p', 'Не удалось загрузить игры, собранные ИИ.', 'notice'));
      }
    }
    if(session?.journeys) {
      type Card={id:string;theme:keyof typeof scenery;author?:string;publicationId?:string};
      const spaces=await api<Record<'mine'|'feed',Card[]>>('/spaces').catch(()=>null);
      if(!current(token))return;
      if(!spaces)content.append(node('p','Не удалось загрузить объёмные миры.','notice'));
      for(const entry of spaces?.[kind]??[]){
        const [title,symbol,color]=scenery[entry.theme];
        const path='/lab?'+(kind==='mine'?'space':'shared')+'='+entry.id;
        const card=mixCard(title,entry.author??(entry.publicationId?'В ленте':'Мой мир'),path);
        const cover=node('span',symbol,'sp-cover');
        cover.style.backgroundColor=color;
        card.querySelector('.card-picture')!.append(cover);
        cards.append(card);
      }
      type SaveCard={id:string;slot:'island'|'volcanic'|'garden';author?:string};
      const [saves,maps]=await Promise.all([
        api<Record<'games'|'mine',SaveCard[]>>('/save-gallery').catch(()=>null),
        kind==='feed'?api<{publications:{id:string;title:string;author:string}[]}>('/journey-publications').catch(()=>null):null,
      ]);
      if(!current(token))return;
      for(const save of saves?.[kind==='mine'?'mine':'games']??[]){
        const title={island:'Полёт над островом',volcanic:'Гонка у вулканов',garden:'Сад облачка'}[save.slot];
        const card=mixCard(title,save.author??'Моя копия','/lab?world=shared&save='+encodeURIComponent(save.id));
        card.querySelector('.card-picture')!.append(node('span',save.slot==='garden'?'🌱':save.slot==='volcanic'?'🌋':'🏝️','sp-cover'));
        cards.append(card);
      }
      for(const map of maps?.publications??[]){
        const card=mixCard(map.title,map.author,'/lab?world=journey&publication='+encodeURIComponent(map.id));
        card.querySelector('.card-picture')!.append(node('span','🗺️','sp-cover'));
        cards.append(card);
      }
    }
    if (kind === 'mine') {
      const { drafts,journeys=[] } = await api<{ drafts: AnyDraft[]; journeys?:{id:string;title:string;seed:number;theme:string;detail:string}[] }>('/drafts?v=5');
      if (aiCards) await aiCards;
      const ownedQuests = await questCards;
      if (!current(token)) return;
      report.remove();
      if (ownedQuests) content.append(ownedQuests);
      for(const map of journeys){
        const card=mixCard(map.title,'Карта №'+map.seed+' · '+map.detail,'/lab?world=journey&map='+encodeURIComponent(map.id));
        const badge=node('span',map.theme==='volcano'?'🌋':map.theme==='dive'?'🐋':'🌲','core-stamp map-badge');
        badge.dataset.world=map.theme==='volcano'?'4':map.theme==='dive'?'3':'2';
        card.querySelector('.card-picture')!.append(badge);
        cards.append(card)
      }
      if(session?.versions?.includes(6)){
        const {recentWalks}=await import('./v6/walk.ts');
        const games=await Promise.all(recentWalks().map(id=>api<V6Draft>('/drafts/'+id+'/v6').catch(()=>undefined)));
        if(!current(token))return;
        for(const game of games)if(game)cards.append(coreCard(game.game.presentation.title,game.parentId?'Правка правила':'Мой мир',v6Path(game)));
      }
      let localRoute='';
      try{localRoute=localStorage.getItem('vydum.route.1')??''}catch{/* Optional device-only project. */}
      if(session?.versions?.includes(5)&&/^[a-f0-9-]{36}$/.test(localRoute)){
        const routeCard=mixCard('Моя доставка','Последняя игра на устройстве','/lab?world=delivery&id='+localRoute);
        routeCard.querySelector('.card-picture')!.append(node('span','Моя карта','core-stamp'));
        cards.append(routeCard);
      }
      if (!drafts.length&&!journeys.length&&!cards.children.length) {
        if (ownedQuests) return;
        blankState(content, 'Тут будут твои игры', 'У каждой игры может быть несколько версий. Они сохраняются здесь.', '/', 'Придумать игру');
        return;
      }
      const byId = new Map(drafts.map(draft => [draft.id, draft]));
      if(drafts.filter(d=>d.game.version===5).length>1)content.append(adventure(drafts));
      for (const draft of drafts) {
        let version = 1;
        let ancestor = draft.parentId;
        const seen = new Set([draft.id]);
        while (ancestor && !seen.has(ancestor)) {
          version++;
          seen.add(ancestor);
          ancestor = byId.get(ancestor)?.parentId ?? null;
        }
        if(draft.game.version===5){
          const game=draft.game,card=coreCard(game.title,'Версия '+version+' · '+(game.art?.world??'Небо'),draftUrl(draft.id));
          const cover=card.querySelector<HTMLElement>('.core-stamp')!;
          cover.dataset.world=String(studioWorlds.indexOf(game.art?.world??'Небо'));
          cover.replaceChildren(studioPortrait(game));
          if(game.art?.hat&&game.art.hat!=='Без шляпы')cover.append(node('span',game.art.hat,'hat'));
          cards.append(card);continue
        }
        if(draft.game.version!==1){
          const game=draft.game;
          const picture=game.version===4?(await import('./act/board.ts')).cover(game):(await import('./mix/board.ts')).cover(game);
          if(!current(token))return;
          const card=mixCard(detailsCaption(game,game.details)??draft.game.title,(draft.publicationId?'В ленте':'Версия '+version)+' · '+session?.nickname,draftUrl(draft.id));
          card.querySelector('.card-picture')!.append(picture);
          card.querySelector('p')!.append(' · '+MODE_TITLES[draft.game.mode][draft.game.law===lawPair[draft.game.mode][0]?1:2]);
          cards.append(card);continue;
        }
        const label = (draft.publicationId ? 'В ленте' : draft.parentId ? 'Версия ' + version : 'Первая версия') +
          ' · ' + settingsLabel(draft.game);
        const card = coverCard(draft.game.title, label, draftPath(draft.id), gamePicture(draft.game));
        const portrait = node('canvas', undefined, 'card-portrait');
        portrait.setAttribute('aria-hidden', 'true');
        card.querySelector('.card-picture')?.append(portrait);
        drawPortrait(portrait, draft.game);
        cards.append(card);
      }
    } else {
      await mountFeed(content, cards, report, token);
      return;
    }
    content.append(cards);
  } catch (error) {
    if (current(token)) {
      if (!report.isConnected) content.prepend(report);
      setLoadError(report, error);
    }
  }
}

let refreshFeed: (() => void) | undefined;

function mountFeed(content: HTMLElement, cards: HTMLElement, report: HTMLElement, token: number) {
  const hint = node('div');
  blankState(hint, 'В ленте пока тихо', 'Когда кто-нибудь опубликует свою игру, она появится здесь.', '/', 'Придумать игру');
  const empty = hint.firstElementChild!;
  let previous: Map<string, HTMLElement> | undefined;
  let loading = false;
  const covers = new Map<string, IntersectionObserver>();
  const path = session?.versions?.includes(6) ? '/feed?v=6' : '/feed?v=5';

  function feedCard(game: AnyListing | V6Listing) {
    if ('version' in game && (game.version === 5 || game.version === 6))
      return coreCard(game.title, game.author, playPath(game.id));
    if (!('version' in game))
      return coverCard(game.title, game.author, playPath(game.id), gamePicture(game), true);
    const card = mixCard(game.title, game.author, playPath(game.id));
    // Keep existing covers, but don't add detail requests on a refresh.
    if (!previous) {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        covers.delete(game.id);
        if (!current(token) || !card.isConnected) return;
        void api<MixPublished|ActPublished>('/published/'+game.id).then(async p=>{
          const picture=p.game.version===4?(await import('./act/board.ts')).cover(p.game):(await import('./mix/board.ts')).cover(p.game);
          card.querySelector('.card-picture')!.replaceChildren(picture);
          const caption=detailsCaption(p.game,p.game.details);
          if(caption)card.querySelector('h2')!.textContent=caption;
          card.querySelector('p')!.append(' · '+MODE_TITLES[game.mode][p.game.law===lawPair[game.mode][0]?1:2]);
        }).catch(()=>{card.querySelector('.card-picture')!.textContent='Обложка недоступна'});
      }, { rootMargin: '200px' });
      observer.observe(card);
      covers.set(game.id, observer);
    }
    return card;
  }

  async function load() {
    if (loading || !current(token)) return;
    loading = true;
    report.textContent = 'Загружаем игры…';
    if (!report.isConnected) content.prepend(report);
    try {
      const { games, aiGames, questGames } = await api<{ games: (AnyListing|V6Listing)[]; aiGames?: AiWorldListing[]; questGames?: unknown }>(path);
      if (!current(token)) return;
      const next = new Map(games.map(game => [game.id, previous?.get(game.id) ?? feedCard(game)]));
      if (session?.aiWorldLibrary || session?.aiWorld) {
        for (const entry of aiGames ?? []) {
          const key = 'ai:' + entry.id;
          next.set(key, previous?.get(key) ?? coreCard(entry.title, entry.author, aiPublicPath(entry.id)));
        }
      }
      if (questGames !== undefined) {
        const { decodeQuestPublications } = await import('./v6/quest-api.ts');
        if (!current(token)) return;
        for (const quest of decodeQuestPublications(questGames) ?? []) {
          const key = 'quest:' + quest.id;
          const count = quest.scenes.length === 3 ? ' · 3 сцены' : '';
          next.set(key, previous?.get(key) ?? coreCard(quest.title,
            'Герой: ' + quest.hero.name + ' · Автор: ' + quest.author + count,
            '/lab?questPublic=' + encodeURIComponent(quest.id)));
        }
      }
      for (const [id, card] of previous ?? []) {
        if (next.has(id)) continue;
        covers.get(id)?.disconnect();
        covers.delete(id);
        card.remove();
      }
      previous = next;
      cards.append(...next.values());
      report.remove();
      if (cards.childElementCount) {
        empty.remove();
        if (!cards.isConnected) content.append(cards);
      } else {
        cards.remove();
        if (!empty.isConnected) content.append(empty);
      }
    } catch (error) {
      if (!current(token)) return;
      report.replaceChildren(node('span', errorMessage(error)),
        button('Повторить', 'outline', () => void load(), 'reset'));
    } finally { loading = false; }
  }

  refreshFeed = () => void load();
  onLeave.push(() => {
    refreshFeed = undefined;
    for (const observer of covers.values()) observer.disconnect();
  });
  return load();
}

function absolute(path: string) {
  return new URL(path, location.origin).href;
}

async function copyLink(path: string, holder: HTMLElement, report: HTMLElement) {
  const address = absolute(path);
  try {
    await navigator.clipboard.writeText(address);
    report.textContent = 'Ссылка скопирована.';
  } catch {
    const input = node('input', undefined, 'copy-address');
    input.type = 'url';
    input.value = address;
    input.readOnly = true;
    input.setAttribute('aria-label', 'Ссылка на игру');
    holder.replaceChildren(input);
    input.select();
    report.textContent = 'Скопируй выделенную ссылку.';
  }
}

const details = {
  'third-ear': 'Третье ухо', star: 'Звёздочка', bow: 'Бантик', plain: 'Без детали',
  spark: 'Искорка', stripe: 'Полоска',
} satisfies Record<Game['heroDetail'], string>;

function renderGame(page: HTMLElement, game: Game, token: number, draft?: Draft, published?: Published,
  restart?: Restart) {
  const heading = node('header', undefined, 'game-heading');
  const title = node('h1', game.title);
  title.tabIndex = -1;
  heading.append(link(draft ? 'Мои игры' : 'Лента игр', draft ? '/mine' : '/feed', 'back-link', 'back'), title);
  if (published) {
    const byline = node('p', undefined, 'game-byline');
    byline.append(icon('person'), document.createTextNode(published.author));
    heading.append(byline);
  }
  const layout = node('div', undefined, 'game-layout');
  const field = node('section', undefined, 'game-field ' + (game.theme === 'drop' ? 'desert' : 'rooftops'));
  const toolbar = node('div', undefined, 'game-toolbar');
  const progress = node('div', undefined, 'progress');
  const stageLabel = node('span', undefined, 'stage-label');
  const track = node('span', undefined, 'stage-track');
  track.setAttribute('aria-hidden', 'true');
  const stages = Array.from({ length: stageCount(game) }, () => node('i'));
  track.append(...stages);
  progress.append(stageLabel, track);
  const rightTools = node('div', undefined, 'game-tools');
  const water = node('span', undefined, 'water-count');
  const waterNumber = node('span');
  if (game.theme === 'drop') {
    water.append(icon('drop'), waterNumber);
    rightTools.append(water);
  }
  const sound = button('Звук', 'sound icon-button', control => renderSound(control, player.toggleSound()), 'volume');
  rightTools.append(sound);
  toolbar.append(progress, rightTools);

  const playArea = node('div', undefined, 'play-area');
  const canvas = node('canvas', 'Игровое поле. Используй стрелки для прыжков.');
  canvas.setAttribute('aria-label', 'Игровое поле');
  canvas.setAttribute('aria-describedby', 'stage-tip');
  canvas.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowUp ArrowRight Space Enter R');
  canvas.tabIndex = 0;
  playArea.append(canvas);
  const guide = node('div', undefined, 'stage-guide');
  const stageState = node('div', undefined, 'stage-state');
  const tip = node('p', undefined, 'stage-tip');
  tip.id = 'stage-tip';
  tip.setAttribute('role', 'status');
  tip.dataset.voice = 'arcade';
  const guideText = node('div');
  const guideLabel = node('strong');
  guideText.append(guideLabel, tip);
  stageState.append(icon('hand', 'stage-icon'), guideText);
  const replay = button('Ещё раз', 'primary game-replay', () => {
    replay.hidden = true;
    player.reset();
    canvas.focus({ preventScroll: true });
  }, 'reset');
  replay.hidden = true;
  const shadow = node('div', undefined, 'shadow-note');
  const shadowCopy = node('span', 'Тень — твой прошлый прыжок.');
  const replayShot = button('Повторить бросок', 'outline', () => {
    player.replayShot();
    canvas.focus({ preventScroll: true });
  }, 'reset');
  shadow.append(shadowCopy, replayShot);
  shadow.hidden = true;
  guide.append(stageState, replay, shadow);
  if(draft)guide.append(button('Изменить и поделиться','quiet finish-link',()=>info.scrollIntoView({block:'start'})));
  field.append(toolbar, playArea, guide);

  const info = node('aside', undefined, 'game-info');
  const mission = node('section', undefined, 'mission paper-panel');
  const missionTitle = node('h2');
  missionTitle.append(icon('flag'), document.createTextNode('Твоя задача'));
  mission.append(missionTitle, node('p', game.task), node('p', settingsLabel(game), 'settings'));
  const controls = node('p', 'Потяни героя в сторону, противоположную прыжку, и отпусти.', 'game-howto');
  mission.append(controls);
  info.append(mission);
  layout.append(field, info);
  page.append(heading, layout);

  let attempt: Attempt;
  let updateReplay = () => {};
  let busy = false;
  const editControls: HTMLButtonElement[] = [];
  let setEditFormDisabled: ((disabled: boolean) => void) | undefined;
  const share = node('section', undefined, 'paper-panel share-panel');
  const shareBody = node('div', undefined, 'share-body');
  const shareTitle = node('h2', published ? 'Позови друга' : 'Поделись игрой');
  const shareReport = reportLine();
  const copyHolder = node('div');
  share.append(shareTitle, shareBody, copyHolder, shareReport);
  let publicationId: string | null | undefined = draft?.publicationId;
  let shareMode = '';
  let sharePending = false;
  let passed = draft ? victories.has(draft.id) : false;

  function renderSound(control: HTMLButtonElement, on: boolean) {
    const label = on ? 'Выключить звук' : 'Включить звук';
    control.setAttribute('aria-label', label);
    control.title = label;
    control.setAttribute('aria-pressed', String(on));
    control.replaceChildren(icon(on ? 'volume' : 'mute'));
  }

  function showShare() {
    const activeId = published?.id ?? publicationId;
    const mode = activeId ? 'active-' + activeId : passed ? 'ready' : 'locked';
    if (mode === shareMode) return;
    shareMode = mode;
    shareBody.replaceChildren();
    copyHolder.replaceChildren();
    if (activeId) {
      const path = playPath(activeId);
      const copy = button('Копировать ссылку', 'primary', () => void copyLink(path, copyHolder, shareReport), 'link');
      if (draft) {
        shareBody.append(node('p', 'Эта версия уже в ленте.'), copy,
          link('Открыть в ленте', path, 'text-link', 'play'),
          button('Убрать из ленты', 'text-button', () => void changePublication(activeId)));
      } else {
        shareBody.append(copy);
      }
      shareBody.append(qrLink(absolute(path)));
    } else if (draft) {
      if (passed) {
        shareBody.append(node('p', 'Добавь эту версию в ленту, чтобы в неё могли сыграть другие.'),
          button('Опубликовать', 'primary', () => void changePublication(), 'launch'));
      } else {
        shareBody.append(node('p', 'Пройди игру до конца, чтобы добавить её в ленту и получить ссылку.'));
      }
    }
  }

  async function changePublication(remove?: string) {
    if (!draft || busy || sharePending) return;
    sharePending = true;
    shareReport.textContent = remove ? 'Убираем игру из ленты…' : 'Публикуем игру…';
    for (const control of shareBody.querySelectorAll('button')) control.disabled = true;
    try {
      if (remove) {
        await api('/published/' + remove, { method: 'DELETE' });
        if (!current(token)) return;
        publicationId = null;
      } else {
        const receipt = await api<{ id: string; withdrawn: boolean }>('/drafts/' + draft.id + '/publish', { body: {} });
        if (!current(token)) return;
        if (receipt.withdrawn) throw new Error('Ссылка устарела. Попробуй опубликовать ещё раз.');
        publicationId = receipt.id;
      }
      showShare();
      shareReport.textContent = remove ? 'Игра убрана из ленты.' : 'Игра появилась в ленте.';
      if (!remove) audioMixer.cue('publish');
    } catch (error) {
      if (current(token)) { shareReport.textContent = errorMessage(error); audioMixer.cue('error'); }
    } finally {
      sharePending = false;
      if (current(token)) for (const control of shareBody.querySelectorAll('button')) control.disabled = false;
    }
  }

  function updateEditing() {
    for (const control of editControls) control.disabled = busy;
    setEditFormDisabled?.(busy);
    playArea.classList.toggle('is-editing', busy);
    updateReplay();
  }

  if (draft) {
    const workshop = node('section', undefined, 'paper-panel workshop');
    const workshopTitle = node('h2');
    workshopTitle.append(icon('edit'), document.createTextNode('Измени игру'));
    const edit = submitArea('edit-idea', 'Что поменять?', game.theme === 'drop' ? 'Пусть солнце слабее…' : 'Прыгай вдвое выше…', 'Применить', 2);
    edit.input.maxLength = 160;
    setEditFormDisabled = edit.disable;
    const shortcuts = node('div', undefined, 'shortcuts');
    const editLaw = button(game.theme === 'cat' ? 'Размер пиццы' : 'Сила солнца', 'chip', () => void change({ change: 'law' }));
    shortcuts.append(editLaw);
    editControls.push(editLaw);
    if (game.theme === 'cat') {
      const editGoal = button('Поменять цель', 'chip', () => void change({ change: 'goal' }));
      shortcuts.append(editGoal);
      editControls.push(editGoal);
    }
    const hero = node('details', undefined, 'hero-details');
    const summary = node('summary');
    const portrait = node('canvas', undefined, 'hero-portrait');
    portrait.setAttribute('aria-hidden', 'true');
    const heroLabel = node('span');
    heroLabel.append(node('strong', game.heroName), node('small', details[game.heroDetail]));
    summary.append(portrait, heroLabel, icon('chevron'));
    hero.append(summary);
    const detailOptions = node('div', undefined, 'detail-options');
    const options: Game['heroDetail'][] = game.theme === 'drop' ? ['plain', 'spark', 'stripe'] : ['plain', 'third-ear', 'star', 'bow'];
    for (const detail of options) {
      const control = button(details[detail], 'chip', () => void change({ change: 'detail', detail }));
      control.setAttribute('aria-pressed', String(detail === game.heroDetail));
      if (detail !== game.heroDetail) editControls.push(control);
      detailOptions.append(control);
    }
    hero.append(detailOptions);
    workshop.append(workshopTitle, edit.form, shortcuts, hero);
    info.append(workshop);
    drawPortrait(portrait, game);
    if (draft.parentId) {
      workshop.append(link('Предыдущая версия', draftPath(draft.parentId), 'text-link parent-version', 'back'));
    }
    edit.form.addEventListener('submit', event => {
      event.preventDefault();
      const text = edit.read();
      if (text) void change({ change: 'idea', text });
    });

    async function change(body: Edit) {
      if (!draft || busy || sharePending || (body.change === 'detail' && body.detail === game.heroDetail)) return;
      busy = true;
      const fromStage = attempt.stage;
      const ghost = player.getGhost();
      updateEditing();
      edit.report.textContent = 'Меняем игру…';
      try {
        const result = await api<Draft>('/drafts/' + draft.id, { body });
        if (!current(token)) return;
        navigate(draftPath(result.id), result, { stage: body.change === 'idea' ? 0 : fromStage, ghost });
      } catch (error) {
        if (current(token)) {
          edit.report.textContent = errorMessage(error);
          if (body.change === 'idea' && error instanceof ApiError && error.status === 422) {
            edit.input.setAttribute('aria-invalid', 'true');
            edit.input.focus();
          }
        }
      } finally {
        if (current(token)) {
          busy = false;
          updateEditing();
        }
      }
    }
  }
  info.append(share);
  showShare();

  const player = play(canvas, game, state => {
    attempt = state;
    stageLabel.textContent = 'Прыжок ' + (state.stage + 1) + ' из ' + stages.length;
    stages.forEach((stage, index) => {
      stage.classList.toggle('is-done', index < state.stage || state.status === 'won');
      stage.classList.toggle('is-current', index === state.stage && state.status !== 'won');
    });
    if (game.theme === 'drop') {
      waterNumber.textContent = String(state.water);
      water.setAttribute('aria-label', 'Капель воды: ' + state.water);
    }
    field.dataset.state = state.status;
    guideLabel.textContent = state.status === 'won' ? 'Получилось!' :
      state.status === 'lost' ? 'Попробуй ещё раз' : state.status === 'flying' ? 'В полёте' : 'Куда прыгать?';
    tip.textContent = state.status === 'flying' ? 'Смотрим, куда приземлится герой.' : stageHint(game, state);
    replay.hidden = state.status !== 'won' && state.status !== 'lost';
    updateReplay();
    if (state.status === 'won' && draft) {
      victories.add(draft.id);
      passed = true;
      showShare();
    }
  }, restart?.stage, restart?.ghost);
  updateReplay = () => {
    shadow.hidden = busy || attempt.status !== 'ready' || !player.canReplay();
  };
  updateReplay();
  onLeave.push(player.close);
  renderSound(sound, player.isSoundOn());

  canvas.addEventListener('keydown', event => {
    if (busy) return;
    const direction = { ArrowLeft: -1, ArrowUp: 0, ArrowRight: 1, ' ': 0, Enter: 0 }[event.key] as -1 | 0 | 1 | undefined;
    if (direction !== undefined) {
      event.preventDefault();
      if (attempt.status === 'lost' || attempt.status === 'won') player.reset();
      else player.jump(direction);
    }
    if (event.key.toLowerCase() === 'r') player.reset();
  });
  title.focus({ preventScroll: true });
}

function missing(page: HTMLElement, title: string, description: string) {
  page.append(node('h1', title));
  blankState(page, 'Давай найдём другую игру', description, '/feed', 'Открыть ленту');
}

function worldEnabled(name:'moon'|'rain') {
  return session?.versions?.includes(2) && !document.documentElement.dataset.hiddenWorlds?.split(' ').includes(name);
}

async function openV6(page:HTMLElement,item:V6Draft|V6Published,token:number){
  if(!current(token))return false;
  const {game}=item;
  const open = (draft: V6Draft) => {
    if (current(token)) navigate(v6Path(draft), draft);
  };
  const trial = 'parentId' in item ? trialReceipt(item, session?.saveProfile) : undefined;
  const template = 'parentId' in item && (trial !== undefined ||
    item.generated?.source === 'draft' && (session?.aiWorld || session?.aiWorldLibrary || session?.quests) &&
    !('pending' in item) && !('upgrade' in item));
  if (template) {
    const notice = reportLine();
    notice.dataset.generationSource = 'template';
    notice.append(node('strong', 'Как я понял'),
      node('p', 'Что получилось: пробная игра «' + game.presentation.title + '». ' +
        (trial ? trialReasonText[trial.reason] : 'Это готовый шаблон.')));
    // The local replacement builder emits this exact prefix only after the
    // concrete board has passed its matching renderer and solvability proof.
    const alternative = trial && item.generated?.source === 'draft'
      ? item.generated.changed?.find(isProvenTrialTask)
      : undefined;
    if (alternative) notice.append(node('p', 'Что сделали по-другому: ' +
      (trial?.requested ? 'Не подтвердили ' + trial.requested + '. ' : '') + alternative));
    else if (trial?.replacement) notice.append(node('p', 'Что сделали по-другому: открыли пробное поле. ' +
      (trial.requested ? 'Не подтвердили ' + trial.requested + '.' : 'Правило из твоей идеи здесь не подтверждено.')));
    notice.append(link('К моей идее', '/', 'text-link'));
    page.append(notice);
  }
  if (!template && 'parentId' in item && session && item.generated?.source !== 'card') {
    const dispose = mountGeneration(page, item, session, open);
    if (dispose) onLeave.push(dispose);
  }
  if(game.world.walk){
    const loading=kidUiEnabled()||demoMode?reportLine():undefined;
    if(loading){loading.textContent='Открываем карту…';page.append(loading)}
    const {mountWalk}=await import('./v6/walk.ts');
    if(current(token)){
      loading?.remove();
      onLeave.push(mountWalk(page,item,navigate,session?.nickname ?? null,session?.stt === true));
      return true;
    }
    return false;
  }
  if('parentId' in item){
    const {remember}=await import('./v6/walk.ts');
    if(!current(token))return false;
    remember(item.id);
  }
  const puzzles = puzzleStages(game);
  if (puzzles.length) {
    const [{ mountPuzzle }, { ruleEditor }] = await Promise.all([import('./v6/puzzle.ts'), import('./v6/rule-edit.ts')]);
    if (!current(token)) return false;
    onLeave.push(mountPuzzle(page, item, puzzles, open, !!session?.nickname));
    if ('parentId' in item) {
      const change = puzzles.length === 1 && puzzleChanges[puzzles[0].id];
      const editor = node('details', undefined, 'turn-editor');
      editor.append(node('summary', 'Изменить правило'),
        ruleEditor(item, open, [...(change ? [change.label] : []), ...ruleOptions(game)]));
      page.append(editor);
      if (item.parentId) page.append(link('Вернуться к исходной игре', draftPath(item.parentId)+'&v=6', 'button quiet'));
    }
    return true;
  }else if(game.world.objects.some(o=>o.kind==='post')){
    const {mountMail}=await import('./v6/mail.ts');
    if(!current(token))return false;
    onLeave.push(mountMail(page,game));
    return true;
  }else if(game.intent.promises.some(p=>p==='flowers-grow'||p==='city-grows')){
    const {mountRain}=await import('./v6/index.ts');
    if(!current(token))return false;
    onLeave.push(mountRain(page,game));
    return true;
  }else{
    const {mountBoard}=await import('./v6/board.ts');
    if(!current(token))return false;
    onLeave.push(mountBoard(page, item, open, !!session?.nickname, session?.saveProfile));
    return true;
  }
}

async function loadDraft(id:string,version:string|null):Promise<PlayableDraft>{
  const path='/drafts/'+encodeURIComponent(id);
  if(version==='6')return api<V6Draft>(path+'/v6');
  try{return await api<PlayableDraft>(path)}
  catch(e){
    // Early links omitted the version. The legacy endpoint does not list v6 drafts.
    if(!(e instanceof ApiError)||e.status!==404||!session?.versions?.includes(6))throw e;
    return api<V6Draft>(path+'/v6');
  }
}

async function render(readyDraft?: PlayableDraft, restart?: Restart, generationReady = false, demoProfile?: string, readyAi?: ReadyAi, onGameOpened?: () => void) {
  audioMixer.setWorld('menu');
  const token = resetPage();
  const path = location.pathname;
  try {
    if (!session) {
      if (path === '/feed' || path.startsWith('/play/')) shell('feed');
      else root.append(node('p', 'Открываем Выдум…', 'startup'));
      const next = await api<Session>('/session');
      if (!current(token)) return;
      if (lastDemo && next.saveProfile !== lastDemo.profile) lastDemo = undefined;
      session = next;
      root.replaceChildren();
    }
    const publishedId = /^\/play\/([\da-f-]+)$/i.exec(path)?.[1];
    if (path === '/feed') return library('feed', token);
    if (publishedId) {
      const page = shell('feed');
      const report = reportLine();
      report.classList.add('load-notice');
      report.textContent = 'Открываем игру…';
      page.append(report);
      try {
        const published = await api<AnyPublished|V6Published>('/published/' + publishedId);
        if (!current(token)) return;
        report.remove();
        showReserveOrigin(page, published.game);
        if(published.game.version===6){
          await openV6(page,published as V6Published,token);
        }else if(published.game.version===5)onLeave.push(mountCore(page,published as AnyPublished,published.game,navigate,!!session.nickname));else if(published.game.version===4)await showAct(page,published as ActPublished);
        else if(published.game.version===2)await showMix(page,published as MixPublished);
        else renderGame(page, published.game, token, undefined, published as Published);
      } catch (error) {
        if (!current(token)) return;
        if (error instanceof ApiError && error.status === 404) {
          report.remove();
          missing(page, 'Игра не найдена', 'Возможно, автор убрал эту игру из ленты.');
        } else {
          if (!report.isConnected) page.replaceChildren(report);
          setLoadError(report, error);
        }
      }
      return;
    }
    const testWorld=new URLSearchParams(location.search);
    const quest = testWorld.get('quest'), questPublic = testWorld.get('questPublic');
    if (path === '/lab' && (quest || questPublic)) {
      if (!session.nickname && (!questPublic || testWorld.has('join'))) return login(token);
      const page = shell(questPublic ? 'feed' : 'mine');
      const report = reportLine();
      report.textContent = 'Открываем квест…';
      page.append(report);
      try {
        const { mountQuestPage, mountQuestPublicationPage } = await import('./v6/quest-page.ts');
        if (!current(token)) return;
        report.remove();
        const onReady = () => { if (current(token)) onGameOpened?.(); };
        onLeave.push(questPublic
          ? mountQuestPublicationPage(page, questPublic, { navigate, signedIn: !!session.nickname, onReady })
          : mountQuestPage(page, quest!, { navigate, onReady }));
      } catch {
        if (current(token)) {
          if (!report.isConnected) page.append(report);
          setLoadError(report, new Error('Не удалось открыть квест.'));
        }
      }
      return;
    }
    const aiPublic = testWorld.get('aiPublic'), aiDraft = testWorld.get('aiDraft');
    if (path === '/lab' && (aiPublic || aiDraft)) {
      if (!session.aiWorldLibrary && !session.aiWorld) return missing(shell('feed'), 'Этот мир пока недоступен', 'Другие игры остались в ленте.');
      if (!aiPublic && !session.nickname) return login(token);
      const page = shell(aiPublic ? 'feed' : 'mine');
      const report = reportLine();
      report.textContent = 'Открываем игру…';
      page.append(report);
      const request = new AbortController();
      onLeave.push(() => request.abort());
      try {
        const id = aiPublic ?? aiDraft!;
        const prepared = !aiPublic && readyAi?.draft.id === id ? readyAi : undefined;
        const { mountAiWorld } = prepared ?? await import('./v6/ai-world-screen.ts');
        if (!current(token)) return;
        const item = prepared?.draft ?? await getAiWorld(id, !!aiPublic, request.signal);
        if (!current(token)) return;
        report.remove();
        onLeave.push(mountAiWorld(page, item, { navigate, nickname: session.nickname, saveProfile: session.saveProfile, canEdit: session.aiWorld === true, art:session.aiWorldArt === true }));
        if (current(token)) onGameOpened?.();
        if (generationReady) audioMixer.cue('ready');
      } catch (error) {
        if (!current(token)) return;
        if (generationReady) audioMixer.cue('error');
        if (error instanceof ApiError && error.status === 404) {
          report.remove();
          missing(page, 'Игра не найдена', 'Возможно, автор убрал её из ленты.');
        } else setLoadError(report, error);
      }
      return;
    }
    const signIn=location.pathname+location.search+'&join=1';
    if(path==='/lab'&&testWorld.has('join')&&!session.nickname)return login(token);
    if(path==='/lab'&&session.journeys&&testWorld.get('world')==='shared'&&testWorld.has('save')){
      const {mountSharedSave}=await import('./island/shared.ts');
      if(current(token))onLeave.push(mountSharedSave(shell(),testWorld.get('save')!,{profile:session.saveProfile,navigate,signIn}));
      return;
    }
    if(path==='/lab' && (testWorld.has('shared')||testWorld.has('space')||testWorld.get('starter')==='flat')){
      if(!session.nickname&&!testWorld.has('shared'))return login(token);
      const {openSpace}=await import('./space-play.ts');
      if(current(token))onLeave.push(openSpace(shell(),testWorld,session.nickname,navigate));
      return;
    }
    if (session.nickname && path==='/lab' && testWorld.has('remixSpace')) { navigate('/lab?shared='+encodeURIComponent(testWorld.get('remixSpace')!)); return; }
    if(path==='/lab'&&session.versions?.includes(5)&&testWorld.get('world')==='delivery'&&(session.nickname||location.hash.startsWith('#scene=')||testWorld.has('id'))){
      const {mountDelivery}=await import('./delivery/index.ts');
      if(current(token)){const dispose=mountDelivery(shell('mine'));if(dispose)onLeave.push(dispose)}
      return;
    }
    if (!session.nickname&&!(session.journeys&&path==='/lab'&&testWorld.get('world')==='journey'&&(testWorld.has('preview')||testWorld.has('publication'))))return login(token);
    if(path==='/lab'&&session.versions?.includes(6)&&testWorld.has('walk')){
      const page=shell('mine'),id=testWorld.get('walk')??'';
      const draft=readyDraft?.id===id&&isV6(readyDraft)?readyDraft:await api<V6Draft>('/drafts/'+encodeURIComponent(id)+'/v6');
      const mounted = await openV6(page,draft,token);
      if (generationReady && current(token)) audioMixer.cue(mounted ? 'ready' : 'error');
      if (mounted && current(token)) onGameOpened?.();
      if (mounted && demoMode && demoProfile && current(token) && session.saveProfile === demoProfile &&
          draft === readyDraft && page.querySelector('.walk-grid')) {
        const game = demoCafe(draft.game);
        if (game) lastDemo = { profile: demoProfile, draftId: draft.id, game };
      }
      return;
    }
    if (path === '/lab' && session.journeys && testWorld.get('world') === 'island') {
      const { mountIsland } = await import('./island/index.ts');
      if (!current(token)) return;
      root.replaceChildren();
      const volcanic = testWorld.get('terrain') === 'volcano';
      const mode = testWorld.get('mode');
      const requested = mode === 'build' || mode === 'race' || mode === 'search' ? mode : undefined;
      onLeave.push(mountIsland(root, requested ?? (volcanic ? 'race' : 'search'), undefined, {
        volcanic, requested, saveProfile: session.saveProfile, onExit: () => navigate('/'),
      }));
      return;
    }
    if (path === '/lab' && session.journeys && testWorld.get('world') === 'garden') {
      const { mountRain } = await import('./v6/index.ts');
      if (current(token)) onLeave.push(mountRain(shell(), undefined, session.saveProfile));
      return;
    }
    if(path==='/lab'&&session.journeys&&testWorld.get('world')==='journey'){
      const idea = pendingWorld;
      pendingWorld = '';
      const module=await import('./journey.ts');
      if(current(token))onLeave.push(module.journey(shell(), idea,{publicationId:testWorld.get('publication'),signedIn:!!session.nickname,navigate,signIn}));
      return
    }
    if(path==='/lab'&&worldEnabled('rain')&&new URLSearchParams(location.search).get('world')==='rain'){
      const module=await import('./world3d/rain.ts');
      if(current(token))module.rain(shell());
      return;
    }
    if(path==='/lab'&&worldEnabled('moon')&&new URLSearchParams(location.search).get('world')==='moon'){
      const page=shell();const module=await import('./world3d/index.ts');
      if(!current(token))return;
      const dispose=await module.moon(page);
      if(dispose&&current(token))onLeave.push(dispose);
      else dispose?.();
      return;
    }
    const draftId = path === '/lab' ? new URLSearchParams(location.search).get('draft') : null;
    if (draftId) {
      const page = shell('mine');
      const report = reportLine();
      report.classList.add('load-notice');
      report.textContent = 'Открываем игру…';
      page.append(report);
      try {
        const draft = readyDraft?.id === draftId ? readyDraft : await loadDraft(draftId,testWorld.get('v'));
        if (!current(token)) return;
        report.remove();
        showReserveOrigin(page, draft.game);
        let mounted = true;
        if(isV6(draft))mounted=await openV6(page,draft,token);else if(draft.game.version===5)onLeave.push(mountCore(page,draft,draft.game,navigate));else if(draft.game.version===4)await showAct(page,draft as ActDraft);
        else if(draft.game.version===2)await showMix(page,draft as MixDraft);
        else renderGame(page, draft.game, token, draft as Draft, undefined, restart);
        if (mounted && current(token)) onGameOpened?.();
        if (generationReady && current(token)) audioMixer.cue(mounted ? 'ready' : 'error');
      } catch (error) {
        if (!current(token)) return;
        if (generationReady) audioMixer.cue('error');
        if (error instanceof ApiError && (error.status === 404 || error.status === 422)) {
          report.remove();
          page.append(node('h1', 'Черновик не найден'));
          blankState(page, 'Открой сохранённую игру', 'Все твои версии хранятся в разделе «Мои игры».', '/mine', 'Мои игры');
        } else {
          if (!report.isConnected) page.replaceChildren(report);
          setLoadError(report, error);
        }
      }
    } else if (path === '/mine' || path === '/lab') return library('mine', token);
    else if (path === '/' || path === '/create') return creator(token);
    else missing(shell(), 'Страница не найдена', 'В ленте можно выбрать игру и сразу сыграть.');
  } catch (error) {
    if (current(token)) {
      if (generationReady) audioMixer.cue('error');
      root.replaceChildren();
      const page = shell();
      const report = reportLine();
      page.append(report);
      setLoadError(report, error);
    }
  }
}

root.addEventListener('click', event => {
  if (!(event instanceof MouseEvent) || event.defaultPrevented || event.button ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const anchor = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
  if (!anchor || anchor.origin !== location.origin || anchor.target || anchor.hash || anchor.hasAttribute('download')) return;
  event.preventDefault();
  const path = anchor.pathname + anchor.search;
  if (path === '/feed' && location.pathname === '/feed') refreshFeed?.();
  else if (path !== location.pathname + location.search) navigate(path);
});

if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load',()=>void navigator.serviceWorker.register('/world-cache.js').catch(()=>{}),{once:true});
}
window.addEventListener('popstate', () => void render());
void render();

