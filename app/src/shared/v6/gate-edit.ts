import { conditionIntent, gateEditTarget, gateText, type GateId } from '../mechanics/conditions.ts';
import type { PuzzleId } from '../mechanics/puzzles.ts';

// Короткая правка наследует объект только от текущей задачи. После разбора
// условия остаток фразы обязан быть действием над этим же объектом либо пустым.
const command = (raw:string) => gateText(raw)
  .replace(/^(?:(?:а|ну|теперь|давай|сделай|так|хочу|чтобы|чтоб|пожалуйста|пусть|пускай|лучше|снова|опять) )+/u,'')
  .replace(/(?:^| )(?:теперь|пожалуйста|пусть|пускай)(?= |$)/gu,' ').replace(/ +/gu,' ').trim();
const action = (object:string, verb:string) =>
  new RegExp('^(?:' + object + ' )?(?:можно |может |будет |буду |хочу |пусть |пускай )?' + verb + '$|^(?:можно |буду )?' + verb + ' ' + object + '$','u');

function applies(t:string, clause:RegExp, verb:RegExp, allowBare=true) {
  if (!clause.test(t)) return false;
  const rest=t.replace(clause,' ').replace(/ +/gu,' ').trim();
  return rest ? verb.test(rest) : allowBare;
}

const open = action('(?:дверь|дверка|ворота|проход|она|они)',
  '(?:открыть|открой|открою|открываться|открывается|откроется|откроются|открываются|отпереть|отопрется)');
const push = action('(?:ящик|ящичек|коробк[ау]|его|ее)',
  '(?:толкать|толкнуть|толкну|двигать|сдвинуть|двигается|движется|двинется|сдвинется|поедет|едет)');
const pick = action('(?:игрушк[уи]|их)', '(?:брать|взять|собрать|собирать|подбирать|поднять|соберу|беру)');
const start = action('(?:поезд|поездик|паровоз(?:ик)?|он|его)',
  '(?:ехать|поехать|ездить|едет|поедет|тронется|тронуться|стартует|пустить|запустить|запускай|запускать|запускается|запустится|пустить в путь)');

const now = /(?:^| )(?:сразу же|сразу|с самого начала|с ходу|и так)(?= |$)/u;
const keyless = /(?:^| )(?:(?:даже |и )?без (?:единого |всяких )?ключ(?:а|ей|ика|иков)|ключ(?:и|ики) (?:больше )?не нужны|(?:больше )?не (?:надо|нужно) собирать ключи)(?= |$)/u;
const freeCrate = /(?:^| )(?:(?:даже |и )?без (?:нажатия на |шага на )?(?:кнопк[иу]|плит[ыу]|плитк[иу]|педали)|(?:плита|кнопка|плитка) (?:больше )?не нужна)(?= |$)/u;
const onPlate = /(?:^| )(?:(?:только |лишь )?после (?:шага на |нажатия на )(?:плиту|плитку|кнопку)|сначала (?:нажать кнопку|встать на плиту))(?= |$)/u;
const inDark = /(?:^| )(?:(?:даже |и )?(?:без (?:света|лампы|фонаря|фонарика)|в темноте)|(?:лампа|свет|фонарик) (?:больше )?не нуж(?:на|ен))(?= |$)/u;
const inLight = /(?:^| )(?:(?:только |лишь )?(?:при свете|со светом|после включения (?:света|лампы))|сначала (?:включить свет|зажечь лампу))(?= |$)/u;
const noRepair = new RegExp('(?:^| )(?:' + [
  '(?:даже |и )?без (?:ремонта|починки)(?: рельсов| пути| дороги)?',
  'ремонт (?:больше )?не нужен',
  '(?:можно не|не (?:нужно|надо)) (?:чинить|ремонтировать) (?:рельсы|путь|дорогу)',
  '(?:рельсы|путь|дорогу) (?:больше )?не (?:нужно|надо) (?:чинить|ремонтировать)',
  '(?:рельсы|путь|дорогу) (?:чинить|ремонтировать) (?:больше )?не (?:нужно|надо)',
  'по сломанным рельсам|(?:даже )?если рельсы (?:сломаны|не починены)',
].join('|') + ')(?= |$)','u');
const repaired = /(?:^| )(?:(?:только |лишь )?после (?:ремонта|починки)(?: рельсов| пути| дороги)?|сначала (?:починить|отремонтировать) (?:рельсы|путь|дорогу))(?= |$)/u;

function countedKeys(t:string): GateId | undefined {
  const s=t.replace(/(?:^| )для (?:двери|ворот|прохода)(?= |$)/u,' ').trim().replace(/ +/gu,' ')
    .replace(/^(?:мне |нам )?(?:пусть будет|хватит|достаточно|нужен|нужны|нужно|надо|требуется|понадобится|оставь|сделай|будет) /u,'')
    .replace(/^(?:только |всего )?(?:собрать |найти |взять |со? |после )?/u,'')
    .replace(/ (?:нужны|хватит|достаточно|надо|нужно)$/u,'');
  const phrase=s.replace(/(?:^| )(?:только |лишь )?(?:после|со?|за) (?=[а-я0-9]+ ключ)/u, ' ');
  const match=phrase.match(/(?:^| )(0|ноль|1|один|одного|одним|2|два|двух|двумя|пара|пары|пару|3|три|трех|тремя|все|всех) ключ(?:ик)?(?:а|ей|ов|и|ами|ом)?$/u);
  if (!match) return;
  const rest=phrase.slice(0,match.index).trim();
  if (rest && !open.test(rest)) return;
  const n=match[1];
  if (/^(?:0|ноль)$/u.test(n)) return 'turn-keygate0';
  if (/^(?:1|один|одного|одним)$/u.test(n)) return 'turn-keygate1';
  return /^(?:2|два|двух|двумя|пар[уыа])$/u.test(n) ? 'turn-keygate2' : 'turn-keygate3';
}

