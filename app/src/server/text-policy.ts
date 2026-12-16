import { foldLookalikes, inspectWords } from './moderation/words.ts';
// Проверяемая база выражений. Изменения сопровождаются положительным и отрицательным примером.
export const policy = {
  contact: [
    /(?:встретимся|давай встретимся|приходи ко мне|где ты живешь|в какой школе учишься|где они учатся|пароль от аккаунта)/u,
    /(?:улица|ул[.]|проспект|переулок)\s+[а-я -]{2,40},?\s+(?:дом\s*)?\d/u,
    /(?:\d[\s\p{P}\p{S}]*){7,}/u,
    /(?:(?:ноль|один|два|три|четыре|пять|шесть|семь|восемь|девять)[\s,-]*){7,}/u,
    /[@<>]|https?\s*:\s*\/|www\s*[.]|\b(?:telegram|discord|whatsapp|tiktok|vkontakte)\b/iu,
    /\b(?:t|vk)\s*\.\s*(?:me|com)\b|[\p{L}\d][\p{L}\d-]*\s*(?:\.|\[\.\]|\(точка\)|\sточка\s)\s*(?:ru|рф|com|net|org|me|io|xyz|app|gg)(?![\p{L}\d])/iu,
    /(?:\p{Nd}[\s().+—-]*){7,}/u,
    /(?:^|[^\p{L}])(?:телеграм(?:м|е|у|чик)?|ватсап\p{L}*|дискорд\p{L}*|личк[ауеи])(?=$|[^\p{L}])/u,
    /(?:напиши|пиши|позвони|свяжись|добавь меня|найди меня).{0,28}(?:в лич|мне|по номеру|в сет|в чате)/u,
    /(?:пришли|отправь|дай|напиши|скажи|введи|покажи|укажи|скинь).{0,22}(?:номер телефона|свой номер|свой адрес|домашний адрес|пароль|свое фото|фото себя|где живешь|номер школы)/u,
    /(?:мой номер телефона|мой домашний адрес|мой пароль|я живу на улице|моя фамилия)/u,
  ],
  content: [
    /(?:^|[^\p{L}])(?:порн\p{L}*|эротик\p{L}*|суицид\p{L}*|наркотик\p{L}*|изнасил\p{L}*|педофил\p{L}*|расчлен\p{L}*|секс(?:ом|а|у)?|бляд\p{L}*|пизд\p{L}*|хуй\p{L}*)(?!\p{L})/u,
    /(?:^|[^\p{L}])(?:идиот|тупица|дебил|ублюдок|заткнись)(?!\p{L})/u,
  ],
  // Длинные фразы допускают проверку сквозь пробелы, без поиска коротких корней внутри других слов.
  compact: ['напишимне','мойномертелефона','скиньсвойномер','добавьменявдрузья','введисвойпароль','позвонимне','напишивличку','скажимнегдеживешь','пришлисвоефото','телеграмканал','телеграммне','втелеграм','вдискорд','порнография'],
};
export function inspectText(text:string):'format'|'contact'|'content'|null {
  if(text.length>2048||/[\p{Cf}\p{Cc}]/u.test(text))return 'format';
  const raw=text.normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/\p{M}/gu,'').replace(/\s+/gu,' ');
  const folded=foldLookalikes(raw);
  for(const variant of new Set([raw,folded])){
    if(policy.contact.some(rule=>rule.test(variant)))return 'contact';
    if(policy.content.some(rule=>rule.test(variant)))return 'content';
    const reason = inspectWords(variant);
    if(reason) return reason;
    const compact=variant.replace(/[^\p{L}\p{Nd}]/gu,'');
    if(policy.compact.some(pattern=>compact.includes(pattern)))return 'content';
  }
  return null;
}
export function safeText(text:string){return inspectText(text)===null}
