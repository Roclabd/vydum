// Display names and example phrases kept apart from the engine so the client
// can use the cards without pulling in the solver.
export const STARTER_CARDS = [
  {id:'night-lanterns',title:'Сад ночных фонарей',text:'Сад ночных фонарей',
    sample:'Поле из фонарей 4 на 4. Нажатие переключает выбранный фонарь и соседей. Зажги все за 12 ходов.',
    change:'Теперь фонари гаснут через 3 хода',dimension:'2d'},
  {id:'starfall-cafe',title:'Звездопад над кафе',text:'Звездопад над кафе',
    sample:'Приведи в кафе обоих гостей и собери три звезды. Уводи гостей из-под теней звездопада.',
    change:'Звёзды падают по две',dimension:'2d'},
  {id:'wind-mail',title:'Почта по ветру',text:'Почта по ветру',
    sample:'Переключай воздушные коридоры, избегай туч и собери пять писем до почты.',
    change:'Ветер дует быстрее после каждого письма',dimension:'2d'},
  {id:'hedgehog',title:'Выручи ёжика',text:'Выручи ёжика',
    sample:'Собери три светлячка. Клетка ёжика откроется сама, и он добежит до норки.',
    change:'Теперь хватит двух светлячков',dimension:'2d'},
  {id:'cloud-trail',title:'Тропа над облаками',text:'Тропа над облаками',
    sample:'Я муравей. Бегу по плиткам над облаками к флажку. Через секунду после прыжка облачная плитка исчезает.',
    change:'Облачные плитки растворяются сразу',dimension:'3d'},
] as const;
export type StarterCardId = typeof STARTER_CARDS[number]['id'];
const normalize = (text:string)=>text.normalize('NFC').trim().toLowerCase().replace(/ё/gu,'е')
  .replace(/\s+/gu,' ').replace(/[.!?]+$/u,'');
export const starterCardFromText = (text:string) =>
  STARTER_CARDS.find(card=>normalize(card.text)===normalize(text)||normalize(card.sample)===normalize(text));

// These are capabilities of our shipped templates, not a license to invent
// opcodes outside the live model's current checked 2D language.
export const STARTER_CARD_EXAMPLES = 'Примеры деления замысла на действия, предпосылки и цели. '+
  'Это готовые карточки игры, не формат ответа. Не подменяй ими запрос и не выдумывай операции, которых нет в схеме.\n'+
  STARTER_CARDS.map(c=>c.title+': '+c.sample+' Правка: '+c.change+'.').join('\n');
