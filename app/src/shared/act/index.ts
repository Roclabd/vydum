// Публичный интерфейс act1 (version 4): взаимодействия с существами и миром поверх движения mix.
// Модель или подборщик возвращают только hero, mode, act, law. levelId назначает сервер из неизменяемого каталога.
import { levelsAct1 } from './data/levels.act1.ts';
import { proofsAct1 } from './data/proofs.act1.ts';
import { actActions, solve, step, won, type ActStepResult, type ActWorld } from './engine.ts';
import {
  ACTS, ACT_ALLOWED, ACT_INFO, ACT_LAWS, ACT_MODES, ACT_MODE_TITLES, HEROES, isAct, isActMode,
  type Act, type ActCell, type ActMode, type ActSnapshot, type ActState, type Hero,
} from './rules.ts';

export * from './rules.ts';
export type { ActStepResult } from './engine.ts';

export interface ActGame {
  version: 4;
  hero: Hero;
  mode: ActMode;
  act: Act;
  law: string;
  levelId: string;
}

export interface ActPlan {
  hero: Hero;
  mode: ActMode;
  act: Act;
  law: string;
}

export class ActError extends Error {
  override name = 'ActError';
}

export interface ActSession {
  game: ActGame;
  act: Act;
  mode: ActMode;
  law: 0 | 1;
  control: 'arrows';
  cells: readonly ActCell[];
  start: ActState;
  limit: number;
  solution: readonly number[];
  step(state: ActState, action: number): ActStepResult;
  hint(state: ActState): number | null;
  legal(state: ActState): number[];
  won(state: ActState): boolean;
}

const PREFIX = 'act1';
const levelIndex = new Map<string, ActSnapshot>(levelsAct1.map((l) => [l.levelId, l]));

/** Поля сочетания в порядке каталога («Другой уровень» перебирает их по кругу). */
const levelsOf = (act: Act, mode: ActMode) => levelsAct1.filter((l) => l.act === act && l.mode === mode);

const knownHero = (v: unknown): v is Hero => typeof v === 'string' && (HEROES as readonly string[]).includes(v);

function strictKeys(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join() !== keys) {
    throw new ActError('Неверные поля');
  }
}

function checkPlan(x: Record<string, unknown>): ActPlan {
  if (!knownHero(x.hero) || !isAct(x.act) || !isActMode(x.mode) || !ACT_ALLOWED[x.act].includes(x.mode)
    || typeof x.law !== 'string' || !ACT_LAWS[x.mode].includes(x.law)) {
    throw new ActError('Недопустимое сочетание');
  }
  return { hero: x.hero, mode: x.mode, act: x.act, law: x.law };
}

/** Строгая проверка опубликованной или хранимой игры version 4. Возвращает каноническую копию. */
export function validateAct(value: unknown): ActGame {
  strictKeys(value, 'act,hero,law,levelId,mode,version');
  if (value.version !== 4) throw new ActError('Неизвестная версия');
  const p = checkPlan(value);
  const snap = typeof value.levelId === 'string' ? levelIndex.get(value.levelId) : undefined;
  if (!snap || snap.act !== p.act || snap.mode !== p.mode || !snap.levelId.startsWith(PREFIX + '-')) {
    throw new ActError('Неизвестное поле');
  }
  if (!proofsAct1[snap.levelId]) throw new ActError('Нет двух решений');
  return { version: 4, ...p, levelId: snap.levelId };
}

export const isActGame = (value: unknown): value is ActGame => {
  try { validateAct(value); return true; } catch { return false; }
};

export function validateActPlan(value: unknown): ActPlan {
  strictKeys(value, 'act,hero,law,mode');
  return checkPlan(value);
}

/** Разбор сырого ответа модели: строка JSON до 1 КБ с полями плана. */
export function parseActModelPlan(raw: unknown): ActPlan {
  if (typeof raw !== 'string' || raw.length > 1024) throw new ActError('Неверный ответ');
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { throw new ActError('Ответ не JSON'); }
  return validateActPlan(parsed);
}

/** План → игра. index выбирает одно из проверенных полей сочетания. */
export function createAct(plan: unknown, index = 0): ActGame {
  const p = validateActPlan(plan);
  if (!Number.isSafeInteger(index) || index < 0) throw new ActError('Недопустимый номер');
  const list = levelsOf(p.act, p.mode);
  if (!list.length) throw new ActError('Нет полей');
  return validateAct({ version: 4, ...p, levelId: list[index % list.length].levelId });
}

/** «Сменить правило»: то же поле, другой закон движения. */
export function editActLaw(game: ActGame): ActGame {
  const g = validateAct(game);
  const [a, b] = ACT_LAWS[g.mode];
  return validateAct({ ...g, law: g.law === a ? b : a });
}

/** «Другой уровень»: то же сочетание и закон, следующее поле. */
export function nextActLevel(game: ActGame): ActGame {
  const g = validateAct(game);
  const list = levelsOf(g.act, g.mode);
  const i = list.findIndex((l) => l.levelId === g.levelId);
  return createAct({ hero: g.hero, mode: g.mode, act: g.act, law: g.law }, i + 1);
}

export function actWorld(game: ActGame): ActWorld {
  const g = validateAct(game);
  const snap = levelIndex.get(g.levelId)!;
  return { act: snap.act, mode: snap.mode, cells: snap.cells, start: snap.start };
}

/** Открыть игру по неизменяемому снимку. */
export function openAct(game: ActGame): ActSession {
  const g = validateAct(game);
  const w = actWorld(g);
  const law = ACT_LAWS[g.mode].indexOf(g.law) as 0 | 1;
  const proof = proofsAct1[g.levelId];
  return {
    game: g, act: g.act, mode: g.mode, law, control: 'arrows', cells: w.cells,
    start: { ...w.start, fol: [...w.start.fol] },
    limit: proof.limit, solution: proof.paths[law],
    step: (state, action) => step(w, state, action, law),
    hint: (state) => {
      const path = solve(w, law, state);
      return path && path.length ? path[0] : null;
    },
    legal: () => actActions(),
    won,
  };
}

/** Проверка, что опубликованную игру можно пройти: эталон текущего закона выигрывает. */
export function proveAct(game: ActGame): boolean {
  const s = openAct(game);
  let state = s.start;
  for (const a of s.solution) {
    const r = s.step(state, a);
    if (r.dead) return false;
    state = r.state;
  }
  return s.won(state);
}

/** Короткий список допустимых сочетаний для подсказки модели. */
export function actChoices() {
  return ACTS.flatMap((act) => ACT_ALLOWED[act].map((mode) => ({
    act, mode, laws: [...ACT_LAWS[mode]], guide: ACT_INFO[act][1], move: ACT_MODE_TITLES[mode][0],
  })));
}

/** JSON Schema ответа модели. Ответ всё равно проходит validateActPlan. */
export function actSchema() {
  return {
    type: 'object', additionalProperties: false, required: ['hero', 'mode', 'act', 'law'],
    properties: {
      hero: { type: 'string', enum: [...HEROES] },
      mode: { type: 'string', enum: [...ACT_MODES] },
      act: { type: 'string', enum: [...ACTS] },
      law: { type: 'string', enum: [...new Set(Object.values(ACT_LAWS).flat())] },
    },
  };
}

export const actLevelIds = () => [...levelIndex.keys()];
export const actTitle = (game: Pick<ActGame, 'act' | 'mode' | 'law'>) =>
  ACT_INFO[game.act][0] + ' · ' + ACT_MODE_TITLES[game.mode][1 + ACT_LAWS[game.mode].indexOf(game.law)];
