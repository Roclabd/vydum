import {shelfHeight} from '../shared/space.ts';
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Avatar, Kind, Progress, Space } from '../shared/space.ts';
import { palettes, spaceArt } from './space-view-art.ts';
import { groundHeight, lakeIndex } from './space-view-physics.ts';

export function itemHidden(kind: Kind, done: boolean) {
  return done && (kind === 'sugar' || kind === 'fish' || kind === 'icecream');
}

function random(seed: number) {
  let state = seed ^ 0x289823;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Merge static parts within each moving island, prop or atmosphere group.
// Groups retain their own transforms and can still be culled or hidden independently.
function batch(group: T.Group, owned: T.BufferGeometry[]) {
  const buckets = new Map<T.Material, T.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof T.Mesh) || Array.isArray(child.material)) continue;
    const meshes = buckets.get(child.material) ?? [];
    meshes.push(child);
    buckets.set(child.material, meshes);
  }
  for (const [material, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const transforms = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const geometry = mergeGeometries(transforms);
    transforms.forEach((value) => value.dispose());
    if (!geometry) continue;
    owned.push(geometry);
    group.remove(...meshes);
    group.add(new T.Mesh(geometry, material));
  }
}

export function spatialRenderer(world: Space, hero: Avatar, progress: Progress, lost: () => void) {
  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  const displayRatio = Math.min(devicePixelRatio, 1.4);
  let pixelRatio = displayRatio;
  let frameAverage = 1 / 60;
  let slowFrames = 0;
  let width = 1, height = 1;
  renderer.setPixelRatio(pixelRatio);
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 0.9;
  const art = spaceArt();
  const merged: T.BufferGeometry[] = [];
  const fadingMaterials = new Map<T.Material, T.Material>();
  const p = palettes[world.theme];
  const rand = random(world.seed);
  const scene = new T.Scene();
  const sky = world.night ? new T.Color(p.sky).lerp(new T.Color(0x151d45), 0.78) : new T.Color(p.sky);
  scene.background = sky;
  scene.fog = new T.Fog(world.night ? sky : p.haze, 35, 105);
  scene.add(new T.HemisphereLight(world.night ? 0xadc8ff : 0xfff6dc, 0x5d668e, world.night ? 1.6 : 1.75));
  const sunlight = new T.DirectionalLight(world.night ? 0xadc3ff : 0xffe4b9, world.night ? 1.3 : 2.5);
  sunlight.position.set(-26, 37, 18);
  scene.add(sunlight);

  const camera = new T.PerspectiveCamera(43, 1, 0.1, 180);
  const follow = new T.Vector3(hero.x, hero.y + 0.6, hero.z);
  const aim = new T.Vector3();
  const offset = new T.Vector3(0, 20, 21);
  const waterGeo = new T.PlaneGeometry(220, 220);
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = waterCanvas.height = 128;
  const paint = waterCanvas.getContext('2d')!;
  paint.fillStyle = '#d7e5ed';
  paint.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 40; i++) {
    const x = rand() * 128, z = rand() * 128;
    paint.strokeStyle = i % 3 ? '#ffffffb0' : '#7790ba65';
    paint.lineWidth = 1;
    paint.beginPath();
    paint.moveTo(x, z);
    paint.quadraticCurveTo(x + 5, z - 2, x + 9 + rand() * 13, z);
    paint.stroke();
  }
  const texture = new T.CanvasTexture(waterCanvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.repeat.set(14, 14);
  const waterMat = new T.MeshStandardMaterial({ color: p.water, map: texture, roughness: 0.86, metalness: 0.12 });
  const water = new T.Mesh(waterGeo, waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.26;
  scene.add(water);

  const lake = lakeIndex(world);
  const lands = world.lands.map((land, index) => {
    const root = new T.Group();
    scene.add(root);
    const r = land.r, z = r * land.stretch;
    const soil = Math.max(1.8, land.height * 0.65 + 1);
    const top = new T.Group(), ice = new T.Group();
    root.add(top, ice);
    if (index === lake) {
      art.piece(top, 'disc', 0x399dc6, 0, -0.08, 0, r, 0.16, z);
      art.piece(ice, 'disc', 0xc5f5ff, 0, -0.08, 0, r, 0.16, z);
      for (let i = 0; i < 9; i++) {
        const angle = i * 2.4;
        art.piece(ice, 'box', 0x8eccdc, Math.cos(angle) * r * .58, 0.015, Math.sin(angle) * z * .58, 1.5, 0.025, 0.07).rotation.y = angle;
      }
    } else {
      art.piece(top, 'rock', p.stone, 0, -soil / 2 - .2, 0, r * 0.99, soil, z * .99);
      art.piece(top, 'disc', p.rim, 0, -.29, 0, r * 1.012, .57, z * 1.012);
      art.piece(top, 'disc', p.top, 0, -.12, 0, r, .24, z);
      for (let i = 0; i < 11; i++) {
        const angle = i * 2.399 + index;
        const d = .57 + rand() * .31;
        const x = Math.cos(angle) * r * d, zz = Math.sin(angle) * z * d;
        const tint = i % 3 ? p.rim : p.accent;
        if (world.theme === 'reef' || world.theme === 'ice' || world.theme === 'volcano') {
          art.piece(top, 'gem', tint, x, .22, zz, .24, .46 + rand() * .42, .31).rotation.z = rand() - .5;
        } else if (world.theme === 'flat' || world.theme === 'market' || world.theme === 'orbit') {
          art.piece(top, 'box', tint, x, .015, zz, .36, .028, 1.05).rotation.y = angle;
        } else {
          art.piece(top, 'gem', tint, x, .15, zz, .19, .3, .23);
        }
      }
    }
    batch(top, merged);
    batch(ice, merged);
    return { root, top, ice, land, index };
  });

  const atmosphere = new T.Group();
  scene.add(atmosphere);
  const cloud = world.theme === 'cloud';
  const stellar = world.theme === 'orbit' || world.night;
  for (let i = 0; i < 30; i++) {
    const x = (rand() - 0.5) * 150, z = (rand() - 0.5) * 150;
    const y = rand() * 7 - 4;
    if (cloud) {
      art.piece(atmosphere, 'ball', 0xe1eff2, x, y * .16, z, 2 + rand() * 3, 1 + rand(), 1.7);
      art.piece(atmosphere, 'ball', 0xf3eee9, x + 2, y * .16 - .35, z, 2.9, 0.85, 1.7);
    } else if (stellar || world.theme === 'reef') {
      const radius = 0.06 + rand() * 0.14;
      art.piece(atmosphere, 'gem', p.accent, x, y + 3, z, radius, radius, radius, true);
    }
  }

  batch(atmosphere, merged);

  const groundMarks = (parent: T.Object3D, color: number) => {
    const marker = art.piece(parent, 'ring', color, 0, .09, 0, 1.05, 1.05, 1.05, true);
    marker.rotation.x = -Math.PI / 2;
    return marker;
  };
  const shadeCanvas = document.createElement('canvas');
  shadeCanvas.width = shadeCanvas.height = 64;
  const shadePaint = shadeCanvas.getContext('2d')!;
  const gradient = shadePaint.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(.55, '#fffb');
  gradient.addColorStop(1, '#fff0');
  shadePaint.fillStyle = gradient;
  shadePaint.fillRect(0, 0, 64, 64);
  const shadeTexture = new T.CanvasTexture(shadeCanvas);
  const markGeometry = new T.PlaneGeometry(2, 2);
  const markMaterial = new T.MeshBasicMaterial({ color: 0x242845, map: shadeTexture, transparent: true, opacity: .52, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  const shadow = (parent: T.Object3D, x: number, z: number) => {
    const spot = new T.Mesh(markGeometry, markMaterial);
    spot.rotation.x = -Math.PI / 2;
    spot.scale.set(x, z, 1);
    parent.add(spot);
    return spot;
  };
  const above = new T.MeshBasicMaterial({ color: 0xffe6a1, depthTest: false, depthWrite: false });
  const chevronGeo = new T.ConeGeometry(.19, .27, 4);
  const items = world.items.map((item) => {
    const root = new T.Group(), body = new T.Group(), expansion = new T.Group();
    scene.add(root);
    const lakeProp = item.kind === 'water' && item.land === lake;
    const wings = lakeProp ? [] : art.model(item.kind, body, p, world.glow, item.behavior==='still', !!world.cloudJump);
    root.add(body, expansion);
    const tall = item.kind === 'tower' || item.kind === 'house' || item.kind === 'cafe' || item.kind === 'shop' || item.kind === 'tree' || item.kind === 'shelf';
    if (!lakeProp && item.kind !== 'bridge' && item.kind !== 'water') {
      const shade = shadow(root, tall ? 2.21 : 1.04, tall ? 1.64 : .74);
      shade.position.set(tall ? .45 : .16, .025, tall ? -.37 : -.12);
    }
    if(item.kind==='sugar'&&world.doubleJump){
      const lift=shelfHeight(world,item)/item.scale;
      art.piece(body,'box',0x784856,0,-.17,0,2,.19,1.24);
      art.piece(body,'box',0xffda73,0,-.12,.6,2,.12,.08);
      art.piece(body,'box',0x97594e,0,-lift/2,-.55,.22,lift,.22);
    }
    const objective = groundMarks(root, p.accent);
    const complete = groundMarks(root, 0x86efb8);
    if (item.kind === 'cafe') {
      art.piece(expansion, 'box', p.stone, 1.14, 0.19, 1.88, 0.98, 0.38, 0.96);
      art.piece(expansion, 'disc', 0xffe0af, 1.14, 0.67, 1.88, 0.55, 0.12, 0.55);
      art.piece(expansion, 'disc', 0xffe7ac, 1.14, 1.46, 1.88, 0.095, 1.56, 0.095);
      art.piece(expansion, 'cone', p.accent, 1.14, 2.18, 1.88, 1.09, 0.57, 1.09);
    }
    let scale = item.scale;
    if(world.theme==='flat'&&item.behavior==='still')scale=Math.min(scale,1.32);
    if (world.theme === 'cloud' && tall) {
      scale = Math.min(scale, item.behavior === 'still' ? .78 : 1.05);
      body.scale.y = item.kind === 'tower' ? .56 : .79;
    }
    batch(body, merged);
    batch(expansion, merged);
    const occluders = [body, expansion].filter((group) => group.children.length && (tall || item.kind === 'ride')).map((group) => {
      const bounds = new T.Box3().setFromObject(group);
      const meshes: { mesh: T.Mesh; original: T.Material; faded: T.Material }[] = [];
      group.traverse((part) => {
        if (!(part instanceof T.Mesh) || Array.isArray(part.material)) return;
        const original: T.Material = part.material;
        let faded = fadingMaterials.get(original);
        if (!faded) {
          faded = original.clone();
          faded.transparent = true;
          faded.depthWrite = false;
          faded.opacity = .14;
          fadingMaterials.set(original, faded);
        }
        meshes.push({ mesh: part, original, faded });
      });
      return { group, bounds, meshes, animatedScale: group === expansion, hidden: false };
    });
    return { root, body, item, objective, complete, wings, expansion, lakeProp, scale, occluders };
  });

  const player = art.character(world.hero, scene);
  player.root.scale.setScalar(1.15);
  const playerShadow = shadow(scene, .83, .57);
  const chevron = new T.Mesh(chevronGeo, above);
  chevron.position.y = 2.52;
  chevron.rotation.z = Math.PI;
  chevron.renderOrder = 4;
  player.root.add(chevron);
  const cargo = new Map<Progress['cargo'], T.Group>();
  const carried: Partial<Record<Progress['cargo'], Kind>> = { order: 'mail', icecream: 'icecream', mail: 'mail', fish: 'fish', water: 'water', seed: 'seed', battery: 'battery' };
  for (const [key, kind] of Object.entries(carried)) {
    const item = new T.Group();
    item.position.set(key === 'fish' ? 1.1 : 0.6, key === 'fish' ? 0.22 : 0.8, key === 'fish' ? -0.85 : 0.43);
    item.scale.setScalar(key === 'fish' ? .72 : .61);
    art.model(kind, item, p, world.glow);
    player.root.add(item);
    cargo.set(key as Progress['cargo'], item);
  }
  if (world.move === 'drive') {
    const cart = new T.Group();
    player.root.add(cart);
    art.piece(cart, 'box', p.mural, 0, 0.12, 0, 1.85, 0.25, 2.34);
    for (const x of [-.91, .91]) for (const z of [-.68, .68]) {
      art.piece(cart, 'disc', 0x283755, x, 0.13, z, .35, .18, .35).rotation.z = Math.PI / 2;
    }
  }

  const sight = new T.Ray();
  const playerCenter = new T.Vector3();
  const bounds = new T.Box3();
  const intersection = new T.Vector3();
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.addEventListener('webglcontextlost', lost);
  return {
    canvas,
    resize(nextWidth: number, nextHeight: number) {
      width = nextWidth;
      height = nextHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      offset.set(0, camera.aspect < .9 ? 21 : 18, camera.aspect < .9 ? 19 : 21);
      camera.updateProjectionMatrix();
    },
    draw(dt: number, time: number, moving: number) {
      frameAverage += (dt - frameAverage) * .1;
      slowFrames = frameAverage > .04 ? slowFrames + 1 : 0;
      if (slowFrames >= 10 && pixelRatio > .8) {
        pixelRatio = Math.max(.8, pixelRatio * .8);
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
        slowFrames = 0;
      }
      texture.offset.set(time * .016, time * .009);
      atmosphere.position.x = Math.sin(time * .15) * 2;
      for (const { root, top, ice, land, index } of lands) {
        root.position.set(land.x, land.height, land.z);
        ice.visible = index === lake && progress.frozen;
        top.visible = !ice.visible;
      }
      for (const { root, body, item, objective, complete, expansion, wings, lakeProp, scale } of items) {
        const done = progress.done.includes(item.id);
        root.visible = !itemHidden(item.kind, done);
        root.position.set(item.x, world.lands[item.land].height + (lakeProp ? .14 : .025), item.z);
        root.scale.setScalar(scale);
        // A ground marker stays still even when an actor bobs or flaps.
        objective.visible = !done && item.behavior !== 'still';
        objective.scale.setScalar((1.08 + Math.sin(time * 2.8 + item.id) * .12) / Math.min(1, scale));
        complete.visible = done;
        expansion.visible = item.kind === 'cafe' && progress.score > 0;
        expansion.scale.setScalar(1 + Math.min(progress.score, 6) * .045);
        const floating = item.kind === 'fish' || item.kind === 'dragon' || item.kind === 'star';
        body.position.y = shelfHeight(world,item)/scale + (floating ? Math.sin(time * 3 + item.id) * .14 + .2 : 0);
        if(item.kind==='spring')body.scale.y=1+.12*Math.sin(time*5);
        for (const [index, wing] of wings.entries()) wing.rotation.z = (index ? 1 : -1) * Math.sin(time * 8 + item.id) * .52;
      }
      const airborne = world.move === 'fly' || world.move === 'swim';
      player.root.position.set(hero.x, hero.y + (airborne ? Math.sin(time * 4) * .12 : 0), hero.z);
      player.root.rotation.y = hero.yaw;
      const below = groundHeight(world, hero.x, hero.z, progress.frozen);
      playerShadow.visible = below !== undefined;
      playerShadow.position.set(hero.x, (below ?? 0) + .025, hero.z);
      for (const [index, wing] of player.wings.entries()) wing.rotation.z = (index ? 1 : -1) * Math.sin(time * (airborne ? 10 : 4)) * (airborne ? .63 : .18);
      for (const [index, limb] of player.limbs.entries()) limb.rotation.x = (index ? 1 : -1) * Math.sin(time * 14) * moving * .45;
      for (const [kind, item] of cargo) item.visible = kind === progress.cargo;
      aim.set(hero.x, hero.y + .6, hero.z);
      follow.lerp(aim, 1 - Math.exp(-dt * 8));
      camera.position.copy(follow).add(offset);
      camera.lookAt(follow);
      playerCenter.copy(player.root.position).y += 1.12;
      sight.origin.copy(camera.position);
      sight.direction.subVectors(playerCenter, sight.origin).normalize();
      const playerDistance = sight.origin.distanceToSquared(playerCenter);
      for (const { root, occluders } of items) {
        for (const occluder of occluders) {
          if (!root.visible || !occluder.group.visible) continue;
          bounds.copy(occluder.bounds);
          if (occluder.animatedScale) {
            bounds.min.multiplyScalar(occluder.group.scale.x);
            bounds.max.multiplyScalar(occluder.group.scale.x);
          }
          bounds.min.multiplyScalar(root.scale.x).add(root.position);
          bounds.max.multiplyScalar(root.scale.x).add(root.position);
          bounds.expandByScalar(.24);
          const hit = sight.intersectBox(bounds, intersection);
          const hidden = hit !== null && sight.origin.distanceToSquared(hit) < playerDistance;
          if (hidden === occluder.hidden) continue;
          occluder.hidden = hidden;
          for (const { mesh, original, faded } of occluder.meshes) mesh.material = hidden ? faded : original;
        }
      }
      renderer.render(scene, camera);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost);
      art.dispose();
      merged.forEach((geometry) => geometry.dispose());
      fadingMaterials.forEach((material) => material.dispose());
      shadeTexture.dispose();
      texture.dispose();
      waterMat.dispose();
      waterGeo.dispose();
      markGeometry.dispose();
      markMaterial.dispose();
      chevronGeo.dispose();
      above.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
