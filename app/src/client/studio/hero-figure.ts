import * as T from 'three';
import { bounds, heroRaster, PALETTE, SIDE } from '../../shared/hero-art.ts';

// One instanced draw: every non-transparent cell becomes a small solid box.
// A flat-lit front keeps exactly the artist's ink; depth is visible on the sides.
export function heroFigure(pixels: string) {
  const box = bounds(heroRaster.parse(pixels))!;
  const size = .98 / Math.max(box.width, box.height);
  const cube = new T.BoxGeometry(size, size, .18);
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
    figure.setMatrixAt(cell, position.makeTranslation(x * size, y * size, 0));
    figure.setColorAt(cell++, inks[Number(pixels[i])]);
  }
  figure.position.y = .52;
  figure.rotation.x = -.3;
  return figure;
}
