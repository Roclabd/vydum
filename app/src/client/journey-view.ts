import * as T from 'three';
import type { World3, Node3 } from '../shared/v6/world3d-gen/contract.ts';
import type { Journey } from '../shared/journey.ts';
import { createJourneyMotion, type MotionPassage } from './journey-motion.ts';
import { journeyMotionInput } from './journey-motion-input.ts';

export function drawWorld(host: HTMLElement, w: World3, go: (id: string) => void, onFallback?: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const canvas = renderer.domElement;
  host.replaceChildren(canvas);
  host.tabIndex = 0;
  host.setAttribute('aria-label', 'Карта');
  canvas.onpointerdown = () => host.focus({ preventScroll: true });
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  const ocean = w.theme === 'dive',
    fire = w.theme === 'volcano';
  scene.background = new T.Color(ocean ? 0x08305c : fire ? 0x352457 : 0x155660);
  const sun = new T.DirectionalLight(0xfff3ce, 2.1);
  sun.position.set(-15, 25, 10);
  scene.add(sun, new T.HemisphereLight(0xffffff, 0x9b98de, 1.85));
  const geo = new Map<string, T.BufferGeometry>(),
    materials = new Map<number, T.MeshStandardMaterial>();
  function shape(type: string) {
    if (!geo.has(type))
      geo.set(
        type,
        type === 'cone'
          ? new T.ConeGeometry(1, 1, 8)
          : type === 'ball'
            ? new T.IcosahedronGeometry(1, 1)
            : type === 'ring'
              ? new T.TorusGeometry(1, 0.068, 6, 36)
              : type === 'box'
                ? new T.BoxGeometry(1, 1, 1)
                : new T.CylinderGeometry(1, type === 'rock' ? 0.44 : 1, 1, 9)
      );
    return geo.get(type)!;
  }
  function material(c: number) {
    if (!materials.has(c)) materials.set(c, new T.MeshStandardMaterial({ color: c, flatShading: true }));
    return materials.get(c)!;
  }
  function part(group: T.Object3D, type: string, color: number, p: number[], s: number[]) {
    const m = new T.Mesh(shape(type), material(color));
    m.position.fromArray(p);
    m.scale.fromArray(s);
    group.add(m);
    return m;
  }
  const pos = (n: Node3) => new T.Vector3(n.x, n.y * 0.48, n.z);
  // Spread out the relief on the screen while retaining gameplay coordinates.
  const points = new Map(w.nodes.map((n) => [n.id, pos(n)]));
  const tags = new Map<string, HTMLButtonElement>();
  const flags = new Map<string, T.Group>();
  const root = new T.Group();
  scene.add(root);
  const depth = fire ? 0x582953 : ocean ? 0x165285 : 0x257473;
  for (let i = 0; i < 85; i++) {
    const a = i * 2.39996,
      r = 4 + Math.sqrt(i) * 8;
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    const size = 0.18 + (i % 5) * 0.085;
    part(
      root,
      'ball',
      i % 4 ? depth : fire ? 0xcf6458 : ocean ? 0x4382a8 : 0x479388,
      [x, -17, z],
      [size * 1.6, size * 0.4, size]
    );
  }

  for (const n of w.nodes) {
    const g = new T.Group();
    g.position.copy(pos(n));
    root.add(g);
    const radius = Math.min(
      3.9,
      ...w.nodes.filter((b) => b !== n).map((b) => Math.max(0.85, pos(b).distanceTo(pos(n)) * 0.4))
    );
    g.scale.setScalar(radius / 2);
    part(g, 'rock', fire ? 0x995471 : ocean ? 0x278ba7 : 0x44847b, [0, -1.2, 0], [2, 2.3, 2]);
    part(g, 'disk', fire ? 0xf38260 : ocean ? 0x66e1ce : 0x98d455, [0, 0.1, 0], [2.04, 0.42, 2.04]);
    const flag = new T.Group();
    g.add(flag);
    flags.set(n.id, flag);
    if (n.part === 'beacon') {
      part(flag, 'rock', 0xfff1c4, [0, 1.7, 0], [0.58, 3, 0.58]);
      part(flag, 'cone', 0xff3d34, [0, 3.8, 0], [1, 1.5, 1]);
    } else if (n.part === 'vent' || n.part === 'crater') {
      part(flag, 'cone', 0x673551, [0, 1, 0], [1.6, 2.8, 1.6]);
      part(flag, 'ball', 0xffd348, [0, 2, 0], [0.7, 0.5, 0.7]);
    } else if (n.part === 'cub' || n.part === 'calf-nest') {
      part(flag, 'ball', 0xffca55, [0, 1, 0], [1.15, 0.95, 0.88]);
      for (const side of [-1, 1]) {
        part(flag, 'ball', 0xffac48, [side * 0.8, 1.68, 0], [0.39, 0.4, 0.38]);
        part(flag, 'ball', 0x312954, [side * 0.4, 1.13, 0.77], [0.125, 0.16, 0.125]);
      }
    } else if (ocean) {
      for (const i of [-1, 0, 1])
        part(
          flag,
          'ball',
          n.part === 'air-pocket' ? 0xf0ffff : 0x3585c6,
          [i * 0.72, i * 0.55 + 1.4, 0],
          [0.46, 0.53, 0.46]
        );
    } else if (!fire) {
      for (const i of [-1, 1]) {
        part(flag, 'disk', 0x814741, [i * 0.75, 0.85, 0], [0.18, 1.4, 0.18]);
        part(
          flag,
          'cone',
          n.part === 'tickle' ? 0xff88bc : i < 0 ? 0x2a9973 : 0x4dc488,
          [i * 0.75, 1.95, 0],
          [0.93, i < 0 ? 2 : 3, 0.93]
        );
      }
    }
    if (n.part === 'tickle' || n.part === 'air-pocket' || n.part === 'crater' || n.part === 'beacon') {
      const halo = part(flag, 'ring', 0xffdd69, [0, 0.65, 0], [1.95, 1.95, 1.95]);
      halo.rotation.x = Math.PI / 2;
    }
    if (n.lot) {
      const plot = part(g, 'ring', 0xfaf0d0, [0, 0.35, 0], [1.64, 1.64, 1.64]);
      plot.rotation.x = Math.PI / 2;
    }
    if (w.houses?.includes(n.id)) {
      part(g, 'box', 0xffe0a7, [0, 1.4, 0], [2.2, 2.2, 1.8]);
      const roof = part(g, 'cone', 0xcc594b, [0, 2.95, 0], [1.85, 1.35, 1.85]);
      roof.rotation.y = Math.PI / 4;
      part(g, 'box', 0x583658, [0, 0.98, 0.91], [0.64, 1.35, 0.16]);
    }
    const tag = document.createElement('button');
    tag.type = 'button';
    tag.className = 'route-pin';
    tag.onclick = () => go(n.id);
    host.append(tag);
    tags.set(n.id, tag);
  }
  const lines = w.links.map((l) => {
    const a = points.get(l.a)!,
      b = points.get(l.b)!,
      v = b.clone().sub(a);
    const m = part(root, 'disk', 0x74afc3, a.clone().lerp(b, 0.5).toArray(), [0.18, v.length(), 0.18]);
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
    return m;
  });
  const avatar = new T.Group();
  root.add(avatar);
  const ring = part(avatar, 'ring', 0xffdb46, [0, 0.55, 0], [1.55, 1.55, 1.55]);
  ring.rotation.x = Math.PI / 2;
  const player = new T.Group();
  avatar.add(player);
  part(player, 'ball', 0xffdb46, [0, 1.7, 0], [1.02, 1.15, 1.02]);
  part(player, 'ball', 0xfff5c8, [0, 2.3, 0], [0.67, 0.67, 0.67]);
  const center = new T.Box3().setFromPoints([...points.values()]).getCenter(new T.Vector3());
  const motion = createJourneyMotion();
  let state: Journey | undefined;
  let destinations: string[] = [];
  let passages: MotionPassage[] = [];
  let angle = 0.27;
  let mode: 'free' | 'step' = 'free';
  let frame = 0;
  let lastFrame = 0;
  let speed = 16;
  const projected = new T.Vector3();
  const input = journeyMotionInput(host, requestMovement);

  function updatePassages() {
    const origin = state && points.get(state.at)!;
    if (!origin) return;
    passages = destinations.map((to) => {
      const end = points.get(to)!;
      projected.copy(end).sub(origin).transformDirection(camera.matrixWorldInverse);
      const length = Math.hypot(projected.x, projected.y);
      // A passage viewed end-on still has a control direction.
      const direction = length > 0.0001 ? { x: projected.x / length, y: projected.y / length } : { x: 0, y: 1 };
      return { to, direction, length: Math.max(2, origin.distanceTo(end)) };
    });
  }

  function updateAvatar() {
    if (!state) return;
    const origin = points.get(state.at)!;
    const position = motion.position;
    avatar.position.copy(origin);
    if ('passage' in position) {
      avatar.position.lerp(points.get(position.passage.to)!, position.progress);
    } else {
      const { x, y } = position.offset;
      avatar.position.x += Math.cos(angle) * x - Math.sin(angle) * y;
      avatar.position.z -= Math.sin(angle) * x + Math.cos(angle) * y;
    }
  }

  function stopMovement() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = 0;
  }

  function requestMovement() {
    if (!frame && state && mode === 'free') frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    const direction = input.direction();
    if (!direction.x && !direction.y) {
      lastFrame = 0;
      return;
    }
    const time = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
    lastFrame = now;
    const previous = state;
    const next = motion.advance(direction, speed * time, passages);
    if (next) go(next);
    if (state === previous) {
      updateAvatar();
      renderer.render(scene, camera);
    }
    requestMovement();
  }

  function contextLost(event: Event) {
    stopMovement();
    input.clear();
    if (onFallback) onFallback();
    else event.preventDefault();
  }
  canvas.addEventListener('webglcontextlost', contextLost);
  canvas.addEventListener('webglcontextrestored', redraw);

  function redraw() {
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.position.set(Math.sin(angle) * 90, 92, Math.cos(angle) * 90).add(center);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const corners = [...points.values()].map((v) => v.clone().applyMatrix4(camera.matrixWorldInverse));
    const span = Math.max(
      ...corners.map((v) => Math.max(Math.abs(v.y) + 6, ((Math.abs(v.x) + 5) * height) / width))
    );
    camera.top = span;
    camera.bottom = -span;
    camera.right = (span * width) / height;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    for (const [id, p] of points) {
      const v = p.clone().project(camera),
        tag = tags.get(id)!;
      tag.style.left = (v.x + 1) * 50 + '%';
      tag.style.top = (1 - v.y) * 50 + '%';
    }
    speed = Math.max(14, span * 0.65);
    updatePassages();
    updateAvatar();
    renderer.render(scene, camera);
  }
  const obs = new ResizeObserver(redraw);
  obs.observe(host);
  return {
    rotate() {
      angle += Math.PI / 4;
      redraw();
    },
    setMode(value: 'free' | 'step') {
      mode = value;
      if (mode === 'step') stopMovement();
      input.setEnabled(mode === 'free');
      motion.reset();
      player.visible = mode === 'free';
      redraw();
    },
    update(s: Journey, open: string[]) {
      if (s !== state) motion.reset();
      state = s;
      destinations = open;
      if (!open.length) {
        stopMovement();
        input.clear();
      }
      w.nodes.forEach((n, i) => {
        const tag = tags.get(n.id)!;
        tag.textContent = n.id === s.at ? 'Я' : String(i + 1);
        tag.setAttribute('aria-label', 'Участок ' + (i + 1));
        tag.disabled = !open.includes(n.id);
        tag.classList.toggle('here', n.id === s.at);
        flags.get(n.id)!.visible = !s.collected.includes(n.id) && !(s.escort && n.part === 'calf-nest');
      });
      lines.forEach((l, i) => {
        const link = w.links[i];
        l.visible = !link.when || link.when === (s.awake ? 'awake' : 'asleep');
        const to = link.a === s.at ? link.b : link.b === s.at ? link.a : '';
        l.material = material(open.includes(to) ? 0xffdb46 : to ? 0x8c6e8a : 0x82a6c9);
      });
      redraw();
    },
    dispose() {
      stopMovement();
      input.dispose();
      obs.disconnect();
      canvas.removeEventListener('webglcontextlost', contextLost);
      canvas.removeEventListener('webglcontextrestored', redraw);
      geo.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      host.removeAttribute('tabindex');
      host.removeAttribute('aria-label');
      host.replaceChildren();
    },
  };
}
