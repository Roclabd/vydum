import { node } from './ui.ts';

export function brandImage(wordmark = false, alt = '') {
  const img = node('img', undefined, wordmark ? 'vydum-wordmark' : 'vydum-mark');
  img.src = wordmark ? '/assets/vydum-logo-v1.svg' : '/assets/vydum-mark-v1.svg';
  img.alt = alt;
  img.width = wordmark ? 230 : 32;
  img.height = wordmark ? 83 : 32;
  return img;
}

import './brand.css';
