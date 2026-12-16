import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generatedGames } from '../src/server/generated-games.ts';
import { openStore, safeV6 } from '../src/server/db.ts';
import { compileGeneratedPlan, generatedPlanFitsIdea, GENERATED_PLAN_FORMAT } from '../src/shared/v6/generated-plan.ts';
import { boardMove, rendererFor, startBoard } from '../src/shared/v6/board.ts';
import { replayWins } from '../src/shared/v6/quality.ts';
import { tick } from '../src/shared/v6/sim.ts';

const meadow = 'Ворота открываются, когда все овечки в загоне';
const sheep = {
  hero:{name:'Я',icon:'cat'},
  objects:[{name:'овечки',icon:'critter',kind:'collectible',count:3},{name:'ворота',icon:'bridge',kind:'door'}],
  rules:[{when:'овечки',if:{},then:'в загоне'},{when:'ворота',if:{овечки:3},then:'открыты'}],
  auto:true,changed:[],
};
const thaw = 'Снеговик тает на солнце';
const snow = {
  hero:{name:'Снеговик',icon:'cloud'},
  objects:[{name:'солнце',icon:'star',kind:'zone'},{name:'снеговик',icon:'rock',kind:'goal'}],
  rules:[{when:'солнце',if:{},then:'включено'},{when:'снеговик',if:{солнце:1},then:'растаял'}],
  auto:true,changed:['tap'],
};
const signal = () => new AbortController().signal;

test('Форма показывает только согласованные поля, пример из неё проходит через движок',()=>{
  assert.doesNotMatch(GENERATED_PLAN_FORMAT,/clarify|alibi|studied/u);
  const example=JSON.parse(GENERATED_PLAN_FORMAT.split('\n')[1]);
  const c=compileGeneratedPlan(example,'Когда посажены все семена, сад расцветает');
  assert.ok(c && replayWins(c.game,c.proof.certificate));
});

test('Стадо: достаточно последнего касания, а один пропуск меняет исход; имена видны в публикации и копии',t=>{
  const c=compileGeneratedPlan({...sheep,auto:false},meadow);
  assert.ok(c && generatedPlanFitsIdea(c.plan,meadow));
  assert.equal(rendererFor(c.game),'tap');
  assert.deepEqual(c.details,{kept:['овечки','ворота','загон'],changed:[]});
  assert.equal(c.game.presentation.names?.hero,'Я');
  assert.ok(safeV6(c.game));
  const {allowed,blocked,cell}=c.proof.witnesses[0];
  assert.equal(allowed.length,3);
  assert.ok(!allowed.includes(cell));
  const last=allowed.at(-1)!;
  const before=allowed.slice(0,-1).reduce(boardMove,startBoard(c.game));
  const press=tick(c.game,before.state,{cell:last,down:true});
  assert.ok(press.state.won);
  const store=openStore(':memory:');
  t.after(()=>store.close());
  const a=store.createSession('Добрый Филин 24',60000).session;
  const b=store.createSession('Летний Заяц 37',60000).session;
  const d=store.saveV6(a.id,c.game,null,randomUUID(),{...c.details,source:'model',aiAttempts:1,canUpgrade:false});
  const p=store.publishV6(a,d.id,randomUUID(),true)!;
  const game=store.publishedV6(p.id)!.game;
  const copy=store.saveV6(b.id,{...game,revision:{...game.revision,edit:'copy'}},null,randomUUID());
  assert.ok(store.withdraw(a.id,p.id));
  const after=store.v6Draft(b.id,copy.id)!.game;
  for (const g of [c.game,game,after]) {
    const labels=g.presentation.names!;
    assert.equal(labels.critter,'овечки');
    assert.equal(labels.bridge,'ворота');
    assert.equal(labels.studied,'в загоне');
    assert.equal(labels.alibi,'открыты');
    assert.doesNotMatch([g.presentation.title,...g.presentation.hints!,...Object.values(labels)].join(' '),/алиби|изучен|мышь|мост|alibi|studied/ui);
    const play=(path:number[])=>path.reduce(boardMove,startBoard(g)).state;
    assert.ok(!play([...blocked,blocked[0],cell]).won);
    assert.ok(play(allowed).won && replayWins(g,c.proof.certificate));
  }
});

test('Снеговик: состояние, правдивое упрощение зоны и кэш без новых вызовов; текст модели не хранится',async t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const marker='Непроверенный текст модели';
  let calls=0;
  const service=generatedGames(db,{async complete(){calls++;return JSON.stringify({...snow,changed:[marker]});}},2);
  const a=await service.propose(thaw,signal());
  assert.ok('source' in a && a.source==='model');
  assert.equal(a.compiled.game.presentation.names?.hero,'Снеговик');
  assert.equal(a.compiled.game.presentation.names?.alibi,'растаял');
  assert.deepEqual(a.compiled.details?.kept,['Снеговик','солнце']);
  assert.ok(a.compiled.details?.changed.some(l=>l.includes('зон')));
  assert.ok(!JSON.stringify(db.generatedTemplates.get(a.key)).includes(marker));
  assert.ok(!JSON.stringify(a.compiled).includes(marker));
  const b=await generatedGames(db,undefined,0).propose(thaw,signal(),false);
  assert.ok('source' in b && b.source==='cache');
  assert.equal(calls,1);
  assert.deepEqual(a.compiled,b.compiled);
  const {allowed,blocked}=b.compiled.proof.witnesses[0];
  assert.ok(allowed.reduce(boardMove,startBoard(b.compiled.game)).state.won);
  assert.ok(!blocked.reduce(boardMove,startBoard(b.compiled.game)).state.won);
});

