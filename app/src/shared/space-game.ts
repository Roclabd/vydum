import { cloudTrailGame } from './cloud-trail.ts';
import {shelfHeight} from './space.ts';
import { spaceActors } from './space-game-npc.ts';
import type { Avatar, Item, Job, Kind, Progress, Space } from './space.ts';

type Cargo = Progress['cargo'];
type Context = { world: Space; progress: Progress; cafeDelivery: boolean; has: (kind: Kind) => boolean };
type Effect = { cargo?: Cargo; finish?: 'once' | 'repeat'; remember?: boolean; freeze?: boolean };
type Interaction = {
  job: Job;
  kind: Kind;
  when: (context: Context) => boolean;
  prompt: string;
  message: string;
  effect: Effect;
};

const carrying = (cargo: Cargo) => ({ progress }: Context) => progress.cargo === cargo;
const holdingNothing = carrying('none');
const hasLitLamp = ({ world, progress, has }: Context) =>
  !has('lamp') || world.items.some(item => item.kind === 'lamp' && progress.done.includes(item.id));

const interactions: readonly Interaction[] = [
  { job: 'cook', kind: 'cafe', when: holdingNothing, prompt: 'Принять заказ', message: 'Заказ принят. Приготовь мороженое.', effect: { cargo: 'order' } },
  { job: 'cook', kind: 'cafe', when: context => carrying('order')(context) && (context.cafeDelivery || context.world.jobs.includes('freeze')),
    prompt: 'Приготовить мороженое', message: 'Мороженое готово!', effect: { cargo: 'icecream' } },
  { job: 'cook', kind: 'cafe', when: carrying('order'), prompt: 'Подать мороженое',
    message: 'Мороженое подано!', effect: { cargo: 'none', finish: 'once' } },
  { job: 'deliver', kind: 'dragon', when: context => context.cafeDelivery && carrying('icecream')(context), prompt: 'Угостить дракона',
    message: 'Дракон получил мороженое!', effect: { cargo: 'none', finish: 'once' } },
  { job: 'deliver', kind: 'mail', when: context => !context.cafeDelivery && holdingNothing(context), prompt: 'Взять письмо',
    message: 'Письмо у тебя. Отнеси его к дому.', effect: { cargo: 'mail' } },
  { job: 'deliver', kind: 'house', when: carrying('mail'), prompt: 'Доставить письмо',
    message: 'Письмо доставлено!', effect: { cargo: 'none', finish: 'once' } },
  { job: 'collect', kind: 'sugar', when: () => true, prompt: 'Подобрать сахар',
    message: 'Кусочек сахара найден!', effect: { finish: 'once' } },
  { job: 'rescue', kind: 'fish', when: holdingNothing, prompt: 'Позвать рыбку',
    message: 'Рыбка теперь плывёт с тобой. Веди её к домику.', effect: { cargo: 'fish', remember: true } },
  { job: 'rescue', kind: 'nest', when: carrying('fish'), prompt: 'Отпустить рыбку домой',
    message: 'Рыбка вернулась домой!', effect: { cargo: 'none', finish: 'repeat' } },
  { job: 'grow', kind: 'water', when: holdingNothing, prompt: 'Набрать воду',
    message: 'Вода набрана. Найди растение.', effect: { cargo: 'water' } },
  { job: 'grow', kind: 'plant', when: carrying('water'), prompt: 'Полить растение',
    message: 'Растение распустилось!', effect: { cargo: 'none', finish: 'once' } },
  { job: 'build', kind: 'battery', when: holdingNothing, prompt: 'Взять заряд',
    message: 'Заряд получен. Выбери площадку для аттракциона.', effect: { cargo: 'battery' } },
  { job: 'build', kind: 'ride', when: context => carrying(context.has('battery') ? 'battery' : 'none')(context),
    prompt: 'Построить аттракцион', message: 'Аттракцион построен!', effect: { cargo: 'none', finish: 'once' } },
  { job: 'explore', kind: 'lamp', when: context => !hasLitLamp(context), prompt: 'Включить фонарь',
    message: 'Фонарь включён. Пора искать тайники.', effect: { remember: true } },
  { job: 'explore', kind: 'secret', when: hasLitLamp, prompt: 'Осмотреть тайник',
    message: 'Тайник найден!', effect: { finish: 'once' } },
  { job: 'freeze', kind: 'icecream', when: context => !context.progress.frozen && holdingNothing(context), prompt: 'Съесть мороженое',
    message: 'У тебя ледяное дыхание. Подойди к воде.', effect: { cargo: 'icecream', remember: true } },
  { job: 'freeze', kind: 'water', when: context => !context.progress.frozen && context.progress.cargo === 'icecream',
    prompt: 'Заморозить воду', message: 'Вода стала льдом. Переходи к воротам!', effect: { cargo: 'none', freeze: true } },
  { job: 'freeze', kind: 'gate', when: context => context.progress.frozen, prompt: 'Пройти через ворота',
    message: 'Ты прошёл через ледяной переход!', effect: { finish: 'once' } },
];

