// Фразы разработки для разборщика замысла (OPUS.md §2): морфология, отрицания, синонимы, ошибки диктовки, конфликты.
// Ожидания — смысловые: режим/закон/свойства, а не точная строка. Контрольные фразы — отдельно в phrases-control.json.
export interface PhraseCase {
  text: string;
  /** Что проверяется. */
  kind: 'основа' | 'морфология' | 'отрицание' | 'синоним' | 'диктовка' | 'конфликт' | 'неподдержано' | 'нет героя';
  expect: {
    hero?: string | null;
    mode?: string | string[];
    notMode?: string;
    law?: string;
    has?: string[];
    missing?: string[];
    fallback?: 'hero' | 'action' | null;
    unsupported?: boolean;
    title?: string;
  };
}

export const devPhrases: PhraseCase[] = [
  { text: 'Ленивый дракон тушит деревню, но боится намочить пчёл', kind: 'основа', expect: { hero: 'dragon', mode: 'rain', has: ['relay', 'safe'], title: 'Ленивый дракон: Ливень' } },
  { text: 'тень не должна меня повторять', kind: 'нет героя', expect: { fallback: 'hero', mode: 'echo', law: 'invert' } },
  { text: 'кот не прыгает, он скользит', kind: 'отрицание', expect: { hero: 'cat', mode: 'slide' } },
  { text: 'Кот собирает звёзды со своей тенью и летит к Луне', kind: 'основа', expect: { hero: 'cat', mode: 'echo', law: 'copy', has: ['moon'] } },
  { text: 'Кот собирает звёзды с тенью, но тень всё делает наоборот', kind: 'основа', expect: { mode: 'echo', law: 'invert' } },
  { text: 'Дракончик заливает огонь наискосок', kind: 'морфология', expect: { hero: 'dragon', mode: 'rain', law: 'diagonal' } },
  { text: 'Пингвин катается по льду и боится сломать льдину', kind: 'синоним', expect: { hero: 'penguin', mode: 'slide', has: ['ice'] } },
  { text: 'Зайчик прыгает через клетку к ключу', kind: 'основа', expect: { hero: 'rabbit', mode: 'walk', law: 'leap', has: ['key'] } },
  { text: 'лисёнок скачет по пружинкам и телепортам', kind: 'морфология', expect: { hero: 'fox', mode: 'walk', has: ['spring', 'portal'] } },
  { text: 'Робот едет на луноходе за звёздами', kind: 'синоним', expect: { hero: 'robot', mode: 'rover' } },
  { text: 'Хомяк толкает коробку, но не трогай пчелу', kind: 'отрицание', expect: { hero: 'hamster', mode: 'crate', law: 'push', has: ['safe'] } },
  { text: 'хомячок тянет ящик к Луне', kind: 'неподдержано', expect: { hero: 'hamster', mode: 'crate', law: 'pull', missing: ['moon'] } },
  { text: 'Призрак гасит все лампы уголком', kind: 'синоним', expect: { hero: 'ghost', mode: 'lights', law: 'corner' } },
  { text: 'Паучок-кот плетёт паутину между звёздами', kind: 'морфология', expect: { hero: 'cat', mode: 'web' } },
  { text: 'Единорог сажает цветы в саду', kind: 'синоним', expect: { hero: 'unicorn', mode: 'flood' } },
  { text: 'Лягушка кидает бумеранг влево', kind: 'основа', expect: { hero: 'frog', mode: 'boomerang', law: 'left' } },
  { text: 'крот копает тоннели под землёй', kind: 'нет героя', expect: { fallback: 'hero', mode: 'drill' } },
  { text: 'Дракон тушыт пажар и ни намачи пчол', kind: 'диктовка', expect: { hero: 'dragon', mode: 'rain', has: ['safe'] } },
  { text: 'Кошка в ракете разгоняется к Луне и тормозит', kind: 'морфология', expect: { hero: 'cat', mode: 'inertia', law: 'brake', has: ['moon'] } },
  { text: 'Кот ползёт как змейка и делает рывок', kind: 'синоним', expect: { hero: 'cat', mode: 'snake', law: 'dash' } },
  { text: 'Пингвин не скользит, а прыгает через кочку', kind: 'отрицание', expect: { hero: 'penguin', mode: 'walk', law: 'leap' } },
  { text: 'Кот прыгает и скользит одновременно', kind: 'конфликт', expect: { hero: 'cat', mode: ['walk', 'slide'] } },
  { text: 'Привидение с напарником ходят зеркально', kind: 'основа', expect: { hero: 'ghost', mode: 'duo', law: 'mirror' } },
  { text: 'Робот складывает желейки в стопку слева', kind: 'основа', expect: { hero: 'robot', mode: 'stack', law: 'side' } },
  { text: 'Дракон: ведро запускает цепную реакцию, вулкан надо залить дважды', kind: 'основа', expect: { hero: 'dragon', mode: 'rain', has: ['relay', 'armor'] } },
  { text: 'Дракон без воды', kind: 'отрицание', expect: { hero: 'dragon', notMode: 'rain' } },
  { text: 'Кот стреляет из пушки по звёздам', kind: 'неподдержано', expect: { hero: 'cat', unsupported: true, fallback: 'action' } },
  { text: 'Кот сколзит по горке', kind: 'диктовка', expect: { hero: 'cat', mode: 'slide' } },
];
