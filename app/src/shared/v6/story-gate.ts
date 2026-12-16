import type { Task } from '../mechanics/turns.ts';

// Recognise actions, their targets, and which side of the connector they
// appear on. A third, unrelated action must not disappear from the request.
const hidden = [/(?!)/u];
const glue = /^(?:в|общем|я|мы|мне|это|на|для|по|с|а|и|но|он|его|него|ей|оно|к|мой|моя|моем|свой|своем|этом|тот|эту|этот|то|у|игру|хочу|давай|сделай|надо|нужно|пусть|буду|могу|можно|чтобы|сначала|сперва|потом|затем|только|тогда|после|этого|как|когда|если|перед|этим|сразу|должен|мимо|рядом|через|вдоль|не)$/u;
const build = /^(?:стро[июя]|постро[июя])|^(?:ставлю|ставить|поставить|поставлю)$/u;
const open = /^(?:откр|отопр|отпер)/u;
const bake = /^(?:испек|пек|испеч|печь|приготов|готовлю|готови)/u;
const carry = /^(?:несу|нести|отнес|отношу|везу|везти|повез|достав|отвез|отвоз)/u;
const dry = /^(?:суш|высуш|просуш)/u;
const melt = /^(?:раста|таял|тает|тают|таять)/u;
const after = / (?:затем|потом|после этого|тогда|после того как) /u;
const is = (tokens:string[], ...allowed:RegExp[]) => tokens.every(t => glue.test(t) || allowed.some(re=>re.test(t)));
const has = (tokens:string[], re:RegExp) => tokens.some(t=>re.test(t));
const before = (s:string, first:RegExp, last:RegExp) => {
  const tokens = s.split(' ');
  const a = tokens.findIndex(t=>first.test(t)), b = tokens.findIndex(t=>last.test(t));
  return a>=0 && b>a ? ' '+tokens.slice(a+1,b).join(' ')+' ' : undefined;
};

// No catalogue IDs: these specific rules are not equivalent to the catalogue's
// Boolean circuits, timed delivery windows or turning water into ice.
export const storyGates = {
  islandgate: {
    catalog: [],
    cues: hidden,
    title: 'Дом за воротами',
    hint: 'Открой ворота, пройди к участку и построй дом по частям.',
    buttons: ['Открыть ворота', 'К участку', 'Строить дом', 'Проверить дом'],
    // [open gate, position (beach/plot), construction stage, feedback]
    start: [0, 0, 0, 0],
    view: ([open, plot, house, note]) => [
      'Остров · ' + (plot ? 'ты у участка' : 'ты на берегу'),
      'Берег → ' + (open ? 'ворота открыты' : 'ворота закрыты') + ' → участок',
      'Участок: ' + ['пустой', 'готов фундамент', 'стоят стены', 'дом с крышей готов'][house],
      ['', 'Сначала открой ворота.', 'К дому надо пройти через ворота.', 'Пока дом не готов.'][note],
    ].filter(Boolean).join('\n'),
    step: ([open, plot, house], button) => {
      if (button === 0) return [1, plot, house, 0];
      if (button === 1) return open ? [open, 1, house, 0] : [open, plot, house, 1];
      if (button === 2) {
        if (!open) return [open, plot, house, 1];
        if (!plot) return [open, plot, house, 2];
        return [open, plot, Math.min(3, house + 1), 0];
      }
      return open && plot && house === 3 ? 'win' : [open, plot, house, 3];
    },
  },
  dryletter: {
    catalog: [],
    cues: hidden,
    title: 'Сухое письмо',
    hint: 'Возьми письмо. Мокрое высуши; с сухим сразу иди к адресату.',
    buttons: ['Взять мокрое', 'Взять сухое', 'Высушить', 'Нести адресату', 'Вручить'],
    // [envelope (none/wet/dry), position (post/recipient), feedback]
    start: [0, 0, 0],
    view: ([letter, recipient, note]) => [
      recipient ? 'Ты у адресата' : 'Ты на почте · здесь сушилка',
      ['Письмо: ещё не выбрано', 'Письмо: мокрое · с него капает вода', 'Письмо: сухое · его можно нести'][letter],
      ['', 'Сначала возьми письмо.', 'Мокрое письмо нельзя нести. Высуши его.',
        'Не меняй выбранное письмо.', 'Сначала отнеси письмо адресату.', 'Письмо уже сухое.'][note],
    ].filter(Boolean).join('\n'),
    step: ([letter, recipient], button) => {
      if (button === 0 || button === 1) return letter ? [letter, recipient, 3] : [button + 1, 0, 0];
      if (!letter) return [0, 0, 1];
      if (button === 2) return letter === 1 ? [2, 0, 0] : [2, recipient, 5];
      if (letter === 1) return [1, 0, 2];
      if (button === 3) return [2, 1, 0];
      return recipient ? 'win' : [2, 0, 4];
    },
  },
  dessertheat: {
    catalog: [],
    cues: hidden,
    title: 'Десерт и жар',
    hint: 'Испеки десерт. У горячих камней выбирай путь, чтобы он не растаял.',
    buttons: ['Испечь десерт', 'Положить на тележку', 'Ехать в тени', 'Ехать у камня', 'Отдать десерт', 'Начать заново'],
    // [position/stage, heat (two hot sections melt the dessert), feedback]
    start: [0, 0, 0],
    view: ([stage, heat, note]) => [
      ['Кухня: десерт ещё сырой', 'Кухня: десерт испечён и держит форму',
        'Тележка у первого горячего камня', 'Тележка у второго горячего камня',
        'Тележка у места доставки', 'Поездка не удалась'][stage],
      stage === 5 ? 'От жары десерт растаял: на тележке лужица.'
        : stage >= 2 ? 'Десерт на тележке: ' + (heat ? 'нагрелся, но ещё не растаял' : 'в порядке') + ' · жар ' + heat + '/2'
          : '',
      ['', 'Сначала испеки десерт.', 'Сначала положи десерт на тележку.',
        'Сначала проедь мимо обоих камней.', 'Жара от камня нагрела десерт.', 'В тени десерт остывает.'][note],
    ].filter(Boolean).join('\n'),
    step: ([stage, heat], button) => {
      if (button === 5) return [0, 0, 0];
      if (stage === 5) return [5, 2, 0];
      if (stage === 0) return button === 0 ? [1, 0, 0] : [0, 0, 1];
      if (stage === 1) return button === 1 ? [2, 0, 0] : [1, 0, 2];
      if (stage === 4) return button === 4 ? 'win' : [4, heat, 0];
      if (button !== 2 && button !== 3) return [stage, heat, button === 4 ? 3 : 0];
      const nextHeat = button === 3 ? heat + 1 : Math.max(0, heat - 1);
      return nextHeat >= 2 ? [5, 2, 0] : [stage + 1, nextHeat, button === 3 ? 4 : 5];
    },
  },
} satisfies Record<string, Task>;

