// Проверка сгенерированного 3D-мира до запуска: можно ли пройти каждую связь теми движениями, что есть у героя,
// достижимы ли все участки, можно ли вернуться к старту из любого места (нет ловушек) и выполнимо ли задание
// по правилам механик. Решение ищется полным перебором состояний (Дейкстра по длине пути), а не одной догадкой.
import { WORLD3D_LIMITS, validateWorld3, type Link3, type Node3, type World3 } from './contract.ts';

/** act: take — взять китёнка / найти малыша, light — зажечь маяк, toggle — разбудить или усыпить великана. */
export interface Step3 { to: string; via?: Link3['via']; act?: 'take' | 'light' | 'toggle' }
export interface World3Report {
  ok: boolean;
  reasons: string[];
  /** Решение задания: ходы и действия по порядку (для build/explore — пусто). */
  plan: Step3[];
  /** Длина решения в метрах. */
  length: number;
  /** Связи, которыми пользуется решение («a|b», отсортировано). */
  used: string[];
}

export const linkKey = (a: string, b: string) => [a, b].sort().join('|');

interface Edge { to: Node3; link: Link3 }
export function adjacency(w: World3): Map<string, Edge[]> {
  const byId = new Map(w.nodes.map((x) => [x.id, x]));
  const adj = new Map<string, Edge[]>(w.nodes.map((x) => [x.id, []]));
  for (const l of w.links) {
    adj.get(l.a)!.push({ to: byId.get(l.b)!, link: l });
    adj.get(l.b)!.push({ to: byId.get(l.a)!, link: l });
  }
  return adj;
}

/** Может ли герой пройти связь из from в to. escort — с китёнком: узкие трещины закрыты. awake — великан проснулся. */
export function passable(w: World3, from: Node3, to: Node3, link: Link3, escort = false, awake = false): boolean {
  if (link.when && link.when !== (awake ? 'awake' : 'asleep')) return false;
  const moves = w.mechanics.moves;
  const climb = to.y - from.y;
  switch (link.via) {
    case 'tunnel': return moves.includes('swim');
    case 'crack': return moves.includes('swim') && !escort;
    case 'air': return moves.includes('fly') && climb <= WORLD3D_LIMITS.freeClimb;
    case 'updraft': return moves.includes('fly');
    case 'path': return moves.includes('walk') && Math.abs(climb) <= WORLD3D_LIMITS.freeClimb;
  }
}

/** Состояние обхода: участок и состояние великана. Если будить нечем, великан всегда спит — как в прежних мирах. */
const stateKey = (id: string, awake: boolean) => `${id}/${awake ? 1 : 0}`;
const canToggle = (w: World3) => w.mechanics.interactions.includes('wake-giant');

function successors(w: World3, adj: Map<string, Edge[]>, byId: Map<string, Node3>, id: string, awake: boolean): Array<[string, boolean]> {
  const out: Array<[string, boolean]> = [];
  const at = byId.get(id)!;
  for (const e of adj.get(id)!) if (passable(w, at, e.to, e.link, false, awake)) out.push([e.to.id, awake]);
  if (canToggle(w) && at.part === 'tickle') out.push([id, !awake]);
  return out;
}

/** Достижимые из старта состояния и те из них, откуда к старту не вернуться (в любом состоянии великана). */
function reachStates(w: World3): { there: Set<string>; traps: Set<string> } {
  const adj = adjacency(w);
  const byId = new Map(w.nodes.map((x) => [x.id, x]));
  const seen = new Set([stateKey(w.start, false)]);
  const q: Array<[string, boolean]> = [[w.start, false]];
  const back = new Map<string, string[]>();
  for (let i = 0; i < q.length; i++) {
    const [id, awake] = q[i];
    for (const [to, a] of successors(w, adj, byId, id, awake)) {
      const k = stateKey(to, a);
      if (!back.has(k)) back.set(k, []);
      back.get(k)!.push(stateKey(id, awake));
      if (!seen.has(k)) { seen.add(k); q.push([to, a]); }
    }
  }
  const home = new Set([stateKey(w.start, false), stateKey(w.start, true)].filter((k) => seen.has(k)));
  const hq = [...home];
  for (let i = 0; i < hq.length; i++) for (const p of back.get(hq[i]) ?? []) if (!home.has(p)) { home.add(p); hq.push(p); }
  const node = (k: string) => k.slice(0, k.lastIndexOf('/'));
  return {
    there: new Set([...seen].map(node)),
    traps: new Set([...seen].filter((k) => !home.has(k)).map(node)),
  };
}

/** Дейкстра по состояниям; состояния — строки, расход — метры. */
function search<S>(start: S, key: (s: S) => string, next: (s: S) => Array<{ s: S; cost: number; step: Step3 }>, done: (s: S) => boolean) {
  const best = new Map<string, number>([[key(start), 0]]);
  const back = new Map<string, { prev: string; step: Step3 }>();
  const states = new Map<string, S>([[key(start), start]]);
  const open: Array<[number, string]> = [[0, key(start)]];
  let guard = 0;
  while (open.length && guard++ < 200_000) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [d, k] = open.splice(bi, 1)[0];
    if (d > best.get(k)!) continue;
    const s = states.get(k)!;
    if (done(s)) {
      const plan: Step3[] = [];
      for (let c = k; back.has(c); c = back.get(c)!.prev) plan.unshift(back.get(c)!.step);
      return { plan, length: d };
    }
    for (const n of next(s)) {
      const nk = key(n.s), nd = d + n.cost;
      if (nd >= (best.get(nk) ?? Infinity)) continue;
      best.set(nk, nd); states.set(nk, n.s); back.set(nk, { prev: k, step: n.step });
      open.push([nd, nk]);
    }
  }
  return undefined;
}

