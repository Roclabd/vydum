import assert from 'node:assert/strict';
import test from 'node:test';
import {islandSlot,islandSnapshot,restoreIsland,reviseIsland} from '../src/client/island/session.ts';
import {docks,floor,lots,patches,volcanoes} from '../src/client/island/world.ts';

test('a legacy island keeps its bridges, houses and awakened terrain',()=>{
  const legacy=JSON.stringify({version:1,awake:true,rescued:true,bridges:[1],houses:[4]});
  const island=restoreIsland(legacy,'race');
  assert.deepEqual(island.save,JSON.parse(legacy));
  assert.equal(island.phase,1);
  assert.equal(island.mode,'race');
  assert.equal(island.raceEnabled,true);
});

test('disabling an active race keeps the island and construction after reopening',()=>{
  const island=restoreIsland(null,'build');
  island.pos={...lots[0]};
  island.act();
  island.pos={...docks[0][0]};
  island.act();
  island.pos={x:5,z:3};
  island.act();
  island.tick(2,{x:0,z:0});
  const geometry=patches.map(patch=>floor(patch,island.phase,island.save.bridges));
  const before=structuredClone(island.save);

  island.select('race');
  island.act();
  assert.ok(island.elapsed>0);
  const edit=reviseIsland(island,'Оставь вулканы и мои мосты, убери гонку');
  assert.equal(edit.applied,true);
  assert.match(edit.message,/нет вулканов/i);
  assert.equal(island.mode,'build');
  assert.equal(island.elapsed,0);
  assert.deepEqual(island.save,before);

  const reopened=restoreIsland(islandSnapshot(island),'race');
  assert.equal(reopened.raceEnabled,false);
  assert.equal(reopened.mode,'build');
  assert.deepEqual(reopened.save,before);
  assert.deepEqual(reopened.save.bridges,[0]);
  assert.deepEqual(reopened.save.houses,[0]);
  assert.deepEqual(patches.map(patch=>floor(patch,reopened.phase,reopened.save.bridges)),geometry);
  reopened.select('race');
  assert.equal(reopened.mode,'build');
  reopened.tick(.05,{x:0,z:-1});
  assert.equal(reopened.elapsed,0);
});

test('an unrecognized request leaves the current race and world alone',()=>{
  const island=restoreIsland(null,'race');
  const before=islandSnapshot(island);
  for(const request of ['Не убирай гонку','Убери гонку и добавь вулканы','Снеси мои мосты, убери гонку']){
    assert.equal(reviseIsland(island,request).applied,false);
    assert.equal(islandSnapshot(island),before);
  }
});

test('a malformed save recovers with safe construction data and a valid mode',()=>{
  assert.equal(restoreIsland('{"version":','build').mode,'build');
  const island=restoreIsland(JSON.stringify({
    version:2,mode:'race',raceEnabled:false,world:{version:1,awake:true,bridges:[1000],houses:[]}
  }),'search');
  assert.equal(island.mode,'build');
  assert.deepEqual(island.save.bridges,[]);
  assert.equal(island.raceEnabled,false);
});

test('construction undo can be persisted without changing the terrain state',()=>{
  const island=restoreIsland(null,'build');
  island.pos={...docks[1][0]};
  island.act();
  assert.deepEqual(island.save.bridges,[1]);
  island.pos={x:5,z:3};
  island.act();
  island.undo();
  const reopened=restoreIsland(islandSnapshot(island),'search');
  assert.deepEqual(reopened.save.bridges,[]);
  assert.equal(reopened.save.awake,true);
  assert.equal(reopened.mode,'build');
});

test('the volcanic island keeps its terrain and bridges when a race is removed and restored',()=>{
  const island=restoreIsland(null,'build',true);
  island.pos={...docks[0][0]};
  island.act();
  const vent=volcanoes[0];
  const altitude=island.land(vent);
  island.select('race');
  island.act();
  assert.ok(island.elapsed>0);

  const edit=reviseIsland(island,'Оставь вулканы и мои мосты, убери гонку');
  assert.equal(edit.applied,true);
  assert.equal(edit.message,'Гонка убрана. Вулканы и твои постройки остались на месте.');
  const reopened=restoreIsland(islandSnapshot(island),'race',true);
  assert.equal(reopened.mode,'build');
  assert.equal(reopened.elapsed,0);
  assert.equal(reopened.land(vent),altitude);
  assert.deepEqual(reopened.save.bridges,[0]);

  assert.equal(reviseIsland(reopened,'Верни гонку').applied,true);
  reopened.select('race');
  reopened.act();
  assert.ok(reopened.elapsed>0);
  const restored=restoreIsland(islandSnapshot(reopened),'build',true);
  assert.equal(restored.mode,'race');
  assert.deepEqual(restored.save.bridges,[0]);
  assert.equal(restored.land(vent),altitude);
});

test('volcanic craters have higher terrain and thermals lift stationary dragons',()=>{
  assert.notEqual(islandSlot('world',false),islandSlot('world',true));
  const island=restoreIsland(null,'build',true);
  const plain=restoreIsland(null,'build');
  const vent=volcanoes[0];
  assert.ok(island.land(vent)>plain.land(vent)+3);
  for(const flight of [island,plain]){
    flight.pos={x:vent.x-2.35,z:vent.z};
    flight.height=3;
    for(let step=0;step<120;step++)flight.tick(1/60,{x:0,z:0});
  }
  assert.equal(island.land(island.pos),plain.land(plain.pos));
  assert.ok(island.height>plain.height+1);
});
