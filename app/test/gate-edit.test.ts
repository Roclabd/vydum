import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { changeRule, replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { puzzleGame, puzzleOf, puzzles, type PuzzleId } from '../src/shared/mechanics/puzzles.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { startState, tick } from '../src/shared/v6/sim.ts';
import { openStore } from '../src/server/db.ts';

const game = (id:PuzzleId) => puzzleGame(puzzles.get(id)!, 187);
const examples: [PuzzleId,PuzzleId,string[]][] = [
  ['turn-keygate3','turn-keygate0',['без ключей','пусть откроется сразу','давай дверь сразу откроется без ключа','ключи больше не нужны','дверь без ключиков откроется','для двери нужно 0 ключей']],
  ['turn-keygate0','turn-keygate2',['теперь нужно два ключа','для двери хватит двух ключиков','два ключа','пусть ворота откроются с 2 ключами','откроется за два ключа','пару ключей','2 ключика для двери']],
  ['turn-keygate2','turn-keygate1',['мне хватит одного ключа','нужен 1 ключ','давай один ключик']],
  ['turn-keygate1','turn-keygate3',['все ключи','давай 3 ключика','Ворота откроются, только когда соберу три ключа']],
  ['turn-crateplate','turn-cratefree',['без кнопки','пусть ящик двигается сразу','коробку можно двигать без плиты']],
  ['turn-cratefree','turn-crateplate',['только после шага на кнопку','если я шагну на плиту, тогда ящик сдвинется']],
  ['turn-toylamp','turn-toyfree',['без фонарика','игрушки можно брать в темноте','можно собрать игрушки без света']],
  ['turn-toyfree','turn-toylamp',['только при свете','сначала включить свет']],
  ['turn-trainfix','turn-trainfree',['давай без ремонта','пусть поезд сразу едет','можно не чинить рельсы','паровозик поедет без починки','без ремонта запускай поезд','паровоз теперь едет без ремонта','пусть поезд едет сразу даже если рельсы сломаны','рельсы чинить не надо','без починки пусть едет поезд','пусть едет и так','можно сразу поехать']],
  ['turn-trainfree','turn-trainfix',['только после починки','пусть поезд едет после ремонта рельсов']],
  ['turn-zone-rain-lamp','turn-zone-rain-lamp2',['хватит двух капель','пусть гаснет от 2 капли','со второй капли']],
  ['turn-zone-rain-lamp2','turn-zone-rain-lamp',['одна капля','с первой капли']],
  ['turn-zone-shade-paint','turn-zone-sun-paint',['только на солнце']],
  ['turn-zone-sun-paint','turn-zone-shade-paint',['давай красить в тени']],
  ['turn-zone-rain-flowers','turn-zone-rain-blue',['только синий','полей только синий цветочек']],
  ['turn-zone-rain-blue','turn-zone-rain-flowers',['поливай оба цветка']],
  ['turn-lamp-mushrooms','turn-lamp-pair',['мне хватит двух грибов','собрать 2 грибочка']],
  ['turn-lamp-pair','turn-lamp-mushrooms',['теперь надо три гриба']],
  ['turn-ice-escape','turn-ice-long-leap',['хочу прыгнуть на 4 клетки']],
  ['turn-island-mail','turn-island-plank-mail',['дай трап к острову']],
];

test('разговорная правка: та же карта, разный результат ввода, победа и независимая копия',()=>{
  const store=openStore(':memory:');
  try {
    const friend=store.createSession('Тихий Кот 5',60_000).session;
    for (const [from,to,phrases] of examples) {
      for (const phrase of phrases) {
        // Each phrase starts an independent draft and publication scenario.
        const child=store.createSession('Яркий Май 6',60_000).session;
        const first=store.saveV6(child.id,game(from),null,randomUUID());
        const changed=changeRule(first.game,first.id,phrase)!;
        assert.ok(changed,phrase);
        assert.equal(puzzleOf(changed)?.id,to,phrase);
        assert.deepEqual(changed.world,first.game.world);
        const probe=replayRuleChange(first.game,changed)!;
        assert.ok(probe,phrase);
        assert.notEqual(ruleState(first.game,probe.before),ruleState(changed,probe.after),phrase);
        const win=certifyV6(changed)!;
        assert.ok(win && replayWins(changed,win),phrase);
        const record=store.saveV6(child.id,changed,first.id,randomUUID());
        const share=store.publishV6(child,record.id,randomUUID(),true)!;
        const published=store.publishedV6(share.id)!;
        const copy=store.saveV6(friend.id,{...published.game,revision:{...published.game.revision,parent:null,edit:'copy'}},null,randomUUID());
        assert.notEqual(copy.id,record.id);
        assert.equal(puzzleOf(copy.game)?.id,to);
        assert.ok(replayWins(copy.game,win),phrase);
      }
    }
  } finally {store.close()}
});

test('без ключей: первое нажатие открывает дверь, повторная правка возвращает требование',()=>{
  const original=game('turn-keygate3');
  const free=changeRule(original,randomUUID(),'Пусть откроется сразу')!;
  const locked=changeRule(free,randomUUID(),'Теперь нужно два ключа')!;
  assert.equal(startState(free).won,false);
  for (const [g,n] of [[original,3],[free,0],[locked,2]] as const) {
    for(let i=0;i<4;i++) {
      let state=startState(g);
      for(let j=0;j<i;j++) state=tick(g,tick(g,state,{cell:0,down:true}).state,{cell:0,down:false}).state;
      assert.equal(tick(g,state,{cell:1,down:true}).state.won,i>=n);
    }
  }
});

test('чужое условие, отрицание, недоступное число или вторая просьба не теряются молча',()=>{
  const negatives: [PuzzleId,string[]][]=[
    ['turn-keygate3',['убери ключи','убери кнопку взять ключ','сразу','не без ключей','пусть не откроется сразу','не надо два ключа','два или три ключа','нужно 4 ключа','ключи','три ключа','без ключей и зажги фонарь','за 10 ходов и два ключа','пусть сразу откроется и пройти за 20 ходов','без ремонта','пусть едет сразу']],
    ['turn-keygate0',['без ключей','теперь без ключиков','теперь 0 ключей']],
    ['turn-crateplate',['без кнопки не двигать','пускай не сдвинется сразу','без ремонта']],
    ['turn-toylamp',['не бери игрушки в темноте','без света и без кнопки']],
    ['turn-trainfix',['пусть не едет сразу','сразу после ремонта','без ремонта только по ночам','поезд нельзя запустить без ремонта']],
    ['turn-lamp-mushrooms',['теперь 1 гриб','хватит двух грибов и двух ключей']],
    ['turn-zone-rain-lamp',['3 капли','пусть не гаснет от 2 капель']],
    ['turn-ice-escape',['прыгнуть на 5 клеток','не прыгать на 4 клетки']],
  ];
  for (const [id,phrases] of negatives)
    for (const text of phrases) assert.equal(changeRule(game(id),randomUUID(),text),undefined,text);
});
