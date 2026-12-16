// Разбор фразы для 3D-генератора: тема мира, правка существующей карты или честный отказ с близкими вариантами.
// Без модели: закрытые словари. Модель (когда разрешат) сможет выбирать только из тех же исходов.
import type { Theme3 } from './contract.ts';

export interface Option3 { key: string; title: string; theme: Theme3 | null; revise?: 'build' | 'explore' | 'restore' }
export type Intent3 =
  | { outcome: 'theme'; theme: Theme3 }
  | { outcome: 'revise'; to: 'build' | 'explore' | 'restore'; keep: string[] }
  | { outcome: 'unsupported'; said: string; options: Option3[] }
  | { outcome: 'clarify'; question: string; options: Option3[] };

const DIVE = /ныр|подводн|под вод|пещер|китён|кит[аеуё]?\b|плава/;
// «лава» — отдельным словом: внутри «плавать» она тоже есть.
const VOLCANO = /вулкан|кратер|(^|[^а-я])лав(а|ы|у|е|ой|ою)([^а-я]|$)|маяк|тепл|огон/;
const GIANT = /великан|на спине|малыш|по лесу|бега(ть|ю)/;
const BUILD = /стро(ить|ю)|постро|дом[аи]?\b|деревн/;
const EXPLORE = /просто (летать|плавать|исследовать|гулять)|исследова/;
const KEEP = /оставь|остав(ить|ьте)|сохрани|не трогай/;
/** Ключевые действия, которых движок пока не умеет; ничего не придумываем вместо них молча. */
const UNSUPPORTED: Array<[RegExp, string]> = [
  [/копа/, 'копать землю'],
  [/стреля|пушк/, 'стрелять'],
  [/взрыва|взорв/, 'взрывать'],
  // Границы слова вручную: \b в JS не видит кириллицу, а «бить» сидит внутри «любить».
  [/(^|[^а-я])(бить|драть|драться|дерут)|сраж/, 'сражаться'],
  [/машин|ездить|ехать/, 'ездить на машине'],
];

const OPTIONS: Option3[] = [
  { key: 'dive', title: 'Нырять в пещеры и выводить китёнка к свету', theme: 'dive' },
  { key: 'volcano', title: 'Летать между вулканами и зажигать маяки', theme: 'volcano' },
  { key: 'giant', title: 'Бегать по лесу на спине великана и искать малышей', theme: 'giant' },
];

export function world3dIntent(text: string, hasWorld = false): Intent3 {
  const t = text.toLowerCase().replaceAll('ё', 'е').replace(/китенк/g, 'китёнк');
  for (const [re, what] of UNSUPPORTED) if (re.test(t)) {
    return { outcome: 'unsupported', said: `Пока не умею «${what}» в 3D-мире. Можно выбрать близкое:`, options: [...OPTIONS, { key: 'explore', title: 'Просто исследовать мир', theme: null, revise: 'explore' }] };
  }
  if (hasWorld && (KEEP.test(t) || BUILD.test(t) || EXPLORE.test(t))) {
    const keep = [...t.matchAll(/оставь\s+([а-я]+)/g)].map((m) => m[1]);
    if (BUILD.test(t)) return { outcome: 'revise', to: 'build', keep };
    if (EXPLORE.test(t)) return { outcome: 'revise', to: 'explore', keep };
  }
  const hits = ([['dive', DIVE], ['volcano', VOLCANO], ['giant', GIANT]] as const).filter(([, re]) => re.test(t)).map(([k]) => k);
  if (hits.length === 1) return { outcome: 'theme', theme: hits[0] };
  // Несколько миров сразу — один вопрос и только названные варианты.
  const options = hits.length ? OPTIONS.filter((o) => (hits as readonly string[]).includes(o.key)) : OPTIONS;
  return { outcome: 'clarify', question: hits.length ? 'Какой мир собрать первым?' : 'Какой мир собрать?', options };
}

/** A requested activity can replace the default quest without changing the selected geography. */
export function initialActivity(text: string): 'build' | 'explore' | undefined {
  const t = text.toLowerCase().replaceAll('ё', 'е');
  if (!/не (?:хочу )?(?:стро|постро)/.test(t) &&
      /(?:строить|строю|построить|построю) (?:свои |новые )?(?:дом|деревн|посел)/.test(t)) return 'build';
  if (/просто (?:летать|плавать|исследовать|гулять|бегать)|без (?:задани|цел[ие])/.test(t)) return 'explore';
}
