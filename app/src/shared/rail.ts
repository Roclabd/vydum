export const railCargo = [
  { name: 'яблоки', icon: '🍎', color: '#b73563' },
  { name: 'мёд', icon: '🍯', color: '#a16110' },
  { name: 'семена', icon: '🌻', color: '#2a725c' },
] as const;

export const railLevelCount = 3;
export type RailControl = 'pickup' | 'delivery';
type TrackNode = 'depot' | 'firstSignal' | 'firstSwitch' | 'pickup' | 'secondSignal' |
  'secondSwitch' | 'delivery' | 'turn' | 'return';
export type RailOrder = { cargo: number; pickup: number; delivery: number };
export type RailLevel = {
  title: string;
  stations: number;
  orders: readonly RailOrder[];
  initialSwitches: Readonly<Record<RailControl, number>>;
  initialPhases: Readonly<Record<RailControl, number>>;
};
export type RailState = {
  node: TrackNode;
  lane: number;
  switches: Readonly<Record<RailControl, number>>;
  phases: Readonly<Record<RailControl, number>>;
  loaded: boolean;
  delivered: number;
  tick: number;
  waited: number;
  detours: number;
  event: 'start' | 'move' | 'red' | 'load' | 'wrongPickup' | 'empty' | 'wrongDelivery' | 'deliver' | 'win';
};

const levels = [
  { title: 'Первый рейс', stations: 2, orderCount: 1 },
  { title: 'Два заказа', stations: 3, orderCount: 2 },
  { title: 'Большая смена', stations: 3, orderCount: 3 },
] as const;

export function createRailLevel(seed: number, index = 0): RailLevel {
  const { title, stations, orderCount } = levels[index] ?? levels[0];
  let cursor = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0;
  function next(limit: number) {
    cursor = (cursor + 0x6d2b79f5) >>> 0;
    let value = Math.imul(cursor ^ (cursor >>> 15), cursor | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) % limit;
  }
  const firstCargo = next(railCargo.length);
  const firstPickup = next(stations);
  const firstDelivery = next(stations);
  const orders = Array.from({ length: orderCount }, (_, order) => ({
    cargo: (firstCargo + order) % railCargo.length,
    pickup: (firstPickup + order) % stations,
    delivery: (firstDelivery + stations - order) % stations,
  }));
  return {
    title, stations, orders,
    initialSwitches: {
      pickup: (firstPickup + 1) % stations,
      delivery: (firstDelivery + 1) % stations,
    },
    initialPhases: { pickup: index === 0 ? 1 : next(4), delivery: index === 0 ? 0 : next(4) },
  };
}

export function startRail(level: RailLevel): RailState {
  return {
    node: 'depot', lane: 0, loaded: false, delivered: 0, tick: 0, waited: 0, detours: 0,
    switches: level.initialSwitches, phases: level.initialPhases, event: 'start',
  };
}

export function railSwitch(level: RailLevel, state: RailState, control: RailControl): RailState {
  return { ...state, switches: { ...state.switches, [control]: (state.switches[control] + 1) % level.stations } };
}

export function railSignal(state: RailState, control: RailControl): RailState {
  return { ...state, phases: { ...state.phases, [control]: (state.phases[control] + 1) % 4 } };
}

export function railGreen(state: RailState, control: RailControl, ticksAhead = 0): boolean {
  return (state.tick + state.phases[control] + ticksAhead) % 4 < 2;
}

export function stepRail(level: RailLevel, state: RailState): RailState {
  const order = level.orders[state.delivered];
  if (!order) return state;
  const next: RailState = { ...state, tick: state.tick + 1, event: 'move' };
  switch (state.node) {
    case 'depot': return { ...next, node: 'firstSignal' };
    case 'firstSignal': return railGreen(state, 'pickup')
      ? { ...next, node: 'firstSwitch' }
      : { ...next, waited: state.waited + 1, event: 'red' };
    case 'firstSwitch': {
      const lane = state.switches.pickup;
      if (state.loaded) return { ...next, node: 'pickup', lane };
      if (lane !== order.pickup) return { ...next, node: 'pickup', lane, detours: state.detours + 1, event: 'wrongPickup' };
      return { ...next, node: 'pickup', lane, loaded: true, event: 'load' };
    }
    case 'pickup': return { ...next, node: 'secondSignal' };
    case 'secondSignal': return railGreen(state, 'delivery')
      ? { ...next, node: 'secondSwitch' }
      : { ...next, waited: state.waited + 1, event: 'red' };
    case 'secondSwitch': {
      const lane = state.switches.delivery;
      if (!state.loaded) return { ...next, node: 'delivery', lane, event: 'empty' };
      if (lane !== order.delivery) return { ...next, node: 'delivery', lane, detours: state.detours + 1, event: 'wrongDelivery' };
      const delivered = state.delivered + 1;
      return {
        ...next, node: 'delivery', lane, loaded: false, delivered,
        event: delivered === level.orders.length ? 'win' : 'deliver',
      };
    }
    case 'delivery': return { ...next, node: 'turn' };
    case 'turn': return { ...next, node: 'return' };
    case 'return': return { ...next, node: 'depot' };
  }
}
