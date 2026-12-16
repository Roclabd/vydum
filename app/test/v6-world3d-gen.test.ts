import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dialogEdit3, dist3, fingerprint3, generateWorld3, reviseWorld3, shapeDifference, solveWorld3, validateWorld3, verifyWorld3, world3dIntent,
  WORLD3D_LIMITS, type Step3, type World3,
} from '../src/shared/v6/world3d-gen/index.ts';

const DIVE = 'Хочу нырять в подводные пещеры и выводить китёнка на свет';
const VOLCANO = 'Хочу летать между вулканами и зажигать маяки теплом из кратеров';
const GIANT = 'Хочу бегать по лесу на спине великана и искать малышей';

/** Независимый от решателя прогон плана: каждое правило механики переписано здесь заново. */
function replay(w: World3, plan: Step3[]): { done: boolean; why?: string } {
  const node = new Map(w.nodes.map((x) => [x.id, x]));
  const link = (a: string, b: string) => w.links.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
  let at = w.start, following = false, breath = w.mechanics.breath ?? 0;
  let heat = node.get(at)!.part === 'crater' ? w.mechanics.heat?.capacity ?? 0 : 0;
  const lit = new Set<string>(), found = new Set<string>();
  let awake = false;
  for (const s of plan) {
    if (s.act === 'toggle') {
      if (!w.mechanics.interactions.includes('wake-giant') || node.get(at)!.part !== 'tickle') return { done: false, why: `будить негде: ${at}` };
      awake = !awake; continue;
    }
    if (s.act === 'take' && w.quest.type === 'find') { if (!w.quest.targets.includes(at)) return { done: false, why: `малыша нет в ${at}` }; found.add(at); continue; }
    if (s.act === 'take') { if (w.quest.type !== 'escort' || at !== w.quest.from) return { done: false, why: 'взял не в гнезде' }; following = true; breath = w.mechanics.breath!; continue; }
    if (s.act === 'light') {
      if (w.quest.type !== 'light' || !w.quest.beacons.includes(at) || heat < w.mechanics.heat!.need) return { done: false, why: `маяк ${at} без тепла` };
      lit.add(at); heat = 0; continue;
    }
    const l = link(at, s.to);
    if (!l) return { done: false, why: `нет связи ${at}–${s.to}` };
    const from = node.get(at)!, to = node.get(s.to)!;
    const up = to.y - from.y;
    if ((l.via === 'tunnel' || l.via === 'crack') && !w.mechanics.moves.includes('swim')) return { done: false, why: 'плыть нечем' };
    if (l.via === 'crack' && following) return { done: false, why: 'китёнок застрял в трещине' };
    if (l.via === 'air' && (!w.mechanics.moves.includes('fly') || up > 4)) return { done: false, why: `подъём ${up} м без потока` };
    if (l.via === 'updraft' && !w.mechanics.moves.includes('fly')) return { done: false, why: 'лететь нечем' };
    if (l.via === 'path' && (!w.mechanics.moves.includes('walk') || Math.abs(up) > 4)) return { done: false, why: `тропа ${at}–${s.to} крутая` };
    if (l.when && l.when !== (awake ? 'awake' : 'asleep')) return { done: false, why: `тропа ${at}–${s.to} закрыта, великан ${awake ? 'не спит' : 'спит'}` };
    if (following) {
      breath -= l.length;
      if (breath < 0) return { done: false, why: 'китёнку не хватило воздуха' };
      if (to.part === 'air-pocket' || to.part === 'lagoon') breath = w.mechanics.breath!;
    }
    if (w.mechanics.heat) {
      heat = Math.max(0, heat - Math.ceil(l.length / w.mechanics.heat.decay));
      if (to.part === 'crater') heat = w.mechanics.heat.capacity;
      if (to.part === 'vent') heat = Math.max(heat, w.mechanics.heat.vent);
    }
    at = s.to;
  }
  if (w.quest.type === 'escort') return { done: following && at === w.quest.to };
  if (w.quest.type === 'light') return { done: w.quest.beacons.every((b) => lit.has(b)) };
  if (w.quest.type === 'find') return { done: w.quest.targets.every((c) => found.has(c)) };
  return { done: true };
}

