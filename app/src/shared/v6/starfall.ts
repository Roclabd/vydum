import { validateV6, type GameV6, type Kind, type V6Object } from './contract.ts';
import { around, inputAt, startState, tick, type SimObject, type SimState } from './sim.ts';
import { STARTER_CARDS } from './starter-card-list.ts';
import type { Certificate, RuleReplay } from './quality.ts';

const side = 6, cafe = 11;
const card = STARTER_CARDS.find(entry=>entry.id==='starfall-cafe')!;
const cell = (o: {x:number; y:number}) => o.y * side + o.x;
const point = (n: number) => ({x: n % side, y: Math.floor(n / side)});
const place = (o: SimObject, n: number) => Object.assign(o, point(n));
const distance = (a: number, b: number) =>
  Math.abs(a % side - b % side) + Math.abs(Math.floor(a / side) - Math.floor(b / side));
const obj = (id: string, kind: Kind, n: number, vars: V6Object['vars'] = {}): V6Object =>
  ({id,kind,...point(n),vars});

// Two new warnings per move. The same schedule runs under both laws.
// No wall-clock time, RNG, or implicit server state is used in a replay.
const sky = [[24,19],[18,20],[12,26],[13,27],[7,21],[8,34],[9,16],[10,25],[28,22],[6,33]] as const;

export function starfallGame(seed = 0, double = false): GameV6 {
  const size = double ? 2 : 1;
  return validateV6({
    version: 6, revision: {engine:'v6.1', parent:null, seed, edit:null},
    intent: {role:'dragon', actions:['herd','search','cook'], forbidden:[], promises:[]},
    controls: {kind:'tap'},
    world: {dim:'2d', w:side, h:side, walk:{every:1,solid:['wall']}, objects:[
      obj('starfall-dragon','hero',30,{count:0,light:0}),
      obj('star-cafe','source',cafe,{count:size}),
      obj('guest-a','client',31,{light:1}), obj('guest-b','client',14),
      ...sky[0].map(n=>obj('shade-'+n, 'shade', n,{count:size})),
    ]},
    rules: [{
      id:'starfall-serve',when:{on:'tick',every:1,kinds:['friend']},
      if:[{of:'hero',var:'count',op:'>=',value:3}],
      then:[{do:'become',to:{rel:'self'},kind:'served'}],
    }],
    goal:{type:'count',kind:'served',atLeast:2},
    presentation:{
      hero:'dragon',title:card.title,camera:'top',sound:true,
      names:{client:'Гость',source:'Кафе',friend:'Гость в кафе',served:'С мороженым',
        house:'Гость убежал домой',shade:'Скоро упадёт звезда',star:'Звёзды'},
      hints:['Иди по соседним клеткам. Подойди к гостям и отведи обоих в кафе.',
        'Собери три звезды для мороженого. Если звезда заденет гостя, он убежит домой.',
        double?'Из каждой тени через два хода падают две звезды.':'Из каждой тени на следующем ходу падает звезда.'],
    },
  });
}

export function isStarfall(g: GameV6): boolean {
  return g.world.objects[0]?.id==='starfall-dragon' && g.world.w===side && g.world.h===side &&
    !!g.world.walk && g.world.objects[1]?.id==='star-cafe' && g.rules.some(r=>r.id==='starfall-serve');
}

export function editStarfall(g: GameV6, text: string, parent: string | null = null): GameV6 | undefined {
  if (!isStarfall(g)) return;
  const phrase = text.normalize('NFC').toLowerCase().replace(/ё/gu,'е')
    .replace(/[,.!?]/gu,' ').trim().replace(/\s+/gu,' ').replace(/^(?:(?:теперь|пусть|снова|давай|опять) )+/u,'');
  const match = /^(?:звезды (?:падают|падали|будут падать|летят) по (две|2|одной|1)|по (две|2|одной|1) звезд[ые])$/u.exec(phrase);
  if (!match) return;
  const double = ['две','2'].includes(match[1] ?? match[2]);
  if ((g.world.objects[1].vars?.count===2)===double) return;
  const next = starfallGame(g.revision.seed,double);
  return validateV6({
    ...g, world: next.world,
    revision: {...g.revision, parent, edit: double ? 'rule-starfall-double' : 'rule-starfall-single'},
    presentation: {...g.presentation, hints: next.presentation.hints},
  });
}

export const starfallLost = (s: SimState) => s.objects.some(o=>o.kind==='house');

