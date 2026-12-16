import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../src/server/db.ts';
import { createApp } from '../src/server/http.ts';
import {
  SHY_BASKET, SHY_PATIENCE, SHY_TRUST, V6Error, certifyV6, cloudGarden, dialogEdit, editDifference, featuresOf, isAnotherVariant,
  planShy, riverMills, run, shyMeadow, startState, tick, toTrajectory, validateV6, type GameV6, type SimState,
} from '../src/shared/v6/index.ts';
import { studioIntent } from '../src/shared/v6/intent.ts';

const at = (_g: GameV6, s: SimState, x: number, y: number) => s.objects.find((o, i) => i !== s.heroIndex && o.x === x && o.y === y)!;
const tap = (c: number, t: number) => [{ from: t, cell: c, down: true }, { from: t + 1, cell: c, down: false }];
const stay = (c: number, t: number) => [{ from: t, cell: c, down: false }];

test('зверьки: условие расстояния в контракте — старые правила валидны, неверное расстояние отклоняется', () => {
  const g = shyMeadow();
  assert.ok(g.rules.some((r) => r.if?.some((c) => 'dist' in c)));
  const bad = structuredClone(g) as unknown as { rules: { if?: object[] }[] };
  bad.rules[3].if = [{ dist: 'hero', op: '>=', value: 99 }];
  assert.throws(() => validateV6(bad), V6Error);
  bad.rules[3].if = [{ dist: 'self', op: '>=', value: 3 }];
  assert.throws(() => validateV6(bad), V6Error);
  // Прежние игры с условием на переменную открываются как раньше.
  assert.ok(validateV6(riverMills()));
  assert.ok(JSON.stringify(g).length < 4096, 'влезает в хранилище');
});

test('зверёк выходит, только когда дракон отошёл и подождал; подойдёшь вплотную — прячется, доверие падает', () => {
  const g = shyMeadow();
  const { w } = g.world;
  const cell = (x: number, y: number) => y * w + x;
  // Рядом с норкой (на соседней траве (2,0) — до норки (1,1) один шаг наискосок) зверёк не выходит никогда.
  let s = run(g, stay(cell(2, 0), 0), 60).state;
  assert.equal(at(g, s, 1, 1).kind, 'burrow');
  // На расстоянии 3 (трава (4,1) от норки (1,1)) — выходит через SHY_PATIENCE тактов, не раньше.
  const far = cell(4, 1);
  assert.equal(run(g, stay(far, 0), SHY_PATIENCE - 1).state.objects.filter((o) => o.kind === 'critter').length, 0);
  s = run(g, stay(far, 0), SHY_PATIENCE + 2).state;
  assert.equal(at(g, s, 1, 1).kind, 'critter');
  // Ягода у вышедшего зверька: подходишь положить — он прячется и теряет шаг доверия.
  s.objects[s.heroIndex].vars.count = 0;
  at(g, s, 1, 1).vars.grow = 2;
  const t0 = s.tick;
  s = run(g, tap(cell(2, 1), t0), t0 + 2, s).state;
  assert.equal(at(g, s, 2, 1).kind, 'berry');
  assert.equal(at(g, s, 1, 1).kind, 'burrow');
  assert.equal(at(g, s, 1, 1).vars.grow, 1);
});

test('зверьки: корзинка на две ягоды, куст её наполняет, ягоду можно забрать обратно', () => {
  const g = shyMeadow();
  const { w } = g.world;
  const cell = (x: number, y: number) => y * w + x;
  const glades = [cell(1, 0), cell(0, 1), cell(2, 1)];
  let s = run(g, glades.flatMap((c, i) => tap(c, i * 3)), 9).state;
  assert.equal(s.objects.filter((o) => o.kind === 'berry').length, SHY_BASKET, 'третья ягода не кладётся');
  s = run(g, [...tap(cell(1, 0), 9), ...tap(cell(6, 0), 12), ...tap(cell(2, 1), 15)], 18, s).state;
  assert.equal(at(g, s, 1, 0).kind, 'soil', 'ягоду забрали обратно');
  assert.equal(at(g, s, 2, 1).kind, 'berry', 'после куста корзинка снова полна');
});

