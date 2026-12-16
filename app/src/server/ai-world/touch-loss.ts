import { compile, step, type AiWorld, type CompiledWorld, type Direction, type WorldState } from '../../shared/ai-world/engine.ts';
import { matchCollectName } from './collect-macro.ts';

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
const atoms = '[а-я]{2,24}(?:-[а-я]{2,18})?';
const contact = '(?:коснусь|коснешься|коснется|дотронусь до|дотронешься до|дотронется до|задену|заденешь|заденет)';
const lose = '(?:проиграю|проиграешь|проиграет)';
const clause = new RegExp(
  '^если (?:(я|ты|он|она|герой|игрок) )?(' + contact + ') (' + atoms + '(?: ' + atoms +
    '){0,2}), *(?:то )?(?:(я|ты|он|она|герой|игрок) )?(?:(?:сразу(?: же)?|тут же|немедленно) )?(' +
    lose + ')$', 'u',
);
const named = '(' + atoms + '(?: ' + atoms + '){0,2})';
const admonition = new RegExp('^не трогай ' + named + ': *коснешься ' + named + ' *[—–-] *проиграешь$', 'u');
const impersonal = new RegExp('^если тронуть ' + named + ', *(?:то )?игра (?:кончается|заканчивается) проигрышем$', 'u');
const adjective = /(?:ыми|ими|ого|его|ому|ему|ую|юю|ый|ий|ой|ей|ая|яя|ое|ее|ые|ие|ых|их)$/u;
const pronoun = /^(?:его|ее|их|него|нее|них|тебя|себя|меня|кто-то|кого-то|чего-то|что-то|него-то|кое-чего|этот|этого|этой|такого|свой|своего|такой|одного|другого|любого|каждого|первого|второго|третьего|последнего|быстро|медленно|не|ни|либо|или|и|без|рядом|снова|опять|однажды|повторно|случайно|одновременно)$/u;
const optional = /(?:^|[ ,:])(?:можно|необязательно|например|по желанию|как вариант|можешь)(?:[ ,:]|$)/u;
const person = (phrase: string) => {
  const v = phrase.split(' ')[0];
  return /(?:нусь|дену|играю)$/u.test(v) ? '1' : /(?:шься|играешь|денешь)$/u.test(v) ? '2' : '3';
};
const subjectPerson = (subject: string) => !subject ? undefined : subject === 'я' ? '1' : subject === 'ты' ? '2' : '3';

const specialStems = new Map([['льда','лед'],['льду','лед'],['огня','огонь'],['огню','огонь'],['льва','лев'],['льву','лев']]);
const nounStem = (w: string) => specialStems.get(w) ?? w;
function sameName(name: string, query: string): boolean {
  const a = normalize(name).trim().split(/ +/u), b = query.split(' ');
  if (a.length !== b.length || a.slice(0, -1).some((w,i) => w !== b[i] &&
    (!adjective.test(w) || !adjective.test(b[i]) || w.replace(adjective,'') !== b[i].replace(adjective,'')))) return false;
  return matchCollectName(nounStem(a.at(-1)!), nounStem(b.at(-1)!));
}

/**
 * An assertion, not a general Russian parser. Quotes, questions, ellipses,
 * compound antecedents, delayed consequences and unnamed references abstain.
 */