// Called on the freshly cloned simulation after the walk step and before
// the normal v6 tick rules. A release, pause or invalid tap costs no turn.
// guest.light=1 follows; hero.light is the phase (survives save/replay).
export function starfallStep(g: GameV6, prev: SimState, s: SimState): void {
  if (prev.hero===s.hero) return;
  const dragon = s.objects[s.heroIndex];
  if (starfallLost(prev)) {
    s.hero = prev.hero;
    place(dragon,s.hero);
    return;
  }
  const guests = s.objects.filter(o=>o.kind==='client');
  // If the dragon walked into a guest, let that guest swap cells first.
  guests.sort((a,b)=>Number(cell(b)===s.hero)-Number(cell(a)===s.hero));
  for (const guest of guests) {
    const from = cell(guest);
    if (distance(from,s.hero)<=1) guest.vars.light = 1;
    if (!guest.vars.light || distance(from,s.hero)===1) continue;
    const free = around(g,from).filter(n=>n!==s.hero && !guests.some(o=>cell(o)===n));
    const next = free.includes(prev.hero) ? prev.hero :
      free.sort((a,b)=>distance(a,s.hero)-distance(b,s.hero))[0];
    if (next!==undefined) place(guest,next);
  }

  const size = s.objects[1].vars.count===2 ? 2 : 1;
  const falling: SimObject[] = [];
  for (const o of s.objects) {
    if (o.kind!=='shade') continue;
    o.vars.count = (o.vars.count??1)-1;
    if (o.vars.count===0) falling.push(o);
  }
  for (const shadow of falling) {
    const n = cell(shadow);
    const hit = guests.find(o=>cell(o)===n);
    if (hit) {
      hit.kind = 'house';
      const home = g.world.objects.find(o=>o.id===hit.id);
      if (home) place(hit,cell(home));
    } else {
      const pile = s.objects.find(o=>o.kind==='star' && cell(o)===n);
      if (pile) pile.vars.count = Math.min(1000,(pile.vars.count??0)+size);
      else s.objects.push({id:'star-'+n,kind:'star',...point(n),vars:{count:size}});
    }
  }
  const caught = s.objects.find(o=>o.kind==='star' && cell(o)===s.hero);
  if (caught) dragon.vars.count = Math.min(1000,(dragon.vars.count??0)+(caught.vars.count??0));
  s.objects = s.objects.filter(o=>!falling.includes(o) && o!==caught);
  // A guest is safe only AFTER reaching the café, not while crossing a shadow.
  if (s.hero===cafe) for (const guest of guests) {
    if (guest.kind==='client' && guest.vars.light && distance(cell(guest),cafe)<=1) {
      place(guest,cafe);
      guest.kind = 'friend';
    }
  }
  dragon.vars.light = ((dragon.vars.light??0)+1)%sky.length;
  for (const n of sky[dragon.vars.light]) {
    s.objects.push({id:'shade-'+n,kind:'shade',...point(n),vars:{count:size}});
  }
  s.moves = (s.moves??0)+1;
}

export const startStarfall = (double=false) => startState(starfallGame(0,double));
export function moveStarfall(state: SimState, target: number, game?: GameV6): SimState {
  const g = game ?? starfallGame(0,state.objects[1].vars.count===2);
  if (state.won || state.error || starfallLost(state) || !around(g,state.hero).includes(target)) return state;
  return tick(g,state,{cell:target,down:true}).state;
}

// Bounded iterative deepening; before both guests are delivered, distance
// to the café is a lower bound. No solution is returned when the cap is hit.
export function solveStarfall(double=false, g=starfallGame(0,double)): number[] | undefined {
  const start = startState(g);
  let remaining = 12000;
  function search(s: SimState, left: number): number[] | undefined {
    if (s.won) return [];
    if (!left || remaining<=0 || starfallLost(s) ||
        (s.objects.some(o=>o.kind==='client') && distance(s.hero,cafe)>left)) return;
    remaining--;
    for (const target of around(g,s.hero).sort((a,b)=>distance(a,cafe)-distance(b,cafe))) {
      const tail = search(moveStarfall(s,target,g),left-1);
      if (tail) return [target,...tail];
    }
  }
  for (let depth=distance(start.hero,cafe); depth<=16 && remaining>0; depth++) {
    const path = search(start,depth);
    if (path) return path;
  }
}

export function starfallCertificate(g: GameV6): Certificate | undefined {
  if (!isStarfall(g)) return;
  const path = solveStarfall(g.world.objects[1].vars?.count===2,g);
  if (!path) return;
  return {trajectory:[], ticks:path.length, segments:path.map((cell,from)=>({cell,from,down:true}))};
}

// Replay through the first actual hit, not the first different countdown.
export function starfallReplay(before: GameV6, after: GameV6, a?: Certificate, b?: Certificate): RuleReplay | undefined {
  if (!isStarfall(before) || !isStarfall(after)) return;
  const wasDouble = before.world.objects[1].vars?.count===2;
  if (wasDouble===(after.world.objects[1].vars?.count===2)) return;
  const proof = wasDouble ? b ?? starfallCertificate(after) : a ?? starfallCertificate(before);
  if (!proof?.segments?.length) return;
  let left = startState(before), right = startState(after);
  for (let t=0;t<proof.ticks;t++) {
    const input = inputAt(proof.segments,t);
    left = tick(before,left,input).state;
    right = tick(after,right,input).state;
    if (starfallLost(left)!==starfallLost(right)) {
      return {segments:proof.segments.filter(step=>step.from<=t),ticks:t+1,before:left,after:right};
    }
  }
}

export function starfallMessage(state: SimState): string {
  if (state.won) return 'Победа! Оба гостя получили звёздное мороженое.';
  if (starfallLost(state)) return 'Звезда задела гостя, и он убежал домой. Попробуй другой путь.';
  const safe = state.objects.filter(o=>o.kind==='friend' || o.kind==='served').length;
  const stars = state.objects[state.heroIndex].vars.count??0;
  return 'Оба гостя в безопасности. В кафе: '+safe+' из 2. Звёзд: '+stars+'. Нужно 3.';
}