test('зверьки: план подтверждается обычным прогоном; доверие копится только через съеденные ягоды', () => {
  const g = shyMeadow();
  const c = certifyV6(g)!;
  assert.ok(c, 'есть решение');
  const traj = toTrajectory(c.trajectory);
  const r = run(g, traj, traj[traj.length - 1].from + 2);
  assert.ok(r.state.won);
  assert.equal(r.state.objects.filter((o) => o.kind === 'friend').length, 3);
  // Без ягод (только стоять подальше) зверьки выходят, но друзьями не становятся.
  const idle = run(g, stay(6 * 1 + 4 * g.world.w, 0), 600).state;
  assert.equal(idle.objects.filter((o) => o.kind === 'critter').length, 3);
  assert.equal(idle.objects.filter((o) => o.kind === 'friend').length, 0);
  assert.ok(idle.objects.every((o) => (o.vars.grow ?? 0) < SHY_TRUST));
  // Нет куста — нет ягод, игра не сертифицируется.
  const noBush = validateV6({ ...g, rules: g.rules.filter((r) => r.id !== 'place') });
  assert.equal(certifyV6(noBush), undefined);
});

test('зверьки: тупика нет — после любых случайных действий ребёнка игру всё ещё можно пройти', () => {
  const g = shyMeadow();
  const cells = g.world.w * g.world.h;
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  for (let k = 0; k < 40; k++) {
    let s = startState(g);
    const steps = 5 + Math.floor(rnd() * 60);
    for (let i = 0; i < steps && !s.won; i++) s = tick(g, s, { cell: Math.floor(rnd() * cells), down: rnd() < 0.4 }).state;
    if (s.won) continue;
    const plan = planShy(g, s);
    assert.ok(plan, 'план из случайного состояния #' + k);
    let t = s;
    const traj = toTrajectory(plan!).map((x) => ({ ...x, from: x.from + s.tick }));
    t = run(g, traj, traj[traj.length - 1].from + 2, t).state;
    assert.ok(t.won, 'выигрыш из случайного состояния #' + k);
  }
});

test('зверьки: правка «Пусть друзья угощают соседей» — тот же путь ребёнка, другой итог; обе версии проходимы', () => {
  const g = shyMeadow();
  const { w } = g.world;
  const cell = (x: number, y: number) => y * w + x;
  const before = JSON.stringify(g);
  const d = dialogEdit(g, 'Пусть друзья угощают соседей', randomUUID());
  assert.equal(d.kind, 'changed');
  if (d.kind !== 'changed') return;
  assert.equal(JSON.stringify(g), before, 'прежняя версия не меняется');
  assert.deepEqual(d.game.world, g.world, 'мир тот же');
  assert.ok(certifyV6(d.game));
  assert.ok(editDifference(g, d.game), 'сервер находит различие');
  // Путь: дважды накормить пару норок на общих полянках, потом просто стоять подальше и ждать.
  // Раньше третий зверёк так и оставался диким; теперь его кормят новые друзья — победа без единого шага к нему.
  const far = cell(6, 4);
  const pair = [cell(1, 0), cell(0, 1)];
  const path = [
    ...tap(pair[0], 0), ...tap(pair[1], 2), ...stay(far, 4),
    ...tap(cell(6, 0), 40), ...tap(pair[0], 42), ...tap(pair[1], 44), ...stay(far, 46),
  ];
  const old = run(g, path, 400).state;
  const now = run(d.game, path, 400).state;
  assert.equal(old.objects.filter((o) => o.kind === 'friend').length, 2);
  assert.equal(old.won, false);
  assert.equal(now.won, true);
  // Неизвестная правка — список того, что можно сказать.
  const unknown = dialogEdit(g, 'сделай красивее', null);
  assert.deepEqual(unknown.kind === 'unknown' && unknown.options, ['Пусть друзья угощают соседей']);
});

