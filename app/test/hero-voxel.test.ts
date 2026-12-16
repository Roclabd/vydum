import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Color, Matrix4 } from 'three';
import { heroFigure } from '../src/client/studio/hero-figure.ts';
import { BLANK, bounds, PALETTE, SIDE, stamps, sticker } from '../src/shared/hero-art.ts';

function inspect(pixels: string) {
  const figure = heroFigure(pixels);
  try {
    const { width, height, depth } = figure.geometry.parameters;
    assert.equal(width, height);
    assert.equal(width, depth);
    const box = bounds(pixels)!;
    const raster = BLANK.split('');
    const layers: number[] = [];
    const matrix = new Matrix4(), color = new Color();
    for (let i = 0; i < figure.count; i++) {
      figure.getMatrixAt(i, matrix);
      figure.getColorAt(i, color);
      const m = matrix.elements;
      const x = Math.round(m[12] / width + box.left + (box.width - 1) / 2);
      const y = Math.round(-m[13] / width + box.top + (box.height - 1) / 2);
      const key = y * SIDE + x;
      assert.equal(raster[key], '.');
      raster[key] = String(PALETTE.indexOf('#' + color.getHexString()));
      assert.equal(m[0], 1); assert.equal(m[5], 1);
      assert.ok(Number.isInteger(m[10]) && m[10] >= 1 && m[10] <= SIDE / 2);
      layers[key] = m[10];
    }
    assert.equal(raster.join(''), pixels);
    return layers;
  } finally {
    figure.dispose(); figure.geometry.dispose(); figure.material.dispose();
  }
}

test('Объёмный герой: восемь цветов, отверстия, штампы и одиночные точки не меняют фронтальный растр', () => {
  for (const {rows} of stamps) inspect(sticker(rows));
  inspect(sticker(['01234567','0......7','0..33..7','76543210']));
  inspect('5'+BLANK.slice(1));
  assert.throws(() => heroFigure(BLANK));
});

test('Объёмный герой: в центре толще, по краям и у прозрачной дырки ровно один кубик', () => {
  const row = '3'.repeat(SIDE);
  const full = row.repeat(SIDE), center = 7 * SIDE + 7;
  const solid = inspect(full);
  assert.equal(solid[0], 1); assert.equal(solid[center], 8);
  const hole = inspect(full.slice(0,center) + '.' + full.slice(center + 1));
  assert.equal(hole[center], undefined);
  for (const i of [1,-1,SIDE,-SIDE]) assert.equal(hole[center+i], 1);
  assert.equal(hole[center+2], 2);
});
