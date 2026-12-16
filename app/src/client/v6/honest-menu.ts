// Только для старых ответов-меню. Не меняем ни готовую игру, ни выбор
// генератора. Кнопка — закрытый id, а не новый запрос из подписи.
import { tokenize } from '../../shared/mix/intent.ts';
import { clarificationMenu, type ClarificationReply } from './clarification.ts';

type Offer = readonly [id: string, label: string];
type Menu = ClarificationReply | { refine: string };

function ask(question: string, ...offers: Offer[]): ClarificationReply {
  return { clarify: { question, choices: offers.map(([id, label]) => ({ id, label })) } };
}

function instead(missing: string, ...offers: Offer[]) {
  // Один настоящий вариант лучше второго случайного. Текст — из каталога,
  // не повторяем фразу ребёнка/имена/названия из неподтверждённого ответа.
  return ask('Так пока не умею. Что попробуем вместо этого?', ...offers.map(
    ([id, label]): Offer => [id, 'Вместо ' + missing + ' сделаем «' + label + '»']));
}

const roll: Offer = ['turn-gravity', 'Поворачивать комнату и закатить шарик в лунку'];
const switchTrack: Offer = ['turn-train', 'Переводить стрелку на свободный путь'];
const stamps: Offer = ['turn-stamps', 'Идти по следам и ставить штампы'];
const carry: Offer = ['act-carry', 'Отнести угощение другу'];
const order: Offer = ['action:serve', 'Готовить заказы с драконом и развозить их'];
const bridge: Offer = ['act-bridge', 'Положить доску и перейти воду'];
const song: Offer = ['turn-melody', 'Повторять мелодию по нотам'];
const hit: Offer = ['act-throw', 'Сбить звезду снежком'];
const join: Offer = ['mix-web', 'Соединить звёзды нитями'];
const code: Offer = ['turn-code', 'Крутить колёсики и ставить цифры на свои места'];
const refine = { refine: 'Пока не нашлось подходящей игры. Попробуй назвать одно действие героя.' };

