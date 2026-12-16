// Псевдонимы и имена героев только из готовых наборов (night/ACTIONS.md, часть E; ПРОДУКТ.md, гипотеза Г10).
// Ребёнок не вписывает текст: система предлагает «прилагательное + существо + число», ребёнок выбирает.
// Так не попадают ни настоящее имя (ПДн), ни неподходящие слова. Словари проверены вручную: только добрые слова.

export type Gender = 'm' | 'f';

/** Прилагательные: [мужской род, женский род]. Не длиннее 8 букв, чтобы ник помещался в 20 знаков. */
export const NICK_ADJECTIVES: readonly (readonly [string, string])[] = [
  ['Храбрый', 'Храбрая'], ['Лунный', 'Лунная'], ['Весёлый', 'Весёлая'], ['Добрый', 'Добрая'], ['Звёздный', 'Звёздная'],
  ['Тихий', 'Тихая'], ['Быстрый', 'Быстрая'], ['Ловкий', 'Ловкая'], ['Смелый', 'Смелая'], ['Мудрый', 'Мудрая'],
  ['Сонный', 'Сонная'], ['Рыжий', 'Рыжая'], ['Пушистый', 'Пушистая'], ['Ясный', 'Ясная'], ['Мятный', 'Мятная'],
  ['Лесной', 'Лесная'], ['Снежный', 'Снежная'], ['Тёплый', 'Тёплая'], ['Шустрый', 'Шустрая'], ['Радужный', 'Радужная'],
  ['Милый', 'Милая'], ['Яркий', 'Яркая'], ['Мягкий', 'Мягкая'], ['Озорной', 'Озорная'], ['Хитрый', 'Хитрая'],
];

/** Существа с родом. Не длиннее 8 букв. */
export const NICK_CREATURES: readonly (readonly [string, Gender])[] = [
  ['Ёжик', 'm'], ['Кот', 'm'], ['Котёнок', 'm'], ['Дракон', 'm'], ['Зайчик', 'm'], ['Пингвин', 'm'], ['Лисёнок', 'm'],
  ['Робот', 'm'], ['Хомяк', 'm'], ['Единорог', 'm'], ['Бобёр', 'm'], ['Енот', 'm'], ['Филин', 'm'], ['Тюлень', 'm'],
  ['Дельфин', 'm'], ['Барсук', 'm'], ['Воробей', 'm'], ['Слон', 'm'], ['Лемур', 'm'], ['Кит', 'm'],
  ['Сова', 'f'], ['Лиса', 'f'], ['Кошка', 'f'], ['Белка', 'f'], ['Панда', 'f'], ['Черепаха', 'f'], ['Выдра', 'f'],
  ['Пчёлка', 'f'], ['Рыбка', 'f'], ['Ласточка', 'f'], ['Синица', 'f'], ['Улитка', 'f'], ['Лягушка', 'f'], ['Зебра', 'f'],
];

/** Случайное число [0, n): на сервере — crypto.randomInt, в тестах — детерминированная функция. */
export type Pick = (n: number) => number;

const randomPick: Pick = (n) => {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] % n;
};

/** Один ник: «Храбрый Ёжик 17». Род прилагательного согласован с существом, число 1–99. */
export function generateNickname(pick: Pick = randomPick): string {
  const adj = NICK_ADJECTIVES[pick(NICK_ADJECTIVES.length)];
  const [noun, gender] = NICK_CREATURES[pick(NICK_CREATURES.length)];
  return adj[gender === 'm' ? 0 : 1] + ' ' + noun + ' ' + (1 + pick(99));
}

/** Три разных ника для экрана входа («ещё» — новый запрос). */
export function nicknameOptions(pick: Pick = randomPick, count = 3): string[] {
  const out = new Set<string>();
  while (out.size < count) out.add(generateNickname(pick));
  return [...out];
}

const yo = (s: string) => s.replaceAll('ё', 'е').replaceAll('Ё', 'Е');
const adjIndex = new Map<string, [number, Gender]>();
NICK_ADJECTIVES.forEach(([m, f], i) => { adjIndex.set(yo(m), [i, 'm']); adjIndex.set(yo(f), [i, 'f']); });
const nounIndex = new Map(NICK_CREATURES.map(([n, g], i) => [yo(n), [i, g] as const]));

/**
 * Каноническая форма ника из генератора или null. Принимает «е» вместо «ё» и лишние пробелы,
 * но только сочетание из словарей с согласованным родом и числом 1–99 без ведущего нуля.
 */
export function canonicalNickname(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const m = /^\s*(\p{L}+)\s+(\p{L}+)\s+([1-9]\d?)\s*$/u.exec(value);
  if (!m) return null;
  const adj = adjIndex.get(yo(m[1])), noun = nounIndex.get(yo(m[2]));
  if (!adj || !noun || adj[1] !== noun[1]) return null;
  const pair = NICK_ADJECTIVES[adj[0]];
  return pair[noun[1] === 'm' ? 0 : 1] + ' ' + NICK_CREATURES[noun[0]][0] + ' ' + m[3];
}

export const isGeneratedNickname = (value: unknown) => canonicalNickname(value) !== null;

/** Имена для героя («Как его зовут?»): только из этого набора, свободного ввода нет. */
export const HERO_GIVEN_NAMES: readonly string[] = [
  'Бублик', 'Пончик', 'Кексик', 'Пуговка', 'Искорка', 'Звёздочка', 'Облачко', 'Тучка', 'Шарик', 'Уголёк',
  'Снежок', 'Персик', 'Ириска', 'Плюшка', 'Сухарик', 'Маффин', 'Лучик', 'Огонёк', 'Кнопка', 'Пряник',
  'Мармелад', 'Бусинка', 'Ромашка', 'Черничка', 'Крошка', 'Тефтелька', 'Пирожок', 'Барбарис', 'Карамелька', 'Фунтик',
];

export function heroNameOptions(pick: Pick = randomPick, count = 3): string[] {
  const out = new Set<string>();
  while (out.size < Math.min(count, HERO_GIVEN_NAMES.length)) out.add(HERO_GIVEN_NAMES[pick(HERO_GIVEN_NAMES.length)]);
  return [...out];
}

/** Каноническое имя героя из набора или null. */
export function canonicalHeroName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = yo(value.trim());
  return HERO_GIVEN_NAMES.find((n) => yo(n) === v) ?? null;
}
