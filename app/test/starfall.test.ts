import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateV6, type GameV6 } from '../src/shared/v6/contract.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { run, startState, tick, type SimState } from '../src/shared/v6/sim.ts';
import { editStarfall, isStarfall, moveStarfall, solveStarfall, starfallCertificate,
  starfallGame, starfallLost, starfallMessage, starfallReplay, startStarfall } from '../src/shared/v6/starfall.ts';

const cell = (obj: {x:number;y:number})=>obj.x+6*obj.y;
const play = (g:GameV6, cells:number[]) => cells.reduce((s,n)=>moveStarfall(s,n,g),startState(g));
const count = (s:SimState)=>s.objects[s.heroIndex].vars.count;
const warnings = (s:SimState, turns:number) =>
  s.objects.filter(o=>o.kind==='shade' && o.vars.count===turns).map(cell);

test('Звездопад: одно касание соседней клетки = один ход, две тени становятся звёздами',()=>{
  const initial = startStarfall();
  const copy = structuredClone(initial);
  assert.deepEqual(warnings(initial,1),[24,19]);
  for (const invalid of [-1,0,25,29,30,36,NaN]) assert.equal(moveStarfall(initial,invalid),initial);
  const a = moveStarfall(initial,31);
  assert.deepEqual(initial,copy);
  assert.equal(a.moves,1);
  assert.equal(a.hero,31);
  assert.equal(cell(a.objects[2]),30);
  assert.equal(cell(a.objects[3]),14);
  assert.deepEqual(a.objects.filter(o=>o.kind==='star').map(cell),[24,19]);
  assert.equal(warnings(a,1).length,2);
  const b = moveStarfall(a,25);
  assert.ok(b.objects.some(o=>o.kind==='star' && cell(o)===19));
  const c = moveStarfall(b,19);
  assert.equal(count(c),1);
  assert.ok(!c.objects.some(o=>o.kind==='star' && cell(o)===19));
});

test('Звездопад: вместо одного хода два, вместо одной звезды две, исход старого пути изменился',()=>{
  const base = starfallGame(15);
  const changed = editStarfall(base,'Теперь звёзды падают по две!');
  assert.ok(changed);
  const first = play(changed,[31]);
  assert.deepEqual(warnings(first,1),[24,19]);
  assert.equal(warnings(first,2).length,2);
  assert.equal(first.objects.filter(o=>o.kind==='star').length,0);
  const second = moveStarfall(first,25);
  assert.deepEqual(second.objects.filter(o=>o.kind==='star').map(o=>o.vars.count),[2,2]);
  assert.equal(count(moveStarfall(second,19)),2);
  const path = solveStarfall();
  assert.ok(path);
  const before = play(base,path), after = play(changed,path);
  assert.equal(before.won,true);
  assert.equal(starfallLost(before),false);
  assert.equal(starfallLost(after),true);
  assert.equal(after.won,false);
  assert.equal(after.moves,2);
  const home = after.objects.find(o=>o.kind==='house');
  assert.ok(home);
  assert.equal(cell(home),cell(base.world.objects.find(o=>o.id===home.id)!));
  assert.equal(play(changed,path.slice(0,1)).objects.some(o=>o.kind==='house'),false);
});

test('Звездопад: мало одних гостей, мало одних звёзд, вместе получается победа',()=>{
  const base = starfallGame();
  const starsOnly = play(base,[24,18,12]);
  assert.equal(count(starsOnly),3);
  assert.equal(starsOnly.won,false);
  const guests = play(base,[31,32,33,27,28,22,16,15,14,15,16,17,11]);
  assert.equal(guests.objects.filter(o=>o.kind==='friend' && cell(o)===11).length,2);
  assert.equal(count(guests),2);
  assert.equal(guests.won,false);
  assert.equal(moveStarfall(guests,10).won,true);
});

test('Звездопад: копия после JSON воспроизводит детерминированную победу в обеих версиях',()=>{
  const base = starfallGame(21);
  const parent = 'c0ffee00-cafe-4000-abcd-000000000000';
  const after = editStarfall(base,'Звёзды падают по 2',parent);
  assert.ok(after);
  assert.equal(after.revision.parent,parent);
  assert.equal(after.revision.seed,21);
  assert.equal(editStarfall(base,'Не хочу, чтобы звёзды падали по две'),undefined);
  assert.equal(editStarfall(after,'Давай по две звезды'),undefined);
  assert.deepEqual(editStarfall(after,'Снова звёзды падают по одной')?.world,base.world);
  for (const original of [base,after]) {
    const clone = validateV6(JSON.parse(JSON.stringify(original)));
    assert.ok(isStarfall(clone));
    const cert = starfallCertificate(clone);
    assert.ok(cert?.segments?.length);
    assert.deepEqual(cert,starfallCertificate(original));
    assert.deepEqual(cert,certifyV6(clone));
    assert.equal(replayWins(clone,cert),true);
    const won = play(clone,cert.segments.map(segment=>segment.cell!));
    assert.equal(won.won,true);
    assert.equal(won.error,null);
    assert.deepEqual(won,run(clone,cert.segments,cert.ticks).state);
    assert.ok(count(won)!>=3);
    assert.equal(won.objects.filter(o=>o.kind==='served' && cell(o)===11).length,2);
    assert.equal(moveStarfall(won,10),won);
    assert.deepEqual(clone,original);
  }
});

test('Звездопад: отпускание и ожидание не двигают гостей и не приближают падение',()=>{
  const g = starfallGame(1,true);
  const a = play(g,[31]);
  let s = tick(g,a,{cell:31,down:true}).state;
  for (let i=0;i<30;i++) s = tick(g,s,{cell:null,down:false}).state;
  assert.equal(s.moves,1);
  assert.deepEqual(s.objects,a.objects);
  const expected = play(g,[31,25]);
  const after = tick(g,s,{cell:25,down:true}).state;
  assert.deepEqual(after.objects,expected.objects);
  assert.equal(after.moves,2);
});

test('Звездопад: повтор отмечает потерю гостя, а не только смену числа на карте',()=>{
  const base = starfallGame();
  const after = starfallGame(1,true);
  for (const [first,second] of [[base,after],[after,base]]) {
    const replay = starfallReplay(first,second);
    assert.ok(replay);
    assert.equal(replay.ticks,2);
    assert.equal(replay.before.hero,replay.after.hero);
    assert.notEqual(starfallLost(replay.before),starfallLost(replay.after));
    assert.deepEqual(run(first,replay.segments,replay.ticks).state,replay.before);
    assert.deepEqual(run(second,replay.segments,replay.ticks).state,replay.after);
    assert.match(starfallMessage(first===base?replay.after:replay.before),/убежал домой/u);
  }
  assert.equal(starfallReplay(base,base),undefined);
});
