import type { Space } from '../shared/space.ts';
import type { SpaceInput } from './space-view-physics.ts';

const directions = new Map<string, readonly [number, number]>([
  ['ArrowUp', [0, -1]], ['KeyW', [0, -1]],
  ['ArrowDown', [0, 1]], ['KeyS', [0, 1]],
  ['ArrowLeft', [-1, 0]], ['KeyA', [-1, 0]],
  ['ArrowRight', [1, 0]], ['KeyD', [1, 0]],
]);

export function spaceControls(host: HTMLElement, move: Space['move'],doubleJump=false) {
  const controls = document.createElement('div');
  controls.className = 'space-movement';
  const stick = document.createElement('button');
  stick.type = 'button';
  stick.className = 'space-stick';
  stick.setAttribute('aria-label', 'Движение. Стрелки или WASD');
  const knob = document.createElement('span');
  stick.append(knob);
  const actions = document.createElement('div');
  actions.className = 'space-movement-actions';
  controls.append(stick, actions);
  host.append(controls);
  host.tabIndex = 0;
  host.setAttribute('aria-label', 'Игровой мир');
  const events = new AbortController();
  const options = { signal: events.signal };
  const pressed = new Set<string>();
  const held = { jump: false, boost: false };
  let pointer: number | undefined;
  let stickX = 0, stickZ = 0;

  function action(which: 'jump' | 'boost', text: string) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    actions.append(button);
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
      held[which] = true;
      if(which==='jump')pressed.add('jump-once');
    }, options);
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(event, () => { held[which] = false; }, options);
    }
    button.addEventListener('click', (event) => {
      if (!event.detail) pressed.add(which === 'jump' ? 'jump-once' : 'boost-once');
    }, options);
    return button;
  }

  action('jump', move === 'fly' || move === 'swim' ? 'Вверх' : doubleJump?'Прыжок ×2':'Прыжок');
  action('boost', move === 'walk' ? 'Бег' : 'Быстрее');

  function changeStick(event: PointerEvent) {
    const bounds = stick.getBoundingClientRect();
    const dx = (event.clientX - bounds.left - bounds.width / 2) / 24;
    const dz = (event.clientY - bounds.top - bounds.height / 2) / 24;
    const length = Math.max(1, Math.hypot(dx, dz));
    stickX = dx / length;
    stickZ = dz / length;
    knob.style.transform = `translate(${stickX * 24}px, ${stickZ * 24}px)`;
  }

  function release() {
    pointer = undefined;
    stickX = stickZ = 0;
    knob.style.transform = '';
  }

  function clear() {
    pressed.clear();
    held.jump = held.boost = false;
    release();
  }

  stick.addEventListener('pointerdown', (event) => {
    if (pointer !== undefined || event.button !== 0) return;
    stick.focus({ preventScroll: true });
    pointer = event.pointerId;
    stick.setPointerCapture(pointer);
    changeStick(event);
  }, options);
  stick.addEventListener('pointermove', (event) => {
    if (event.pointerId === pointer) changeStick(event);
  }, options);
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    stick.addEventListener(event, (input) => {
      if (input.pointerId === pointer) release();
    }, options);
  }
  host.addEventListener('pointerdown', (event) => {
    if (event.target instanceof HTMLCanvasElement) host.focus({ preventScroll: true });
  }, options);
  host.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return;
    if (!directions.has(event.code) && !['Space','ShiftLeft','ShiftRight'].includes(event.code)) return;
    event.preventDefault();
    if(event.code==='Space'&&!event.repeat)pressed.add('jump-once');
    pressed.add(event.code);
  }, options);
  window.addEventListener('keyup', (event) => pressed.delete(event.code), options);
  window.addEventListener('blur', clear, options);
  host.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !host.contains(event.relatedTarget)) clear();
  }, options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
  }, options);

  return {
    read(): SpaceInput {
      let x = stickX, z = stickZ;
      for (const code of pressed) {
        const direction = directions.get(code);
        if (direction) {
          x += direction[0];
          z += direction[1];
        }
      }
      const length = Math.max(1, Math.hypot(x, z));
      return {
        x: x / length,
        z: z / length,
        jump: pressed.delete('jump-once') || held.jump || pressed.has('Space'),
        boost: pressed.delete('boost-once') || held.boost || pressed.has('ShiftLeft') || pressed.has('ShiftRight'),
      };
    },
    dispose() {
      events.abort();
      host.removeAttribute('tabindex');
      host.removeAttribute('aria-label');
      controls.remove();
    },
  };
}
