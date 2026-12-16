// Only report an explicit feature; never copy the child's free text to the board.
export function unconfirmedTrialFeature(text: string, provenTask?: string): string | undefined {
  const idea = text.toLowerCase().replace(/ё/gu, 'е').trim();
  if (/(?:^|\s)(?:не|нельзя|без|или|либо)(?:\s|$)/u.test(idea)) return;
  const order = /(?:по порядку|по очереди|слева направо|справа налево)/u.exec(idea)?.[0];
  if (order && !provenTask?.toLowerCase().includes(order)) {
    if (!/по порядку|по очереди|слева направо|справа налево/u.test(provenTask ?? '') ||
        order === 'слева направо' || order === 'справа налево') return 'заданный порядок действий';
  }
  const action = /(?:^|[^а-я])(?:толкать|толкай|двигай|передвигать|передвинь|передвигает) (?:[а-я]+ )?[а-я]+/u.test(idea);
  if (action) return 'перемещение предмета по полю';
  const collect = /(?:^|[^а-я])(?:собери|собрать|собирает|подбери|подобрать) (\d{1,2}|один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять) [а-я]{2,}/u.exec(idea);
  if (!collect) return;
  const words: Record<string, number> = { один:1, одну:1, два:2, две:2, три:3, четыре:4, пять:5, шесть:6, семь:7, восемь:8, девять:9, десять:10 };
  const n = words[collect[1]] ?? Number(collect[1]);
  const actual = /собери касанием «[^»]+» × (\d+)/u.exec(provenTask ?? '');
  if (n > 0 && n !== Number(actual?.[1])) return 'сбор в указанном количестве (' + n + ')';
}
