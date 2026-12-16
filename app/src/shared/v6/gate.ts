import { windMailEdits } from './wind-mail.ts';
import { task, type Task } from '../mechanics/turns.ts';
import { startState, tick } from './sim.ts';
import type { GameV6 } from './contract.ts';
import type { RuleReplay } from './quality.ts';
import type { Puzzle } from '../mechanics/puzzles.ts';
import { motionGateProbe, motionGateProjection } from './motion-gate.ts';
import { zoneProbe, zoneProjection } from './zone.ts';
import type { GateId } from '../mechanics/conditions.ts';

const hidden = [/(?!)/u]; // composed only from a parsed condition or a closed choice
const caption = ['','один ключ','два ключа','три ключа'];

function keys(need: number) {
  return task('M135', hidden, 'Дверь и ключи',
    need ? 'Собери ' + caption[need] + ' и открой дверь.' : 'Ключи не нужны. Нажми «Открыть дверь».',
    ['Взять ключ', 'Открыть дверь'], [0,0],
    ([n, blocked]) => 'Ключи: ' + n + ' · Нужно: ' + need + '\n' +
      (n >= need ? 'Дверь готова открыться.' : blocked ? 'Дверь не открылась. Ключей пока мало.' : 'Дверь закрыта.'),
    ([n], move) => move === 0 ? [Math.min(3,n+1),0] : n >= need ? 'win' : [n,1]);
}

function crate(requiresPlate: boolean) {
  const end = 5;
  return task('M094 M097', hidden, 'Ящик и нажимная плита',
    requiresPlate ? 'Наступи на плиту. Подойди слева к ящику и толкай до флажка.' : 'Плита больше не нужна. Толкай ящик до флажка.',
    ['Шаг влево','Шаг вправо','Толкнуть ящик'], [1,2,0,0],
    ([hero,box,armed,message]) => [
      Array.from({length:6}, (_, i) => i===box ? '📦' : i===hero ? '◆' : i===0 ? (armed ? '◉' : '○') : i===end ? '⚑' : '·').join(' '),
      'Ящик: клетка ' + (box+1) + ' · Герой: клетка ' + (hero+1),
      message===1 ? 'Ящик не сдвинулся. Сначала наступи на плиту.' : message===2 ? 'Встань слева от ящика.' :
        armed ? 'Плита нажата.' : 'Плита не нажата.',
    ].join('\n'),
    ([hero,box,armed], move) => {
      if (move === 2) {
        if (requiresPlate && !armed) return [hero,box,armed,1];
        if (hero !== box-1) return [hero,box,armed,2];
        return box+1 === end ? 'win' : [box,box+1,armed,0];
      }
      const next = Math.max(0, Math.min(end, hero + (move===0 ? -1 : 1)));
      return next===box ? [hero,box,armed,2] : [next,box,armed || Number(next===0),0];
    });
}

function room(needsLight: boolean) {
  return task('M053 M135', hidden, 'Игрушки в тёмной комнате',
    needsLight ? 'Зажги лампу, потом собери игрушки.' : 'Можно собирать игрушки даже в темноте.',
    ['Зажечь лампу','Взять игрушку'], [0,0,0],
    ([light, toys, blocked]) => (light ? 'Лампа горит.' : 'В комнате темно.') + '\nИгрушки: ' + toys + ' из 3.' +
      (blocked ? '\nИгрушку пока не видно. Зажги лампу.' : ''),
    ([light, toys], move) => move===0 ? [1,toys,0] : needsLight && !light ? [light,toys,1] :
      toys===2 ? 'win' : [light,toys+1,0]);
}

function rail(needsRepair: boolean) {
  return task('M063 M135', hidden, 'Рельсы для поезда',
    needsRepair ? 'Почини рельсы, потом запусти поезд.' : 'Поезд может начать движение и без ремонта.',
    ['Починить рельсы','Запустить поезд'], [0,0],
    ([ready,blocked]) => ready ? 'Рельсы починены. Поезд готов.' :
      blocked ? 'Поезд не тронулся: у рельсов разрыв.' : 'В рельсах разрыв. Поезд стоит.',
    ([ready], move) => move===0 ? [1,0] : ready || !needsRepair ? 'win' : [0,1]);
}

