export function node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

const paths = {
  star: '<path d="M12 1.8 14.8 9l7.5 3-7.5 3-2.8 7.2L9.2 15l-7.5-3 7.5-3L12 1.8Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  album: '<path d="M4.5 8h15a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-9A1.5 1.5 0 0 1 4.5 8ZM6 4h12m-8 9h4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  mic: '<rect x="9" y="2.6" width="6" height="12" rx="3"/><path d="M5 10.5v1a7 7 0 0 0 14 0v-1M12 18.5V22m-3 0h6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  play: '<path d="m8 4 13 8-13 8V4Z" fill="currentColor" stroke="none"/>',
  volume: '<path d="M11 5 5.5 9H3v6h2.5l5.5 4V5ZM15 9a4 4 0 0 1 0 6m2.8-8.8a8 8 0 0 1 0 11.6"/>',
  mute: '<path d="M11 5 5.5 9H3v6h2.5l5.5 4V5Zm5 4 5 6m0-6-5 6"/>',
  reset: '<path d="M3 11a9 9 0 1 1 2.5 7m-2.5-7V5m0 6h6"/>',
  edit: '<path d="m4 16-.8 4.8 4.8-.8L20 8l-4-4L4 16Zm10-10 4 4"/>',
  link: '<path d="m10 14 4-4m-6 7-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 6a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1"/>',
  launch: '<path d="m21 3-7.2 18-3.7-7.1L3 10.2 21 3ZM10 14l5-5"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  drop: '<path d="M12 2c2.4 4 7 8.3 7 12.5a7 7 0 1 1-14 0C5 10.3 9.6 6 12 2Z"/>',
  flag: '<path d="M5 21V4m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  trophy: '<path d="M7 3h10v8a5 5 0 0 1-10 0V3Zm0 3H3v3a5 5 0 0 0 4 5m10-8h4v3a5 5 0 0 1-4 5m-5 2v5m-4 0h8"/>',
  hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v3-1a1.5 1.5 0 0 1 3 0v1a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7c-3 0-4.5-1.4-6-3.5L4 14a1.7 1.7 0 0 1 2.6-2L8 13Z"/>',
};
export type Icon = keyof typeof paths;

export function icon(name: Icon, className = '') {
  const wrapper = node('span', undefined, 'icon ' + className);
  wrapper.setAttribute('aria-hidden', 'true');
  wrapper.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
  return wrapper;
}

export function button(label: string, style: string, action?: (button: HTMLButtonElement) => void, glyph?: Icon) {
  const element = node('button', undefined, 'button ' + style);
  element.type = action ? 'button' : 'submit';
  if (glyph) element.append(icon(glyph));
  element.append(node('span', label));
  if (action) element.addEventListener('click', () => action(element));
  return element;
}

export function link(label: string, href: string, className = '', glyph?: Icon) {
  const element = node('a', undefined, className);
  element.href = href;
  if (glyph) element.append(icon(glyph));
  element.append(node('span', label));
  return element;
}

const spark = '<path d="M0-12 3.5-3.5 12 0 3.5 3.5 0 12-3.5 3.5-12 0-3.5-3.5Z"/>';
const cat = '<path d="M88 173c-32 19-59 8-62-13-3-18 17-28 15-46-2-9-13-8-18-1-12 7-17-7-8-21 17-21 44-14 48 9 5 21-12 30-10 44 2 9 10 14 26 9l9 19Z" fill="#22232e"/><path d="m64 176 16-39 17-12 77-11 45 41c3 7-12 15-25 13l-20-10-17 2 2 15c-5 12-22 12-30 4l-3-13-22 1-18 14Z" fill="#22232e"/><path d="M80 106 79 53l33 20 12-39 28 31 30-37 18 49c22 8 29 24 26 43-7 28-33 42-69 41-41-1-74-22-77-55Z" fill="#22232e"/><path d="M106 113c-1-13 10-25 20-25 13 0 20 11 22 20-9 10-32 14-42 5Zm57-10c-1-16 7-27 21-27 11 0 20 10 23 19-6 10-30 17-44 8Z" fill="#fff5da"/><path d="m126 91 12-1 2 17-11 2Zm60-12 10-1 3 16-10 3Z" fill="#22232e"/><path d="m148 117 17-4-7 11Z" fill="#ff8e72"/><path d="M143 131c12-1 24-4 34-9-1 25-18 32-34 9Z" fill="#fff5da"/><path d="m77 117-15-3m16 13-16 1m159-26 16-8m-14 18 19-3M142 163l3 9m11-12 3 8m40-10 3 6" fill="none" stroke="#22232e" stroke-width="4" stroke-linecap="round"/>';
const pizza = '<path d="m48 167 177-20-154 89C61 221 52 193 48 167Z" fill="#ffdb4c"/><path d="M39 167c4-5 13-7 19-2 1 23 11 47 20 67-4 7-11 11-17 9-12-19-20-44-22-74Z" fill="#f78061"/><path d="M83 183c5-11 19-13 24-4 6 11-4 21-14 21-10 0-13-9-10-17Zm41 15c4-10 19-17 23-10 7 10-3 20-12 21-10 3-15-3-11-11Zm27-27c4-8 19-13 23-6 4 7-6 14-14 16-7 2-13-3-9-10Z" fill="#e9624f"/>';
const drop = '<path d="M138 46c10 35 59 56 60 103a54 50 0 0 1-108 0c0-38 34-65 48-103Z" fill="#1e50d6"/><path d="M127 77c-14 24-29 48-23 67 5 10 15-1 16-12 1-12 5-28 12-49 2-7-3-9-5-6Z" fill="#9adfff"/><path d="M132 141v5m30-13v5" stroke="#fef3db" stroke-width="7" stroke-linecap="round"/><path d="M140 153c7 5 13 3 17-2" fill="none" stroke="#fef3db" stroke-linecap="round" stroke-width="4"/><path d="M124 170c5 7 15 13 24 14m11-1c11-2 18-8 22-13" fill="none" stroke="#163794" stroke-linecap="round" stroke-width="3"/>';
const flower = '<path d="M229 208c-5-17-1-32 6-44m-5 29c7-8 15-12 24-11-4 10-12 14-23 15m-1 5c-1-12-7-17-17-19 0 10 6 17 17 19" fill="#607553" stroke="#607553" stroke-width="3"/><path d="M237 164c-21 8-20-10-10-12-15-15 1-23 10-13 5-15 19-5 14 5 17 0 14 14 2 16 6 11-13 18-16 4Z" fill="#fa775b"/><circle cx="239" cy="153" r="6" fill="#ffe064"/>';

