// МОК модели для стенда и тестов стратегий. Это не модель: детерминированный разбор по более широкому словарю,
// чем у библиотеки (синонимы, «через речку», «детёныши за мной»). Нужен, чтобы проверить путь «модель → схема →
// план» без платных вызовов. Все результаты с ним помечаются mock: true; качество настоящей модели он не измеряет.
// Словарь написан до просмотра синтетического набора фраз, чтобы стенд не был подогнан под разметку. После первого
// прогона исправлена одна ошибка основы («рыбк» не находит «рыбок»), остальное оставлено как было.
import { norm } from './phrase.ts';
import type { SpecProvider } from './strategy.ts';

const W = (s: string) => new RegExp(s);
const HERD = W('(стая|стаю|стаей|стадо|детеныш|малыш|птенц|утят|цыплят|котят|щенк|жеребят|ягнят)');
const HERD_GO = W('(за мной|за собой|домой|в гнезд|гнезд|загон|вести|веду|отвест|привест|отвед|привед|собрать всех)');
const BUILD = W('(мост|переправ|пролет|через (реку|речку|ручей|воду|пропасть))');
const SERVE = W('(кафе|морожен|готов|повар|корм|угоща|гост|заказ|достав|развоз|развож|почт|письм|посылк|конверт|спас|рыб|пицц|пирог|блин|суп|еду|обед|завтрак)');
const REEF = W('(риф|рыб|коралл|море|морск|черепах|актини|осьминог)');
const MAIL = W('(почт|письм|посылк|конверт|открытк)');
const FREEZE = W('(замороз|заморож|замерз|ледян|(?<![а-я])(лед|льд))');
const MELT = W('(тает|таят|раста|плав|исчеза)');
const SUN = W('(солн|жар|днем|тепл|свет)');
const NIGHT = W('(ночн|ночью|по ночам|(?<![а-я])сов[аыуы]|летуч)');
const DRIVE = W('((?<![а-я])(гон|гнат|загон[яи]|загнат|подгон|подталк|толка)|убега|разбега)');

type Wish = 'freeze' | 'melt-in-sun' | 'night-guests' | 'drive';
export function mockSpec(text: string): { action: 'serve' | 'build' | 'herd' | null; theme?: 'cafe' | 'reef' | 'mail'; rules: Wish[] } {
  const t = norm(text);
  const action = HERD.test(t) && HERD_GO.test(t) ? 'herd' : BUILD.test(t) ? 'build' : SERVE.test(t) ? 'serve' : null;
  const rules: Wish[] = [];
  const melt = MELT.test(t) && SUN.test(t) && FREEZE.test(t);
  if (FREEZE.test(t)) rules.push('freeze');
  if (melt) rules.push('melt-in-sun');
  if (action === 'herd' && DRIVE.test(t)) rules.push('drive');
  if (action !== 'serve') return { action, rules };
  if (NIGHT.test(t)) rules.push('night-guests');
  return { action, theme: MAIL.test(t) ? 'mail' : REEF.test(t) ? 'reef' : 'cafe', rules };
}

/** Мок-провайдер: отвечает JSON по mockSpec. */
export const mockModel: SpecProvider = {
  id: 'mock-model',
  mock: true,
  complete: async (req) => JSON.stringify(mockSpec(req.text)),
};

/**
 * Мок с браком: каждый every-й ответ — испорченный (не JSON, лишнее поле или чужое значение по кругу). Нужен,
 * чтобы проверить повторы, лимит обращений и резерв.
 */
export function flakyModel(every: number, base: SpecProvider = mockModel): SpecProvider {
  let n = 0;
  const bad = ['{"action":"serve",', '{"action":"fly","rules":[]}', '{"action":"serve","rules":[],"code":"alert(1)"}'];
  return {
    id: base.id + '-flaky' + every,
    mock: true,
    complete: async (req, signal) => (++n % every === 0 ? bad[(n / every) % bad.length] : base.complete(req, signal)),
  };
}
