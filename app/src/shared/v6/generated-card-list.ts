// Карточка заполняет обычное поле идеи. Клиенту нужны только эти данные,
// без компилятора, решателя и серверного каталога правил.
export const GENERATED_CARDS = [
  {
    id: 'cat-tracks', title: 'Кот-сыщик',
    text: 'Я кот. Изучу три следа, только тогда смогу вычислить виновника.',
  },
  {
    id: 'robot-bridge', title: 'Мост робота',
    text: 'Я робот. Когда соберу две доски и звезду, смогу построить мост.',
  },
  {
    id: 'cloud-garden', title: 'Сад облачка',
    text: 'Я облачко. Соберу воду, потом нажму на два ростка, и вырастут цветы.',
  },
  {
    id: 'fox-melody', title: 'Мелодия лисы',
    text: 'Я лиса. Соберу две ноты, потом нажму на звезду. Только тогда из ростка вырастет дерево.',
  },
  {
    id: 'dragon-islands', title: 'Острова дракона',
    text: 'Я дракон. Соберу две звезды, потом нажму на два острова и построю два моста.',
  },
] as const;
export type GeneratedCardId = typeof GENERATED_CARDS[number]['id'];

// Не привязываем произвольный текст к знакомой карточке по одному слову.
// Новое условие или отрицание обязаны пройти обычный разбор замысла.
const normalized = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/ё/gu, 'е')
  .replace(/\s+/gu, ' ').replace(/[.!?]+$/u, '');
const index = new Map(GENERATED_CARDS.map(c => [normalized(c.text), c]));
export const generatedCardEntry = (text: string) => index.get(normalized(text));
export const isGeneratedCard = (text: string) => !!generatedCardEntry(text);
