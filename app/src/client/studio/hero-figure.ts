import * as T from 'three';
import { bounds, heroRaster, PALETTE, SIDE } from '../../shared/hero-art.ts';

// Each ring inside the silhouette adds a cube of depth. A transparent cell,
// including a hole in the drawing, is never filled or bridged. At most 8 rings.
function relief(pixels: string) {
  const layers = Uint8Array.from(pixels, p => p === '.' ? 0 : 1);
  for (let depth = 1; depth < SIDE / 2; depth++) {
    for (let y = 1; y < SIDE - 1; y++) for (let x = 1; x < SIDE - 1; x++) {
      const i = y * SIDE + x;
      if (layers[i] === depth && layers[i-1] >= depth && layers[i+1] >= depth &&
          layers[i-SIDE] >= depth && layers[i+SIDE] >= depth) layers[i]++;
    }
  }
  return layers;
}

// Merge solid runs along Z only: one instance per coloured pixel, one draw.
// At the front the original silhouette, holes and palette are unchanged.
export function heroFigure(pixels: string) {
  const box = bounds(heroRaster.parse(pixels))!;
  const size = Math.min(.76, .98 / Math.max(box.width, box.height));
  const layers = relief(pixels);
  const cube = new T.BoxGeometry(size, size, size);
  const normal = cube.getAttribute('normal');
  const shade: number[] = [];
  for (let i = 0; i < normal.count; i++) {
    const light = normal.getZ(i) > .5 ? 1 : normal.getY(i) > .5 ? .68 : .4;
    shade.push(light, light, light);
  }
  cube.setAttribute('color', new T.Float32BufferAttribute(shade, 3));
  const inks = PALETTE.map(ink => new T.Color(ink));
  const count = pixels.replaceAll('.', '').length;
  const figure = new T.InstancedMesh(cube, new T.MeshBasicMaterial({ vertexColors:true }), count);
  const position = new T.Matrix4();
  let cell = 0;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === '.') continue;
    const x = i % SIDE - box.left + .5 - box.width / 2;
    const y = box.height / 2 - (Math.floor(i / SIDE) - box.top + .5);
    figure.setMatrixAt(cell, position.makeScale(1, 1, layers[i]).setPosition(x * size, y * size, 0));
    figure.setColorAt(cell++, inks[Number(pixels[i])]);
  }
  figure.rotation.order = 'YXZ';
  figure.rotation.x = -.3;
  // Rest the lowest row on the platform, including wide, very short drawings.
  figure.position.y = .035 + size * (box.height * Math.cos(.3) + Math.sin(.3)) / 2;
  return figure;
}
