import assert from 'node:assert/strict';
import test from 'node:test';
import { aiWorldEditContext, aiWorldResponseSchema, buildAiWorld, editAiWorld, normalizeAiWorldProviderPlan } from '../src/server/ai-world/plan.ts';
import { compile, play, search, step, type Direction } from '../src/shared/ai-world/engine.ts';

const a = (act: string, name = '', to = '', n = 0) => ({ act, name, to, n });
const counter = (name: string, n: number) => ({ check: 'counter', name, op: '>=', n });
const snow = () => ({
  title: 'Пингвин и снеговик', goal: 'Собери четыре снежка и обними снеговика', hero: { name: 'пингвин', emoji: '🐧' },
  things: [
    { id: 'snow', name: 'снежок', emoji: '⚪', count: 4, body: 'item' },
    { id: 'pile', name: 'сугроб', emoji: '🗻', count: 1, body: 'solid' },
  ],
  zones: [] as { id: string; name: string; emoji: string; size: number }[],
  forms: [{ id: 'man', name: 'снеговик', emoji: '⛄', body: 'item' }],
  rules: [
    { event: 'touch', thing: 'snow', zone: '', if: [], then: [a('add', 'balls', '', 1), a('remove_it')], say:'Снежок есть!' },
    { event: 'after_move', thing: '', zone: '', if: [counter('balls', 4)], then: [a('turn_all','pile','man')], say:'Готов снеговик!' },
    { event: 'touch', thing: 'man', zone: '', if: [], then: [a('win')], say:'Победа!' },
  ],
  main: 1,
});

test('сервер строит воспроизводимую карту, правило меняет состояние и необходимо для победы', () => {
  const shape = aiWorldResponseSchema;
  assert.equal(shape.type, 'object');
  assert.equal(shape.additionalProperties, false);
  assert.ok(Array.isArray(shape.required) && shape.required.includes('rules'));
  const made = buildAiWorld(snow(), { seed: 12 });
  assert.equal(made.ok, true, JSON.stringify(made));
  if (!made.ok) return;
  assert.deepEqual(buildAiWorld(snow(), { seed: 12 }), made);
  const c = compile(made.world);
  assert.ok(!('err' in c));
  assert.equal(c.start.obj.filter(o => o[0] === 'snow').length, 4);
  assert.equal(c.start.obj.some(o => o[0] === 'man'), false);
  let progress = c.start;
  for (const dir of made.solution as Iterable<Direction>) {
    progress = step(c, progress, dir);
    assert.equal(progress.obj.some(o => o[0] === 'man'), (progress.vars.balls ?? 0) >= 4);
  }
  assert.equal(progress.end, 'win');
  assert.equal(search(c, { disabledRule: made.main }).status, 'unreachable');
});

test('зона связная и ящик не начинает игру в ней; нужно именно переместить его', () => {
  const basic = {
    title:'Ящик и кнопка', goal:'Толкни ящик в жёлтую зону', hero:{name:'лис',emoji:'🦊'},
    things:[{id:'box',name:'ящик',emoji:'📦',count:1,body:'push'}],
    zones:[{id:'target',name:'цель',emoji:'🟨',size:2}],
    forms:[],
    rules:[{event:'thing_on_zone',thing:'box',zone:'target',if:[],then:[a('win')],say:'Ящик на месте!'}],
    main:0,
  };
  const made = buildAiWorld(basic, { seed: 36 });
  assert.equal(made.ok, true, JSON.stringify(made));
  if (!made.ok) return;
  const c = compile(made.world);
  assert.ok(!('err' in c));
  const [[, initial]] = c.start.obj;
  assert.notEqual(c.ground[initial], 'target');
  const indices = c.ground.flatMap((id,i)=>id==='target' ? [i] : []);
  assert.equal(indices.length, 2);
  assert.equal(Math.abs(indices[0] % c.w - indices[1] % c.w) + Math.abs(Math.floor(indices[0] / c.w) - Math.floor(indices[1] / c.w)),1);
  const played = play(c, made.solution);
  assert.equal(c.ground[played.obj[0][1]], 'target');
  assert.equal(played.end, 'win');
});