export function honestMenu(text: string, result: unknown, v6: boolean): Menu | undefined {
  if (!v6 || !result || typeof result !== 'object' ||
      'id' in result || 'game' in result || 'generated' in result || 'upgrade' in result) return;
  const legacy = 'inventChoices' in result && Array.isArray(result.inventChoices) &&
    result.inventChoices.length > 0 && 'reason' in result && 'because' in result && Array.isArray(result.because);
  const menu = 'clarify' in result && clarificationMenu(result.clarify);
  if (!legacy && !menu) return;

  // То же выделение положительных слов, что у каталога. Здесь они нужны
  // только для отбора связанных упрощений после отказа, не для запуска игр.
  const words = tokenize(text).filter(w => !w.negated).map(w => w.n);
  const has = (stem: RegExp) => words.some(w => stem.test(w));
  if (menu) {
    // Только известные списки запасных примеров. Никогда не уточняем
    // повторно условия, количество ключей или варианты выбранной сцены.
    const ids = menu.answers.map(a => a.id);
    const contains = (...keys: string[]) => ids.length === keys.length && keys.every(k => ids.includes(k));
    if (!menu.answers.every(a => a.label.startsWith('Вместо '))) return;
    if (contains('space:rail', 'space:robot')) {
      if (has(/^мурав/) && has(/^(сахар|ищ|иск|собир|собер|поиск)/))
        return instead('поиска сахара', ['turn-crumb', 'Нести груз по муравьиной тропе'],
          ['turn-locate', 'Искать клад по двум лучам']);
      if (has(/^(поезд|железнодорож|релс|стрелк|вагон)/))
        return instead('сбора вещей и управления поездом вместе', switchTrack, ['space:rail', 'Переводить стрелки и развозить грузы']);
      if (has(/^(робот|печат|штамп|команд|алгоритм)/))
        return ask('Как сыграем с роботом?', ['space:robot', 'Запрограммировать шаги и штампы'], stamps);
    }
    if (contains('v6-island-free', 'v6-island-search') && has(/^(посыл|достав|разв[оа]з|груз|почт)/))
      return instead('посылок на островах', ['turn-post', 'Доставлять письма между островами'],
        ['turn-lostmail', 'Ловить письма и доставлять их в нужный дом']);
    if (contains('turn-rotate', 'action:serve', 'action:build') && has(/^фишк/) && has(/прыг|двига/))
      return instead('прыжков через чужие фишки', ['mix-knight', 'Прыгать по клеткам конём'],
        ['turn-pair', 'Передвигать две фигурки по очереди']);
    if (contains('turn-crate', 'action:serve', 'action:build'))
      return instead('кружка', ['turn-crate', 'Дотолкать ящик до флага'], ['mix-crate', 'Толкать ящик к звёздам']);
    if (contains('turn-mirrors', 'action:serve', 'action:build'))
      return ask('Куда направить луч?', ['turn-mirrors', 'Повернуть зеркала и осветить маяк'],
        ['turn-mirror-path', 'Повернуть зеркала и пройти по лучу']);
    if (contains('turn-train', 'action:serve', 'action:build'))
      return instead('всех задач сразу', switchTrack);
    if (!contains('action:serve', 'action:herd', 'action:build')) return;
    // Оставляем предложенное сервером действие первым, но не два
    // посторонних примера, добавленных для количества.
    if (ids[0] === 'action:herd' && has(/^(загон|пятят|калит|ворот)/))
      return instead('загона через калитку', ['action:herd', 'Вести стаю за собой домой'],
        ['turn-sheepwalk', 'Довести овечек до сарая и подождать отставших']);
    if (ids[0] === 'action:herd' && has(/^(овец|овц|овеч|стая|стад|ц[ыи]пля)/))
      return has(/^(мост|доск|переправ)/)
        ? instead('стайки и моста вместе', ['action:herd', 'Довести стаю домой'], bridge)
        : ask('Как вести стаю?', ['action:herd', 'Вести стаю за собой домой'], ['turn-sheepwalk', 'Подождать овечек по пути к сараю']);
    if (ids[0] === 'action:serve' && has(/^(дракон|готов|кафе|угощ|заказ|морож|нес|покупат)/))
      return instead('всех условий сразу', order, ['turn-guests', 'Угощать гостей по их заказам']);
    if (ids[0] === 'action:build' && has(/^(мост|переправ|доск)/))
      return instead('всех условий сразу', ['action:build', 'Строить мосты через ручей'], bridge);
    return;
  }

  if (!legacy) return;
  // Старый inventChoices дополнялся до двух игр даже без действия.
  // Вопрос о герое и конкретная замена — разные случаи.
  if (has(/^мурав/) && has(/^(сахар|ищ|иск|собир|собер|поиск)/))
    return instead('поиска сахара', ['turn-crumb', 'Нести груз по муравьиной тропе'], ['turn-locate', 'Искать клад по двум лучам']);
  if (has(/^(стад|овец|овц|овеч)/) && has(/^(калитк|ворот)/))
    return instead('калитки для стада', ['act-lever', 'Открывать дверь рычагом'], ['turn-sheepwalk', 'Довести овечек до сарая']);
  if (has(/^двер/) && !has(/^(ключ|рычаг|размер|проем|портал|пролез|когда|если|телефон|планшет|микрофон|хлоп)/))
    return ask('Чем открыть дверь?', ['act-lever', 'Переключить рычаг'], ['mix-walk', 'Найти ключ и открыть замок']);
  if (has(/^подска[зс]/) && has(/^(ошиб|неудач|попыт)/) && has(/^втор|^дв/))
    return ask('Где показать подсказку после двух ошибок?', ['turn-light', 'Зажечь огоньки'], switchTrack);
  if (has(/^(чернил|чирнил|тушю)/) && has(/линия|линию|рис|вед|дор[оа][жг]|дар[оа][жг]|трасс|пут|соедин/))
    return ask('Как провести линию?', ['turn-ink', 'Соединить точки: чернил хватит на четыре линии'],
      ['mix-web', 'Вместо чернил соединить звёзды нитями']);
  if (has(/^ма[яи]к/) && has(/заж|разж|включ|освет|свет/))
    return instead(has(/^вулкан/) ? 'маяков у вулканов' : 'всех маяков сразу',
      ['turn-beacon-build', 'Зажечь четыре маяка на островах и построить домики'], ['turn-mirrors', 'Зажечь маяк лучом через зеркала']);
  if (has(/^з[ие]ркал/) && has(/^(луч|повер|повор|отраж)/))
    return instead('луча в окне', ['turn-mirrors', 'Направить луч к маяку'], ['turn-mirror-path', 'Осветить зеркалами путь']);
  if (has(/^(роб[оа]т|программ|шаг)/) && has(/^сл[ие]д/))
    return ask('Как идти по следам?', stamps, ['turn-trail', 'Выбирать отпечаток на каждой развилке']);
  if (has(/^(клад$|клада|сокровищ)/) && has(/^(най|иск|ищ|поиск)/))
    return instead(has(/^лун/) ? 'клада на Луне' : 'поиска без карты', ['turn-locate', 'Найти клад по двум лучам'],
      ['turn-buried', 'Спрятать клад и найти по памяти']);
  if (has(/^(доск|бревн|настил|мост)/) && has(/^(руч|реч|рек|переправ|вода|через)/))
    return has(/^(тащ|нес|перенос)/) ? instead('переноски досок', bridge, ['action:build', 'Строить мосты через ручей'])
      : ask('Как сделать переправу?', bridge, ['action:build', 'Строить мосты через ручей']);
  if (has(/^(сторож|охран|патрул)/) && has(/пряч|прят|замет/))
    return ask('Как спрятаться?', ['act-hide', 'Скрыться от сторожа в кустах'], ['act-light', 'Вместо сторожа прятаться от света']);
  if (has(/^(утят|утен|ц[ыи]пля|птенц)/) && has(/вод|вед|вяд|вест|мам|д[оа]м/))
    return instead(has(/^ут/) ? 'утят у мамы' : 'цыплят', ['act-follow', 'Довести малышей до дома'], ['turn-littles', 'Вести малышей к озеру']);
  if (has(/^цвет/) && has(/повтор|зап[оа]м/))
    return ask('Как повторять цвета?', ['turn-colourmemory', 'Запоминать ряд, который растёт'], ['turn-gems', 'Повторить порядок цветов радуги']);
  if (has(/^цвет/) && has(/короб|ящик|сортир|разл[оа]ж/))
    return instead(has(/шар|мяч/) ? 'шаров' : 'своих вещей', ['act-sort', 'Разложить игрушки по цветным коробкам']);
  if (has(/^(яблок|фрукт|к[ао]рзин)/) && has(/лов|лавл|пойм|подбир/))
    return ask('Что ловить?', ['turn-apples', 'Подставлять корзинку под яблоки'], ['turn-slowcatch', 'Вместо яблок поймать медленный мяч']);
  if (has(/^(жар|готов|пир[оа][шж]|угост)/) && has(/^(г[оа]ст|гасц|покупат|даю|дава|отда)/))
    return instead('своего рецепта', order, ['turn-guests', 'Угостить гостей по заказам']);
  if (has(/^(с[ао]жа|выраст|посад)/) && has(/^(вез|нес|угост|отда)/))
    return instead('выращивания и доставки вместе', ['act-plant', 'Вырастить цветок'], carry);
  if (has(/спат|улож|усну/) && has(/порядок|убор|убир/))
    return instead('сна и уборки вместе', ['act-sleep', 'Пройти, не разбудив спящего'], ['act-sort', 'Разложить игрушки']);
  if (has(/^тен(?:[июяей]|$)/) && has(/дог[ао]н|погон|пойма/))
    return instead('погони за тенью', ['mix-echo', 'Собирать звёзды вместе с тенью']);
  if (has(/^(час|врем|таймер)/) && has(/останов|замедл|замороз/))
    return instead('остановки часов', ['turn-slow', 'Замедлить время и обогнать волну'], ['turn-slowcatch', 'Замедлить мяч и поймать его']);
  if (has(/портал|размер|рост/) && has(/пролез|проем|двер|щел/))
    return instead('смены размера в портале', ['act-shape', 'Уменьшиться от гриба и пролезть в щель'], ['turn-shape', 'Менять форму под каждый проём']);
  if (has(/^(нот|зву[кч])/) && has(/^мост/)) return instead('моста по нотам', song, bridge);
  if (has(/змейк|хвост/) && has(/ягод|раст|съ?е|ед[ау]/))
    return instead('ягод для змейки', ['mix-snake', 'Вести змейку за звёздами, не задеть хвост']);

  const ball = has(/^(мяч|шарик|шар[аоуы]?$)/);
  if (ball && has(/кирпич|рикош|отби/)) return instead('отбивания мяча от кирпичей', hit);
  if (ball && has(/развилк|переключ/)) return instead('развилок для шарика', roll, switchTrack);
  if (ball && has(/толк|подвин/)) return instead('толчков мяча', ['turn-crate', 'Дотолкать ящик до флага'], roll);
  if (ball && has(/кач|кат|лабиринт|вед|стен|склон|наклон/))
    return instead(has(/движ|двига/) ? 'движущихся стен' : 'наклона стола', roll);
  if (ball && has(/брос|пуск|кину|рогатк|угол|колц|долет/))
    return instead(has(/колц/) ? 'броска мяча в кольцо' : 'выбора угла', ['turn-spring', 'Настроить силу пружины и попасть шаром в окно'], hit);
  if (has(/плит|клет/) && has(/^цифр|^числ/))
    return has(/сколз|перестав|сдвиг/) ? instead('скользящих плиток с цифрами', code) :
      instead('закрытых чисел', code, ['turn-picturepairs', 'Искать пары под закрытыми картами']);
  if (has(/плот/) && has(/уклад|кладу|слож|став/))
    return ask('Как укладывать блоки?', ['turn-tower', 'Удержать башню на плоту'], ['mix-stack', 'Вместо плота складывать желейки в столбики']);
  if (has(/фигурк|плитк|блок|кубик/) && has(/пад|полоск|рядами/))
    return instead('исчезающих рядов', ['mix-stack', 'Укладывать желейки в столбики']);
  if (has(/сосед|одинаков|совпад/) && has(/местами|меня|три$/))
    return instead('обмена соседними фигурами', ['turn-lights', 'Переключать соседние огоньки в ряд'],
      ['turn-picturepairs', 'Находить одинаковые картинки']);
  if (has(/крестик|нолик/) && has(/очеред|клет/))
    return instead('крестиков и ноликов', ['turn-pair', 'Двигать друзей по очереди'], ['turn-lights', 'Собрать ряд из огоньков']);
  if (has(/плит|клет/) && has(/^стрелк/)) return instead('плиток со стрелками', ['act-swim', 'Плыть по стрелкам течения']);
  if (has(/лабиринт|выход/) && has(/стен|видн|темн/))
    return instead('скрытых стен', ['turn-echo', 'Найти проход по эху'], ['turn-grotto', 'Выплыть из грота между скалами']);
  if (has(/троп|д[ао]ро[гж]|пут|трасс|лини|маршрут/) && has(/закрас|красит/))
    return instead('одного прохода', ['act-paint', 'Закрасить клетки нужным цветом'], ['turn-loop', 'Задать шаг и закрасить ровно шесть клеток']);
  if (has(/лини|рису|черт/) && has(/звезд|соедин/))
    return instead('соединения по порядку', join, ['turn-ink', 'Соединить точки четырьмя линиями']);
  if (has(/^лед|^лд/) && has(/тормоз|столб|преград/))
    return ask('Как пройти по льду?', ['mix-slide', 'Скользить до преграды за звёздами']);
  if (has(/^(най|нахо|ищ|иск)/) && has(/^(дорог|пут)/))
    return instead('поиска дороги по клеткам', ['turn-trail', 'Найти путь по следам'], ['turn-robot', 'Провести робота до флага']);
  if (has(/^(велосипед|самокат|скейт|ролик)/))
    return instead('езды на колёсах', ['mix-rover', 'Поворачивать луноход и ехать за звёздами']);
  if (has(/^(футбол|теннис|баскетбол|волейбол|хокке)/))
    return instead('спортивного матча', ['turn-spring', 'Попасть шаром в окно'], hit);
  if (has(/^(поет|песн|музык|оркестр|пет$)/)) return instead('пения', song, ['turn-band', 'Записать и повторить ритм']);
  if (has(/^свеч/) && has(/ветер|ветр|свет|плам/))
    return instead('свечки', ['turn-light', 'Включить огоньки в окнах'], ['act-light', 'Выключить свет и пройти в тени']);
  if (has(/^(микрофон|хлоп)/) && has(/прыг|прыж/))
    return instead('управления хлопком', ['turn-jump', 'Нажимать кнопку для прыжка'], ['turn-riverjump', 'Кнопкой выбирать длину прыжка']);
  if (has(/^(тря|встря|наклон|потря)/) && has(/^(телефон|смартфон|планшет)/))
    return instead('движения телефона', has(/прыг/) ? ['turn-jump', 'Прыгать по кнопке'] :
      has(/^двер/) ? ['act-lever', 'Открыть дверь рычагом'] : has(/^яблок/) ? ['turn-apples', 'Ловить яблоки кнопками'] : roll);
  if (has(/^узор/) && has(/^дожд/)) return instead('узоров из дождя', ['act-paint', 'Раскрасить клетки'], ['turn-rain', 'Полить сад дождём']);
  if (has(/^погод/) && has(/^окн|^улиц|^реал|^город/))
    return instead('настоящей погоды за окном', ['turn-rain', 'Поливать сад дождём по кнопке']);
  if (has(/^свет|^огон/) && has(/гас|туш|выключ/)) return instead('всех условий сразу', ['mix-lights', 'Погасить огоньки нажатием']);
  // Герой назван, а действие ещё не выбрано: исходные планы уже
  // используют этого героя. Дадим обычной форме задать вопрос о действии.
  if (result.reason === 'action' && Array.isArray(result.because) && result.because.some(b => b?.part === 'hero')) return;
  return refine;
}