test('Два однотипных предмета с одним значком дают два независимых условия и разные подписи',()=>{
  const c=compileGeneratedPlan({
    hero:{name:'Садовник',icon:'fox'},
    objects:[{name:'астры',icon:'flower',kind:'collectible',count:2},
      {name:'ромашки',icon:'flower',kind:'collectible',count:2},{name:'букет',icon:'bud',kind:'goal'}],
    rules:[{when:'астры',then:'собраны'},{when:'ромашки',then:'собраны'},
      {when:'букет',if:{астры:2,ромашки:2},then:'готов'}],
  },'Я садовник. Сначала соберу две астры и две ромашки, потом готов букет');
  assert.ok(c);
  assert.equal(c.proof.witnesses.length,2);
  assert.equal(c.game.presentation.names?.hero,'Садовник');
  const present=Object.values(c.game.presentation.names!);
  assert.ok(present.includes('астры') && present.includes('ромашки'));
  for(const {blocked,allowed} of c.proof.witnesses) {
    assert.ok(!blocked.reduce(boardMove,startBoard(c.game)).state.won);
    assert.ok(allowed.reduce(boardMove,startBoard(c.game)).state.won);
  }
});

test('Не принимаем неверные условия, лишние поля, имена и состояние не из идеи',()=>{
  for (const idea of [
    'У ворот две овечки в загоне',
    'Ворота не открываются, когда все овечки в загоне',
    'Когда ворота откроются, все овечки в загоне',
    'Если соберу три овечки в загоне, можно открыть ворота',
    'Горы открываются, когда все овечки в загоне',
  ]) assert.equal(compileGeneratedPlan(sheep,idea),undefined,idea);
  for (const raw of [
    {...sheep,kept:['овечки']},
    {...sheep,hero:{name:'Лисёнок',icon:'fox'}},
    {...sheep,objects:[{...sheep.objects[0],name:'овечки у моря'},sheep.objects[1]]},
    {...sheep,objects:[{...sheep.objects[0],icon:'outside'},sheep.objects[1]]},
    {...sheep,rules:[sheep.rules[0],{...sheep.rules[1],if:{овечки:2}}]},
    {...sheep,rules:[{...sheep.rules[0],then:'собраны'},sheep.rules[1]]},
    {...sheep,rules:[sheep.rules[0],{...sheep.rules[1],then:'закрыты'}]},
    {...sheep,rules:[sheep.rules[0],{...sheep.rules[1],then:'открыты в космосе'}]},
    {...sheep,rules:[sheep.rules[0],{...sheep.rules[1],then:'123456789'}]},
    {...sheep,rules:[sheep.rules[0],{...sheep.rules[1],then:'не открыты'}]},
    {...sheep,rules:[{...sheep.rules[0],then:'открыты'},{...sheep.rules[1],then:'в загоне'}]},
  ]) assert.equal(compileGeneratedPlan(raw,meadow),undefined,JSON.stringify(raw));
});

test('Активация вручную не становится автоматом; второй обязательный ресурс не исчезает',()=>{
  const plan={
    hero:{name:'гном',icon:'robot'},
    objects:[{name:'лампы',kind:'switch',icon:'star',count:2},{name:'рация',kind:'goal',icon:'note'}],
    rules:[{when:'лампы',then:'включены'},{when:'рация',if:{лампы:2},then:'включена'}],
    auto:false,
  };
  const manual='Я гном. Дай включить рацию, только когда включу две лампы';
  const base=compileGeneratedPlan(plan,manual);
  assert.ok(base && base.proof.certificate.trajectory.length===3);
  assert.equal(compileGeneratedPlan({...plan,auto:true},manual),undefined);
  assert.equal(compileGeneratedPlan(plan,'Когда гном включит две лампы и генератор, можно включить рацию'),undefined);
  assert.equal(compileGeneratedPlan(plan,'Я гном. Если включу две лампы и три маяка, можно включить рацию'),undefined);
  const c=compileGeneratedPlan({
    ...plan,
    objects:[plan.objects[0],{name:'генератор',kind:'switch',icon:'mill'},plan.objects[1]],
    rules:[plan.rules[0],{when:'генератор',then:'включен'},
      {...plan.rules[1],if:{лампы:2,генератор:1}}],
  },'Когда гном включит две лампы и генератор, можно включить рацию');
  assert.ok(c && c.proof.witnesses.length===2);
});
