import { icon, node } from './ui.ts';
import './starter-gallery.css';

import { STARTER_CARDS, type StarterCardId } from '../shared/v6/starter-card-list.ts';

const previews = {
  'night-lanterns': { id:'night-garden', renderer:'board', summary:'Зажги фонари для мотылька.' },
  'starfall-cafe': { id:'star-cafe', renderer:'walk', summary:'Проведи гостей в кафе и собери три звезды.' },
  'wind-mail': { id:'wind-mail', renderer:'turn', summary:'Собери пять писем и не попади в тучу.' },
  hedgehog: { id:'hedgehog-rescue', renderer:'walk', summary:'Собери светлячков и освободи ёжика.' },
  'cloud-trail': { id:'cloud-path', renderer:'world3d', summary:'Доберись до флажка над облаками.' },
} as const satisfies Record<StarterCardId,{id:string;renderer:string;summary:string}>;
export const starterCards = STARTER_CARDS.map(card => ({
  ...card, ...previews[card.id], edit:card.change,
}));
export type StarterCard = typeof starterCards[number];
export type StarterId = StarterCard['id'];

// A hint, never a request: preserve the child's text and normal edit validation.
export function starterEditHint(id: StarterId, field: HTMLInputElement | HTMLTextAreaElement) {
  const hint = starterCards.find(card => card.id === id)?.edit;
  if (hint) field.placeholder = hint;
}

type Launchers = {
  v6: boolean;
  choose: (choiceId: 'action:frozen-cafe') => void;
  flat: () => void;
  launch?: (card: StarterCard) => void;
  spaces?: boolean;
};

export function starterGallery({ v6, choose, flat, launch, spaces }: Launchers) {
  const panel = node('section', undefined, 'starter-gallery');
  const games = node('div', undefined, 'starter-grid');
  const previews = node('div', undefined, 'starter-grid starter-previews');
  function add(slug: string, title: string, summary: string, renderer: string, play?: () => void) {
    const card = node('button', undefined, 'starter-card');
    card.type = 'button';
    card.dataset.starter = slug;
    card.dataset.renderer = renderer;
    card.disabled = !play;
    const art = node('img');
    art.src = new URL(`./assets/starter-${slug}.svg`, import.meta.url).href;
    art.width = 264;
    art.height = 144;
    art.alt = '';
    art.draggable = false;
    const label = node('span', title, 'starter-title');
    if (play) {
      card.addEventListener('click', play);
      label.append(icon('play'));
    }
    const description = node('span', summary, 'starter-summary');
    description.id = 'starter-desc-' + slug;
    card.setAttribute('aria-label', title);
    card.setAttribute('aria-describedby', description.id + (play ? '' : ' starter-preview-note'));
    card.append(art, label, description);
    (play ? games : previews).append(card);
  }
  add('dragon-cafe', 'Кафе дракона', 'Развези мороженое по островам.', 'walk',
    v6 ? () => choose('action:frozen-cafe') : undefined);
  add('flat', 'Квартира великанов', 'Собери сахар на полках.', 'world3d', flat);
  for (const card of starterCards) {
    const play = v6 && (card.dimension !== '3d' || spaces) ? launch : undefined;
    add(card.id, card.title, card.summary, card.renderer, play ? () => play(card) : undefined);
  }
  panel.append(node('h2', 'Сыграй сразу'), games);
  if (previews.childElementCount) {
    const heading = node('h3', v6 ? 'В разработке' : 'Пока недоступны');
    heading.id = 'starter-preview-note';
    panel.append(heading, previews);
  }
  return panel;
}
