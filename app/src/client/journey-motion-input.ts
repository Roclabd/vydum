import './journey-motion.css';

const keyDirections = new Map<string, readonly [number, number]>([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, 1]],
  ['ArrowDown', [0, -1]],
  ['KeyA', [-1, 0]],
  ['KeyD', [1, 0]],
  ['KeyW', [0, 1]],
  ['KeyS', [0, -1]],
]);

export function journeyMotionInput(host: HTMLElement, onInput: () => void) {
  const control = document.createElement('button');
  const knob = document.createElement('span');
  control.type = 'button';
  control.className = 'route-stick';
  control.setAttribute('aria-label', 'Джойстик движения. Стрелки или WASD');
  control.append(knob);
  knob.className = 'route-stick-knob';
  host.append(control);
  const keys = new Set<string>();
  let enabled = true;
  let activePointer: number | undefined;
  let stick = { x: 0, y: 0 };
  const events = new AbortController();
  const options = { signal: events.signal };

  function movePointer(event: PointerEvent) {
    const bounds = control.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) / 20;
    const y = (bounds.top + bounds.height / 2 - event.clientY) / 20;
    const radius = Math.max(1, Math.hypot(x, y));
    stick = { x: x / radius, y: y / radius };
    knob.style.transform = `translate(${stick.x * 20}px, ${-stick.y * 20}px)`;
    onInput();
  }

  function releasePointer() {
    const id = activePointer;
    activePointer = undefined;
    if (id !== undefined && control.hasPointerCapture(id)) control.releasePointerCapture(id);
    stick = { x: 0, y: 0 };
    knob.style.transform = '';
  }

  function clear() {
    keys.clear();
    releasePointer();
  }

  control.addEventListener('pointerdown', (event) => {
    if (!enabled || activePointer !== undefined || event.button !== 0) return;
    control.focus({ preventScroll: true });
    activePointer = event.pointerId;
    control.setPointerCapture(event.pointerId);
    movePointer(event);
  }, options);
  control.addEventListener('pointermove', (event) => {
    if (event.pointerId === activePointer) movePointer(event);
  }, options);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    control.addEventListener(type, (event) => {
      if (event.pointerId === activePointer) releasePointer();
    }, options);
  }
  host.addEventListener('keydown', (event) => {
    if (!enabled || event.altKey || event.ctrlKey || event.metaKey || !keyDirections.has(event.code)) return;
    event.preventDefault();
    keys.add(event.code);
    onInput();
  }, options);
  window.addEventListener('keyup', (event) => keys.delete(event.code), options);
  window.addEventListener('blur', clear, options);
  host.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node) || !host.contains(event.relatedTarget)) clear();
  }, options);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear();
  }, options);

  return {
    direction() {
      let { x, y } = stick;
      for (const key of keys) {
        const [dx, dy] = keyDirections.get(key)!;
        x += dx;
        y += dy;
      }
      const radius = Math.max(1, Math.hypot(x, y));
      return { x: x / radius, y: y / radius };
    },
    clear,
    setEnabled(value: boolean) {
      enabled = value;
      control.hidden = !value;
      if (!value) clear();
    },
    dispose() {
      clear();
      events.abort();
      control.remove();
    },
  };
}
