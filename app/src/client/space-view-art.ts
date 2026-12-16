import * as T from 'three';
import type { Kind, Space, Theme } from '../shared/space.ts';

type Palette = { sky: number; haze: number; water: number; top: number; rim: number; stone: number; mural: number; accent: number };
export const palettes: Record<Theme, Palette> = {
  cloud: { sky: 0x9edcfa, haze: 0xd6eafa, water: 0x789ccb, top: 0xa1d88b, rim: 0x528b8d, stone: 0x6373a2, mural: 0xb887d2, accent: 0xef8bb7 },
  flat: { sky: 0xf3c7a2, haze: 0xefd9ba, water: 0xb77d74, top: 0xd7a378, rim: 0xb77b4c, stone: 0x624555, mural: 0x796190, accent: 0xffcb6b },
  reef: { sky: 0x145678, haze: 0x1b879b, water: 0x14486f, top: 0x70c8b6, rim: 0x3a8e93, stone: 0x275a7d, mural: 0xeb917d, accent: 0xffbb78 },
  orbit: { sky: 0x16183e, haze: 0x45376e, water: 0x2a255a, top: 0xa6b8c9, rim: 0x7785ad, stone: 0x4a527c, mural: 0x8583e4, accent: 0xa9ffee },
  park: { sky: 0x9eddf7, haze: 0xd2eef6, water: 0x469fc4, top: 0xb6d792, rim: 0x60a586, stone: 0x677e9d, mural: 0xf5878e, accent: 0xffd371 },
  market: { sky: 0x29264a, haze: 0x625879, water: 0x343554, top: 0xc3aab4, rim: 0x867da2, stone: 0x555172, mural: 0x4f93ab, accent: 0xffbb8e },
  volcano: { sky: 0x633a5d, haze: 0xb2696d, water: 0xb64e49, top: 0x946a80, rim: 0x6e4f6e, stone: 0x3d345e, mural: 0xf49260, accent: 0xffdc8c },
  forest: { sky: 0x8fc4c4, haze: 0xb5dac8, water: 0x498c98, top: 0x95c879, rim: 0x54896b, stone: 0x4f6a75, mural: 0x437f68, accent: 0xf0c580 },
  ice: { sky: 0xc4d8fb, haze: 0xdae9ff, water: 0x5b86bf, top: 0xe9f6ff, rim: 0x9cdaf2, stone: 0x677fb4, mural: 0xa3d8ec, accent: 0xe2a6d8 },
};