const topics: Record<Job, (context: Context) => string> = {
  cook: ({ progress }) => progress.cargo === 'order' ? 'Приготовь мороженое в кафе' : 'Прими заказ в кафе',
  deliver: ({ progress, cafeDelivery }) => {
    if (cafeDelivery) {
      if (progress.cargo === 'icecream') return 'Доставь мороженое дракону';
      return progress.cargo === 'order' ? 'Приготовь мороженое в кафе' : 'Прими заказ в кафе';
    }
    return progress.cargo === 'mail' ? 'Отнеси письмо к дому' : 'Забери письмо';
  },
  collect: ({world}) => world.doubleJump?'Подпрыгни за сахаром. У вершины прыгни ещё раз!':'Найди кусочки сахара',
  rescue: ({ progress }) => progress.cargo === 'fish' ? 'Отведи рыбку в домик' : 'Найди потерявшуюся рыбку',
  grow: ({ progress }) => progress.cargo === 'water' ? 'Полей растение' : 'Набери воду для растения',
  build: context => context.has('battery') && context.progress.cargo !== 'battery'
    ? 'Возьми заряд для аттракциона' : 'Выбери площадку и построй аттракцион',
  explore: context => hasLitLamp(context) ? 'Исследуй тайники' : 'Включи фонарь для поиска тайников',
  freeze: ({ progress, has }) => {
    if (progress.frozen) return 'Перейди по льду к воротам';
    if (progress.cargo === 'icecream') return 'Подойди к воде и заморозь её';
    if (has('icecream')) return 'Найди и съешь мороженое';
    return progress.cargo === 'order' ? 'Приготовь мороженое в кафе' : 'Прими заказ в кафе';
  },
};

const completionKinds: Record<Job, Kind> = {
  cook: 'cafe',
  deliver: 'house',
  collect: 'sugar',
  rescue: 'fish',
  grow: 'plant',
  build: 'ride',
  explore: 'secret',
  freeze: 'gate',
};

function usableItem(item: Item, context: Context, questHousesRemain: boolean, rule: Interaction) {
  const sceneryHouse = item.kind === 'house' && item.behavior !== 'quest' && questHousesRemain;
  return !sceneryHouse && !context.progress.done.includes(item.id) && rule.when(context);
}

function distanceTo(hero: Avatar, item: Item) {
  return Math.hypot(item.x - hero.x, item.z - hero.z);
}

function reach(item: Item) {
  return 2.8 + Math.min(item.scale, 2) * .5;
}

