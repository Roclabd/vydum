import { CLOUD_WATER, LAKE_TICKS } from '../../shared/v6/cloud.ts';
import { V6_LIMITS, type GameV6, type Kind } from '../../shared/v6/contract.ts';
import { startState, tick, type SimState, type TickInput } from '../../shared/v6/sim.ts';

const idle: TickInput = { cell: null, down: false };
const plotKinds = ['soil', 'flower', 'lake', 'house', 'boat'] as const;
type PlotKind = typeof plotKinds[number];

export type RainAttempt = readonly TickInput[];

function isPlot(kind: Kind): kind is PlotKind {
  return plotKinds.some(plot => plot === kind);
}

export function rainLayout(game: GameV6) {
  const plots = game.world.objects.filter(object => isPlot(object.kind));
  const hero = game.world.objects.find(object => object.kind === 'hero');
  return {
    columns: game.world.w,
    rows: Math.max(1, ...plots.map(plot => plot.y + 1)),
    waterCapacity: Math.max(1, hero?.vars?.water ?? CLOUD_WATER),
    tap: game.controls.kind === 'tap',
    city: game.goal.type === 'count' && game.goal.kind === 'house',
    wetCapacity: LAKE_TICKS,
  };
}

export function rainFrame(game: GameV6, state: SimState, raining: boolean) {
  const { columns, rows } = rainLayout(game);
  const plots = state.objects.flatMap(object => isPlot(object.kind)
    ? [{ cell: object.y * columns + object.x, kind: object.kind, wet: object.vars.wet ?? 0 }]
    : []);
  return {
    plots,
    hero: Math.min(rows - 1, Math.floor(state.hero / columns)) * columns + state.hero % columns,
    water: state.objects[state.heroIndex].vars.water ?? 0,
    down: raining && !state.won && !state.error,
    night: game.presentation.time === 'night',
  };
}

export function rainSession(game: GameV6, replay: RainAttempt = []) {
  let state = startState(game);
  let input = idle;
  let running = replay.length > 0;
  let raining = false;
  const presses: TickInput[] = [];
  const history: TickInput[] = [];

  function finished() {
    return state.won || state.error !== null || state.tick >= V6_LIMITS.ticks;
  }

  return {
    get state() { return state; },
    get started() { return running; },
    get replaying() { return !finished() && history.length < replay.length; },
    get frame() { return rainFrame(game, state, raining && !finished()); },
    finished,
    attempt: (): RainAttempt => history.slice(),
    send(next: TickInput) {
      if (finished() || history.length < replay.length) return;
      if (next.down && (next.cell === null || !state.objects.some(
        object => isPlot(object.kind) && object.y * game.world.w + object.x === next.cell,
      ))) return;
      if (next.down) {
        running = true;
        if (!input.down) presses.push(next);
      }
      input = next;
    },
    clearInput() {
      presses.length = 0;
      input = idle;
      raining = false;
    },
    step() {
      if (!running || finished()) return;
      const recorded = replay[history.length];
      let next = recorded ?? input;
      if (!recorded && game.controls.kind === 'tap') {
        next = state.down ? idle : presses.shift() ?? idle;
      } else if (!recorded && presses.length) {
        const press = presses.shift()!;
        next = input.down && !presses.length ? input : press;
      }
      const result = tick(game, state, next);
      state = result.state;
      history.push(next);
      raining = result.fired.some(event => event.rule === 'rain' || event.rule === 'splash');
    },
  };
}
