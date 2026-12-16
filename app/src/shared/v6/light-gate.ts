import type { Task } from '../mechanics/turns.ts';

// Only the complete rule is a match. Never claim these scenes from isolated nouns.
const explicit = { catalog: [], cues: [/(?!)/u] };
const rows = [0, 1, 2];
const cols = [0, 1, 2, 3, 4];
function board(tile: (x: number, y: number) => string) {
  return rows.map(y => cols.map(x => tile(x, y)).join('  ')).join('\n');
}

// The shadow moves on column 2. The sun shines from the left on row 1.
// The crossing on column 3 uses the same visibility test as the drawing.
const inSun = (x: number, y: number, shade: number) => y === 1 && (shade !== y || x < 2);

const shadow: Task = {
  ...explicit,
  title: 'Тень у солнечного маяка',
  hint: 'Передвинь тень ● на луч маяка. Проведи героя ◆ через луч к флажку.',
  buttons: ['Тень вниз', 'Тень вверх', 'Шаг к флажку'],
  start: [0, 2, 0],
  view: ([shade, hero, blocked]) => [
    board((x, y) => x === 2 && y === shade ? '●' : x === 3 && y === hero ? '◆' :
      x === 3 && y === 0 ? '⚑' : inSun(x, y, shade) ? (x === 0 ? '☀' : '→') : '·'),
    inSun(3, 1, shade) ? 'Луч маяка освещает проход.' : 'Тень закрыла луч. Путь свободен!',
    blocked ? 'Сначала закрой луч тенью.' : '',
  ].filter(Boolean).join('\n'),
  step: ([shade, hero], b) => {
    if (b < 2) return [Math.max(0, Math.min(2, shade + (b === 0 ? 1 : -1))), hero, 0];
    if (inSun(3, 1, shade)) return [shade, hero, 1];
    return hero === 1 ? 'win' : [shade, hero - 1, 0];
  },
};

// Light reaches only the patch under the lamp. Already grown mushrooms persist.
const patches = [0, 1, 2];
function growMushrooms(needed:2|3): Task {
  const enough = (mask:number) => patches.filter(x => mask & (1<<x)).length>=needed;
  return {
    ...explicit,
    title: 'Грибная полянка',
    hint: 'Передвигай лампу. Грибы растут на свету. '+(needed===3 ? 'Собери все три.' : 'Собери любые два.'),
    buttons: ['Лампа влево', 'Лампа вправо', 'Свет вкл. / выкл.', 'Собрать грибы'],
    start: [1, 0, 0, 0],
    view: ([lamp, on, grown, blocked]) => [
      patches.map(i => i === lamp ? on ? '☀' : '○' : '·').join('      '),
      patches.map(i => i === lamp && on ? '↓' : '·').join('      '),
      patches.map(i => grown & (1 << i) ? '🍄' : '○').join('     '),
      on ? 'Свет на полянке ' + (lamp + 1) + '. Здесь вырос гриб!' : 'Темно. Новые грибы не растут.',
      blocked ? (needed===3 ? 'Освети каждую полянку.' : 'Освети две полянки.') : enough(grown) ? 'Грибы выросли. Собирай!' : '',
    ].filter(Boolean).join('\n'),
    step: ([lamp, on, grown], b) => {
      if (b === 3) return enough(grown) ? 'win' : [lamp, on, grown, 1];
      const x = Math.max(0, Math.min(2, lamp + [-1, 1, 0][b]));
      const shine = b === 2 ? 1 - on : on;
      return [x, shine, shine ? grown | (1 << x) : grown, 0];
    },
  };
}

