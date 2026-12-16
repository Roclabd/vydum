import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readRun,saveRun} from '../src/client/v6/walk-save.ts';
import {compose,leadHome,planFromPhrase,replayWalk,solveWalk} from '../src/shared/mechanics/index.ts';
import {startState} from '../src/shared/v6/sim.ts';

test('Локальные партии сохраняют героя, стаю, заказ и мосты, игнорируют неверные снимки',t=>{
  const storage=new Map<string,string>();
  const prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    setItem:(key:string,value:string)=>storage.set(key,value),
    getItem:(key:string)=>storage.get(key),
  }});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,'localStorage',prior);
    else Reflect.deleteProperty(globalThis,'localStorage');
  });
  for(const text of ['Вести стаю','Готовить мороженое','Строить мосты']){
    const picked=planFromPhrase(text);
    assert.ok(picked.ok);
    const game=compose(picked.plan);
    const proof=leadHome(game)??solveWalk(game);
    assert.ok(proof);
    const final=replayWalk(game,proof);
    assert.ok(final.won);
    saveRun('owner',final);
    assert.deepEqual(readRun('owner',game),{...final,down:false});
    assert.equal(readRun('copy',game),undefined);
    const state=startState(game);
    state.tick=5;
    state.objects[0].x=game.world.w;
    saveRun('owner',state);
    assert.equal(readRun('owner',game),undefined);
    storage.set('vydum.walk.run.owner','{');
    assert.equal(readRun('owner',game),undefined);
  }
});
