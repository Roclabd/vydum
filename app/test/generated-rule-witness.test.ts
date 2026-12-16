import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { boardMove, startBoard } from '../src/shared/v6/board.ts';
import { compileGeneratedPlan } from '../src/shared/v6/generated-plan.ts';
import { editGeneratedRule, generatedRuleOptions, proveGeneratedRule } from '../src/shared/v6/generated-rule-witness.ts';
import { lanternGame } from '../src/shared/v6/lanterns.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { run } from '../src/shared/v6/sim.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';
import { openStore } from '../src/server/db.ts';

const fixtures=(name:string)=>JSON.parse(readFileSync(new URL('./fixtures/intent-open-v3'+name+'.json',import.meta.url),'utf8'));
const plans=fixtures('-replies'), ideas=fixtures('');
const sample=(i:number)=>compileGeneratedPlan(plans[i],ideas[i].text)!.game;
const play=(game:GameV6,cells:number[])=>cells.reduce(boardMove,startBoard(game)).state;

function verify(g:GameV6) {
  const snapshot=structuredClone(g);
  const proof=proveGeneratedRule(g);
  assert.ok(proof);
  const {allowed,blocked,edit,replay}=proof;
  assert.equal(play(g,blocked).won,false);
  assert.equal(play(g,allowed).won,true);
  assert.ok(generatedRuleOptions(g).includes(edit));
  const parent=randomUUID();
  const next=editGeneratedRule(g,edit,parent);
  assert.ok(next);
  assert.deepEqual(g,snapshot);
  assert.equal(next.revision.parent,parent);
  assert.deepEqual(g.world,next.world);
  assert.deepEqual(run(g,replay.segments,replay.ticks).state,replay.before);
  assert.deepEqual(run(next,replay.segments,replay.ticks).state,replay.after);
  assert.notEqual(replay.before.won,replay.after.won);
  const inputs=replay.segments.flatMap(s=>s.down && s.cell!==null ? [s.cell] : []);
  assert.equal(play(g,inputs).won,replay.before.won);
  assert.equal(play(next,inputs).won,replay.after.won);
  const a=certifyV6(g), b=certifyV6(next);
  assert.ok(a && b && replayWins(g,a) && replayWins(next,b));
  const preview=replayRuleChange(g,next,a,b);
  assert.ok(preview);
  assert.notEqual(ruleState(g,preview.before),ruleState(next,preview.after));
  const reverse=generatedRuleOptions(next).map(text=>editGeneratedRule(next,text,randomUUID()))
    .find(v=>v && JSON.stringify(v.rules)===JSON.stringify(g.rules));
  assert.ok(reverse && play(reverse,allowed).won && !play(reverse,blocked).won);
  return {next,proof};
}

test('Снижение порога: тот же маршрут открывает калитку на один предмет раньше, без дополнительного нажатия',()=>{
  const g=sample(0), {next,proof}=verify(g);
  assert.deepEqual(proof.blocked,proof.allowed.slice(0,-1));
  assert.ok(play(next,proof.blocked).won);
  assert.deepEqual(editGeneratedRule(g,'Теперь хватит двух желудей!',randomUUID())?.rules,next.rules);
  assert.ok(proveGeneratedRule(next));
});

test('Ручной порог оставляет последнее касание обязательным, а второй источник AND не исчезает',()=>{
  for (const i of [1,2]) {
    const {next,proof}=verify(sample(i));
    assert.equal(proof.allowed.at(-1),proof.cell);
    assert.ok(play(next,proof.blocked).won);
    assert.ok(!play(next,proof.blocked.slice(0,-1)).won);
    if (i===2) {
      assert.ok(!play(next,[proof.blocked[0],proof.cell]).won);
      assert.equal(editGeneratedRule(sample(i),'Теперь надо 1',randomUUID()),undefined);
    }
  }
});

for (const auto of [true,false]) test('Порог 1: режим срабатывания меняет итог того же хода, auto='+auto,()=>{
  const g=compileGeneratedPlan({
    hero:{name:'Я',icon:'cat'},
    objects:[{name:'рычаг',icon:'star',kind:'switch'},{name:'фонарь',icon:'bud',kind:'goal'}],
    rules:[{when:'рычаг',then:'включён'},{when:'фонарь',if:{рычаг:1},then:'зажжён'}],auto,
  },'Фонарь загорается, когда включу рычаг')!.game;
  const {next,proof}=verify(g);
  const finger=proof.allowed.slice(0,1);
  assert.equal(play(g,finger).won,auto);
  assert.equal(play(next,finger).won,!auto);
  assert.ok(!play(next,[proof.cell]).won);
  assert.deepEqual(next.rules.at(-1)?.if,g.rules.at(-1)?.if);
});

test('Нельзя доказать правило только подписью, недостижимой целью или механизмом вне компактной доски',()=>{
  const forged=sample(1);
  forged.rules.at(-1)!.if=[];
  assert.equal(proveGeneratedRule(forged),undefined);
  const impossible=sample(0);
  impossible.rules.at(-1)!.if![0].value=4;
  assert.equal(proveGeneratedRule(impossible),undefined);
  assert.deepEqual(generatedRuleOptions(lanternGame()),[]);
  assert.equal(proveGeneratedRule(lanternGame()),undefined);
  for (const text of ['Теперь нужно 0','Теперь нужно 5','Теперь нужно 2','Теперь нужно 1 шляпу','Теперь нужно 1 и открыть сразу']) {
    assert.equal(editGeneratedRule(sample(1),text,randomUUID()),undefined);
  }
});

test('Правка сохраняется в опубликованной версии и копии друга после снятия оригинала', t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const a=db.createSession('Добрый Филин 24',60000).session;
  const b=db.createSession('Летний Заяц 37',60000).session;
  const g=sample(2), proof=proveGeneratedRule(g)!;
  const original=db.saveV6(a.id,g,null,randomUUID());
  const edited=editGeneratedRule(g,proof.edit,original.id)!;
  const d=db.saveV6(a.id,edited,original.id,randomUUID());
  const p=db.publishV6(a,d.id,randomUUID(),true)!;
  const pub=db.publishedV6(p.id)!.game;
  assert.ok(!play(g,proof.blocked).won && play(pub,proof.blocked).won);
  const copy=db.saveV6(b.id,{...pub,revision:{...pub.revision,edit:'copy'}},null,randomUUID());
  assert.ok(db.withdraw(a.id,p.id));
  const friend=db.v6Draft(b.id,copy.id)!.game;
  assert.deepEqual(friend.rules,edited.rules);
  assert.ok(play(friend,proof.blocked).won && proveGeneratedRule(friend));
});
