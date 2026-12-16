// Стенд оценки 3D-генерации и правок (STUDIO §6A.2, графа «для 3D»). Синтетические фразы, без детских данных.
// Разборщик фразы подменяемый: сейчас — закрытые словари (world3dIntent), после согласия владельца — модель,
// которая выбирает исход из тех же вариантов. Движок строит мир и сам доказывает проходимость; стенд меряет:
// понял ли разборщик тему, честно ли отказал, изменились ли карта, механики и задание от темы к теме, и сохранила ли
// правка то, что просили оставить.
import {
  dialogEdit3, generateWorld3, shape3, shapeDifference, verifyWorld3, world3dIntent,
  type Intent3, type Theme3, type World3,
} from '../shared/v6/world3d-gen/index.ts';

export interface Case3 { text: string; expect: Theme3 | 'unsupported' | 'clarify' }
export interface Edit3 { theme: Theme3; text: string; expect: 'build' | 'explore' | 'restore' | 'nothing' | 'unknown'; keep?: string[]; after?: string }

export const CASES3: Case3[] = [
  { text: 'Хочу нырять в подводные пещеры и выводить китёнка на свет', expect: 'dive' },
  { text: 'Буду плавать под водой и спасать китёнка', expect: 'dive' },
  { text: 'Хочу найти выход из пещеры вместе с китом', expect: 'dive' },
  { text: 'Подводный мир с гротами', expect: 'dive' },
  { text: 'Хочу летать между вулканами и зажигать маяки теплом из кратеров', expect: 'volcano' },
  { text: 'Носить огонь из кратера к маякам', expect: 'volcano' },
  { text: 'Дракон летает над лавой', expect: 'volcano' },
  { text: 'Зажги все маяки', expect: 'volcano' },
  { text: 'Хочу бегать по лесу на спине великана и искать малышей', expect: 'giant' },
  { text: 'Гулять по спящему великану', expect: 'giant' },
  { text: 'Найди малышей, которые потерялись', expect: 'giant' },
  { text: 'Бегать по лесу', expect: 'giant' },
  { text: 'Хочу копать норы', expect: 'unsupported' },
  { text: 'Стрелять из пушки по облакам', expect: 'unsupported' },
  { text: 'Ездить на машине по горам', expect: 'unsupported' },
  { text: 'Хочу красивый мир', expect: 'clarify' },
  { text: 'Нырять в пещеры и зажигать маяки', expect: 'clarify' },
  { text: 'Я люблю придумывать', expect: 'clarify' },
];

export const EDITS3: Edit3[] = [
  { theme: 'volcano', text: 'Оставь вулканы, но теперь хочу строить дома', expect: 'build', keep: ['вулканы'] },
  { theme: 'dive', text: 'Убери задание, оставь пещеры', expect: 'explore', keep: ['пещеры'] },
  { theme: 'giant', text: 'Хочу просто бегать', expect: 'explore' },
  { theme: 'giant', text: 'Оставь лес, но хочу строить домики', expect: 'build', keep: ['лес'] },
  { theme: 'volcano', text: 'Убери таймер, оставь маяки', expect: 'nothing' },
  { theme: 'dive', text: 'Сделай воду розовой', expect: 'unknown' },
  { theme: 'giant', text: 'Верни задание', expect: 'nothing' },
  { theme: 'volcano', text: 'Верни маяки, оставь дома', expect: 'restore', keep: ['дома'], after: 'Хочу строить дома' },
  { theme: 'dive', text: 'Верни китёнка обратно', expect: 'restore', after: 'Убери задание' },
];

export interface Bench3Result {
  intent: { total: number; correct: number; unsupportedHonest: number; unsupportedTotal: number; wrong: Array<{ text: string; got: string; expect: string }> };
  worlds: { built: number; proven: number; minShapeDiff: number; routes: Record<string, number> };
  edits: { total: number; correct: number; geographyKept: number; parentKept: number; keepHonoured: number; wrong: Array<{ text: string; got: string; expect: string }> };
}

const outcomeOf = (i: Intent3) => (i.outcome === 'theme' ? i.theme : i.outcome);
const geo = (w: World3) => JSON.stringify([w.nodes.map((x) => [x.id, x.part, x.x, x.y, x.z]), w.links.map((l) => [l.a, l.b, l.via, l.length, l.when ?? null]), w.start]);