export type Picture = 'hero' | 'wake' | 'quiet' | 'flower';

export function picture(type: Picture, className = '') {
  const wrapper = node('div', undefined, 'paper-picture ' + className);
  wrapper.setAttribute('aria-hidden', 'true');
  if (type === 'hero') {
    wrapper.innerHTML = '<svg viewBox="0 0 470 320" fill="none" preserveAspectRatio="xMidYMid meet"><path d="m83 34 343-16 21 251-358 29-19-75Z" fill="#112d97" opacity=".56"/><path d="M63 40 410 14l23 260-347 24-27-144Z" fill="#bee8f8"/><path d="M63 40 410 14l2 21L69 63Z" fill="#edf8fa" opacity=".58"/><path d="M91 263c24-22 27-43 50-37 7-20 23-21 31-4 13-3 25 4 29 14L91 263Zm182-73c-3-13 13-21 23-18 4-20 29-24 38-5 18-5 32 1 36 13Z" fill="#e3f5ff"/><path d="M323 62c47-23 92 25 61 63-14 17-40 24-58 11 29-4 40-55-3-74Z" fill="#ffda50"/><path d="M118 258C129 217 239 138 322 113" stroke="#1b2855" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="4 10"/><path d="m80 285 34-49 72 5 38 38Z" fill="#3155be"/><path d="m142 263 18-1 1 15-18 1Z" fill="#ffdc50"/><path d="m127 29 98-5 2 21-100 5Z" fill="#fcd46a" opacity=".95"/><path d="m355 271 68-7 3 21-67 6Z" fill="#fe9a7e" opacity=".97"/><g class="picture-fly" transform="translate(88 36) rotate(-5 140 140) scale(1.05)">' + pizza + cat + '</g><g fill="#fff5d8" class="picture-sparks"><use href="#unused" visibility="hidden"/><g transform="translate(435 71)">' + spark + '</g><g transform="translate(45 206) scale(.8)">' + spark + '</g><g transform="translate(286 254) scale(.6)">' + spark + '</g></g><path d="M300 174c8-1 17-1 25 1m-15-12 2 23m-216-91 14 7m-3-12-7 17" stroke="#f58066" stroke-width="3" stroke-linecap="round"/></svg>';
    return wrapper;
  }
  const isDrop = type === 'flower';
  const night = type === 'quiet';
  const backdrop = isDrop ? '#ffe19b' : night ? '#304783' : '#cbeefa';
  const lower = isDrop ? '#f5bc74' : night ? '#233562' : '#8ac9ef';
  const pictureContents = isDrop
    ? '<circle cx="232" cy="54" r="27" fill="#ff9b60"/><path d="M0 180Q64 104 138 171Q216 148 280 183v41H0Z" fill="' + lower + '"/><path d="m0 200 47-5 34 13 74-11 66 8 59-16v35H0Z" fill="#f0a66f"/><g transform="translate(20 -8)">' + drop + '</g>' + flower
    : '<path d="M0 209Q68 145 146 182Q213 148 280 178v46H0Z" fill="' + lower + '"/><path d="m187 187 34-30 47 21v46h-81Z" fill="#2045ae"/><path d="m218 185 12-1v15l-12 1Z" fill="#ffde6e"/><path d="M216 36c40-10 51 35 24 51-11 6-25 5-34-2 23-2 26-35 10-49Z" fill="#ffdc59"/><path d="M47 196c21-26 47-48 65-62m63-31 31-19" stroke="' + (night ? '#dceaff' : '#426aab') + '" stroke-width="3" stroke-linecap="round" stroke-dasharray="3 7"/><g transform="translate(7 5) scale(.84) rotate(-6 135 130)">' + pizza + cat + '</g>';
  wrapper.innerHTML = '<svg viewBox="0 0 280 218" preserveAspectRatio="xMidYMid slice" fill="none"><path fill="' + backdrop + '" d="M0 0h280v218H0z"/><path d="m30 30 10-8m-5-2 1 15M250 115l11-6m-7-1 4 13M148 33l8-5m-6-3 4 12" stroke="' + (night ? '#fff1be' : '#fff5dd') + '" stroke-width="4" stroke-linecap="round"/>' + pictureContents + '</svg>';
  return wrapper;
}
