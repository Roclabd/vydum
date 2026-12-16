// Реестр механик v6 и адаптеры чтения прежних версий. Прежние игры не переписываются: адаптер только читает их
// игровые признаки, чтобы сравнивать разнообразие в одном пространстве («Другой вариант» меняет минимум два признака).
// Цвет, имя героя, название и картинки признаками не являются.
import { ACT_INFO, type Act } from '../act/index.ts';
import { MODE_TITLES, type Mode } from '../mix/index.ts';
import { CONTROLS, parseV6, type GameV6, type V6Rule } from './contract.ts';
import { CLOUD_EDITS } from './cloud.ts';

/** Пять игровых признаков из ТЗ: управление, главное действие, связи правил, тип цели, структура карты. */
export interface Features {
  controls: (typeof CONTROLS)[number] | 'arcade';
  action: string;
  links: string;
  goal: string;
  map: string;
}
export const FEATURE_KEYS = ['controls', 'action', 'links', 'goal', 'map'] as const;

/** Подпись связей правил: «событие → изменение» без чисел и id. Числа порогов — настройка, а не новая механика. */
export function linkSignature(rules: readonly V6Rule[]): string {
  return rules
    .map((r) => r.when.on + '>' + r.then.map((e) => e.do + ':' + e.to.rel).sort().join('+'))
    .sort()
    .join(';');
}

/** Признаки любой хранимой игры (v1, v2, v4, v5, v6) или undefined, если версия неизвестна. */
export function featuresOf(game: unknown): Features | undefined {
  if (!game || typeof game !== 'object') return undefined;
  const g = game as Record<string, unknown>;
  switch (g.version) {
    case 1:
      return { controls: 'arcade', action: 'arcade-' + String(g.goal), links: 'arcade-' + String(g.law), goal: 'reach', map: 'arcade-' + String(g.theme) };
    case 2: {
      const props = Array.isArray(g.properties) ? [...(g.properties as string[])].sort().join('+') : '';
      return { controls: 'steps', action: 'mix-' + String(g.mode), links: props + '|' + String(g.law), goal: 'reach', map: 'grid5' };
    }
    case 4:
      return { controls: 'steps', action: 'act-' + String(g.act), links: 'act-' + String(g.act) + '|' + String(g.mode), goal: 'reach', map: 'grid5' };
    case 5: {
      const p = g.program as { rules?: { take: number[] }[] } | undefined;
      const shape = (p?.rules ?? []).map((r) => r.take.length).join('');
      return { controls: 'tap', action: 'cook', links: 'recipe-' + shape, goal: 'order', map: 'recipe' };
    }
    case 6: {
      const v = parseV6(game);
      if (!v) return undefined;
      // Главное действие — не способ передвижения: у дракона «летать» общее, различает игру «искать», «гоняться», «строить».
      const action = v.intent.actions.find((a) => a !== 'fly') ?? v.intent.actions[0];
      return { controls: v.controls.kind, action, links: linkSignature(v.rules), goal: v.goal.type, map: v.world.dim + '-' + v.world.w + 'x' + v.world.h };
    }
    default:
      return undefined;
  }
}

/** Сколько признаков различаются. */
export function featureDistance(a: Features, b: Features): number {
  return FEATURE_KEYS.filter((k) => a[k] !== b[k]).length;
}

/** «Другой вариант» засчитывается, если меняются минимум два игровых признака. */
export const isAnotherVariant = (a: Features, b: Features) => featureDistance(a, b) >= 2;

/** Описание механики в реестре: что ей нужно, с чем она конфликтует, как управляется, как проверяется, что можно править. */
export interface Mechanic {
  id: string;
  family: 'mix' | 'act' | 'core' | 'v6';
  title: string;
  needs: readonly string[];
  conflicts: readonly string[];
  controls: readonly Features['controls'][];
  check: 'solver' | 'certify-both-laws' | 'realtime-trajectory' | 'sandbox';
  edits: readonly string[];
}

/** Адаптеры прежних механик (только чтение) и механики v6. */
export function registry(): Mechanic[] {
  const mix = (Object.keys(MODE_TITLES) as Mode[]).map((m): Mechanic => ({
    id: 'mix-' + m, family: 'mix', title: MODE_TITLES[m][0], needs: ['hero', 'stars'], conflicts: [], controls: ['steps'],
    check: 'solver', edits: ['law', 'level'],
  }));
  const act = (Object.keys(ACT_INFO) as Act[]).map((a): Mechanic => ({
    id: 'act-' + a, family: 'act', title: ACT_INFO[a][0], needs: ['hero', ACT_INFO[a][2]], conflicts: [], controls: ['steps'],
    check: 'solver', edits: ['law', 'level'],
  }));
  const core: Mechanic = {
    id: 'core-recipe', family: 'core', title: 'Кафе: рецепты', needs: ['items', 'verbs'], conflicts: [], controls: ['tap'],
    check: 'certify-both-laws', edits: ['law', 'recipe', 'items'],
  };
  const v6: Mechanic[] = [
    {
      id: 'v6-cloud-garden', family: 'v6', title: 'Облачко и сад', needs: ['hero:water', 'soil'], conflicts: ['race', 'timer'],
      controls: ['drag-hold'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'lakes-help'),
    },
    {
      id: 'v6-cloud-city', family: 'v6', title: 'Город под облачком', needs: ['hero:water', 'soil'], conflicts: ['race', 'timer'],
      controls: ['drag-hold'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'houses-float'),
    },
    {
      id: 'v6-river', family: 'v6', title: 'Река в гору', needs: ['hero', 'mill'], conflicts: ['race', 'timer'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'rocks-erode'),
    },
    {
      id: 'v6-shy', family: 'v6', title: 'Застенчивые зверьки', needs: ['hero', 'burrow', 'tree'], conflicts: ['race', 'timer', 'chase'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'friends-share'),
    },
    {
      id: 'v6-detective', family: 'v6', title: 'Кто съел радугу', needs: ['hero', 'suspect', 'track'], conflicts: ['race', 'timer'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'confess'),
    },
    {
      id: 'v6-mail', family: 'v6', title: 'Почта между облаками', needs: ['hero', 'post', 'mailbox'], conflicts: ['race', 'timer'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'mail-relay'),
    },
    {
      id: 'v6-bees', family: 'v6', title: 'Пчёлы и сад', needs: ['hero', 'soil', 'hive'], conflicts: ['race', 'timer'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'bees-spread'),
    },
    {
      id: 'v6-claps', family: 'v6', title: 'Дорога из хлопков', needs: ['hero', 'note'], conflicts: ['race'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'claps-echo'),
    },
    {
      id: 'v6-elephant', family: 'v6', title: 'Мост для слона', needs: ['hero', 'span', 'pier', 'elephant'], conflicts: ['race', 'timer'],
      controls: ['tap'], check: 'realtime-trajectory', edits: Object.keys(CLOUD_EDITS).filter((k) => k === 'planks-bend'),
    },
  ];
  return [...mix, ...act, core, ...v6];
}

export type { GameV6 };
