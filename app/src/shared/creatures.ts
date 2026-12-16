// Существа, которых нет в библиотеке героев, но которых можно дорисовать (night/ACTIONS.md, часть C).
// Закрытый словарь: из фразы берётся только существо и одна деталь (аксессуар), запрос к модели картинок
// собирается из английских терминов словаря. Слова ребёнка в запрос не попадают, поэтому модерировать
// приходится только сам словарь (проверен тестами) и готовую картинку.
import { type Hero } from './mix/rules.ts';
import { ACCESSORIES, CREATURES } from './creatures-data.ts';

export type CreatureGroup = 'pet' | 'farm' | 'wild' | 'sea' | 'bird' | 'insect' | 'dino' | 'fantasy';

export interface CreatureEntry {
  /** Латиница, нижний регистр: giraffe, sea-horse. */
  id: string;
  /** Именительный падеж единственного числа, со строчной: «жираф». */
  name: string;
  gender: 'm' | 'f' | 'n';
  /** Формы именительного падежа (ед. и мн.): только так существо становится героем — подлежащим фразы. */
  nominative: readonly string[];
  /** Все формы слова, которыми ребёнок может назвать существо: падежи ед. и мн. числа и ласковые формы; строчные, с «ё». */
  forms: readonly string[];
  /** Короткое английское описание для модели картинок: «a giraffe». */
  prompt: string;
  /** Ближайший герой библиотеки — замена, если дорисовать не удалось. */
  near: Hero;
  group: CreatureGroup;
}

export interface AccessoryEntry {
  id: string;
  /** Как показать ребёнку: «на скейте». */
  phrase: string;
  /** Слова-признаки во всех формах: «скейт», «скейте», «скейтборде»… */
  forms: readonly string[];
  /** Английское дополнение к описанию: «riding a skateboard». */
  prompt: string;
}

export { ACCESSORIES, CREATURES };

const norm = (s: string) => s.toLowerCase().replaceAll('ё', 'е');
// Героем становится только существо в именительном падеже: «Жираф несёт торт», но не «Несёт рыбку маме».
const creatureByForm = new Map<string, CreatureEntry>();
// Мн. ч. на -ы/-и у слов женского рода совпадает с родительным ед. («убегает от собаки») — героем не делает.
const ambiguous = (c: CreatureEntry, f: string) => c.gender === 'f' && f !== c.name && /[ыи]$/.test(f);
for (const c of CREATURES) for (const f of c.nominative) if (!ambiguous(c, f)) creatureByForm.set(norm(f), c);
const accessoryByForm = new Map<string, AccessoryEntry>();
for (const a of ACCESSORIES) for (const f of a.forms) accessoryByForm.set(norm(f), a);
export const creatureById = new Map(CREATURES.map((c) => [c.id, c]));
export const accessoryById = new Map(ACCESSORIES.map((a) => [a.id, a]));

/** Существо в именительном падеже по одному слову или null. */
export const creatureForWord = (word: string): CreatureEntry | null => creatureByForm.get(norm(word)) ?? null;
export const accessoryForWord = (word: string): AccessoryEntry | null => accessoryByForm.get(norm(word)) ?? null;

export interface SpriteSubject {
  creature: CreatureEntry;
  accessory: AccessoryEntry | null;
  /** Слово из фразы, которым назван герой (для «слово → действие»). */
  word: string;
}

/**
 * Первое существо из словаря в именительном падеже и первый аксессуар во фразе.
 * Точное совпадение слова, без подстрок: «китайский» не «кит». null, если такого существа нет.
 */
export function findSubject(text: string): SpriteSubject | null {
  const words = norm(text).match(/[\p{L}-]+/gu) ?? [];
  let creature: CreatureEntry | null = null;
  let accessory: AccessoryEntry | null = null;
  let word = '';
  const original = text.toLowerCase().match(/[\p{L}-]+/gu) ?? [];
  for (const [i, w] of words.entries()) {
    if (!creature && creatureByForm.has(w)) { creature = creatureByForm.get(w)!; word = original[i] ?? w; }
    if (!accessory) accessory = accessoryByForm.get(w) ?? null;
  }
  return creature ? { creature, accessory, word } : null;
}