test('3D по фразе: две приёмочные фразы дают разные темы мира', () => {
  assert.deepEqual(world3dIntent(DIVE), { outcome: 'theme', theme: 'dive' });
  assert.deepEqual(world3dIntent(VOLCANO), { outcome: 'theme', theme: 'volcano' });
  assert.deepEqual(world3dIntent(GIANT), { outcome: 'theme', theme: 'giant' });
  // Две темы в одной фразе — один вопрос и только названные миры.
  const both = world3dIntent('Хочу нырять в пещеры, а потом бегать по спине великана');
  assert.equal(both.outcome, 'clarify');
  assert.deepEqual(both.outcome === 'clarify' && both.options.map((o) => o.key), ['dive', 'giant']);
  // «бить» внутри «любить» — не драка.
  assert.notEqual(world3dIntent('Я люблю великана и хочу любить малышей').outcome, 'unsupported');
  assert.equal(world3dIntent('Хочу бить великана').outcome, 'unsupported');
});

test('3D великан: пешие тропы, два состояния ландшафта, найти всех малышей можно только будя и усыпляя', () => {
  const routes = new Set<string>();
  for (let seed = 0; seed < 20; seed++) {
    const { world: w, report } = generateWorld3('giant', seed);
    assert.equal(report.ok, true, report.reasons.join('; '));
    assert.deepEqual(w.mechanics.moves, ['walk']);
    assert.ok(w.links.every((l) => l.via === 'path'), 'только пешие тропы');
    assert.ok(w.links.some((l) => l.when === 'asleep') && w.links.some((l) => l.when === 'awake'), 'тропы обоих состояний');
    for (const part of ['falls', 'crown', 'tickle']) assert.ok(w.nodes.some((x) => x.part === part), part);
    assert.equal(w.quest.type, 'find');
    assert.deepEqual(replay(w, report.plan), { done: true });
    assert.equal(report.plan.filter((s) => s.act === 'take').length, 3);
    assert.ok(report.plan.some((s) => s.act === 'toggle'), 'по пути будят великана');
    assert.equal(solveWorld3(w, { noToggle: true }), undefined, 'спящий великан не открывает всех');
    assert.equal(solveWorld3(w, { noToggle: true, startAwake: true }), undefined, 'проснувшийся тоже');
    routes.add(report.used.join(','));
  }
  assert.ok(routes.size >= 16, `мало разных маршрутов: ${routes.size}`);
  // «Оставь великана, но хочу строить дома»: тропы и состояния те же, будить по-прежнему можно, иначе лес закроется.
  const base = generateWorld3('giant', 1).world;
  const built = reviseWorld3(base, 'build');
  assert.deepEqual(built.links, base.links);
  assert.deepEqual(built.mechanics.interactions, ['build-house', 'wake-giant']);
  assert.ok(built.nodes.filter((x) => x.lot).length >= 5);
  assert.deepEqual(verifyWorld3(built).reasons, []);
  assert.deepEqual(verifyWorld3(reviseWorld3(base, 'explore')).reasons, []);
});