const coached = (t: Task): Task => ({...t,easyHint:t.hint});
export const gateTasks = {
  keygate0: coached(keys(0)), keygate1: coached(keys(1)), keygate2: coached(keys(2)), keygate3: coached(keys(3)),
  crateplate: coached(crate(true)), cratefree: coached(crate(false)),
  toylamp: coached(room(true)), toyfree: coached(room(false)),
  trainfix: coached(rail(true)), trainfree: coached(rail(false)),
};

export function isGateId(id: string | undefined): id is GateId {
  return !!id && id.startsWith('turn-') && Object.hasOwn(gateTasks,id.slice(5));
}

export function gateExamples(id: GateId): string[] {
  if (id.startsWith('turn-keygate')) return caption.flatMap((label,n) =>
    n && id!=='turn-keygate'+n ? ['Теперь для двери нужно '+label] : []);
  if (id==='turn-crateplate') return ['Теперь ящик двигается без кнопки'];
  if (id==='turn-cratefree') return ['Теперь ящик двигается только после шага на плиту'];
  if (id==='turn-toylamp') return ['Теперь игрушки можно собрать без лампы'];
  if (id==='turn-toyfree') return ['Теперь игрушки можно собрать только при свете'];
  if (id==='turn-trainfix') return ['Теперь поезд можно запустить без ремонта'];
  return ['Теперь поезд можно запустить только после ремонта'];
}

// Canonical pairs keep the map and all controls. Each witness reaches
// victory on exactly one side, using the same sequence of real inputs.
const edits = {
  ...windMailEdits,
  'turn-lamp-mushrooms': {target:'turn-lamp-pair', label:'Теперь достаточно собрать два гриба', buttons:[2,0,3]},
  'turn-lamp-pair': {target:'turn-lamp-mushrooms', label:'Теперь нужно собрать все три гриба', buttons:[2,0,3]},
} as const;

export function extraGateEdit(id:string) {
  return Object.hasOwn(edits,id) ? edits[id as keyof typeof edits] : undefined;
}

/** Replay the same actual button, not an incidental renumbering of the compiled state graph. */
export function gateReplay(a: GameV6, b: GameV6, left: Puzzle, right: Puzzle): RuleReplay | undefined {
  const ai = left.id, bi = right.id;
  if (ai===bi || JSON.stringify(left.buttons)!==JSON.stringify(right.buttons) ||
      JSON.stringify(a.world)!==JSON.stringify(b.world)) return;
  const zone = zoneProbe(ai,bi);
  const probe = zone ?? motionGateProbe(ai,bi);
  const projection = zone ? zoneProjection : motionGateProjection;
  const extra = extraGateEdit(ai);
  let presses: readonly number[];
  if (extra?.target===bi) presses = extra.buttons;
  else if (probe) presses = probe.buttons;
  else if (!isGateId(ai) || !isGateId(bi)) return;
  else if (ai.startsWith('turn-keygate') && bi.startsWith('turn-keygate')) {
    const n = Math.min(Number(ai.at(-1)),Number(bi.at(-1)));
    presses = [...Array<number>(n).fill(0),1];
  } else if (ai.startsWith('turn-crate') && bi.startsWith('turn-crate')) presses = [2];
  else if (ai.startsWith('turn-toy') && bi.startsWith('turn-toy')) presses = [1];
  else if (ai.startsWith('turn-train') && bi.startsWith('turn-train')) presses = [1];
  else return;
  let before = startState(a), after = startState(b);
  const segments = presses.flatMap((cell,i) => [{from:i*2,cell,down:true},{from:i*2+1,cell,down:false}]);
  for (const input of segments) {
    before = tick(a,before,input).state;
    after = tick(b,after,input).state;
  }
  if (before.error || after.error) return;
  const result = {before,after,segments,ticks:segments.length};
  // Compare meaningful physical state, never the number of a compiled node.
  const x = left.states[before.objects[before.heroIndex].vars.count ?? 0];
  const y = right.states[after.objects[after.heroIndex].vars.count ?? 0];
  if (probe) {
    if (projection(ai,x)===probe.before && projection(bi,y)===probe.after && probe.before!==probe.after)
      return result;
    return;
  }
  if (ai.startsWith('turn-crate') || ai.startsWith('turn-toy')) {
    if (Array.isArray(x) && Array.isArray(y) && x[1]!==y[1]) return result;
    return;
  }
  if (before.won!==after.won) return result;
}