type Shape = 'box' | 'ball' | 'gem' | 'disc' | 'rock' | 'cone' | 'ring';
export function spaceArt() {
  const geometries: Record<Shape, T.BufferGeometry> = {
    box: new T.BoxGeometry(),
    ball: new T.SphereGeometry(1, 12, 8),
    gem: new T.IcosahedronGeometry(1, 0),
    disc: new T.CylinderGeometry(1, 1, 1, 36),
    rock: new T.CylinderGeometry(1, 0.52, 1, 36, 1),
    cone: new T.ConeGeometry(1, 1, 8),
    ring: new T.TorusGeometry(1, 0.07, 5, 28),
  };
  const materials = new Map<string, T.MeshStandardMaterial>();
  function piece(parent: T.Object3D, shape: Shape, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, glow = false) {
    const key = `${color}-${glow}-${shape === 'ball'}`;
    let material = materials.get(key);
    if (!material) {
      material = new T.MeshStandardMaterial({ color, flatShading: shape !== 'ball', roughness: 0.83, emissive: glow ? color : 0, emissiveIntensity: glow ? 0.85 : 0 });
      materials.set(key, material);
    }
    const mesh = new T.Mesh(geometries[shape], material);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    parent.add(mesh);
    return mesh;
  }

  function model(kind: Kind, group: T.Object3D, palette: Palette, glow = false, decor = false, cloudJump = false) {
    const p = (shape: Shape, color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, lit = false) =>
      piece(group, shape, color, x, y, z, sx, sy, sz, lit);
    if(decor&&palette===palettes.flat&&kind==='house'){
      // A chair seen from the floor of a giant apartment.
      for(const x of [-.69,.69])for(const z of [-.66,.66])
        p('box',0x94573e,x,.78,z,.18,1.56,.18);
      p('box',0x704450,0,1.5,0,1.82,.22,1.8);
      p('box',0xff976d,0,1.7,0,1.72,.25,1.7);
      for(const x of [-.69,.69])p('box',0x94573e,x,2.4,-.72,.17,1.9,.16);
      p('box',0xd27a4d,0,3,-.72,1.78,.57,.17);
    }else if(decor&&palette===palettes.flat&&kind==='rock'){
      const fur=0xca8a58;
      p('ball',fur,0,.52,0,.48,.58,.38);
      p('ball',fur,0,1.2,0,.55,.49,.5);
      p('ball',0xffd49c,0,1.07,.42,.29,.2,.17);
      p('ball',0x452a48,0,1.17,.57,.09,.07,.07);
      for(const side of [-1,1]){
        p('ball',fur,side*.4,1.55,0,.2,.21,.17);
        p('ball',0x452a48,side*.2,1.27,.45,.05,.05,.05);
        p('ball',fur,side*.38,.24,.31,.23,.22,.27);
        p('ball',fur,side*.43,.72,.07,.19,.32,.2);
      }
    }else if (kind === 'house' || kind === 'cafe' || kind === 'shop' || kind === 'tower') {
      const tall = kind === 'tower' ? 4.8 : 2.4;
      p('box', 0xffe9bb, 0, tall / 2, 0, 3, tall, 2.45);
      p('box', palette.stone, 0, 0.12, 0, 3.22, 0.23, 2.62);
      if (kind === 'cafe' || kind === 'shop') {
        p('box', palette.mural, 0, tall + 0.15, 0, 3.36, 0.4, 2.7);
        for (let i = 0; i < 7; i++) {
          p('box', i % 2 ? 0xffefd0 : palette.accent, (i - 3) * 0.45, tall - 0.3, 1.48, 0.45, 0.22, 0.7).rotation.x = 0.24;
        }
        if (kind === 'cafe') {
          p('cone', 0xbf7b46, 0, tall + 0.65, 0, 0.44, 0.9, 0.44).rotation.z = Math.PI;
          p('ball', 0xff93c7, 0, tall + 1.28, 0, 0.55, 0.48, 0.55, glow);
        }
      } else {
        p('cone', palette.mural, 0, tall + 0.65, 0, 2.22, 1.38, 1.86).rotation.y = Math.PI / 4;
      }
      p('box', palette.stone, -0.64, 0.63, 1.24, 0.7, 1.25, 0.1);
      p('box', 0xffd384, 0.58, tall - 0.95, 1.24, 1.02, 0.76, 0.1, glow);
      p('box', 0xfff2d2, 0.58, tall - 0.95, 1.32, 0.08, 0.76, 0.05);
    } else if (kind === 'tree' || kind === 'plant' || kind === 'seed') {
      const height = kind === 'tree' ? 2.9 : kind === 'plant' ? 1.25 : 0.6;
      p('disc', 0x8c5f55, 0, height * 0.43, 0, 0.18, height * 0.85, 0.18);
      for (const side of [-1, 1]) {
        p('ball', side < 0 ? palette.top : palette.mural, side * height * 0.21, height * 0.73, 0, height * 0.32, height * 0.27, height * 0.27).rotation.z = -side * 0.48;
      }
      p('gem', palette.accent, 0, height, 0, height * 0.26, height * 0.34, height * 0.26);
    } else if (kind === 'fish') {
      p('ball', 0xffa653, 0, 0.56, 0, 0.52, 0.43, 0.82);
      p('cone', 0xff739e, 0, 0.54, -0.81, 0.5, 0.6, 0.25).rotation.x = Math.PI / 2;
      for (const side of [-1, 1]) p('ball', 0x28334d, side * 0.38, 0.66, 0.48, 0.12, 0.13, 0.12);
    } else if (kind === 'dragon') {
      const creature = character('dragon', group);
      creature.root.scale.setScalar(0.94);
      return creature.wings;
    } else if (kind === 'icecream') {
      p('cone', 0xe29a55, 0, 0.39, 0, 0.31, 0.72, 0.31).rotation.z = Math.PI;
      p('ball', 0xff90bb, 0, 0.84, 0, 0.41, 0.39, 0.41, glow);
      p('ball', 0xfff6c9, 0, 1.16, 0, 0.28, 0.26, 0.28, glow);
    } else if (kind === 'spring' && cloudJump) {
      p('ball', 0xb9edff, 0, .28, 0, 1.16, .25, .66, true);
      for (const x of [-.6, 0, .6]) p('ball', 0xffffff, x, .48, 0, .52, x ? .42 : .68, .55, true);
    } else if (kind === 'spring') {
      p('disc', 0x324764, 0, .13, 0, 1.18, .24, 1.18);
      p('disc', 0x20cfc3, 0, .36, 0, 1.04, .23, 1.04);
      p('ring', 0xffc239, 0, .49, 0, 1.02, 1.02, 1.02).rotation.x = Math.PI / 2;
      for(const side of [-1,1])p('box',0xffffff,side*.19,.51,0,.53,.06,.14,true).rotation.y=-side*.65;
    } else if (kind === 'bridge') {
      p('box', 0xc38b5e, 0, -0.06, 0, 2, 0.18, 6.8);
      for (const side of [-1, 1]) p('box', 0xffd8a1, side * 0.91, 0.31, 0, 0.13, 0.18, 6.8);
    } else if (kind === 'water') {
      p('disc', 0x45b7d9, 0, 0.05, 0, 1.4, 0.12, 1.06);
      p('ring', 0xc2f6ff, 0, 0.12, 0, 1.1, 0.83, 1).rotation.x = Math.PI / 2;
    } else if (kind === 'ride' || kind === 'gate') {
      for (const side of [-1, 1]) p('box', palette.mural, side, 1.15, 0, 0.32, 2.3, 0.32);
      p('box', palette.accent, 0, 2.3, 0, 2.35, 0.31, 0.43);
      if (kind === 'ride') {
        p('ring', 0xfff2c2, 0, 2.2, 0, 1.61, 1.61, 1.6);
        for (let i = 0; i < 6; i++) {
          const angle = (i / 6) * Math.PI * 2;
          p('box', i % 2 ? palette.accent : palette.mural, 1.6 * Math.cos(angle), 2.2 + 1.6 * Math.sin(angle), 0, 0.42, 0.48, 0.57);
        }
      }
    } else if (kind === 'shelf') {
      p('box', 0x836b83, 0, 0.96, 0, 2.7, 1.9, 0.65);
      for (const level of [0.32, 1.08]) {
        p('box', 0xffdf9b, 0, level, 0.34, 2.8, 0.2, 0.85);
        for (let i = -2; i <= 2; i++) p('box', i % 2 ? palette.accent : palette.mural, i * 0.44, level + 0.3, 0.58, 0.35, 0.44, 0.4);
      }
    } else if (kind === 'lamp') {
      p('disc', palette.stone, 0, 0.8, 0, 0.1, 1.6, 0.1);
      p('ball', 0xffdb8a, 0, 1.73, 0, 0.32, 0.4, 0.32, true);
    } else if (kind === 'nest') {
      p('disc', 0xb77f5d, 0, 0.18, 0, 1.05, 0.34, 0.76);
      p('ring', 0xf2ab73, 0, 0.35, 0, 0.86, 0.65, 2).rotation.x = Math.PI / 2;
    } else if (kind === 'mail' || kind === 'battery' || kind === 'sugar') {
      const color = kind === 'mail' ? 0xffdf9b : kind === 'battery' ? 0x72eabd : 0xfff5eb;
      p('box', color, 0, 0.39, 0, 0.93, kind === 'mail' ? 0.52 : 0.78, 0.64).rotation.y = 0.22;
      p('box', kind === 'mail' ? 0xf07a83 : palette.accent, 0, 0.47, 0.33, 0.42, 0.16, 0.1);
    } else {
      p('gem', kind === 'rock' ? palette.rim : palette.accent, 0, 0.48, 0, 0.8, 0.76, 0.63, kind !== 'rock');
    }
    return [];
  }

  function character(hero: Space['hero'], parent: T.Object3D) {
    const root = new T.Group();
    parent.add(root);
    const wings: T.Object3D[] = [];
    const limbs: T.Object3D[] = [];
    const color = { dragon: 0x71cfaa, ant: 0xc47c68, cat: 0xf1aa6c, diver: 0x54a6d0, pilot: 0x988fe8, builder: 0xf09270 }[hero];
    const p = (shape: Shape, tint: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
      piece(root, shape, tint, x, y, z, sx, sy, sz);
    p('ball', color, 0, 0.81, 0, 0.53, 0.61, 0.58);
    p('ball', color, 0, 1.43, 0.39, 0.49, 0.46, 0.49);
    for (const side of [-1, 1]) {
      p('ball', 0xfff4d4, side * 0.22, 1.48, 0.75, 0.155, 0.17, 0.12);
      p('ball', 0x253045, side * 0.22, 1.49, 0.84, 0.077, 0.101, 0.047);
      limbs.push(p('ball', color, side * 0.28, 0.25, 0.19, 0.19, 0.3, 0.28));
      if (hero === 'cat' || hero === 'dragon') {
        p('cone', hero === 'cat' ? color : 0xffd48b, side * 0.31, 1.92, 0.35, 0.19, 0.46, 0.17).rotation.z = -side * 0.22;
      }
      if (hero === 'dragon') {
        const wing = p('gem', 0x7395d2, side * 0.72, 1.08, -0.3, 0.76, 0.13, 0.54);
        wing.rotation.y = side * 0.2;
        wings.push(wing);
      }
      if (hero === 'ant') {
        p('box', 0x725364, side * 0.36, 1.91, 0.45, 0.08, 0.46, 0.08).rotation.z = -side * 0.44;
        p('ball', 0xf2a68c, side * 0.46, 2.12, 0.45, 0.11, 0.11, 0.11);
        p('ball', color, side * 0.46, 0.42, -0.28, 0.19, 0.2, 0.22);
      }
    }
    if (hero === 'dragon' || hero === 'cat' || hero === 'ant') {
      p('ball', color, 0, 0.82, -0.64, hero === 'ant' ? 0.48 : 0.23, 0.33, 0.73).rotation.x = 0.44;
      p('ball', hero === 'cat' ? 0x824e65 : 0xffd0a0, 0, 1.25, 0.81, 0.24, 0.13, 0.15);
    } else {
      p('ball', hero === 'builder' ? 0xffc95c : 0xd4e9ef, 0, 1.75, 0.28, 0.52, 0.31, 0.52);
      p('box', 0xffe287, 0, 0.94, -0.49, 0.64, 0.69, 0.36);
    }
    return { root, wings, limbs };
  }

  return {
    piece, model, character,
    dispose() {
      Object.values(geometries).forEach((geo) => geo.dispose());
      materials.forEach((material) => material.dispose());
    },
  };
}
