import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPlacementCausality } from '../src/server/ai-world/placement-causality.ts';
import { compile, solve, type AiWorld } from '../src/shared/ai-world/engine.ts';

function fixture(required: boolean, indirect: boolean): AiWorld {
  return {
    title: 'Светлячок и мост', goal: 'Перекати бочку, пройди до финиша', hero: { name: 'светлячок', emoji: '🐝' },
    kinds: {
      barrel: { char: 'b', name: 'бочка', emoji: '🪵', push: true },
      bridge: { char: 'g', name: 'мост', emoji: '🧱', solid: true },
      lowered: { name: 'опущенный мост', emoji: '🌉' },
      dock: { char: 'd', name: 'причал', emoji: '🟩' },
      flag: { char: 'x', name: 'финиш', emoji: '🚩' },
    },
    ground: ['..d...', '......'],
    things: ['@b..gx', '......'],
    rules: [
      ...(indirect ? [{ when: 'barrel on dock', if: [], do: ['latched=1'] },
        { when: 'auto', if: ['latched >= 1'], do: ['turn all bridge lowered'] }]
        : [{ when: 'barrel on dock', if: [], do: ['turn all bridge lowered'] }]),
      { when: 'touch flag', if: required ? ['no bridge'] : [], do: ['win'] },
    ],
    main: 0,
  };
}
function game(world: AiWorld) {
  const g = compile(world);
  if ('err' in g) assert.fail(JSON.stringify(g.err));
  return g;
}

test('direct and counter-driven zone changes can be genuinely necessary for victory', () => {
  for (const indirect of [false, true]) {
    const g = game(fixture(true, indirect)), path = solve(g);
    assert.ok(path);
    assert.equal(checkPlacementCausality(g,'bridge',Date.now()+1000,path),'required');
  }
});
test('existing and alternate paths both expose a win without the requested change', () => {
  const g=game(fixture(false,false)), path=solve(g);
  assert.ok(path);
  assert.equal(checkPlacementCausality(g,'bridge',Date.now()+1000,path),'effect-optional');
  assert.equal(checkPlacementCausality(g,'bridge',Date.now()+1000),'effect-optional');
});
test('turn it is suppressed on the named trigger only, but the other actions remain', () => {
  const w = fixture(false,false);
  w.kinds.unlit = { name:'чёрная бочка',emoji:'⚫' };
  w.rules[0].do=['turn it unlit','latched=1'];
  w.rules[1].if=['latched >= 1'];
  const g=game(w), path=solve(g);
  assert.ok(path);
  assert.equal(checkPlacementCausality(g,'barrel',Date.now()+1000,path),'effect-optional');
  assert.equal(checkPlacementCausality(g,'barrel',Date.now()-1,path),'effect-unproven');
  assert.equal(checkPlacementCausality(g,'bridge',Date.now()+1000,path),'effect-unproven');
});
