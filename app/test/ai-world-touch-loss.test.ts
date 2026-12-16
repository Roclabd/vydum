import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explicitTouchLosses, verifyExplicitTouchLoss } from '../src/server/ai-world/touch-loss.ts';
import { buildAiWorld } from '../src/server/ai-world/plan.ts';
import { validateAiWorldIntent } from '../src/server/ai-world/semantics.ts';
import { compile, play, prove, step, type AiWorld, type Direction } from '../src/shared/ai-world/engine.ts';

const idea = 'Я — ёж. Собери два кристалла и коснись флажка. Если коснёшься паука, сразу проиграешь.';
const room = (): AiWorld => ({
  title:'Кристаллы ежа', goal:'Два кристалла и флажок', hero:{name:'ёж',emoji:'🦔'},
  kinds: {
    crystal:{char:'a',name:'кристалл',emoji:'💎'}, flag:{char:'f',name:'флажок',emoji:'🚩'},
    spider:{char:'s',name:'паук',emoji:'🕷️'},
  },
  ground:['.....','.....','.....'], things:['.....','@asf.','..a..'],
  rules:[
    {when:'touch crystal',if:[],do:['count+1','remove it']},
    {when:'touch flag',if:['count>=2'],do:['win']},
    {when:'touch spider',if:[],do:['lose']},
  ], main:1,
});
function checked(world: AiWorld) {
  const game = compile(world);
  assert(!('err' in game));
  const proof = prove(game);
  assert(proof.ok);
  return { game, world, solution:proof.path };
}
const fail = (w: AiWorld, text=idea) => assert.equal(verifyExplicitTouchLoss(text,checked(w)),'trigger');
const pass = (w: AiWorld, text=idea) => assert.equal(verifyExplicitTouchLoss(text,checked(w)),undefined);

test('one open model-shaped fixture: old gate says yes even when a named danger is decorative or gone', () => {
  const full = {
    title:'Кристаллы ежа', goal:'Два кристалла и флажок', hero:{name:'ёж',emoji:'🦔'},
    things:[
      {id:'crystal',name:'кристалл',emoji:'💎',count:2,body:'item'},
      {id:'flag',name:'флажок',emoji:'🚩',count:1,body:'item'},
      {id:'spider',name:'паук',emoji:'🕷️',count:1,body:'item'},
    ], zones:[], forms:[],
    rules:[
      {event:'touch',thing:'crystal',zone:'',if:[],then:[{act:'add',name:'count',to:'',n:1},{act:'remove_it',name:'',to:'',n:0}],say:''},
      {event:'touch',thing:'flag',zone:'',if:[{check:'counter',name:'count',op:'>=',n:2}],then:[{act:'win',name:'',to:'',n:0}],say:''},
      {event:'touch',thing:'spider',zone:'',if:[],then:[{act:'lose',name:'',to:'',n:0}],say:''},
    ],main:1,
  };
  const present = {...full,rules:full.rules.slice(0,2)};
  const absent = {...present,things:present.things.slice(0,2)};
  for (const [plan,want] of [[full,undefined],[present,'trigger'],[absent,'trigger']] as const) {
    const built = buildAiWorld(plan);
    assert(built.ok,JSON.stringify(built));
    assert(validateAiWorldIntent(idea,plan,built).ok);
    assert.equal(verifyExplicitTouchLoss(idea,built),want);
  }
});

test('same snapshot and adjacent fork: down is play, right is a named touch and immediate loss', () => {
  const {game,...evidence} = checked(room());
  const before = play(game,'R');
  assert.equal(step(game,before,'D').end,'');
  assert.equal(step(game,before,'R').end,'lose');
  assert.equal(verifyExplicitTouchLoss(idea,evidence),undefined);
  const solid=room(); solid.kinds.spider.solid=true;
  pass(solid);
});

test('auto and zone defeat can coincide with contact without proving contact caused it', () => {
  for (const when of ['auto','enter trap']) {
    const fake=room();
    fake.kinds.trap={char:'z',name:'ловушка',emoji:'🔴'};
    fake.ground[1]='..z..';
    const active = {when,if: when==='auto' ? ['hero on trap'] : [],do:['lose']};
    fake.rules[2]=active;
    const {game}=checked(fake);
    const before=play(game,'R');
    assert.equal(step(game,before,'D').end,'');
    assert.equal(step(game,before,'R').end,'lose');
    fail(fake);
    // Adding the requested line alongside an unrelated fatal region is not
    // evidence if the same move still loses when that line is removed.
    fake.rules.push(room().rules[2]);
    fail(fake);
  }
});

test('later, guarded, and shadowed spider rules cannot promise immediate defeat', () => {
  const later=room(); later.rules[2]={ ...later.rules[2], if:['count>=2'] }; fail(later);
  const other=room(); other.kinds.spider.name='скорпион'; fail(other);
  const shadow=room(); shadow.rules.splice(2,0,{when:'touch spider',if:[],do:['count+1']}); fail(shadow);
  const same=room(); same.rules[2].if=['any spider']; pass(same);
});

