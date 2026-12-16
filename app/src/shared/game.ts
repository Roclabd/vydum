import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1).max(max);
export const obstacle = z.enum(['cloud', 'wind', 'bounce', 'star']);
export type Obstacle = z.infer<typeof obstacle>;

const common = {
  source: z.enum(['local','openai','gigachat','fable','fallback']).optional(),
  route: z.array(obstacle).max(5).optional(),
  jump: z.number().min(0.7).max(2).optional(),
  difficulty: z.enum(['easy', 'normal', 'hard']).optional(),
  layout: z.number().int().min(0).max(9999).optional(),
  sky: z.enum(['day', 'dusk', 'space']).optional(),
  version: z.literal(1),
  title: text(44),
  heroName: text(26),
  task: text(110),
  win: text(85),
  lose: text(85),
};

const cat = z.strictObject({
  ...common,
  theme: z.literal('cat'),
  hero: z.enum(['cat', 'dragon', 'fox']).optional(),
  giant: z.boolean().optional(),
  goal: z.enum(['wake', 'quiet']),
  law: z.enum(['steady', 'shrink']),
  heroDetail: z.enum(['third-ear', 'star', 'bow', 'plain']),
  sections: z.tuple([z.literal('roof'), z.literal('bells'), z.literal('delivery')]),
});

const drop = z.strictObject({
  ...common,
  theme: z.literal('drop'),
  hero: z.enum(['drop', 'ice']).optional(),
  goal: z.literal('flower'),
  law: z.enum(['sun-one', 'sun-two']),
  heroDetail: z.enum(['spark', 'stripe', 'plain']),
  sections: z.tuple([z.literal('garden'), z.literal('sun-cave'), z.literal('flower')]),
});

export const gameSchema = z.discriminatedUnion('theme', [cat, drop]);
export type Game = z.infer<typeof gameSchema>;

export const ideaSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('preset'), preset: z.enum(['wake', 'quiet', 'flower']) }),
  z.strictObject({ kind: z.literal('idea'), text: text(280) }),
]);
export type Idea = z.infer<typeof ideaSchema>;

export const editSchema = z.discriminatedUnion('change', [
  z.strictObject({ change: z.literal('goal') }),
  z.strictObject({ change: z.literal('law') }),
  z.strictObject({ change: z.literal('detail'), detail: z.enum(['plain','third-ear','star','bow','spark','stripe']) }),
  z.strictObject({ change: z.literal('idea'), text: text(160) }),
]);

export const identifier = z.uuid();
export const nicknameSchema = z.string().trim().min(2).max(20)
  .regex(/^[\p{L}\p{M}][\p{L}\p{M}\d _-]*$/u);

export const games = {
  wake: cat.parse({
    version: 1,
    theme: 'cat',
    goal: 'wake',
    law: 'steady',
    sections: ['roof', 'bells', 'delivery'],
    title: 'Звонки для Луны',
    heroName: 'Кот',
    heroDetail: 'third-ear',
    task: 'Ударь в звонки и приземлись на крышу у Луны.',
    win: 'Луна услышала звонки и открыла окно!',
    lose: 'Луна всё ещё спит.',
  }),
  quiet: cat.parse({
    version: 1,
    theme: 'cat',
    goal: 'quiet',
    law: 'steady',
    sections: ['roof', 'bells', 'delivery'],
    title: 'Торт для Луны',
    heroName: 'Кот',
    heroDetail: 'third-ear',
    task: 'Пролети без звона и оставь торт у Луны.',
    win: 'Торт на крыше, Луна всё ещё спит.',
    lose: 'Звонок разбудил Луну.',
  }),
  flower: drop.parse({
    version: 1,
    theme: 'drop',
    goal: 'flower',
    law: 'sun-one',
    sections: ['garden', 'sun-cave', 'flower'],
    title: 'Капля ищет цветок',
    heroName: 'Капля',
    heroDetail: 'spark',
    task: 'Пролезь через щель и донеси четыре капли до цветка.',
    win: 'Цветок получил воду и расправил листья!',
    lose: 'Цветок остался без воды.',
  }),
};

export function editGame(game: Game, change: 'goal' | 'law'): Game | undefined {
  if (change === 'goal') {
    if (game.theme !== 'cat') return undefined;
    const next = games[game.goal === 'wake' ? 'quiet' : 'wake'];
    return { ...game, goal: next.goal, title: next.title, task: next.task, win: next.win, lose: next.lose };
  }
  if (game.theme === 'cat') return { ...game, giant: false, law: game.law === 'steady' ? 'shrink' : 'steady' };
  return { ...game, law: game.law === 'sun-one' ? 'sun-two' : 'sun-one' };
}

