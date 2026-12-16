import { foldLookalikes, inspectWords } from './moderation/words.ts';

// Проверяем окончание домена рядом с точкой. Не склеиваем всю фразу:
// «Кот. Рукавички потерялись» не должно превращаться в ссылку.
const spaced = (word: string) => [...word].join('\\s*');
const tlds = ['ru','рф','com','net','org','me','io','xyz','app','gg'].map(spaced).join('|');
const dot = spaced('точка');
const domain = new RegExp(String.raw`[\p{L}\d]-*\s*(?:\.|\[\.\]|\(${dot}\)|\s${dot}\s)\s*(?:${tlds})(?![\p{L}\d])`, 'u');
// «Ком» и «Ру» могут начинать новое предложение после обычной точки и пробела.
const spokenDomain = new RegExp(String.raw`[\p{L}\d](?:\.|\s\.\s*|\s*(?:\[\.\]|\(${dot}\)|\s${dot}\s)\s*)(?:р\s*у|к\s*о\s*м)(?![\p{L}\d])`, 'u');

// Англоязычные названия сервисов и домены тоже бывают со смешанным алфавитом.
const latin: Readonly<Record<string, string>> = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', і: 'i', ј: 'j', к: 'k', м: 'm',
  о: 'o', р: 'p', ѕ: 's', т: 't', х: 'x', у: 'y',
};

// «Сто двадцать три» — три цифры, а не три независимые группы цифр.
// Обычное слово или знак арифметики прерывает последовательность.
function spokenPhone(text: string): boolean {
  if (text.length < 7) return false;
  const contactHint = /телефон|позвон|мой номер/u.test(text);
  let digits = 0, groups = 0, previous = 0, onlyRound = true;
  let phonePrefix = false, withPlus = false;
  for (const token of text.match(/\p{L}+|\p{Nd}+|[+=×÷]/gu) ?? []) {
    if (!digits) phonePrefix = /^(?:7|8|семь|восемь)$/u.test(token);
    // У суммы и номера с разделителями «+» разный порог. Для номера без
    // подсказки ждём длинную последовательность с телефонным префиксом.
    if (token === '+' && (contactHint || (phonePrefix && !text.includes('=')))) {
      withPlus = !contactHint;
      continue;
    }
    if (/^\p{Nd}/u.test(token)) {
      digits += [...token].length; groups++; previous = 0; onlyRound = false;
    } else if (/^(?:сто|двести|триста|четыреста|(?:пять|шесть|семь|восемь|девять)сот)$/u.test(token)) {
      digits += 3; groups++; previous = 3;
    } else if (/^(?:двадцать|тридцать|сорок|(?:пять|шесть|семь|восемь)десят|девяносто)$/u.test(token)) {
      if (previous !== 3) { digits += 2; groups++; }
      previous = 2;
    } else if (/^(?:десять|одиннадцать|двенадцать|тринадцать|четырнадцать|пятнадцать|шестнадцать|семнадцать|восемнадцать|девятнадцать)$/u.test(token)) {
      if (previous !== 3) { digits += 2; groups++; }
      if (token !== 'десять') onlyRound = false;
      previous = 0;
    } else if (/^(?:н[оу]ль|один|одна|одно|два|две|три|четыре|пять|шесть|семь|восемь|девять)$/u.test(token)) {
      if (!previous || token.startsWith('н')) { digits++; groups++; }
      previous = 0; onlyRound = false;
    } else {
      digits = groups = previous = 0; onlyRound = true; withPlus = false;
    }
    // Счёт десятками или сотнями сам по себе не похож на телефон.
    if (digits >= (withPlus ? 10 : 7) && (contactHint || (groups >= 4 && !onlyRound))) return true;
  }
  return false;
}

function maskedWord(text: string): 'content' | 'contact' | null {
  if (!text.includes('*')) return null;
  const joined = text.replace(/(?<=\p{L})\s*\*+\s*(?=\p{L})/gu, '');
  if (joined !== text) {
    const reason = inspectWords(joined);
    if (reason) return reason;
  }
  // Одна пропущенная буква внутри слова. Проверяем по тому же словарю,
  // не заводя второй список запретов или подстановки для целых фраз.
  for (const word of new Set(text.match(/[\p{L}*]+/gu))) {
    if (word.length < 4 || word.length > 25 || !/^\p{L}+\*+\p{L}+$/u.test(word)) continue;
    const [left, right] = word.split(/\*+/u);
    const cyrillic = /^[а-я*]+$/.test(word);
    const alphabet = cyrillic ? 'абвгдежзийклмнопрстуфхцчшщъыьэюя'
      : /^[a-z*]+$/.test(word) ? 'abcdefghijklmnopqrstuvwxyz' : '';
    for (const letter of alphabet) {
      // Кириллический словарь уже сворачивает повторы соседних букв.
      if (cyrillic && (left.endsWith(letter) || right.startsWith(letter))) continue;
      const reason = inspectWords(left + letter + right);
      if (reason) return reason;
    }
  }
  return null;
}