// Two diagonal mirrors. Trace the ray in board coordinates, not a checklist
// of which buttons were pressed. '/' sends right→up and up→right.
const path = [10, 11, 12, 7, 2, 3, 4];
function reflected(mask: number) {
  const lit = new Set<number>();
  let x = 0, y = 2, dx = 1, dy = 0;
  while (x >= 0 && x < 5 && y >= 0 && y < 3) {
    const cell = y * 5 + x;
    lit.add(cell);
    const mirror = cell === 12 ? 1 : cell === 2 ? 2 : 0;
    if (mirror) [dx, dy] = mask & mirror ? [-dy, -dx] : [dy, dx];
    x += dx;
    y += dy;
  }
  return lit;
}
const mirrors: Task = {
  ...explicit,
  title: 'Дорожка из света',
  hint: 'Поверни зеркала: 1 внизу, 2 наверху. Когда луч дойдёт до флага, иди по свету.',
  buttons: ['Повернуть 1', 'Повернуть 2', 'Шаг по свету'],
  start: [0, 0, 0],
  view: ([mask, pos, blocked]) => {
    const lit = reflected(mask);
    return [
      board((x, y) => {
        const cell = y * 5 + x;
        if (cell === path[pos]) return '◆';
        if (cell === 12 || cell === 2) return mask & (cell === 12 ? 1 : 2) ? '╱' : '╲';
        return cell === 4 ? '⚑' : lit.has(cell) ? '✦' : '·';
      }),
      'Герой ◆ · Шаги: ' + pos + ' из 6',
      lit.has(4) ? 'Путь до флага освещён!' : blocked ? 'Стой! Сначала освети весь путь.' : 'Свет пока не дошёл до флага.',
    ].join('\n');
  },
  step: ([mask, pos], b) => {
    if (b < 2) return [mask ^ (1 << b), pos, 0];
    const lit = reflected(mask);
    if (!path.every(cell => lit.has(cell))) return [mask, pos, 1];
    return pos + 1 === path.length - 1 ? 'win' : [mask, pos + 1, 0];
  },
};

export const lightGateTasks = {
  'sun-shadow': shadow,
  'lamp-mushrooms': growMushrooms(3),
  'lamp-pair': growMushrooms(2),
  'mirror-path': mirrors,
};
export type LightGateId = `turn-${keyof typeof lightGateTasks}`;

const shadeRule = /^(?:тень (?:закрывает|закрыла|закрывала|перекрывает|перекрыла|перекрывала|заслоняет|заслонила) (?:луч|свет) (?:солнечного )?маяка|(?:закрой|закрыть|перекрой|перекрыть|заслони|заслонить) тенью (?:луч|свет) (?:солнечного )?маяка)$/u;
const fungi = '(?:грибы|грибочки)';
const grow = '(?:растут|вырастают|росли|выросли|вырастут)';
const reaches = '(?:попадает|падает|попадет|упадет)';
const when = '(?:когда|када|если)';
const growth = '(?:' + grow + ' ' + fungi + '|' + fungi + ' ' + grow + ')';
const growthRules = [
  growth + ' (?:только )?(?:' + when + ' (?:на них ' + reaches + ' свет|свет ' + reaches + ' на них|их осветить)|на свету|от света)',
  when + ' (?:на ' + fungi + ' ' + reaches + ' свет|свет ' + reaches + ' на ' + fungi +
    '|осветить ' + fungi + ') (?:то |тогда )?(?:они )?' + grow,
  '(?:на свету|от света) ' + growth,
].map(rule => new RegExp('^' + rule + '$', 'u'));
const pathRule = /^(?:(?:сначала|сперва) )?(?:повернуть|поверни|поворачиваю|поверну) (?:два )?зеркала и (?:осветить|освети|освещаю|освещу) (?:маршрут|путь|дорогу|тропинку) (?:а |и )?(?:потом|затем) (?:дойти|пройти|иди|идти|пройду|иду|дойду) по (?:нему|ней)(?: до (?:флага|финиша))?$/u;

export function lightGateIntent(raw: string): LightGateId | undefined {
  const text = raw.toLowerCase().replace(/ё/gu, 'е').replace(/[,;.!?\s]+/gu, ' ').trim()
    .replace(/^(?:(?:я )?хочу (?:[чш]то ?бы )?|пусть |надо |нужно |я )/u, '');
  if (shadeRule.test(text)) return 'turn-sun-shadow';
  if (growthRules.some(rule => rule.test(text))) return 'turn-lamp-mushrooms';
  if (pathRule.test(text)) return 'turn-mirror-path';
}
