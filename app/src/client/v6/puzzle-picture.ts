import type { Puzzle } from '../../shared/mechanics/puzzles.ts';

type Frame = readonly number[];
type Picture = { element: HTMLElement; update(frame: Frame | undefined, won: boolean): void };

// Разметка постоянная: слова ребёнка сюда не попадают. Состояние меняет только атрибуты.
const cloudArt = '<path d="M-34 14a17 17 0 0 1 3-33 24 24 0 0 1 45-7 19 19 0 0 1 20 40Z" fill="#fff" stroke="#16335e" stroke-width="3"/>' +
  '<circle cx="-9" cy="-4" r="2.6" fill="#16335e"/><circle cx="9" cy="-4" r="2.6" fill="#16335e"/><path d="M-5 3q5 5 10 0" fill="none" stroke="#16335e" stroke-width="2.4" stroke-linecap="round"/>';
const catArt = '<path d="M17 4q16 2 11-15" fill="none" stroke="#ee8a2e" stroke-width="6" stroke-linecap="round"/><ellipse cy="6" rx="18" ry="14" fill="#f59b3a"/>' +
  '<path d="M-17-16-15-36-4-28H4L15-36 17-16a17 14 0 0 1-34 0Z" fill="#f9ad55" stroke="#16335e" stroke-width="2.4" stroke-linejoin="round"/>' +
  '<circle cx="-6" cy="-17" r="2.4" fill="#16335e"/><circle cx="6" cy="-17" r="2.4" fill="#16335e"/><path d="M-4-10q4 4 8 0" fill="none" stroke="#16335e" stroke-width="2" stroke-linecap="round"/>';
const sunArt = '<circle r="12" fill="#ffcf3f"/><path d="M0-21v5M0 16v5M-21 0h5M16 0h5M-15-15l4 4M11 11l4 4M-15 15l4-4M11-11l4-4" stroke="#ffcf3f" stroke-width="4" stroke-linecap="round"/>';
const treeArt = '<path d="M0 6v92" stroke="#8a5a36" stroke-width="8"/><circle cx="-11" cy="1" r="13" fill="#2f8a5b"/><circle cx="11" cy="1" r="13" fill="#2f8a5b"/><circle cy="-9" r="15" fill="#3da66d"/>';
const drops = '<g class="pic-rain"><path d="M-16 0v12M0 6v12M16 0v12" stroke="#4db5ff" stroke-width="5" stroke-linecap="round"/></g>';
const flower = (color: string) => '<path d="M0 34V8" stroke="#2f8a5b" stroke-width="5" stroke-linecap="round"/>' +
  `<g class="pic-bloom"><g fill="${color}"><circle cy="-10" r="9"/><circle cx="10" cy="-2" r="9"/><circle cx="6" cy="9" r="9"/><circle cx="-6" cy="9" r="9"/><circle cx="-10" cy="-2" r="9"/></g><circle r="6" fill="#fff3b8"/></g>`;
const at = (x: number, y: number, body: string, name = '') => `<g transform="translate(${x} ${y})"><g${name && ` class="${name}"`}>${body}</g></g>`;
const places = [55, 160, 265];

function canvas(body: string, kind: string) {
  const element = document.createElement('div');
  element.className = 'turn-picture ' + kind;
  element.setAttribute('aria-hidden', 'true');
  element.innerHTML = `<svg viewBox="0 0 320 200" focusable="false">${body}</svg>`;
  const all = (name: string) => [...element.querySelectorAll<SVGElement>('.' + name)];
  const shift = (name: string, x: number) => { all(name)[0].style.transform = `translateX(${x}px)`; };
  return { element, all, shift };
}

function replay(element: Element, name: string) {
  element.classList.remove(name);
  void element.getBoundingClientRect();
  element.classList.add(name);
}

function paint(): Picture {
  const tiles = [0, 1, 2, 3].map(i => {
    const shaded = i % 2 === 0;
    return at(43 + i * 78, 28, shaded ? treeArt : sunArt) +
      (shaded ? '' : `<path d="M${33 + i * 78} 52h20l14 72h-48Z" fill="#ffe27a" opacity=".45"/>`) +
      `<g class="pic-tile"><rect x="${9 + i * 78}" y="124" width="68" height="60" rx="11" fill="${shaded ? '#7f93b8' : '#ffe9a6'}" stroke="#16335e" stroke-width="3"/>` +
      `<g class="pic-paint"><rect x="${13 + i * 78}" y="128" width="60" height="52" rx="8" fill="#ff6f91"/>` +
      `<path d="m${30 + i * 78} 154 9 9 17-19" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></g></g>`;
  }).join('');
  const view = canvas('<rect width="320" height="200" fill="#bfe6f5"/><path d="M0 112h320v88H0Z" fill="#8ccf8f"/>' + tiles + at(43, 106, catArt, 'pic-hero'), 'pic-zone');
  return { element: view.element, update(frame) {
    const [cat, painted, refused] = frame ?? [0, 0, 0];
    view.shift('pic-hero', cat * 78);
    view.all('pic-tile').forEach((el, i) => el.classList.toggle('on', !!(painted & 1 << i)));
    if (refused) replay(view.element, 'refused'); else view.element.classList.remove('refused');
  } };
}