export function matchStoryGate(text: string): keyof typeof storyGates | undefined {
  if (text.length > 300) return;
  const t = text.normalize('NFKC').toLowerCase().replaceAll('ё','е')
    .replace(/[,;:.!?…—–-]/gu, ' ').replace(/\s+/gu, ' ').trim();
  const words = t.split(' ');
  if (has(words,/^остров[аеу]?$/u) && has(words,/^дом(?:ик)?$/u) && has(words,/^ворота$/u) &&
      is(words,build,open,/^(?:дом(?:ик)?|остров[аеу]?|ворота)$/u) && !words.includes('не')) {
    const forward = before(t,open,build), reverse = before(t,build,open);
    if ((forward && (after.test(forward) || /^.*(?:сначала|сперва) /u.test(t) && / и /u.test(forward))) ||
        (reverse && / перед этим /u.test(reverse))) return 'islandgate';
  }
  const wet = /^(?:мокр|влажн|промокш)[а-я]*$/u, ready = /^сух[а-я]*$/u;
  if (has(words,/^письм[оа]$/u) && has(words,/^(?:адресат|получател)/u) &&
      is(words,wet,ready,dry,carry,/^(?:письм[оа]|адресат[ау]?|получател[яю])$/u) && !words.includes('не')) {
    if (before(t,wet,dry) && before(t,dry,ready) && before(t,ready,carry)) return 'dryletter';
  }
  const sweet = /^(?:десерт|десертик)$/u;
  const hot = /^(?:горяч|раскален|жарк)[а-я]*$/u, stones = /^(?:кам(?:ней|ни|нями|ня|ень)|валун[а-я]*)$/u;
  if (has(words,sweet) && has(words,hot) && has(words,stones) && is(words,sweet,hot,stones,bake,carry,melt) &&
      has(words,/^(?:через|мимо|вдоль|рядом)$/u) && before(t,bake,carry) && before(t,carry,stones) &&
      before(t,stones,melt) && words.filter(w=>w==='не').length===1 && / не (?:растан|раста[яеил]|та[ея])/u.test(t))
    return 'dessertheat';
}