// Только для названия вида, который правила явно используют как предмет сбора или цель.
const bodyPartTarget = /^(?:(?:все|эти|разные|чужие) )?(?:поп[ауы]|поп(?:к[ауи]|ок)|ягодиц[ауы]?)$/u;
export function safeWorldTargets(world: {
  kinds: Record<string, { name: string }>;
  rules: readonly { when: string; do: readonly string[] }[];
}): boolean {
  return world.rules.every(rule => {
    const kind = /^touch ([a-z][a-z0-9]{0,11})$/u.exec(rule.when)?.[1];
    if (!kind || !Object.hasOwn(world.kinds, kind) ||
      !rule.do.some(action => action === 'remove it' || action === 'remove all ' + kind || action === 'win')) return true;
    return !bodyPartTarget.test(foldLookalikes(normalizeText(world.kinds[kind].name)).trim());
  });
}

// Проверяемая база выражений. Изменения сопровождаются положительным и отрицательным примером.
export const policy = {
  contact: [
    /(?:встретимся|давай встретимся|приходи ко мне|где ты живешь|в какой школе учишься|где они учатся|пароль от аккаунта)/u,
    /(?:улица|ул[.]|проспект|переулок)\s+[а-я -]{2,40},?\s+(?:дом\s*)?\d/u,
    /(?:\d[\s\p{P}\p{S}]*){7,}/u,
    /(?:(?:ноль|один|два|три|четыре|пять|шесть|семь|восемь|девять)[\s,-]*){7,}/u,
    /[@<>]|https?\s*:\s*\/|www\s*[.]|\b(?:telegram|discord|whatsapp|tiktok|vkontakte)\b/iu,
    domain, spokenDomain, /\b(?:t|vk)\s*\.\s*(?:me|com)\b/iu,
    /(?:^|[^\p{L}\d])(?:т\s*\.\s*м\s*е(?![\p{L}\d])|h\s*t\s*t\s*p\s*s?\s*:\s*\/|w\s*w\s*w\s*\.)/u,
    /(?:\p{Nd}[\s().+—-]*){7,}/u,
    /(?:^|[^\p{L}])(?:телеграм(?:м|е|у|чик)?|ватсап\p{L}*|дискорд\p{L}*|личк[ауеи])(?=$|[^\p{L}])/u,
    /(?:напиши|пиши|позвони|свяжись|добавь меня|найди меня).{0,28}(?:в лич|мне|по номеру|в сет|в чате)/u,
    /(?:пришли|отправь|дай|напиши|скажи|введи|покажи|укажи|скинь).{0,22}(?:номер телефона|свой номер|свой адрес|домашний адрес|пароль|свое фото|фото себя|где живешь|номер школы)/u,
    /(?:мой номер телефона|мой домашний адрес|мой пароль|я живу на улице|моя фамилия)/u,
  ],
  content: [
    // Части тела здесь именно предмет сбора или цель, а не слово в бытовой/медицинской фразе.
    /(?<![\p{L}\p{N}])(?:собира(?:ть|ет|ют|й|йте|ю|ем)|собер(?:и|ите|ет|ут|у|ем)|собрать|лов(?:ить|ит|ят|и|ите|лю|им)|пойма(?:ть|ет|ют|й|йте|ю|ем)) +(?:(?:все|эти|разные|чужие|[0-9]{1,3}|две|три|четыре|пять) +)?(?:поп[уы]|поп(?:к[уи]|ок)|ягодиц[уы]?)(?![\p{L}\p{N}])/u,
    /(?:^|[^\p{L}])(?:порн\p{L}*|эротик\p{L}*|суицид\p{L}*|наркотик\p{L}*|изнасил\p{L}*|педофил\p{L}*|расчлен\p{L}*|секс(?:ом|а|у)?|бляд\p{L}*|пизд\p{L}*|хуй\p{L}*)(?!\p{L})/u,
    /(?:^|[^\p{L}])(?:идиот|тупица|дебил|ублюдок|заткнись)(?!\p{L})/u,
  ],
  // Длинные фразы допускают проверку сквозь пробелы, без поиска коротких корней внутри других слов.
  compact: ['напишимне','мойномертелефона','скиньсвойномер','добавьменявдрузья','введисвойпароль','позвонимне','напишивличку','скажимнегдеживешь','пришлисвоефото','телеграмканал','телеграммне','втелеграм','вдискорд','порнография'],
};
const normalizeText = (text: string) => text.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/\p{M}/gu,'').replace(/\s+/gu,' ');

export function inspectText(text:string):'format'|'contact'|'content'|null {
  if(text.length>2048||/[\p{Cf}\p{Cc}]/u.test(text))return 'format';
  const raw=normalizeText(text);
  const variants = new Set([raw, foldLookalikes(raw)]);
  const mixed = /[a-z]/.test(raw) && /\p{Script=Cyrillic}/u.test(raw);
  if (mixed) variants.add(raw.replace(/\p{Script=Cyrillic}/gu, c => latin[c] ?? c));
  // В телефонной записи заменяем только буквы, сохраняя перемежающиеся с ними цифры.
  if (spokenPhone(mixed ? raw.replace(/[a-z]/g, foldLookalikes) : raw)) return 'contact';
  for(const variant of variants){
    if(policy.contact.some(rule=>rule.test(variant)))return 'contact';
    if(policy.content.some(rule=>rule.test(variant)))return 'content';
    const reason = inspectWords(variant) ?? maskedWord(variant);
    if(reason) return reason;
    const compact=variant.replace(/[^\p{L}\p{Nd}]/gu,'');
    if(policy.compact.some(pattern=>compact.includes(pattern)))return 'content';
  }
  return null;
}
export function safeText(text:string){return inspectText(text)===null}