export function explicitTouchLosses(text: string): string[] {
  if (text.length > 1000) return [];
  const phrases = normalize(text).replace(/«[^»]*(?:»|$)|„[^“]*(?:“|$)|"[^"]*(?:"|$)/gu,' ')
    .split(/([.!?;…]+|\n+)/u);
  const names = new Set<string>();
  for (let i=0; i<phrases.length; i+=2) {
    if (/[?…]/u.test((phrases[i-1] ?? '') + (phrases[i+1] ?? ''))) continue;
    const text = phrases[i].trim().replace(/ +/gu,' ');
    const m = clause.exec(text);
    let noun: string;
    if (m) {
      const [, actor='', verb, object, nextActor='', result] = m;
      const v = person(verb), r = person(result), who = subjectPerson(actor), after = subjectPerson(nextActor);
      if (v !== r || who && who !== v || after && after !== r || actor && nextActor && actor !== nextActor) continue;
      if(v==='3'&&!/^(?:герой|игрок)$/u.test(actor||nextActor))continue;
      noun = object;
    } else {
      const repeated = admonition.exec(text), direct = impersonal.exec(text);
      if (repeated && !sameName(repeated[1], repeated[2])) continue;
      const object = repeated?.[2] ?? direct?.[1];
      if (!object) continue;
      noun = object;
    }
    const tokens = noun.split(' ');
    if (tokens.some(w => pronoun.test(w)) || tokens.slice(0,-1).some(w => !adjective.test(w))) continue;
    const previous = phrases[i-2] ?? '';
    if (optional.test(previous) && (previous.includes(':') ||
      previous.split(/[ ,:]/u).some(w => sameName(w,noun.split(' ').at(-1)!)))) continue;
    names.add(noun);
  }
  return [...names];
}

const directions = ['U','D','L','R'] as const;
function neighbor(g: CompiledWorld, p: number, d: Direction) {
  if (d === 'U') return p >= g.w ? p-g.w : -1;
  if (d === 'D') return p+g.w < g.w*g.h ? p+g.w : -1;
  if (d === 'L') return p%g.w ? p-1 : -1;
  return p%g.w+1 < g.w ? p+1 : -1;
}

// Match the engine's blocking order: on a failed move only the first solid
// object is touched, not another collectible layered behind it.
function touchedObjects(g: CompiledWorld, s: WorldState, to: number, d: Direction): string[] {
  if (to < 0) return [];
  const objects = s.obj.filter(o => o[1] === to);
  if (!objects.length) return [];
  const solid = (id: string) => g.K[id].solid || g.K[id].push;
  const floor = (p: number) => !!g.ground[p] && g.K[g.ground[p]!].solid;
  const first = objects.find(o => solid(o[0]));
  const beyond = neighbor(g,to,d);
  const canPush = first && g.K[first[0]].push && beyond >= 0 && !floor(beyond) &&
    !s.obj.some(([id,p]) => p === beyond && solid(id));
  if (floor(to) || first && !canPush) return first ? [first[0]] : [];
  return objects.map(o => o[0]);
}

/** Fail only on a recognized explicit clause, and verify on the compiled map.
 * The hazard must be direct, without additional conditions, and observable:
 * from one reachable position a named contact loses, a neighbor keeps playing,
 * and removing that direct losing instruction removes the losing outcome. */
export function verifyExplicitTouchLoss(
  text: string, evidence: { world: AiWorld; solution: string }, deadline = Date.now()+90,
): 'trigger' | undefined {
  const names = explicitTouchLosses(text);
  if (!names.length) return;
  const compiled = compile(evidence.world);
  if ('err' in compiled) return 'trigger';
  const g = compiled;
  const targets = new Map<string, CompiledWorld>();
  for (const name of names) {
    const hits = Object.entries(g.K).filter(([, k]) => sameName(k.name,name));
    if (hits.length !== 1) return 'trigger';
    const [[id]] = hits;
    const hit = g.rules.find(r => r.when.t === 'touch' && r.when.k === id &&
      !r.if.some(c => c.t === 'no' && c.k === id));
    if (!hit || hit.if.some(c => c.t !== 'any' || c.k !== id) || hit.do.at(-1)?.t !== 'lose') return 'trigger';
    targets.set(id, { ...g, rules: g.rules.map(r => r.when.t === 'touch' && r.when.k === id && r.do.at(-1)?.t === 'lose'
      ? { ...r, do: r.do.slice(0,-1) } : r) });
  }
  const seen = new Set<string>();
  const proven = new Set<string>();
  const until = Math.min(deadline, Date.now()+90), max = 1200;

  function inspect(s: WorldState) {
    const moves = directions.map(d => {
      const to = neighbor(g,s.hero,d);
      return { d, to, next:step(g,s,d), touches:touchedObjects(g,s,to,d) };
    });
    for (const {d,next,touches} of moves) for (const id of touches) {
      const other = targets.get(id);
      if (!other) continue;
      if (next.end !== 'lose') return { bad:true, moves };
      if (!proven.has(id) && moves.some(m => m.to >= 0 && !m.next.end && !m.touches.includes(id)) &&
          step(other,s,d).end !== 'lose') proven.add(id);
    }
    return { bad:false, moves };
  }
  // The playability witness often visits the room with the hazard. Use it
  // before bounded search, without assuming that a winning trace used it.
  let state = g.start;
  for (const d of evidence.solution.slice(0,70)) {
    if (state.end || Date.now() >= until) break;
    const k = g.key(state);
    if (!seen.has(k)) {
      const { bad } = inspect(state);
      if (bad) return 'trigger';
      if (proven.size === targets.size) return;
      seen.add(k);
    }
    if (!directions.some(dir => dir === d)) break;
    state = step(g,state,d as Direction);
  }
  const queue = [g.start], queued = new Set([g.key(g.start)]);
  for (let i=0; i<queue.length && i<max && Date.now()<until; i++) {
    const { bad, moves } = inspect(queue[i]);
    if (bad) return 'trigger';
    if (proven.size === targets.size) return;
    for (const { next } of moves) {
      if (next.end || queued.size>=max) continue;
      const k = g.key(next);
      if (!queued.has(k)) { queued.add(k); queue.push(next); }
    }
  }
  return 'trigger';
}