function rainScene(body: string, onFrame: (view: ReturnType<typeof canvas>, frame: Frame) => void, wetness: (frame: Frame) => number): Picture {
  const view = canvas('<rect width="320" height="200" fill="#a9d8f0"/><path d="M0 160h320v40H0Z" fill="#8ccf8f"/>' + body +
    at(places[0], 40, cloudArt + at(0, 26, drops), 'pic-hero'), 'pic-zone');
  let before = 0;
  return { element: view.element, update(frame) {
    const state = frame ?? [0, 0, 0, 0];
    view.shift('pic-hero', state[0] * 105);
    onFrame(view, state);
    const now = wetness(state);
    if (now > before) replay(view.element, 'raining'); else view.element.classList.remove('raining');
    before = now;
  } };
}

function lamp(threshold: number): Picture {
  const counter = Array.from({ length: threshold }, (_, i) =>
    `<path class="pic-drop" d="M${188 + i * 18} 112q9 12 0 17-9-5 0-17Z" stroke="#16335e" stroke-width="2"/>`).join('');
  return rainScene(
    '<path d="M20 168h70v15H20Z" fill="#8a5a36"/>' + at(places[0], 132, flower('#ff85b3'), 'pic-bed') +
    '<circle class="pic-glow" cx="160" cy="118" r="44" fill="#ffe27a"/><path d="M160 136v44M146 182h28" stroke="#16335e" stroke-width="7" stroke-linecap="round"/>' +
    '<path class="pic-lamp" d="M145 100h30l-5 36h-20Z" stroke="#16335e" stroke-width="4" stroke-linejoin="round"/><path d="M142 99 160 84l18 15Z" fill="#16335e"/>' + counter +
    '<path d="M228 170h74l8 22h-90Z" fill="#e4cfa6"/><ellipse class="pic-puddle" cx="265" cy="181" rx="27" ry="7" fill="#4db5ff"/>',
    (view, [, hits, wet]) => {
      view.element.classList.toggle('lamp-off', hits >= threshold);
      view.all('pic-drop').forEach((el, i) => el.classList.toggle('on', i < hits));
      view.all('pic-bed')[0].classList.toggle('on', !!(wet & 1));
      view.all('pic-puddle')[0].classList.toggle('on', !!(wet & 4));
    }, ([, hits, wet]) => hits * 8 + wet);
}

function flowers(): Picture {
  const bee = '<ellipse rx="11" ry="8" fill="#ffcf3f" stroke="#16335e" stroke-width="2.4"/><path d="M-3-8V8M4-7V7" stroke="#16335e" stroke-width="3"/><ellipse cx="-2" cy="-11" rx="7" ry="5" fill="#fff" stroke="#16335e" stroke-width="1.6"/>';
  return rainScene(at(places[0], 138, flower('#4d7dff'), 'pic-bed') + at(148, 122, bee) + at(174, 142, bee) + at(places[2], 138, flower('#ffc21f'), 'pic-bed'),
    (view, [, watered]) => view.all('pic-bed').forEach((el, i) => el.classList.toggle('on', !!(watered & (i ? 4 : 1)))),
    ([, watered]) => watered);
}

function mirrors(move: (button: number) => void): Picture {
  const spots = [[50, 44], [200, 44], [200, 152]];
  const view = canvas('<rect width="320" height="200" fill="#193b80"/><path d="M0 178h320v22H0Z" fill="#2d719f"/>' +
    '<polyline class="pic-beam" fill="none" stroke="#ffe27a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' + at(50, 178, sunArt) +
    '<circle class="pic-glow" cx="290" cy="146" r="34" fill="#ffe27a"/><path d="M279 182 283 138h16l4 44Z" fill="#fff" stroke="#16335e" stroke-width="2"/><path d="M281 160h20l2 12h-23Z" fill="#ff6f61"/><path d="M280 138v-13h22v13Z" fill="#ffe9a6" stroke="#16335e" stroke-width="2"/><path d="m277 125 14-12 14 12Z" fill="#ff6f61"/>' +
    spots.map(([x, y], i) => `<g class="pic-mirror" transform="translate(${x} ${y})"><circle r="25" fill="#fff" opacity=".14"/><g class="pic-glass"><path d="M-21 0h42" stroke="#16335e" stroke-width="13" stroke-linecap="round"/><path d="M-21 0h42" stroke="#bdf1ff" stroke-width="7" stroke-linecap="round"/></g>` +
      `<circle cx="22" cy="-20" r="10" fill="#fffdf6"/><text x="22" y="-15.5" text-anchor="middle" font-size="13" font-weight="700" fill="#193989">${i + 1}</text></g>`).join(''), 'pic-mirrors');
  view.all('pic-mirror').forEach((el, i) => el.addEventListener('click', () => move(i)));
  return { element: view.element, update(frame, won) {
    const m = won ? 6 : frame?.[0] ?? 0;
    view.all('pic-glass').forEach((el, i) => { el.style.transform = `rotate(${m & 1 << i ? 45 : -45}deg)`; });
    // Луч отражается по тем же положениям зеркал, что проверяет сцена.
    const path = ['50,166', '50,44'];
    if (m & 1) path.push('4,44');
    else {
      path.push('200,44');
      if (!(m & 2)) path.push('200,4');
      else path.push('200,152', m & 4 ? '280,152' : '84,152');
    }
    view.all('pic-beam')[0].setAttribute('points', path.join(' '));
    view.element.classList.toggle('arrived', m === 6);
  } };
}

export function puzzlePicture(puzzle: Puzzle, move: (button: number) => void): Picture | undefined {
  switch (puzzle.id) {
    case 'turn-zone-shade-paint': case 'turn-zone-sun-paint': return paint();
    case 'turn-zone-rain-lamp': return lamp(1);
    case 'turn-zone-rain-lamp2': return lamp(2);
    case 'turn-zone-rain-flowers': case 'turn-zone-rain-blue': return flowers();
    case 'turn-mirrors': return mirrors(move);
  }
}
