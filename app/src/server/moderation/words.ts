const lookalikes: Readonly<Record<string, string>> = {
  a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о',
  p: 'р', t: 'т', x: 'х', y: 'у', u: 'и',
  '0': 'о', '1': 'и', '3': 'з', '4': 'ч', '6': 'б', '8': 'в', '9': 'я',
};

export function foldLookalikes(text: string): string {
  return text.replace(/[abcehkmoptxyu0134689]/g, (char) => lookalikes[char]);
}

const service = /^(?:телегра(?:м+|м+чик)(?:а|е|у|ом)?|тг|ватсап\p{L}*|вотсап\p{L}*|воцап\p{L}*|вацап\p{L}*|дискорд\p{L}*|вайбер\p{L}*|вайбот\p{L}*|вконтакте|вк|инстаграм\p{L}*|тик\s?ток\p{L}*|скайп\p{L}*|снапчат\p{L}*|мессенджер\p{L}*|telegram|tg|discord|whats?app|viber|vkontakte|instagram|tiktok|skype|snapchat|signal)$/u;
const restricted = [
  /^(?:порн\p{L}*|эротик\p{L}*|секс(?:а|е|у|ом|ов|ы|ить|уальн\p{L}*)?|изнасил\p{L}*|насилова\p{L}*|педофил\p{L}*|проститут\p{L}*|nude[sz]?|porn\p{L}*|sex|hentai)$/u,
  /^(?:суицид\p{L}*|самоубий\p{L}*|расчлен\p{L}*|пытк\p{L}*|пытать|пытают|запыта\p{L}*|убийств\p{L}*|убийц\p{L}*|убить|убей\p{L}*|убива\p{L}*|убил\p{L}*|зареза\p{L}*|застрел\p{L}*|заруби\p{L}*|кишк\p{L}*|кровав\p{L}*|кровищ\p{L}*|кровотеч\p{L}*|кровь|крови|кровью|труп\p{L}*|жесток\p{L}*)$/u,
  /^(?:алкогол\p{L}*|водк\p{L}*|пиво|пива|пивом|пивн\p{L}*|вино|вина|вином|вискар\p{L}*|виски|коньяк\p{L}*|шампанск\p{L}*|самогон\p{L}*|текил\p{L}*|напиться|напиваемся|табак\p{L}*|сигар\p{L}*|вейп\p{L}*|кальян\p{L}*|никотин\p{L}*|курить|закур\p{L}*|курят|наркот\p{L}*|кокаин\p{L}*|героин(?:а|ом|е|у)?|марихуан\p{L}*|каннабис\p{L}*|гашиш\p{L}*|амфетамин\p{L}*|метадон\p{L}*|мефедрон\p{L}*|экстази|психотроп\p{L}*)$/u,
  /^(?:огнестрел\p{L}*|оружи\p{L}*|пистолет\p{L}*|револьвер\p{L}*|винтовк\p{L}*|дробовик\p{L}*|ружь\p{L}*|пулемет\p{L}*|гранатомет\p{L}*|снайпер\p{L}*|динамит\p{L}*|тротил\p{L}*|бомб(?:а|у|е|ой|ы|ами|ить)|бомбардиров\p{L}*|бое(?:вая|вую|вой)|боеприпас\p{L}*|патрон\p{L}*|обрез(?:а|ом|ы)?|мачете|кастет\p{L}*|штык\p{L}*)$/u,
  /^(?:бля(?:д\p{L}*|т\p{L}*|ха)?|пизд\p{L}*|хуй\p{L}*|ху[еяиюйл]\p{L}*|[оеуыа]ху[еяиюйл]\p{L}*|[знпо]а?хуй\p{L}*|[ъь]?еб(?:ат\p{L}*|ан\p{L}*|ал\p{L}*|аш\p{L}*|уч\p{L}*|ло|ля|и|ет)|заеб\p{L}*|уеб\p{L}*|пое[бп]\p{L}*|выеб\p{L}*|муд[аои]\p{L}*|сука|суки|суч(?:ка|ки|ара)|г[ао]вн\p{L}*|дерьм\p{L}*|пид[аое]р\p{L}*|педик\p{L}*|анал(?:ьн\p{L}*)?|дроч\p{L}*|минет\p{L}*|идиот\p{L}*|тупиц\p{L}*|дебил\p{L}*|ублюд\p{L}*|заткнись|fuck\p{L}*|shit\p{L}*|bitch\p{L}*)$/u,
];
const repeat = /(.)\1+/gu;

function blockedWord(word: string, rules: readonly RegExp[]): boolean {
  return rules.some((rule) => rule.test(word) || rule.test(word.replace(repeat, '$1')));
}

export function inspectWords(text: string): 'contact' | 'content' | null {
  const tokens = (text.match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => /\p{L}/u.test(word) || /^[0134689]+$/.test(word));
  for (let start = 0; start < tokens.length; start++) {
    // Собираем короткие обрывки только от границы слова. Длинные соседние слова
    // не склеиваем, чтобы не искать случайные совпадения посреди детской фразы.
    let joined = '';
    for (let end = start; end < tokens.length; end++) {
      const token = tokens[end];
      if (end > start && (token.length > 3 && tokens[end - 1].length > 3 || joined.length > 24)) break;
      joined += token;
      if (joined !== 'телеграмму' && blockedWord(joined, [service])) return 'contact';
      if (joined === 'бомба' && end === start && /^бомба[‐‑–— -]+вонючк/u.test(tokens.slice(start, start + 2).join(' '))) continue;
      if (blockedWord(joined, restricted)) return 'content';
    }
  }
  return null;
}