interface EscortState { at: string; following: boolean; breath: number }
interface HeatState { at: string; heat: number; lit: number }
interface FindState { at: string; awake: boolean; found: number }

/** Решить задание. Параметры можно подменить для доказательств «без отдушин не выходит», «не будя великана не найти». */
export function solveWorld3(w: World3, opts: { ignoreBreath?: boolean; noVents?: boolean; noToggle?: boolean; startAwake?: boolean } = {}) {
  const adj = adjacency(w);
  const byId = new Map(w.nodes.map((x) => [x.id, x]));
  const q = w.quest, m = w.mechanics;
  if (q.type === 'escort') {
    const full = opts.ignoreBreath ? Infinity : m.breath ?? 0;
    const refill = (id: string) => ['air-pocket', 'lagoon'].includes(byId.get(id)!.part);
    return search<EscortState>(
      { at: w.start, following: false, breath: full },
      (s) => `${s.at}/${s.following ? 1 : 0}/${s.following ? s.breath : 0}`,
      (s) => {
        const out: Array<{ s: EscortState; cost: number; step: Step3 }> = [];
        if (!s.following && s.at === q.from) out.push({ s: { ...s, following: true, breath: full }, cost: 0, step: { to: s.at, act: 'take' } });
        for (const e of adj.get(s.at)!) {
          if (!passable(w, byId.get(s.at)!, e.to, e.link, s.following && !opts.ignoreBreath)) continue;
          let breath = s.breath;
          if (s.following) {
            if (breath < e.link.length) continue;
            breath = refill(e.to.id) ? full : breath - e.link.length;
          }
          out.push({ s: { at: e.to.id, following: s.following, breath }, cost: e.link.length, step: { to: e.to.id, via: e.link.via } });
        }
        return out;
      },
      (s) => s.following && s.at === q.to,
    );
  }
  if (q.type === 'light') {
    const h = m.heat!;
    const all = (1 << q.beacons.length) - 1;
    const arrive = (id: string, heat: number) => {
      const part = byId.get(id)!.part;
      if (part === 'crater') return h.capacity;
      if (part === 'vent' && !opts.noVents) return Math.max(heat, h.vent);
      return heat;
    };
    return search<HeatState>(
      { at: w.start, heat: arrive(w.start, 0), lit: 0 },
      (s) => `${s.at}/${s.heat}/${s.lit}`,
      (s) => {
        const out: Array<{ s: HeatState; cost: number; step: Step3 }> = [];
        const bi = q.beacons.indexOf(s.at);
        if (bi >= 0 && !(s.lit & (1 << bi)) && s.heat >= h.need) out.push({ s: { ...s, heat: 0, lit: s.lit | (1 << bi) }, cost: 0, step: { to: s.at, act: 'light' } });
        for (const e of adj.get(s.at)!) {
          if (!passable(w, byId.get(s.at)!, e.to, e.link)) continue;
          const heat = arrive(e.to.id, Math.max(0, s.heat - Math.ceil(e.link.length / h.decay)));
          out.push({ s: { at: e.to.id, heat, lit: s.lit }, cost: e.link.length, step: { to: e.to.id, via: e.link.via } });
        }
        return out;
      },
      (s) => s.lit === all,
    );
  }
  if (q.type === 'find') {
    const all = (1 << q.targets.length) - 1;
    const toggle = canToggle(w) && !opts.noToggle;
    return search<FindState>(
      { at: w.start, awake: !!opts.startAwake, found: 0 },
      (s) => `${s.at}/${s.awake ? 1 : 0}/${s.found}`,
      (s) => {
        const out: Array<{ s: FindState; cost: number; step: Step3 }> = [];
        const ti = q.targets.indexOf(s.at);
        if (ti >= 0 && !(s.found & (1 << ti))) out.push({ s: { ...s, found: s.found | (1 << ti) }, cost: 0, step: { to: s.at, act: 'take' } });
        if (toggle && byId.get(s.at)!.part === 'tickle') out.push({ s: { ...s, awake: !s.awake }, cost: 1, step: { to: s.at, act: 'toggle' } });
        for (const e of adj.get(s.at)!) {
          if (!passable(w, byId.get(s.at)!, e.to, e.link, false, s.awake)) continue;
          out.push({ s: { ...s, at: e.to.id }, cost: e.link.length, step: { to: e.to.id, via: e.link.via } });
        }
        return out;
      },
      (s) => s.found === all,
    );
  }
  return { plan: [], length: 0 };
}

export function verifyWorld3(input: unknown): World3Report {
  const v = validateWorld3(input);
  if (!v.ok) return { ok: false, reasons: v.reasons, plan: [], length: 0, used: [] };
  const w = v.world;
  const reasons: string[] = [];
  const { there, traps } = reachStates(w);
  const lost = w.nodes.filter((x) => !there.has(x.id)).map((x) => x.id);
  if (lost.length) reasons.push(`недостижимые участки: ${lost.join(', ')}`);
  if (traps.size) reasons.push(`оттуда не вернуться: ${[...traps].join(', ')}`);
  const solved = solveWorld3(w);
  if (!solved) reasons.push('задание не выполнить по правилам');
  if (w.quest.type === 'build' && !w.nodes.some((x) => x.lot && there.has(x.id))) reasons.push('нет доступных участков для домов');
  const plan = solved?.plan ?? [];
  const used = new Set<string>();
  let at = w.start;
  for (const s of plan) { if (s.to !== at) used.add(linkKey(at, s.to)); at = s.to; }
  return { ok: !reasons.length, reasons, plan, length: solved?.length ?? 0, used: [...used].sort() };
}