export function settingsLabel(game: Game) {
  const tags = [game.theme === 'cat' ?
    (game.law === 'shrink' ? 'Пицца уменьшается' : game.giant ? 'Огромная пицца' : 'Размер пиццы постоянный') :
    (game.law === 'sun-one' ? 'Солнце забирает 1 каплю' : 'Солнце забирает 2 капли')];
  if (game.jump && game.jump !== 1) tags.push('Прыжок ×' + String(game.jump).replace('.', ','));
  if (game.difficulty === 'hard') tags.push('Сложнее');
  if (game.difficulty === 'easy') tags.push('Проще');
  if (game.source === 'fallback') tags.push('ИИ недоступен, игра собрана из готовых правил');
  if (game.sky === 'space') tags.push('Звёздное небо');
  if (game.sky === 'dusk') tags.push('Закат');
  return tags.join(' · ');
}

export function applyEdit(game: Game, edit: z.infer<typeof editSchema>): Game | undefined {
  if (edit.change === 'goal' || edit.change === 'law') return editGame(game, edit.change);
  if (edit.change === 'detail') {
    const next = gameSchema.safeParse({ ...game, heroDetail: edit.detail });
    return next.success ? next.data : undefined;
  }
  return tuneGame(game, edit.text);
}

export function tuneGame(game: Game, raw: string): Game | undefined {
  const s = raw.toLowerCase().replaceAll('ё', 'е');
  let next: Game = { ...game };
  if (/сложн|трудн|тяжелее/.test(s)) next.difficulty = 'hard';
  if (/проще|легче|легк|попроще/.test(s)) next.difficulty = 'easy';
  if (/обычн.*сложн/.test(s)) next.difficulty = 'normal';
  if (/выше|ниже|прыж|прыга|гравитац|отскок/.test(s)) {
    const twice = /два раза|вдвое|2 раза|в 2|х2|×2/.test(s);
    const amount = s.match(/(\d{1,2})\s*%/);
    const factor = twice ? 2 : amount ? 1 + Number(amount[1]) / 100 : 1.4;
    if (/ниже|гравитац.*(силь|больш)|усил.*гравитац/.test(s)) next.jump = Math.max(.7, 2 - factor);
    else if (/выше|высок|вдвое|гравитац.*(слаб|меньш)|уменьш.*гравитац|сильн.*отскок/.test(s)) next.jump = factor;
    else if (/обычн|верни/.test(s)) next.jump = 1;
  }
  const route = [...game.route ?? []];
  if (/убери|удали|без облак|меньше облак/.test(s)) {
    const remove = /ветер|ветр/.test(s) ? 'wind' : /батут/.test(s) ? 'bounce' : /звезд/.test(s) ? 'star' : 'cloud';
    const at = route.lastIndexOf(remove);
    if (at >= 0) route.splice(at, 1);
  } else {
    if (/облак|облач/.test(s) && /добав|еще|больше|пусть будет/.test(s)) route.push('cloud');
    if (/ветер|ветр/.test(s)) route.push('wind');
    if (/желей|батут|пружин/.test(s)) route.push('bounce');
    if (/звезд.*(собра|пойма)|добав.*звезд/.test(s)) route.push('star');
  }
  if (route.join() !== (game.route ?? []).join()) next.route = route.slice(0, 5);
  if (/ноч|космо|галактик/.test(s)) next.sky = 'space';
  else if (/вечер|закат/.test(s)) next.sky = 'dusk';
  else if (/днем|утро|день/.test(s)) next.sky = 'day';
  if (next.theme === 'cat') {
    if (/пицц.{0,22}(огром|большой|раст[еёи])|увелич.*пицц|огромн.*пицц/.test(s)) {
      next.giant = true;
      next.law = 'steady';
    } else if (/уменьш.*пицц|пицц.{0,28}(уменьш|суж|маленьк|меньше|сжим)/.test(s)) {
      next.giant = false;
      next.law = 'shrink';
    } else if (/обычн.*пицц|пицц.*не меня/.test(s)) {
      next.giant = false;
      next.law = 'steady';
    }
    const goal = /не буд|не разбуд|не просн|тихо|тихая|без звон/.test(s) ? 'quiet' :
      /разбуд|будит|позвон/.test(s) ? 'wake' : undefined;
    if (goal && next.goal !== goal) next = editGame(next, 'goal')!;
  } else if (/солн|жар|испар/.test(s)) {
    if (/слаб|меньше|одну|прохлад/.test(s)) next.law = 'sun-one';
    else if (/силь|жарче|две|больше воды/.test(s)) next.law = 'sun-two';
  }
  return JSON.stringify(next) === JSON.stringify(game) ? undefined : next;
}
