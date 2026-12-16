import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionIntent, type GateId } from '../src/shared/mechanics/conditions.ts';
import { puzzles, puzzleGame, puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import { changeRule, replayRuleChange, ruleOptions, ruleState } from '../src/shared/v6/rule-edit.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { run, startState, tick } from '../src/shared/v6/sim.ts';
import { rendererFor } from '../src/shared/v6/board.ts';

import { randomUUID } from 'node:crypto';
import { openStore } from '../src/server/db.ts';
import { choiceGame, conditionChoices, conditionGame, conditionIntent as routeCondition } from '../src/server/clarification.ts';
import { storyGates } from '../src/shared/v6/story-gate.ts';
import { orderedGateTasks } from '../src/shared/v6/ordered-gate.ts';
import { zoneTasks } from '../src/shared/v6/zone.ts';

import { motionGateTasks } from '../src/shared/v6/motion-gate.ts';
import { lightGateTasks } from '../src/shared/v6/light-gate.ts';

const id = '65065620-032c-492e-adf7-3abcf137362a';
const game = (g: GateId) => puzzleGame(puzzles.get(g)!,41);
function play(g: ReturnType<typeof game>, presses: number[]) {
  return presses.reduce((s,cell)=>tick(g,tick(g,s,{cell,down:true}).state,{cell,down:false}).state,startState(g));
}

test('условия срабатывают только при полном совпадении грамматики',()=>{
  const examples = [
    ['Коробка движется, только если я наступил на кнопку','turn-crateplate'],
    ['Если я шагну на плиту, тогда ящик сдвинется','turn-crateplate'],
    ['В тёмной комнате зажгу лампу и после этого соберу игрушки','turn-toylamp'],
    ['Я чиню железную дорогу и запускаю поезд только после ремонта','turn-trainfix'],
    ['Ворота откроются, только когда соберу два ключа','turn-keygate2'],
    ['Дверь не откроется, пока не соберу три ключа','turn-keygate3'],
  ] as const;
  for (const [phrase, id] of examples) assert.deepEqual(conditionIntent(phrase),{mode:'play',id},phrase);
  assert.deepEqual(conditionIntent('Дверь откроется, когда соберу ключи'),{mode:'choose',family:'keys',missing:'count'});
  assert.deepEqual(conditionIntent('Дверь откроется, только когда соберу ключи'),{mode:'choose',family:'keys',missing:'count'});
  assert.deepEqual(conditionIntent('Дверь откроется, только когда соберу все ключи'),{mode:'play',id:'turn-keygate3'});
  assert.deepEqual(conditionIntent('Дверь откроется, только когда соберу все ключи и зажгу факел'),{mode:'choose',family:'keys'});
  assert.deepEqual(conditionIntent('Дверь откроется, только когда соберу четыре ключа'),{mode:'choose',family:'keys'});
  assert.deepEqual(conditionIntent('Ящик сдвинется, только пока держу кнопку'),{mode:'choose',family:'crate'});
  assert.deepEqual(conditionIntent('Если я шагну на плиту, тогда ящик сдвинется и взлетит'),{mode:'choose',family:'crate'});
  assert.equal(conditionIntent('Робот доставляет письма'),undefined);
  for (const text of [
    'Ворота откроются, только когда включу фонарик',
    'Ищу клад на острове по двум маякам рядом с морем',
    'Делаю поворот на острове рядом с морем',
  ]) assert.equal(routeCondition(text),undefined,text);
});

const cases: {id:GateId;edit:string;newId:GateId;bad:number[];good:number[];before:RegExp;after:RegExp}[] = [
  {id:'turn-keygate3',edit:'Теперь для двери нужно два ключа',newId:'turn-keygate2',
    bad:[0,0,1],good:[0,0,0,1],before:/дверь не открылась/i,after:/победа/i},
  {id:'turn-crateplate',edit:'Теперь ящик двигается без кнопки',newId:'turn-cratefree',
    bad:[2],good:[0,1,2,2,2],before:/ящик: клетка 3/i,after:/ящик: клетка 4/i},
  {id:'turn-toylamp',edit:'Теперь игрушки можно собрать без лампы',newId:'turn-toyfree',
    bad:[1],good:[0,1,1,1],before:/игрушки: 0/i,after:/игрушки: 1/i},
  {id:'turn-trainfix',edit:'Теперь поезд можно запустить без ремонта',newId:'turn-trainfree',
    bad:[1],good:[0,1],before:/поезд не тронулся/i,after:/победа/i},
];
for (const c of cases) test(c.id+': причина, правка, та же карта, победа и повтор прогона',()=>{
  const original = game(c.id);
  const revised = changeRule(original,id,c.edit)!;
  assert.ok(revised);
  assert.equal(puzzleOf(revised)?.id,c.newId);
  assert.equal(rendererFor(revised),'turn');
  assert.deepEqual(revised.world,original.world);
  assert.deepEqual(puzzleOf(revised)?.buttons,puzzleOf(original)?.buttons);
  assert.equal(revised.revision.parent,id);
  assert.equal(revised.revision.edit,'rule-gate');
  assert.match(ruleState(original,play(original,c.bad)),c.before);
  assert.match(ruleState(revised,play(revised,c.bad)),c.after);
  assert.equal(play(original,c.good).won,true);
  assert.equal(play(revised,c.good).won,true);
  const pa=certifyV6(original)!,pb=certifyV6(revised)!;
  assert.ok(pa && replayWins(original,pa));
  assert.ok(pb && replayWins(revised,pb));
  const preview=replayRuleChange(original,revised,pa,pb)!;
  assert.match(ruleState(original,run(original,preview.segments,preview.ticks).state),c.before);
  assert.match(ruleState(revised,run(revised,preview.segments,preview.ticks).state),c.after);
  assert.equal(changeRule(original,id,c.edit+' и пусть кот полетит'),undefined);
});

test('составные условия с лишней просьбой: только явная замена и все кнопки рабочие',()=>{
  for (const phrase of [
    'На станциях выгружаю ящики, затем меняю путь поезда и спасаю щенка',
    'После каждого третьего шага кладу печать и только после всех открываю дверь за 5 секунд',
    'Зажгу четыре маяка и потом строю домики на тех же островах лишь по ночам',
    'Если письмо мокрое, сушу его, а сухое сразу несу адресату и получаю монеты',
    'Кот раскрашивает плитки только в тени и ловит бабочек',
    'Дождь гасит лампу и открывает ворота',
    'Пеку десерт, потом везу его мимо горячих камней, чтобы не растаял и не упал',
    'На острове сначала открою ворота, а дом сперва поставлю на берегу',
    'Облако поливает цветы и пчёл',
    'Фея несёт конверт на остров, только когда он подплывёт за 10 секунд',
    'Тень закрывает луч маяка и спасает зайца',
    'Грибы растут на свету, если пойдёт дождь',
    'Еду по льду, если он треснет, не прыгаю на берег',
  ]) {
    const reply = routeCondition(phrase);
    assert.ok(reply?.mode==='choose',phrase);
    const {choices} = conditionChoices(reply);
    assert.ok(choices.length>=2);
    for(const choice of choices) {
      assert.match(choice.label,/^Вместо/);
      const game = choiceGame(choice.id)!;
      assert.equal(game.version,6);
      assert.ok(certifyV6(game),choice.id);
    }
  }
});

test('каждая новая сцена: SQLite, все правки, публикация и самостоятельная копия без роста лимита 4096',()=>{
  const store = openStore(':memory:');
  try {
    const bob = store.createSession('Тихий Кот 5',60_000).session;
    const scenes = {...storyGates,...orderedGateTasks,...zoneTasks,...lightGateTasks,...motionGateTasks};
    let largest = 0, edits = 0;
    for (const key of Object.keys(scenes) as (keyof typeof scenes)[]) {
      const original = conditionGame(`turn-${key}`,2**31-1)!;
      const a = certifyV6(original)!;
      for(const option of ruleOptions(original)){
        // Independent edits each get their own publisher; the production quota stays on.
        const alice = store.createSession('Тихий Ёжик 7',60_000).session;
        const input = store.saveV6(alice.id,original,null,randomUUID());
        const revised = changeRule(original,input.id,option)!;
        const b = certifyV6(revised)!;
        assert.ok(b && replayWins(revised,b),key+': '+option);
        assert.ok(replayRuleChange(original,revised,a,b),key+': '+option);
        if (revised.limit?.by==='moves' && !revised.difficulty) {
          const next = ruleOptions(revised)[0];
          assert.notEqual(next,option,key);
          const again = changeRule(revised,input.id,next)!;
          assert.ok(replayRuleChange(revised,again,b,certifyV6(again)),key);
        }
        const saved = store.saveV6(alice.id,revised,input.id,randomUUID());
        const row = store.publishV6(alice,saved.id,randomUUID(),true)!;
        const share = store.publishedV6(row.id)!;
        assert.equal(share.allowCopy,true);
        assert.deepEqual(share.game.rules,revised.rules);
        const copy = store.saveV6(bob.id,{...share.game,revision:{...share.game.revision,parent:null,edit:'copy'}},null,randomUUID());
        assert.notEqual(saved.id,copy.id);
        assert.ok(replayWins(copy.game,b));
        largest = Math.max(largest, ...[original,revised,copy.game].map(g=>JSON.stringify(g).length));
        edits++;
      }
    }
    assert.ok(largest<=4096);
    console.log(JSON.stringify({scenes:Object.keys(scenes).length,edits,largest}));
  } finally {store.close()}
});

test('оптика и движение: одна карта, проверенный ход, а не только смена названия',()=>{
  for (const [source, edit, target, from, to] of [
    ['turn-lamp-mushrooms','Теперь достаточно собрать два гриба','turn-lamp-pair',/Освети каждую полянку/,/Победа/],
    ['turn-ice-escape','Удлинить прыжок до четырёх клеток','turn-ice-long-leap',/пока не допрыгнуть/,/Ты на берегу/],
    ['turn-island-mail','Добавить короткий трап','turn-island-plank-mail',/Мешает вода/,/Фея прошла по трапу/],
  ] as const) {
    const original = conditionGame(source,1)!;
    assert.ok(ruleOptions(original).includes(edit));
    assert.equal(changeRule(original,id,edit+' и запусти гонку'),undefined);
    const changed = changeRule(original,id,edit)!;
    assert.equal(puzzleOf(changed)?.id,target);
    assert.deepEqual(original.world,changed.world);
    assert.deepEqual(puzzleOf(original)?.buttons,puzzleOf(changed)?.buttons);
    const replay = replayRuleChange(original,changed)!;
    assert.match(ruleState(original,replay.before),from);
    assert.match(ruleState(changed,replay.after),to);
  }
});