test('an unreachable danger does not count; a reachable transform into the named danger can', () => {
  const sealed=room();
  sealed.kinds.wall={char:'z',name:'стена',emoji:'🧱',solid:true};
  sealed.ground=['...z.','....z','.....'];
  sealed.things=['....s','@a.f.','..a..'];
  fail(sealed);
  const after=room();
  after.kinds.web={char:'w',name:'паутина',emoji:'🕸️'};
  after.things[1]='@a.f.';
  after.things[0]='....w';
  after.rules.push({when:'touch web',if:[],do:['turn it spider']});
  const ev=checked(after);
  assert.equal(play(ev.game,ev.solution).obj.some(([id])=>id==='spider'),false);
  pass(after);
});

test('narrow Russian pattern uses actor agreement, noun inflection, and matching qualifiers', () => {
  const clauses = [
    'Если коснёшься паука, сразу проиграешь.',
    'Если ты дотронешься до паука, то сразу же проиграешь!',
    'Если я дотронусь до паука, я тут же проиграю.',
    'Если герой коснётся паука, то герой немедленно проиграет.',
    'Если заденешь паука, проиграешь',
  ];
  for(const text of clauses) { assert.deepEqual(explicitTouchLosses(text),['паука'],text); pass(room(),text); }
  const colored=room(); colored.kinds.spider.name='Красный паук';
  pass(colored,'Если коснёшься красного паука, проиграешь.');
  fail(colored,'Если коснёшься синего паука, проиграешь.');
  const snake=room(); snake.kinds.spider.name='Красная змея'; snake.kinds.spider.emoji='🐍';
  pass(snake,'Если дотронешься до красной змеи, проиграешь.');
});

test('negations, danger narration, optional, delayed and compound conditions abstain', () => {
  const bad = room(); bad.rules.pop();
  for (const text of [
    'Если не коснёшься паука, проиграешь.',
    'Если коснёшься паука, не проиграешь.',
    'В пещере живёт опасный паук. Собери кристаллы и коснись флажка.',
    'Если коснёшься паука или скорпиона, проиграешь.',
    'Если он коснётся паука, он проиграет.',
    'Если коснётся паука, проиграет.',
    'Если коснёшься паука, когда стемнеет, проиграешь.',
    'Если коснёшься паука с факелом, проиграешь.',
    'Если коснёшься паука после двух шагов, проиграешь.',
    'Если коснёшься паука, проиграешь через два хода.',
    'Если коснёшься первого паука, проиграешь.',
    'Если коснёшься его, проиграешь.',
    'Если коснёшься паука, то он проиграет.',
    'Если коснёшься паука, проиграешь?',
    'Может быть так: если коснёшься паука, проиграешь.',
    'Можно добавить паука. Если коснёшься паука, проиграешь.',
    'Ёж сказал: «Это важно! Если коснёшься паука, проиграешь!»',
    'Если коснёшься паука, то можешь проиграть.',
    'Если коснёшься паука, проиграешь или потеряешь жизнь.',
  ]) {
    assert.deepEqual(explicitTouchLosses(text),[],text);
    pass(bad,text);
  }
});

test('each independently named hazard needs proof and a real neighboring alternative', () => {
  const many=room();
  many.kinds.heat={char:'h',name:'огонь',emoji:'🔥'};
  many.things[2]='..a.h';
  const text=idea+' Если дотронешься до огня, проиграешь.';
  fail(many,text);
  many.rules.push({when:'touch heat',if:[],do:['lose']}); pass(many,text);
  const {game}=checked(many);
  const old=play(game,'RDRR');
  assert.equal(step(game,old,'U').end,'win');
  const choices = (['U','D','L','R'] as Direction[]).map(d=>step(game,old,d).end);
  assert(choices.includes('') && choices.includes('lose'));
});

test('explicit warning with repeated object and impersonal game-over both prove the same hazard', () => {
  for (const text of [
    'Не трогай акулу: коснёшься акулы — проиграешь.',
    'Если тронуть акулу, игра кончается проигрышем.',
  ]) {
    const good=room(); good.kinds.spider.name='акула'; good.kinds.spider.emoji='🦈';
    const ev=checked(good);
    assert.equal(play(ev.game,ev.solution).end,'win');
    assert.equal(play(ev.game,'RR').end,'lose');
    pass(good,text);
    const decorative=room(); decorative.kinds.spider.name='акула'; decorative.rules.pop();
    fail(decorative,text);
    fail(room(),text);
  }
  for (const text of [
    'Не трогай акулу: коснёшься дельфина — проиграешь.',
    'Не трогай красную акулу: коснёшься синей акулы — проиграешь.',
    'Если тронуть акулу или дельфина, игра кончается проигрышем.',
    'Если тронуть акулу, игра не кончается проигрышем.',
    'Если тронуть акулу, игра кончается проигрышем?',
  ]) assert.deepEqual(explicitTouchLosses(text),[],text);
});