test('3D великан: проверка видит состояния великана, крутые тропы и закрытые малыши', () => {
  const w = generateWorld3('giant', 4).world;
  const noTickle = structuredClone(w);
  for (const x of noTickle.nodes) if (x.part === 'tickle') x.part = 'forest';
  const v = validateWorld3(noTickle);
  assert.match(v.ok ? '' : v.reasons.join(), /щекотного места/);
  const noWake = { ...w, mechanics: { ...w.mechanics, interactions: [] } };
  assert.match(verifyWorld3(noWake).reasons.join(), /wake-giant/);
  // Щекотное место за тропой проснувшегося: спящего великана не разбудить — малыш и тропа к нему недостижимы.
  const nodes = [
    { id: 'm', part: 'meadow' as const, x: 0, y: 0, z: 0 },
    { id: 't', part: 'tickle' as const, x: 10, y: 0, z: 0 },
    { id: 'c', part: 'cub' as const, x: 20, y: 0, z: 0 },
  ];
  const locked: World3 = {
    version: 1, theme: 'giant', seed: 0, title: 'Замок', start: 'm', nodes,
    links: [
      { a: 'm', b: 't', via: 'path', length: 10, when: 'awake' },
      { a: 't', b: 'c', via: 'path', length: 10 },
    ],
    mechanics: { moves: ['walk'], interactions: ['wake-giant'] }, quest: { type: 'find', targets: ['c'] }, revision: { parent: null, edit: 'new' },
  };
  assert.match(verifyWorld3(locked).reasons.join(), /недостижимые участки: t, c/);
  assert.match(verifyWorld3(locked).reasons.join(), /задание не выполнить/);
  // Щекотное место у старта: будим, идём, находим. Пешие тропы симметричны, поэтому назад всегда можно тем же путём.
  locked.links[0] = { a: 'm', b: 't', via: 'path', length: 10 };
  locked.links[1] = { a: 't', b: 'c', via: 'path', length: 10, when: 'awake' };
  const ok = verifyWorld3(locked);
  assert.deepEqual(ok.reasons, []);
  assert.deepEqual(ok.plan.map((x) => x.act ?? x.to), ['t', 'toggle', 'c', 'take']);
  // Крутая тропа (больше 4 м) пешком не проходится.
  const steep = structuredClone(locked);
  steep.nodes[2] = { ...steep.nodes[2], y: 8 };
  steep.links[1].length = dist3(steep.nodes[1], steep.nodes[2]);
  assert.match(verifyWorld3(steep).reasons.join(), /недостижимые участки: c/);
});

test('3D пещеры: сеть затопленных ходов, плавание и сопровождение китёнка — путь с ним другой', () => {
  for (let seed = 0; seed < 20; seed++) {
    const { world: w, report } = generateWorld3('dive', seed);
    assert.equal(report.ok, true, report.reasons.join('; '));
    assert.deepEqual(w.mechanics.moves, ['swim']);
    assert.ok(w.nodes.every((x) => x.y <= 0), 'всё под водой');
    assert.ok(w.links.some((l) => l.via === 'crack') && w.links.filter((l) => l.via === 'tunnel').length >= 8, 'сеть ходов и трещины');
    assert.ok(w.links.length - w.nodes.length + 1 >= 2, 'в сети есть кольца');
    assert.deepEqual(replay(w, report.plan), { done: true });
    assert.ok(report.plan.some((s) => s.act === 'take'));
    // Дракон один прошёл бы короче (трещиной или без остановок за воздухом) — сопровождение меняет маршрут.
    assert.ok(solveWorld3(w, { ignoreBreath: true })!.length < report.length, `seed ${seed}: маршрут с китёнком не отличается`);
  }
});

test('3D вулканы: перепады высот, восходящие потоки и перенос тепла; без отдушин маяки не зажечь', () => {
  for (let seed = 0; seed < 20; seed++) {
    const { world: w, report } = generateWorld3('volcano', seed);
    assert.equal(report.ok, true, report.reasons.join('; '));
    assert.deepEqual(w.mechanics.moves, ['fly']);
    const ys = w.nodes.map((x) => x.y);
    assert.ok(Math.max(...ys) - Math.min(...ys) >= 15);
    assert.deepEqual(replay(w, report.plan), { done: true });
    assert.equal(report.plan.filter((s) => s.act === 'light').length, 3);
    assert.ok(report.plan.some((s) => s.via === 'updraft'), 'путь идёт восходящим потоком');
    assert.equal(solveWorld3(w, { noVents: true }), undefined, 'отдушины нужны');
  }
});