test('зверьки: другая игра, а не перекраска; фразы ребёнка → v6-shy, чужие фразы не перехватываются', () => {
  const shy = featuresOf(shyMeadow())!;
  assert.ok(isAnotherVariant(shy, featuresOf(riverMills())!));
  assert.ok(isAnotherVariant(shy, featuresOf(cloudGarden())!));
  for (const text of ['Застенчивый зверёк выходит, когда я отхожу', 'хочу приручить пугливого ёжика', 'белочка прячется, а когда я ухожу подальше, выходит', 'робкий зайчик']) {
    const r = studioIntent(text);
    assert.equal(r.outcome === 'exact' && r.mechanic, 'v6-shy', text);
  }
  for (const text of ['Я дракон, хочу, чтобы река текла в гору', 'Я облачко и поливаю цветы', 'кот ловит мышку']) {
    assert.notEqual((studioIntent(text) as { mechanic?: string }).mechanic, 'v6-shy', text);
  }
});

async function serve(t: { after: (f: () => Promise<void>) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'vydum-shy-'));
  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
  const address = reservation.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const origin = 'http://127.0.0.1:' + address.port;
  const store = openStore(join(root, 'test.sqlite'));
  const app = createApp({ store, origin, dist: 'dist' });
  await new Promise<void>((resolve, reject) => { app.once('error', reject); app.listen(address.port, '127.0.0.1', resolve); });
  t.after(async () => { await new Promise<void>((resolve) => app.close(() => resolve())); store.close(); await rm(root, { recursive: true, force: true }); });
  const login = async (nickname: string) => {
    const response = await fetch(origin + '/api/session', {
      method: 'POST', body: JSON.stringify({ nickname }),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin },
    });
    assert.equal(response.status, 201);
    return (response.headers.get('set-cookie') ?? '').split(';')[0];
  };
  const token = await login('Тихий Ёжик 7');
  const request = async (path: string, body?: object) => {
    const response = await fetch(origin + '/api' + path, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID(), Origin: origin, Cookie: token },
    });
    return { status: response.status, body: await response.json() };
  };
  return request;
}

test('зверьки через сервер: фраза → игра → правка словами → публикация; обе версии сохранены', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const request = await serve(t);
  const made = await request('/generate', { kind: 'invent', text: 'Застенчивый зверёк выходит, когда я отхожу' });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.presentation.title, 'Застенчивые зверьки');
  assert.ok(made.body.proofTicks > 0);
  const edited = await request('/drafts/' + made.body.id + '/v6', { text: 'пусть друзья угощают соседей ягодами' });
  assert.equal(edited.status, 201);
  assert.equal(edited.body.parentId, made.body.id);
  assert.equal(edited.body.game.revision.edit, 'friends-share');
  assert.ok(edited.body.difference && edited.body.difference.before !== edited.body.difference.after);
  assert.ok(!JSON.stringify(edited.body.game).includes('угощают соседей ягодами'), 'фраза ребёнка не хранится');
  assert.equal((await request('/drafts/' + made.body.id + '/v6')).body.game.rules.length + 1, edited.body.game.rules.length);
  // «Другой вариант» у зверьков пока честно отказывает.
  assert.equal((await request('/drafts/' + made.body.id + '/v6', { another: true })).status, 422);
  const published = await request('/drafts/' + edited.body.id + '/publish', { allowCopy: false });
  assert.ok(published.status === 201 || published.status === 200, JSON.stringify(published.body));
});

test('детектив через сервер: фраза → загадка → правка «пусть виноватый сам признаётся» → новая версия', async (t) => {
  process.env.VYDUM_V6 = 'on';
  t.after(() => { delete process.env.VYDUM_V6; });
  const request = await serve(t);
  const made = await request('/generate', { kind: 'invent', text: 'Узнай по следам, кто съел радугу' });
  assert.equal(made.status, 201);
  assert.equal(made.body.game.presentation.title, 'Кто съел радугу');
  const edited = await request('/drafts/' + made.body.id + '/v6', { text: 'пусть воришка сам признается' });
  assert.equal(edited.status, 201, JSON.stringify(edited.body));
  assert.equal(edited.body.game.revision.edit, 'confess');
  assert.equal(edited.body.parentId, made.body.id);
  assert.ok(edited.body.difference.replay > 0, 'различие показано повтором пути');
});
