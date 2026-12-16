import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, compile, play, prove, step, type AiWorld, type Direction } from '../src/shared/ai-world/engine.ts';

function world(): AiWorld {
  return {
    title:'Ящик в саду',goal:'Два входа в сад',hero:{name:'Кролик',emoji:'🐇'},
    kinds:{box:{char:'b',name:'ящик',emoji:'📦',push:true}, garden:{char:'z',name:'сад',emoji:'🟩'}, flower:{name:'цветок',emoji:'🌻'}},
    ground:['.......','..zz...','.......'],
    things:['.......','@b.....','.......'],
    rules:[{when:'box on garden',if:[],do:['count+1'],say:'Новый вход!'},
      {when:'auto',if:['count>=2'],do:['win']}],main:0,
  };
}
function game(data=world()) {
  const compiled=compile(data);
  assert(!('err' in compiled));
  return compiled;
}

test('one entry, not time or motion inside the region; exit and reentry count again',()=>{
  const g=game();
  const entered=advance(g,g.start,'R');
  assert.equal(entered.state.vars.count,1);
  assert.deepEqual(entered.say,['Новый вход!']);
  const inside=advance(g,entered.state,'R');
  assert.equal(inside.state.vars.count,1);
  assert.deepEqual(inside.say,[]);
  assert.equal(inside.state.end,'');
  const outside=step(g,inside.state,'R');
  assert.equal(outside.vars.count,1);
  const reentered=play(g,'RRRDRRUL');
  assert.equal(reentered.vars.count,2);
  assert.equal(reentered.end,'win');
  assert(prove(g).ok);
  assert.deepEqual(step(g,entered.state,'R'),inside.state); // exact rewind and replay
  assert.deepEqual(step(g,g.start,'R'),entered.state);
});

test('starting in the zone does not charge; a second physical box entering it does',()=>{
  const w=world();
  w.ground[0]='......z';
  w.things[0]='......b';
  const g=game(w);
  assert.equal(step(g,g.start,'U').vars.count,undefined);
  assert.equal(step(g,g.start,'R').vars.count,1); // not two boxes
  assert.equal(play(g,'RDU').vars.count,1);
});

test('continuous transformations keep their conditions and only the counter instructions are filtered',()=>{
  for(const transform of ['turn it flower','turn all box flower']){
    const w=world();
    w.rules[0]={when:'box on garden',if:['step>=2'],do:['count=9','count-1',transform],say:'Цветок!'};
    w.rules[1].if=['any flower'];
    const g=game(w), first=step(g,g.start,'R'), second=advance(g,first,'D');
    assert.equal(first.obj[0][0],'box');
    assert.equal(second.state.obj[0][0],'flower');
    assert.equal(second.state.vars.count,undefined);
    assert.deepEqual(second.say,['Цветок!']);
    assert.equal(second.state.end,'win');
    for (const dir of ['U','D','L','R'] as Direction[]) assert.notEqual(step(g,g.start,dir).end,'win');
  }
});

test('set and subtract still apply on a real entry',()=>{
  const w=world();
  w.rules[0].do=['count=5','count-1'];
  w.rules[1].if=['count>=6'];
  const g=game(w);
  assert.equal(step(g,g.start,'R').vars.count,4);
  assert.equal(play(g,'RDR').vars.count,4);
});