test('3D: не прежний остров с другими декорациями — различается устройство игры', () => {
  const dive = generateWorld3('dive', 3).world, volcano = generateWorld3('volcano', 3).world;
  const diff = shapeDifference(dive, volcano);
  for (const k of ['moves', 'vias', 'quest', 'interactions', 'vertical']) assert.ok(diff.includes(k as never), k);
  // Внутри темы seed меняет маршрут, которым реально проходят задание.
  const giant = generateWorld3('giant', 3).world;
  for (const other of [dive, volcano]) for (const k of ['moves', 'vias', 'quest', 'interactions', 'states']) assert.ok(shapeDifference(giant, other).includes(k as never), `великан: ${k}`);
  for (const theme of ['dive', 'volcano', 'giant'] as const) {
    const routes = new Set(Array.from({ length: 10 }, (_, s) => generateWorld3(theme, s).report.used.join(',')));
    assert.ok(routes.size >= 8, `${theme}: мало разных маршрутов (${routes.size})`);
  }
});

test('3D: генерация детерминирована, карта сохраняется и читается обратно без потерь', () => {
  const a = generateWorld3('volcano', 7).world;
  assert.deepEqual(generateWorld3('volcano', 7).world, a);
  const back = validateWorld3(JSON.parse(JSON.stringify(a)));
  assert.ok(back.ok);
  assert.deepEqual(back.ok && back.world, a);
});

test('3D: «оставь вулканы, но теперь хочу строить дома» — та же география, другая игра', () => {
  const intent = world3dIntent('Оставь вулканы, но теперь хочу строить дома', true);
  assert.equal(intent.outcome, 'revise');
  assert.equal(intent.outcome === 'revise' && intent.to, 'build');
  const base = generateWorld3('volcano', 2).world;
  const snapshot = JSON.stringify(base);
  const built = reviseWorld3(base, 'build');
  assert.equal(JSON.stringify(base), snapshot, 'прежняя версия не изменилась');
  assert.deepEqual(built.nodes.map(({ lot: _lot, ...x }) => x), base.nodes);
  assert.deepEqual(built.links, base.links);
  assert.deepEqual(built.quest, { type: 'build' });
  assert.deepEqual(built.mechanics.interactions, ['build-house']);
  assert.equal(built.revision.parent, fingerprint3(base));
  assert.ok(built.nodes.filter((x) => x.lot).length >= 3);
  assert.deepEqual(verifyWorld3(built).reasons, []);
  // Без карты та же фраза — не правка.
  assert.notEqual(world3dIntent('Оставь вулканы, но теперь хочу строить дома').outcome, 'revise');
});

test('3D: недоступное ключевое действие — честный отказ и близкие варианты, каждый собирается', () => {
  const i = world3dIntent('Хочу копать туннели в вулкане');
  assert.equal(i.outcome, 'unsupported');
  if (i.outcome !== 'unsupported') return;
  assert.match(i.said, /копать/);
  for (const o of i.options) if (o.theme) assert.equal(generateWorld3(o.theme, 0).report.ok, true);
  assert.equal(world3dIntent('Хочу в красивый мир').outcome, 'clarify');
});

test('3D: проверка ловит подделанные длины, ловушки без возврата и чужие данные', () => {
  const w = generateWorld3('dive', 1).world;
  const forged = structuredClone(w);
  forged.links[0].length += 5;
  assert.match(verifyWorld3(forged).reasons.join(), /длина/);
  assert.equal(validateWorld3({ ...w, nodes: [...w.nodes, { id: 'x', part: 'castle', x: 0, y: 0, z: 0 }] }).ok, false);
  assert.equal(validateWorld3({ ...w, title: '<script>' + 'a'.repeat(80) }).ok, false);
  assert.equal(validateWorld3({ ...w, extra: 1 }).ok, false);
  assert.equal(validateWorld3({ ...w, nodes: w.nodes.map((x) => ({ ...x, y: WORLD3D_LIMITS.height + 1 })) }).ok, false);
  // Ловушка: на скалу заносит поток, оттуда можно спуститься на уступ, а с уступа наверх без потока не подняться.
  const nodes = [
    { id: 'a', part: 'ash-valley' as const, x: 0, y: 0, z: 0 },
    { id: 'peak', part: 'ledge' as const, x: 10, y: 12, z: 0 },
    { id: 'pit', part: 'ledge' as const, x: 20, y: 0, z: 0 },
  ];
  const trap: World3 = {
    version: 1, theme: 'volcano', seed: 0, title: 'Ловушка', start: 'a', nodes,
    links: [
      { a: 'a', b: 'peak', via: 'updraft', length: dist3(nodes[0], nodes[1]) },
      { a: 'peak', b: 'pit', via: 'air', length: dist3(nodes[1], nodes[2]) },
    ],
    mechanics: { moves: ['fly'], interactions: [] }, quest: { type: 'explore' }, revision: { parent: null, edit: 'new' },
  };
  assert.match(verifyWorld3(trap).reasons.join(), /не вернуться: pit/);
});

