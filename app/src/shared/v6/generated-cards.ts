import { generatedCardEntry, type GeneratedCardId } from './generated-card-list.ts';
import { compileGeneratedPlan, type GeneratedPlan } from './generated-plan.ts';
import { validateV6 } from './contract.ts';

export { GENERATED_CARDS, isGeneratedCard } from './generated-card-list.ts';

type Rule = GeneratedPlan['rules'][number];
type Counter = Rule['if'][number]['var'];
const tiles = (kind: Rule['when'], ...cells: number[]) =>
  cells.map(c => ({ kind, x: c % 3, y: Math.floor(c / 3) }));
const need = (name: Counter, gte = 1) => ({ var: name, gte });
const take = (when: Rule['when'], add: Counter, ...guards: Rule['if']): Rule =>
  ({ when, if: guards, then: [{ add, value: 1 }, { become: 'studied' }] });
const finish = (when: Rule['when'], become: GeneratedPlan['goal']['kind'], ...guards: Rule['if']): Rule =>
  ({ when, if: guards, then: [{ become }] });

// Условия, количества и цели — настоящие правила v6, не подсказки поверх
// другой игры. У каждой карточки свой граф зависимостей на поле 3×3.
const presets: Record<GeneratedCardId, { kept: string[]; hints: string[]; plan: GeneratedPlan }> = {
  'cat-tracks': {
    kept: ['Кот-сыщик', 'Три разных следа', 'Разоблачить виновника'],
    hints: ['Изучи все три следа 🐾', 'Нажми на знак вопроса, чтобы найти виновника'],
    plan: {
      role: 'cat', objects: [...tiles('track', 1, 3, 5), ...tiles('suspect', 7)],
      rules: [take('track', 'count'), finish('suspect', 'culprit', need('count', 3))],
      goal: { kind: 'culprit', atLeast: 1 },
    },
  },
  'robot-bridge': {
    kept: ['Робот', 'Нужны и две доски, и звезда', 'Построить мост'],
    hints: ['Собери обе доски ━ и звезду ★ в любом порядке', 'Нажми на пунктир ┄, чтобы собрать мост'],
    plan: {
      role: 'robot', objects: [...tiles('beam', 2, 6), ...tiles('star', 4), ...tiles('span', 7)],
      rules: [take('beam', 'count'), take('star', 'light'),
        finish('span', 'bridge', need('count', 2), need('light'))],
      goal: { kind: 'bridge', atLeast: 1 },
    },
  },
  'cloud-garden': {
    kept: ['Облачко', 'Вода нужна для роста', 'Вырастить два цветка'],
    hints: ['Набери воду ≈', 'Нажми на каждый росток 🌱, чтобы расцвели оба цветка'],
    plan: {
      role: 'cloud', objects: [...tiles('stream', 1), ...tiles('bud', 6, 8)],
      rules: [take('stream', 'water'), finish('bud', 'flower', need('water'))],
      goal: { kind: 'flower', atLeast: 2 },
    },
  },
  'fox-melody': {
    kept: ['Лиса', 'Две ноты открывают звезду', 'Звезда даёт вырастить дерево'],
    hints: ['Собери обе ноты ♪, потом нажми на звезду ★', 'Коснись ростка 🌱, чтобы выросло дерево'],
    plan: {
      role: 'fox', objects: [...tiles('note', 3, 5), ...tiles('star', 1), ...tiles('bud', 7)],
      rules: [take('note', 'sound'), take('star', 'light', need('sound', 2)),
        finish('bud', 'tree', need('light'))],
      goal: { kind: 'tree', atLeast: 1 },
    },
  },
  'dragon-islands': {
    kept: ['Дракон', 'Две звезды открывают оба острова', 'Построить два моста'],
    hints: ['Собери обе звезды ★, потом нажми на оба острова ●', 'Построй два моста по пунктиру ┄'],
    plan: {
      role: 'dragon', objects: [...tiles('star', 1, 5), ...tiles('island', 3, 8), ...tiles('span', 4, 7)],
      rules: [take('star', 'light'), take('island', 'count', need('light', 2)),
        finish('span', 'bridge', need('count', 2))],
      goal: { kind: 'bridge', atLeast: 2 },
    },
  },
};

export function generatedCardFor(text: string) {
  const card = generatedCardEntry(text);
  if (!card) return;
  const { plan, kept, hints } = presets[card.id];
  const compiled = compileGeneratedPlan(plan);
  if (!compiled) return;
  // Подписи только из каталога, не из ввода игрока. Схема остаётся общей.
  const { game } = compiled;
  // У старых досок ♪ означает хлопок, а ✓ — изученный след. Для читателя экрана
  // здесь это нота и отметка выполнения конкретной задачи.
  const names = { ...game.presentation.names, studied: card.id === 'cat-tracks' ? 'След изучен' : 'Готово',
    ...(card.id === 'fox-melody' ? { note: 'Нота' } : {}) };
  compiled.game = validateV6({ ...game, presentation: { ...game.presentation, title: card.title, hints, names } });
  return { ...card, kept: [...kept], compiled };
}