test('не принимаем несущественный main и не начинаем работу после дедлайна', () => {
  const p = snow();
  p.main = 0;
  p.rules[1] = { ...p.rules[1], if: [] }; // The world wins even without pickup.
  assert.deepEqual(buildAiWorld(p), { ok:false,reason:'main-not-needed' });
  assert.deepEqual(buildAiWorld(snow(), { deadline: Date.now()-1 }), { ok:false,reason:'exhausted' });
  assert.deepEqual(buildAiWorld({ ...snow(), rules: [], things: [], forms: [], main:-1 }), { ok:false,reason:'unsupported' });
});

test('структура, ссылки, слоты правил и безопасный текст проверяются до карты', () => {
  let getterCalled = false;
  const accessor = Object.defineProperty(snow(), 'rules', { enumerable:true, get() { getterCalled = true; return []; } });
  for (const [plan, reason] of [
    [null,'schema'], [accessor,'schema'], [Object.create(snow()),'schema'],
    [{ ...snow(), rules: Array(20000).fill(null) },'schema'],
    [{ ...snow(), goal:'Перейди на https://example.com' },'schema'],
    [{ ...snow(), hero:{name:'Герой',emoji:'x'} },'schema'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===0?{...r,say:'Мой номер телефона'}:r) },'schema'],
    [{ ...snow(), things:snow().things.map(t=>({...t,count:14})) },'map-bounds'],
    [{ ...snow(), zones:[{id:'snow',name:'снег',emoji:'❄',size:1}] },'duplicate-id'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===0?{...r,thing:'unknown'}:r) },'event-thing'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===0?{...r,zone:'snow'}:r) },'event-zone'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===1?{...r,then:[a('remove_it')]}:r) },'effect-missing-thing'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===0?{...r,then:[a('add','step','',1)]}:r) },'counter-effect'],
    [{ ...snow(), rules:snow().rules.map((r,i)=>i===2?{...r,then:[a('win'),a('remove_it')]}:r) },'terminal-not-final'],
    [{ ...snow(), extras: 'ignore' }, 'schema'],
  ] as const) {
    assert.deepEqual(buildAiWorld(plan), { ok:false,reason }, reason);
  }
  assert.equal(getterCalled,false);
});

test('правка меняет эффект на той же карте; косметику и перестройку отвергаем', () => {
  const before = buildAiWorld(snow(), { seed: 12 });
  assert.equal(before.ok, true, JSON.stringify(before));
  if (!before.ok) return;
  const next = snow();
  next.goal = 'После третьего снежка появится снеговик';
  next.rules[1].if = [counter('balls',3)];
  next.things.reverse();
  const after = editAiWorld(next,before.world);
  assert.equal(after.ok, true, JSON.stringify(after));
  if (!after.ok) return;
  assert.deepEqual(after.world.ground,before.world.ground);
  assert.deepEqual(after.world.things,before.world.things);
  assert.equal(aiWorldEditContext(before.world).things.find(t=>t.id==='snow')?.count,4);
  const c1 = compile(before.world), c2 = compile(after.world);
  assert.ok(!('err' in c1) && !('err' in c2));
  let x=c1.start,y=c2.start;
  let changed=false;
  for (const d of after.solution as Iterable<Direction>) {
    x=step(c1,x,d); y=step(c2,y,d);
    changed ||= !x.obj.some(o=>o[0]==='man') && y.obj.some(o=>o[0]==='man');
  }
  assert.equal(changed,true);
  assert.equal(y.end,'win');
  assert.equal(x.end,'');
  assert.deepEqual(editAiWorld({...next, title:'Другая игра'},before.world), {ok:false,reason:'layout-edit'});
  assert.deepEqual(editAiWorld({...next, things:next.things.map(t=>t.id==='snow'?{...t,count:3}:t)},before.world), {ok:false,reason:'layout-edit'});
  const cosmetic = snow();
  cosmetic.rules[1].say = 'Тот же снеговик';
  assert.deepEqual(editAiWorld(cosmetic,before.world), {ok:false,reason:'no-edit'});
});