export function spaceGame(world: Space, hero: Avatar, progress: Progress) {
  if (world.cloudTrail) return cloudTrailGame(world, hero, progress);
  let message = '';
  const jobs = new Set(world.jobs);
  const cafeDelivery = jobs.has('cook') && jobs.has('deliver');
  const cookObjective = cafeDelivery ? 'deliver' : jobs.has('freeze') ? 'freeze' : 'cook';
  const objectives = [...jobs].filter(job => job !== 'cook' || cookObjective === 'cook');
  const context = { world, progress, cafeDelivery, has: (kind: Kind) => world.items.some(item => item.kind === kind) };
  const rules = interactions.filter(rule => jobs.has(rule.job));
  const rulesByKind = new Map<Kind, Interaction[]>();
  for (const rule of rules) {
    const group = rulesByKind.get(rule.kind) ?? [];
    group.push(rule);
    rulesByKind.set(rule.kind, group);
  }
  const questHouses = world.items.filter(item => item.kind === 'house' && item.behavior === 'quest');
  const moveActors = spaceActors(world, hero);

  function completed(job: Job) {
    if (objectives.length === 1) return progress.score;
    const kind = job === 'deliver' && cafeDelivery ? 'dragon' : completionKinds[job];
    const done = world.items.filter(item => item.kind === kind && progress.done.includes(item.id)).length;
    return job === 'rescue' && progress.cargo === 'fish' ? Math.max(0, done - 1) : done;
  }

  const won = () => objectives.every(job => completed(job) >= world.target);

  function goal() {
    if (won()) return cafeDelivery ? 'Кафе улучшено! Открыта вывеска для гостей.' : 'Цель выполнена!';
    return objectives.map(job => topics[job](context) + ' · ' + completed(job) + ' / ' + world.target).join(' • ');
  }

  function interaction(nearby: boolean, needsCargo = false) {
    const emptyContext = { ...context, progress: { ...progress, cargo: 'none' as const } };
    const active = new Set(objectives.filter(job => completed(job) < world.target));
    const questHousesRemain = questHouses.some(item => !progress.done.includes(item.id));
    let best: { item: Item; rule: Interaction } | undefined;
    let nearest = Infinity;
    for (const item of world.items) {
      const distance = distanceTo(hero, item);
      if (distance >= nearest || nearby && distance > reach(item)) continue;
      const shelf=shelfHeight(world,item);
      if(nearby && shelf && hero.y<world.lands[item.land].height+shelf-.5)continue;
      const rule = rulesByKind.get(item.kind)?.find(rule => {
        const objective = rule.job === 'cook' ? cookObjective : rule.job;
        if (rule.job === 'cook' && objective === 'freeze' && progress.frozen) return false;
        return active.has(objective) && usableItem(item, context, questHousesRemain, rule)
          && (!needsCargo || !rule.when(emptyContext));
      });
      if (!rule) continue;
      nearest = distance;
      best = { item, rule };
    }
    return best;
  }

  function nearbyHelper() {
    return world.items.find(item => item.behavior === 'help' && distanceTo(hero, item) <= reach(item));
  }

  function releaseCargo() {
    const kind = progress.cargo === 'fish' ? 'fish' : progress.cargo === 'icecream' && !progress.frozen ? 'icecream' : undefined;
    if (kind) {
      const index = progress.done.findLastIndex(id => world.items.some(item => item.id === id && item.kind === kind));
      if (index !== -1) progress.done.splice(index, 1);
    }
    progress.cargo = 'none';
    message = 'Руки свободны. ' + goal();
  }

  return {
    tick(dt: number) {
      if (Number.isFinite(dt) && dt > 0) moveActors(Math.min(dt, .1), progress.done);
    },
    action() {
      if (won()) return;
      const selected = interaction(true);
      if (!selected) {
        if (progress.cargo !== 'none' && !interaction(false, true)) {
          releaseCargo();
        } else {
          message = nearbyHelper() ? 'Подсказка друга. ' + goal() : 'Подойди ближе. ' + goal();
        }
        return;
      }
      const { item, rule } = selected;
      const effect = rule.effect;
      if (effect.cargo !== undefined) progress.cargo = effect.cargo;
      if (effect.freeze) progress.frozen = true;
      if (effect.remember || effect.finish === 'once') progress.done.push(item.id);
      if (effect.finish) progress.score++;
      message = cafeDelivery && item.kind === 'dragon' && completed('deliver') >= world.target
        ? 'Последний заказ доставлен. Кафе получило новую вывеску!'
        : rule.message;
    },
    get onShelf(){return !!world.doubleJump&&!won()&&interaction(true)?.item.kind==='sugar';},
    get destination() { return won() ? undefined : interaction(false)?.item; },
    get prompt() {
      if (won()) return '';
      const nearby = interaction(true);
      if (nearby) return nearby.rule.prompt;
      if (progress.cargo !== 'none' && !interaction(false, true)) return 'Убрать груз';
      return nearbyHelper() ? 'Спросить подсказку' : '';
    },
    get goal() { return goal(); },
    get message() { return message; },
    get won() { return won(); },
  };
}
