import { task } from '../mechanics/turns.ts';

// Включаем сцену только после разбора всего условия, а не по слову «лёд» или «остров».
const manual = [/(?!)/u];
const shore = 6;
const crack = shore - 2;

const SLIDE = 0, LEAP = 1, FLAG = 2;
const LONG_LANDING = 4;
const iceEscape = (leapLength: 2 | 4) => task('M122 M007', manual, 'Прыжок на берег',
  leapLength === 2 ? 'Скользи по льду. При первой трещине прыгай на берег и подними флаг.'
    : 'Теперь до берега можно допрыгнуть с четырёх клеток. На берегу подними флаг.',
  ['Скользить', 'Прыгнуть', 'Поднять флаг'], [0, 0],
  ([x, notice]) => [
    Array.from({ length: shore + 1 }, (_, i) =>
      i === x ? '◆' : i === shore ? '⚑' : x >= crack && i === crack + 1 && notice !== LONG_LANDING ? '╳' : '─').join(' '),
    'Ты на клетке ' + (x + 1) + '. Берег: ' + (shore + 1) + '.',
    x === shore ? 'Прыжок удался! Ты на берегу.' : x === crack ? 'Лёд треснул! Перепрыгни трещину.' : 'Лёд крепкий. Скользи на две клетки.',
    ['', 'До берега пока не допрыгнуть.', 'Флаг на берегу.', 'Лёд раскололся. Тебя вернули к старту.'][notice],
  ].filter(Boolean).join('\n'),
  ([x, notice], button) => {
    if (x === shore) return button === FLAG ? 'win' : [x, notice];
    if (button === FLAG) return [x, 2];
    if (button === LEAP) return shore - x <= leapLength ? [shore, x < crack ? LONG_LANDING : 0] : [x, 1];
    // Лёд рвётся перед игроком, продолжить скольжение поверх трещины нельзя.
    return x === crack ? [0, 3] : [x + 2, 0];
  });

// Число клеток воды между причалом и островом. Отлив уносит остров снова.
// Ожидание сдвигает остров ровно на одну клетку; промах не пропускает ход.
const tide = [3, 2, 1, 0, 1, 2];
const TAKE_MAIL = 0, WAIT = 1, CROSS = 2, DELIVER = 3;
const islandMail = (shortPlank: boolean) => {
  const turn = (phase: number, mail: number, notice: number, plank = 0) =>
    shortPlank ? [phase, mail, notice, plank] : [phase, mail, notice];
  return task('M063 M110', manual, 'Фея и остров',
    shortPlank ? 'При воде в одну клетку жми «На остров»: раз для трапа, ещё раз для перехода.'
      : 'Возьми конверт. Когда остров подплывёт к причалу, перейди и вручи письмо.',
    ['Взять конверт', 'Подождать', 'На остров', 'Вручить'], turn(0, 0, 0),
    ([phase, mail, notice, plank = 0]) => {
      const gap = tide[phase];
      return [
        (mail === 2 ? '▥' : '◆') + ' ' + (plank ? '▰ ' : '≈ '.repeat(gap)) + (mail === 2 ? '◆' : '▲') + '  ← остров',
        gap === 0 ? 'Остров у причала!' :
          (tide[(phase + 1) % tide.length] < gap ? 'Остров ближе' : 'Остров уплывает') + '. Вода: ' + gap + ' кл.',
        ['Фея на берегу. Конверт на почте.', 'Фея на берегу с конвертом.', 'Фея на острове с конвертом.'][mail],
        ['', 'Сначала возьми конверт.', 'Мешает вода. Подожди у причала.', 'Адресат на острове.'][notice],
        plank ? mail === 2 ? 'Фея прошла по трапу.' : 'Трап опущен. Ещё раз нажми «На остров».' : '',
      ].filter(Boolean).join('\n');
    },
    ([phase, mail, _notice, plank = 0], button) => {
      if (mail === 2) return button === DELIVER ? 'win' : turn(phase, mail, 0, plank);
      if (button === TAKE_MAIL) return turn(phase, 1, 0, plank);
      if (button === WAIT) return turn((phase + 1) % tide.length, mail, 0);
      if (mail === 0) return turn(phase, 0, 1);
      if (button === DELIVER) return turn(phase, mail, 3, plank);
      const gap = tide[phase];
      if (gap === 0 || (gap === 1 && plank)) return turn(phase, 2, 0, plank);
      if (gap === 1 && shortPlank) return turn(phase, 1, 0, 1);
      return turn(phase, 1, 2);
    });
};

export const motionGateTasks = {
  'ice-escape': iceEscape(2), 'island-mail': islandMail(false),
  'ice-long-leap': iceEscape(4), 'island-plank-mail': islandMail(true),
};
export type MotionGate = keyof typeof motionGateTasks;
export type MotionGateId = `turn-${MotionGate}`;

