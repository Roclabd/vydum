import type { State, Task } from '../mechanics/turns.ts';

// Старт слева от поля. Восьмая клетка среднего коридора — почта.
// На карте нет случайности: при правке меняется только скорость.
const lanes = ['EE*EE.*.', '..EE..EP', '*E..EE*.'] as const;
const tiles: Record<string, string> = { E: '✉️', '*': '⛈️', P: '🏤', '.': '▫️' };
const target = 5, length = lanes[0].length;
const start = [0, 1, 0, 1, 0] as const;
const empty = -1, missed = -2, short = -3;
const retries: Record<number, string> = {
  [empty]: 'Туча! Сумка пуста.',
  [missed]: 'Пролетели мимо почты.',
  [short]: 'Писем меньше пяти.',
};

// [пройдено клеток, коридор, писем в сумке, длина следующего хода, эффект]
// Туча уменьшает содержимое сумки, но не отменяет заработанный разгон.
function fly([x, lane, mail, speed]: State, button: number, fast: boolean): State | 'win' {
  lane = Math.max(0, Math.min(2, lane + button - 1));
  const stop = Math.min(length, x + speed);
  let lost = 0;
  // Нельзя перепрыгнуть тучу или письмо. Разгон действует со следующего
  // касания, даже если на этом отрезке встретилось несколько писем.
  for (; x < stop; x++) {
    const cell = lanes[lane][x];
    if (cell === 'E') {
      mail++;
      if (fast) speed++;
    }
    if (cell === '*') {
      if (mail <= 1) return [0, 1, 0, 1, empty];
      lost++;
      mail--;
    }
  }
  if (x < length) return [x, lane, mail, speed, lost];
  if (lanes[lane][x - 1] !== 'P') return [0, 1, 0, 1, missed];
  return mail >= target ? 'win' : [0, 1, 0, 1, short];
}

function view([x, lane, mail, speed, notice]: State) {
  const rows = lanes.map((row, i) => {
    const cells = [...row].map((cell, j) => {
      if (j + 1 === x && i === lane) return '☁️';
      return tiles[j < x ? '.' : cell];
    });
    return (x === 0 && i === lane ? '☁️' : '▫️') + '│' + cells.join('');
  });
  const result = notice < 0 ? retries[notice] + '\nПопробуй ещё раз!' :
    notice ? '⛈️ −' + notice + ' ✉️' : '';
  return [...rows, 'Писем: ' + mail + ' · Шаг: ' + speed, result].filter(Boolean).join('\n');
}

function windMail(fast: boolean): Task {
  return {
    // Только точная стартовая карточка и правка в ней, не любое слово «ветер».
    catalog: [], cues: [/(?!)/u], title: 'Почта по ветру',
    hint: 'Лети к 🏤 с 5 письмами. ⛈️ забирает одно. ' +
      (fast ? 'Каждое ✉️ удлиняет шаг на 1.' : 'За ход летишь на клетку вперёд.'),
    buttons: ['Вверх', 'Прямо', 'Вниз'], start, view,
    step: (state, button) => fly(state, button, fast),
  };
}

export const windMailTasks = { windmail: windMail(false), windmailfast: windMail(true) };

// После четырёх одинаковых касаний при усилении ветра облако уже на почте,
// а при ровном ветре только в середине поля. Обратная правка вернёт старый темп.
const witness = [0, 2, 2, 0] as const;
export const windMailEdits = {
  'turn-windmail': { target: 'turn-windmailfast', label: 'Ветер дует быстрее после каждого письма', buttons: witness },
  'turn-windmailfast': { target: 'turn-windmail', label: 'Снова по одной клетке за ход', buttons: witness },
} as const;

export function windMailRuleOptions(id: string): string[] {
  return Object.hasOwn(windMailEdits, id) ? [windMailEdits[id as keyof typeof windMailEdits].label] : [];
}

export function windMailRuleTarget(id: string, raw: string): keyof typeof windMailEdits | undefined {
  const text = raw.toLowerCase().replace(/ё/gu, 'е').replace(/[,.!?]/gu, ' ').trim().replace(/\s+/gu, ' ')
    .replace(/^(?:(?:теперь|пусть|снова|давай|опять) )+/u, '');
  if (id === 'turn-windmailfast') {
    if (/^(?:летим |лететь |лети )?по (?:1|одной) клетке (?:за ход|вперед)$|^без ускорения$/u.test(text))
      return 'turn-windmail';
    return;
  }
  if (id !== 'turn-windmail') return;
  if (/^каждое (?:новое |собранное )?письмо ускоряет (?:ветер|облако|облачко)$/u.test(text))
    return 'turn-windmailfast';
  const after = /(?:^| )(?:после каждого (?:собранного |нового )?письма|с каждым (?:собранным |новым )?письмом)(?= |$)/u;
  if (!after.test(text)) return;
  const action = text.replace(after, '').trim();
  if (/^(?:пусть )?(?:(?:ветер|облако|облачко|я) )?(?:(?:дует |летит |лечу |лететь |летим )?быстрее|ускоря(?:ется|юсь|емся))$/u.test(action))
    return 'turn-windmailfast';
}