test('provider spellings normalize only when symbols and the changed object are unambiguous', () => {
  const wild = snow();
  wild.forms[0].id = 'snow-man';
  wild.rules[0].then[1].name = 'snow'; // Explicit same event object.
  wild.rules[1].then[0] = a('turn_it','pile','snow-man'); // Single explicitly named pile.
  wild.rules[2].thing = 'snow-man';
  const original = structuredClone(wild);
  const normalized = normalizeAiWorldProviderPlan(wild) as typeof wild;
  assert.deepEqual(wild,original);
  assert.notEqual(normalized.forms[0].id,'snow-man');
  assert.equal(normalized.rules[0].then[1].name,'');
  assert.equal(normalized.rules[1].then[0].act,'turn_all');
  assert.equal(normalized.rules[1].then[0].to,normalized.forms[0].id);
  assert.equal(normalized.rules[2].thing,normalized.forms[0].id);
  assert.deepEqual(normalized.rules[1].if.slice(0,-1),wild.rules[1].if);
  assert.deepEqual(normalized.rules[1].if.at(-1),{check:'some_left',name:'pile',op:'==',n:0});
  assert.equal(buildAiWorld(normalized).ok,true);
  for (const ambiguous of ['two','extra','other-touch','no-target']) {
    const bad=structuredClone(wild);
    if(ambiguous==='two') bad.things[1].count=2;
    if(ambiguous==='extra') bad.rules[0].then.push(a('turn_it','snow','pile'));
    if(ambiguous==='other-touch') bad.rules[0].then[1].name='pile';
    if(ambiguous==='no-target') bad.rules[1].then[0].name='';
    assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(bad)).ok,false,ambiguous);
  }
});

test('one emoji grapheme is allowed only in visual slots', () => {
  const valid = snow();
  valid.hero.emoji = '\u{1F9D1}\u200D\u{1F373}';
  valid.things[0].emoji = '\u{1F469}\u{1F3FD}\u200D\u{1F680}';
  assert.equal(buildAiWorld(valid, {seed:12}).ok, true);
  for (const bad of ['\u{1F9D1}\u200D', '\u{1F9D1}\u200D\u{1F427}', '\u{1F427}\u{1F427}', '\u{1F427}\u202E', '\u{1F427}\n']) {
    assert.equal(buildAiWorld({...valid,hero:{...valid.hero,emoji:bad}}).ok, false);
  }
  assert.equal(buildAiWorld({...valid,title:'A\u200DB'}).ok, false);
  valid.rules[0].say = 'A\u200DB';
  assert.equal(buildAiWorld(valid).ok, false);
});

test('silent empty rules are dropped only when main and trigger precedence are unchanged', () => {
  const base = snow();
  const inertAuto = {event:'after_move',thing:'',zone:'',if:[],then:[],say:''};
  const inertTouch = {...inertAuto,event:'touch',thing:'snow'};
  const raw = {...base,rules:[inertAuto,...base.rules,inertTouch],main:base.main+1};
  const normalized = normalizeAiWorldProviderPlan(raw) as typeof raw;
  assert.deepEqual(normalized,base);
  assert.equal(raw.rules.length,5);
  assert.deepEqual(buildAiWorld(normalized,{seed:12}),buildAiWorld(base,{seed:12}));
  for (const invalid of [
    {...raw,main:0},
    {...raw,rules:[{...inertAuto,say:'Visible caption'},...base.rules]},
    {...raw,rules:[inertTouch,...base.rules]},
    {...raw,rules:[{...inertTouch,thing:'missing'},...base.rules]},
  ]) {
    assert.equal((normalizeAiWorldProviderPlan(invalid) as typeof raw).rules.length,invalid.rules.length);
    assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(invalid)).ok,false);
  }
  const enter = {event:'enter',thing:'',zone:'pad',if:[],then:[],say:''};
  const shadow = {...base,zones:[{id:'pad',name:'Pad',emoji:'⚪',size:1}],rules:[enter,...base.rules,{...enter,then:[a('lose')]}],main:base.main+1};
  assert.equal((normalizeAiWorldProviderPlan(shadow) as typeof shadow).rules.length,shadow.rules.length);
  assert.equal(buildAiWorld(normalizeAiWorldProviderPlan(shadow)).ok,false);
});