const editPairs = {
  'turn-ice-escape': {
    target: 'turn-ice-long-leap',
    suggestion: 'Удлинить прыжок до четырёх клеток',
    match: /^(?:(?:теперь )?(?:(?:удлини(?:ть)?|увеличь|увеличить) (?:длину )?прыж(?:ок|ка) до (?:четырех|4) клеток|(?:прыгай|прыгать|разреши прыгать) (?:на берег )?на (?:четыре|4) клетки))$/u,
  },
  'turn-island-mail': {
    target: 'turn-island-plank-mail',
    suggestion: 'Добавить короткий трап',
    match: /^(?:теперь )?(?:добавь|добавить|поставь|поставить|дай фее) (?:короткий трап|трап (?:длиной )?в (?:одну|1) клетку)(?: (?:для перехода на остров|к острову))?$/u,
  },
} satisfies Partial<Record<MotionGateId, { target: MotionGateId; suggestion: string; match: RegExp }>>;

const knownEdit = (id: string): id is keyof typeof editPairs => Object.hasOwn(editPairs, id);
export function motionGateRuleOptions(id: string): string[] {
  return knownEdit(id) ? [editPairs[id].suggestion] : [];
}

export function motionGateRuleTarget(id: string, raw: string): MotionGateId | undefined {
  if (!knownEdit(id) || raw.length > 200) return;
  const text = raw.toLowerCase().replace(/ё/g, 'е').trim().replace(/[.!?]+$/u, '').trim().replace(/\s+/gu, ' ');
  const { match, target } = editPairs[id];
  return match.test(text) ? target : undefined;
}

export type MotionGateProbe = {
  buttons: number[];
  before: number | boolean;
  after: number | boolean;
  metric: 'icePosition' | 'onIsland';
};

export function motionGateProbe(from: string, to: string): MotionGateProbe | undefined {
  if (!knownEdit(from) || editPairs[from].target !== to) return;
  if (from === 'turn-ice-escape') return { buttons: [SLIDE, LEAP], before: 2, after: shore, metric: 'icePosition' };
  return { buttons: [TAKE_MAIL, WAIT, WAIT, CROSS, CROSS], before: false, after: true, metric: 'onIsland' };
}

export function motionGateProjection(id: string, state: readonly number[] | 'retry' | undefined): number | boolean | undefined {
  if (!state || state === 'retry') return;
  if (id === 'turn-ice-escape' || id === 'turn-ice-long-leap') return state[0];
  if (id === 'turn-island-mail' || id === 'turn-island-plank-mail') return state[1] === 2;
}

// Замкнутая грамматика: не теряем «не», числительные, неизвестные действия
// и вторые условия. При неполном разборе решение остаётся у общего генератора.
const slide = /^(?:(?:я|можно|буду|хочу) )?(?:ехать|еду|едем|скользить|скольжу|скользим|катиться|качусь|катимся) по льду(?: можно)?$/u;
const cracked = /^(?:(?:а|и|но) )?(?:если|когда|как только) (?:он|лед) (?:треснет|трещит|трескается|лопнет|расколется)$/u;
const leap = /^(?:то )?(?:(?:я|надо|нужно|пора|придется) )?(?:прыгнуть|прыгаю|прыгай|прыгну|прыгаем|перепрыгнуть) на берег$/u;
const courier = /^(?:фея (?:несет|доставит|доставляет|отнесет|передаст)|(?:я )?фея (?:несу|доставлю|доставляю|отнесу|передам)) (?:конверт|письмо) на остров$/u;
const dock = /^(?:только |лишь )?(?:когда|как только|если) (?:он|остров) (?:подплывет|приплывет|подплывает|приблизится|причалит)(?: к (?:берегу|причалу|фее))?$/u;

export function motionGateIntent(raw: string): MotionGateId | undefined {
  if (raw.length > 200) return;
  const text = raw.toLowerCase().replace(/ё/g, 'е').replace(/[\s,.!?;:—–-]+/gu, ' ').trim();
  const parts = text.split(' ');
  for (let split = 1; split < parts.length; split++) {
    const head = parts.slice(0, split).join(' ');
    const tail = parts.slice(split).join(' ');
    if (courier.test(head) && dock.test(tail) || dock.test(head) && courier.test(tail)) return 'turn-island-mail';
    if (!slide.test(head)) continue;
    for (let jump = split + 1; jump < parts.length; jump++) {
      if (cracked.test(parts.slice(split, jump).join(' ')) && leap.test(parts.slice(jump).join(' '))) return 'turn-ice-escape';
    }
  }
}