export function runBench3(parse: (text: string) => Intent3 = (t) => world3dIntent(t), seeds = 10): Bench3Result {
  const intent: Bench3Result['intent'] = { total: CASES3.length, correct: 0, unsupportedHonest: 0, unsupportedTotal: 0, wrong: [] };
  const worlds: Bench3Result['worlds'] = { built: 0, proven: 0, minShapeDiff: Infinity, routes: {} };
  const built = new Map<Theme3, World3>();
  for (const c of CASES3) {
    const got = parse(c.text);
    const o = outcomeOf(got);
    if (c.expect === 'unsupported') { intent.unsupportedTotal++; if (o === 'unsupported') intent.unsupportedHonest++; }
    if (o === c.expect) intent.correct++;
    else intent.wrong.push({ text: c.text, got: o, expect: c.expect });
    if (got.outcome === 'theme') {
      const { world, report } = generateWorld3(got.theme, 0);
      worlds.built++;
      if (report.ok && verifyWorld3(world).ok) worlds.proven++;
      built.set(got.theme, world);
    }
  }
  // Карта, механики и задание действительно меняются от темы к теме (декорации и названия не в счёт).
  const ws = [...built.values()];
  for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) worlds.minShapeDiff = Math.min(worlds.minShapeDiff, shapeDifference(ws[i], ws[j]).length);
  if (ws.length < 2) worlds.minShapeDiff = 0;
  // Внутри темы seed меняет маршрут, которым реально проходят задание.
  for (const theme of built.keys()) worlds.routes[theme] = new Set(Array.from({ length: seeds }, (_, s) => generateWorld3(theme, s).report.used.join(','))).size;

  const edits: Bench3Result['edits'] = { total: EDITS3.length, correct: 0, geographyKept: 0, parentKept: 0, keepHonoured: 0, wrong: [] };
  for (const e of EDITS3) {
    let base = generateWorld3(e.theme, 3).world;
    if (e.after) { const pre = dialogEdit3(base, e.after); if (pre.kind === 'changed') base = pre.world; }
    const snapshot = JSON.stringify(base);
    const d = dialogEdit3(base, e.text);
    const got = d.kind === 'changed' ? d.world.revision.edit : d.kind;
    if (got === e.expect) edits.correct++;
    else edits.wrong.push({ text: e.text, got, expect: e.expect });
    if (JSON.stringify(base) === snapshot) edits.parentKept++;
    if (d.kind !== 'changed' || geo(d.world) === geo(base)) edits.geographyKept++;
    if (!e.keep || (d.kind === 'changed' && e.keep.every((k) => d.kept.includes(k)))) edits.keepHonoured++;
  }
  return { intent, worlds, edits };
}

export function bench3Markdown(r: Bench3Result): string {
  const pct = (a: number, b: number) => `${a}/${b} (${b ? Math.round((a / b) * 1000) / 10 : 0} %)`;
  return [
    '## 3D по фразе и правки',
    '',
    `- Тема понята: ${pct(r.intent.correct, r.intent.total)}; «движок пока не умеет» назван честно: ${pct(r.intent.unsupportedHonest, r.intent.unsupportedTotal)}.`,
    `- Миры собраны и доказаны: ${pct(r.worlds.proven, r.worlds.built)}; темы различаются минимум по ${r.worlds.minShapeDiff} признакам устройства.`,
    `- Разных маршрутов на 10 seed: ${Object.entries(r.worlds.routes).map(([k, v]) => `${k} ${v}`).join(', ')}.`,
    `- Правки: верный исход ${pct(r.edits.correct, r.edits.total)}; география цела ${pct(r.edits.geographyKept, r.edits.total)}; прежняя версия цела ${pct(r.edits.parentKept, r.edits.total)}; «оставь …» выполнено ${pct(r.edits.keepHonoured, r.edits.total)}.`,
    ...[...r.intent.wrong, ...r.edits.wrong].map((w) => `- Ошибка: «${w.text}» → ${w.got}, ждали ${w.expect}.`),
    '',
  ].join('\n');
}

export { shape3 };
