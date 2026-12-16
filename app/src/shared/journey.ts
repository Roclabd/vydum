import { adjacency, passable, type World3, type Step3 } from './v6/world3d-gen/index.ts';

export type Journey = {
  at: string;
  awake: boolean;
  escort: boolean;
  air: number;
  heat: number;
  collected: string[];
  distance: number;
};
export function starting(w: World3): Journey {
  const start = w.nodes.find((n) => n.id === w.start)!;
  return {
    at: w.start,
    awake: false,
    escort: false,
    air: w.mechanics.breath ?? 0,
    heat: start.part === 'crater' ? (w.mechanics.heat?.capacity ?? 0) : 0,
    collected: [],
    distance: 0,
  };
}
export function complete(w: World3, s: Journey) {
  const q = w.quest;
  if (q.type === 'escort') return s.escort && s.at === q.to;
  if (q.type === 'find') return q.targets.every((id) => s.collected.includes(id));
  if (q.type === 'light') return q.beacons.every((id) => s.collected.includes(id));
  return false;
}
export function choices(w: World3, s: Journey) {
  const out: { step: Step3; next: Journey }[] = [];
  if (complete(w, s)) return out;
  const n = w.nodes.find((n) => n.id === s.at)!,
    q = w.quest,
    h = w.mechanics.heat;
  const action = (act: Step3['act'], changes: Partial<Journey>) =>
    out.push({ step: { to: s.at, act }, next: { ...s, ...changes } });
  const collected = [...s.collected, s.at];
  if (n.part === 'tickle' && w.mechanics.interactions.includes('wake-giant'))
    action('toggle', { awake: !s.awake, distance: s.distance + 1 });
  if (q.type === 'find') {
    if (q.targets.includes(s.at) && !s.collected.includes(s.at)) action('take', { collected });
  }
  if (q.type === 'escort' && s.at === q.from && !s.escort) action('take', { escort: true });
  if (q.type === 'light' && h && q.beacons.includes(s.at) && !s.collected.includes(s.at) && s.heat >= h.need)
    action('light', { collected, heat: 0 });
  for (const { to, link } of adjacency(w).get(s.at)!) {
    if (!passable(w, n, to, link, s.escort, s.awake)) continue;
    let { air, heat } = s;
    if (s.escort) {
      if (air < link.length) continue;
      air = ['air-pocket', 'lagoon'].includes(to.part) ? w.mechanics.breath! : air - link.length;
    }
    if (h) {
      heat = Math.max(0, heat - Math.ceil(link.length / h.decay));
      if (to.part === 'crater') heat = h.capacity;
      if (to.part === 'vent') heat = Math.max(heat, h.vent);
    }
    out.push({
      step: { to: to.id, via: link.via },
      next: { ...s, at: to.id, distance: s.distance + link.length, air, heat },
    });
  }
  return out;
}
