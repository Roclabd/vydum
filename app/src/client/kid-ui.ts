import { robotProgramCard } from '../shared/robot-intent.ts';
import { button, node } from './ui.ts';

// Вариант сохраняется в этой вкладке при переходе из формы в игру.
export function kidUiEnabled() {
  if (typeof location === 'undefined') return true;
  const choice = new URLSearchParams(location.search).get('kidui');
  try {
    if (choice === 'on' || choice === 'off') sessionStorage.setItem('vydum.kidui', choice);
    return (choice === 'on' || choice === 'off' ? choice : sessionStorage.getItem('vydum.kidui')) !== 'off';
  } catch {
    return choice !== 'off';
  }
}

const starters = [
  { art: 'cafe', title: 'Кафе дракона', text: 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.' },
  { art: 'robot', title: 'Почтовый робот', text: robotProgramCard },
  { art: 'flock', title: 'Стадо овечек', text: 'Хочу загнать овечек в загон' },
];

export function ideaStarters(fill: (text: string) => void) {
  const list = node('div', undefined, 'kid-starters');
  for (const { art, title, text } of starters) {
    const card = button(title, 'kid-starter', () => fill(text));
    const frame = node('span', undefined, 'kid-starter-art');
    frame.dataset.art = art;
    frame.setAttribute('aria-hidden', 'true');
    frame.append(node('span', undefined, art === 'flock' ? 'kid-sheep' : ''));
    card.prepend(frame);
    list.append(card);
  }
  return list;
}