test('3D: хранилище принимает только проверенный мир и не путает его со старыми играми', async () => {
  const { openStore } = await import('../src/server/db.ts');
  const store = openStore(':memory:');
  try {
    const u1 = store.createSession('Тихий Ёжик 7', 60_000).session.id;
    const u2 = store.createSession('Смелый Кит 5', 60_000).session.id;
    const w = generateWorld3('dive', 2).world;
    const broken = structuredClone(w);
    broken.mechanics.breath = 1;
    assert.throws(() => store.saveWorld3(u1, broken, null, crypto.randomUUID()), /без доказанного решения/);
    const saved = store.saveWorld3(u1, w, null, crypto.randomUUID());
    assert.deepEqual(store.world3Draft(u1, saved.id)?.world, w);
    assert.equal(store.world3Draft(u2, saved.id), undefined);
    assert.equal(store.v6Draft(u1, saved.id), undefined);
    assert.deepEqual(store.drafts(u1, [1, 2, 4, 5]), []);
  } finally { store.close(); }
});

test('3D диалог: меняется только названное, география цела, прежняя версия не трогается', () => {
  for (const theme of ['dive', 'volcano', 'giant'] as const) {
    const w = generateWorld3(theme, 5).world;
    const snapshot = JSON.stringify(w);
    const free = dialogEdit3(w, 'Убери задание, оставь карту');
    assert.equal(free.kind, 'changed');
    if (free.kind !== 'changed') continue;
    assert.deepEqual(free.world.quest, { type: 'explore' });
    assert.deepEqual(free.world.links, w.links);
    assert.deepEqual(free.kept, ['карту']);
    assert.equal(free.world.revision.parent, fingerprint3(w));
    assert.equal(JSON.stringify(w), snapshot);
    // «Верни задание» восстанавливает именно прежнее и снова проходимо.
    const back = dialogEdit3(free.world, 'Верни задание обратно');
    assert.equal(back.kind, 'changed');
    if (back.kind !== 'changed') continue;
    assert.deepEqual(back.world.quest, w.quest);
    assert.deepEqual(back.world.mechanics, w.mechanics);
    assert.deepEqual(back.world.nodes, w.nodes);
    assert.equal(verifyWorld3(back.world).ok, true);
    assert.equal(back.world.revision.edit, 'restore');
  }
  const w = generateWorld3('giant', 2).world;
  assert.equal(dialogEdit3(w, 'Верни задание').kind, 'nothing', 'задание и так прежнее');
  assert.equal(dialogEdit3(w, 'Убери таймер, оставь лес').kind, 'nothing');
  const odd = dialogEdit3(w, 'Сделай небо зелёным');
  assert.equal(odd.kind, 'unknown');
  assert.deepEqual(odd.kind === 'unknown' && odd.options, ['Строить дома на этой карте', 'Убрать задание и просто исследовать']);
  const built = dialogEdit3(w, 'Оставь великана, но теперь хочу строить домики');
  assert.equal(built.kind, 'changed');
  assert.deepEqual(built.kind === 'changed' && built.kept, ['великана']);
  assert.equal(built.kind === 'changed' && dialogEdit3(built.world, 'Хочу строить дома').kind, 'nothing');
  // Чужая карта (не из генератора по своему seed) — вернуть нечего, честно.
  const moved = structuredClone(free(w));
  moved.seed = moved.seed + 1;
  assert.equal(dialogEdit3(moved, 'Верни задание').kind, 'nothing');
  function free(x: World3) { const d = dialogEdit3(x, 'Хочу просто бегать'); assert.equal(d.kind, 'changed'); return (d as { world: World3 }).world; }
});
