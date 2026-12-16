// Шесть идей variant/1: по три на семейство. Тексты — для экрана и подсказки, закон — закрытый перечень.
import type { VLaw } from './engine.ts';

export interface Idea {
  family: 'promises' | 'rules';
  title: string;
  /** Подписи особых клеток для отрисовки. */
  names: Partial<Record<'x' | 'y' | 'goal' | 'button' | 'gate', string>>;
  laws: readonly [VLaw, VLaw];
  /** Как сказать закон ребёнку. */
  lawText: readonly [string, string];
  /** Состав поля для поиска карты. */
  place: { stars: number; walls: number; x?: boolean; y?: boolean; gates?: number; button?: boolean };
}

export const IDEAS = {
  lighthouse: {
    family: 'promises', title: 'Маяк и Луна', names: { x: 'маяк 🗼', goal: 'Луна 🌙' },
    laws: [{ kind: 'promise', type: 'x-before-goal' }, { kind: 'promise', type: 'avoid-x' }],
    lawText: ['Сначала зажги маяк, потом лети к Луне', 'Успей к Луне, а маяк оставь тёмным'],
    place: { stars: 2, walls: 6, x: true },
  },
  letter: {
    family: 'promises', title: 'Письмо и ящик', names: { x: 'письмо ✉️', y: 'почтовый ящик 📮', goal: 'домик 🏠' },
    laws: [{ kind: 'promise', type: 'x-then-y' }, { kind: 'promise', type: 'y-then-x' }],
    lawText: ['Возьми письмо, потом опусти в ящик', 'Сначала загляни в ящик, потом бери письмо'],
    place: { stars: 1, walls: 5, x: true, y: true },
  },
  owl: {
    family: 'promises', title: 'Сова и фонарик', names: { x: 'фонарик 🔦', y: 'сова 🦉', goal: 'норка 🕳️' },
    laws: [{ kind: 'promise', type: 'x-then-y' }, { kind: 'promise', type: 'avoid-y' }],
    lawText: ['Включи фонарик и покажи сове дорогу', 'Не буди сову: обойди её стороной'],
    place: { stars: 2, walls: 5, x: true, y: true },
  },
  wind: {
    family: 'rules', title: 'Ветер после звезды', names: { goal: 'Луна 🌙' },
    laws: [{ kind: 'rule', when: 'first-star', then: 'wind-east' }, { kind: 'rule', when: 'first-star', then: 'wind-west' }],
    lawText: ['После первой звезды ветер дует вправо', 'После первой звезды ветер дует влево'],
    place: { stars: 3, walls: 5 },
  },
  bridge: {
    family: 'rules', title: 'Кнопка и мостики', names: { goal: 'домик 🏠', button: 'кнопка 🔘', gate: 'мостик 🌉' },
    laws: [{ kind: 'rule', when: 'button', then: 'gates-open' }, { kind: 'rule', when: 'button', then: 'gates-close' }],
    lawText: ['Кнопка опускает мостики', 'Кнопка поднимает мостики'],
    place: { stars: 2, walls: 3, gates: 3, button: true },
  },
  ice: {
    family: 'rules', title: 'Скользко после звёзд', names: { goal: 'Луна 🌙' },
    laws: [{ kind: 'rule', when: 'stars-2', then: 'slide' }, { kind: 'rule', when: 'first-star', then: 'slide' }],
    lawText: ['После второй звезды всё скользит', 'Уже после первой звезды всё скользит'],
    place: { stars: 3, walls: 5 },
  },
} as const satisfies Record<string, Idea>;

export type IdeaId = keyof typeof IDEAS;
export const IDEA_IDS = Object.keys(IDEAS) as IdeaId[];
