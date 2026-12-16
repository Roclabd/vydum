import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cuePlan,musicPlan} from '../src/client/sound/palette.ts';

test('procedural cues cover the semantic event set and reject unknown names',()=>{
  for(const event of ['step','jump','double-jump','land','melt','freeze','cook','bridge','pickup','letter',
    'stamp','flock','obstacle','splash','win','lose','publish','generate','ready','wait','error']){
    const cue=cuePlan(event,'cafe');
    assert.ok(cue.notes.length>0);
    assert.ok(cue.notes.every(n=>[n.hz,n.at,n.duration,n.gain].every(Number.isFinite)&&n.gain<=.26));
  }
  assert.deepEqual(cuePlan('constructor','__proto__').notes,[]);
  assert.notDeepEqual(cuePlan('freeze','cafe'),cuePlan('melt','cafe'));
});
test('worlds have different looping motifs, victories and progress arrangements',()=>{
  const worlds=['menu','cafe','robot','flock','ant','puzzle','island','puzzle:turn-stars','puzzle:turn-lantern','island:bridge'];
  assert.equal(new Set(worlds.map(w=>JSON.stringify(musicPlan(w,0,0)))).size,worlds.length);
  assert.equal(new Set(worlds.slice(0,7).map(w=>JSON.stringify(cuePlan('win',w)))).size,7);
  for(const world of worlds){
    assert.ok(musicPlan(world,.8,0).notes.length>musicPlan(world,0,0).notes.length);
    assert.notDeepEqual(musicPlan(world,0,1),musicPlan(world,0,0));
  }
});