const family = (id:GateId) => id.replace(/(?:[0-3]|free|plate|fix|lamp)$/u,'');
export function freeGateEditTarget(current:GateId, raw:string): GateId | undefined {
  const t=command(raw);
  const old=gateEditTarget(current,t);
  if (old) return old;
  const instant=(verb:RegExp, skipped:RegExp) =>
    applies(t,now,verb,false) || applies(t.replace(now,' ').replace(/ +/gu,' ').trim(),skipped,verb);
  let target: GateId | undefined;
  if (current.startsWith('turn-keygate')) {
    target = instant(open,keyless) ? 'turn-keygate0' : countedKeys(t);
  } else if (current.startsWith('turn-crate')) {
    if (instant(push,freeCrate)) target='turn-cratefree';
    else if (applies(t,onPlate,push)) target='turn-crateplate';
  } else if (current.startsWith('turn-toy')) {
    if (instant(pick,inDark)) target='turn-toyfree';
    else if (applies(t,inLight,pick)) target='turn-toylamp';
  } else {
    if (instant(start,noRepair)) target='turn-trainfree';
    else if (applies(t,repaired,start)) target='turn-trainfix';
  }
  // Для полной фразы используем ту же грамматику, что и при создании.
  if (!target) {
    const intent=conditionIntent(t);
    if (intent?.mode==='play' && family(intent.id)===family(current)) target=intent.id;
  }
  return target!==current ? target : undefined;
}

// Эти сокращения выбирают только уже реализованные пары с доказанным
// изменением конкретного хода. Неизвестная величина не округляется.
export function shortSceneEdit(current:PuzzleId, raw:string): PuzzleId | undefined {
  const t=command(raw);
  switch (current) {
    case 'turn-lamp-pair':
    case 'turn-lamp-mushrooms': {
      const match=t.match(/^(?:мне )?(?:(?:хватит|достаточно|нужно|надо|нужны) )?(?:(?:собрать|собирать|вырастить) )?(2|два|двух|пары|(?:все )?(?:3|три)|трех) гриб(?:очк)?(?:а|ов)$/u);
      if (!match) return;
      const to=/^(?:2|два|двух|пары)$/u.test(match[1]) ? 'turn-lamp-pair' : 'turn-lamp-mushrooms';
      if (current!==to) return to;
      return;
    }
    case 'turn-zone-rain-lamp':
    case 'turn-zone-rain-lamp2': {
      const match=t.match(/^(?:(?:фонарик |фонарь |лампа )?(?:гаснет|погаснет|потухнет|тухнет) |(?:хватит|достаточно|нужно|надо|нужны|нужна) )?(?:только )?(?:(?:после|от|со|с) )?(2|две|двух|второй|1|одна|одной|первой) (?:капл[ия]|капель)(?: дождя)?$/u);
      if (!match) return;
      const to=/^(?:2|две|двух|второй)$/u.test(match[1]) ? 'turn-zone-rain-lamp2' : 'turn-zone-rain-lamp';
      if (current!==to) return to;
      return;
    }
    case 'turn-zone-rain-flowers':
      if (/^(?:(?:полей|поливать|поливай) )?(?:лишь|только) синий(?: цветок| цветочек)?$/u.test(t)) return 'turn-zone-rain-blue';
      return;
    case 'turn-zone-rain-blue':
      if (/^(?:(?:полей|поливать|поливай) )?(?:оба цветка|оба цветочка|все цветы)$/u.test(t)) return 'turn-zone-rain-flowers';
      return;
    case 'turn-zone-sun-paint':
      if (/^(?:(?:красить|крась|раскрашивать) )?(?:лишь |только )?в тени$/u.test(t)) return 'turn-zone-shade-paint';
      return;
    case 'turn-zone-shade-paint':
      if (/^(?:(?:красить|крась|раскрашивать) )?(?:лишь |только )?на солнце$/u.test(t)) return 'turn-zone-sun-paint';
      return;
    case 'turn-ice-escape':
      if (/^(?:прыжок|прыгну|прыгаю|прыгать|прыгнуть|прыгай) (?:на|до) (?:4|четыре|четырех) клет(?:ки|ок)$/u.test(t)) return 'turn-ice-long-leap';
      return;
    case 'turn-island-mail':
      if (/^(?:(?:дай|поставь|добавь|нужен) )?(?:короткий трап|трап|мостик)(?: к острову| на остров)?$/u.test(t)) return 'turn-island-plank-mail';
  }
}
