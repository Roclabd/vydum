/** Two existing turn families. The selected engine plan must still prove the same action. */
export type KnownAction = 'turn-light' | 'turn-post';

const lightWord = /^(?:ламп|свет(?!офор)|огон|огнь|огонь|огоньк|фонар)\p{L}*$/u;
const lampAction = /^(?:включ|заж|переключ)\p{L}*$/u;
const moveIsland = /^(?:движ|плыв|плав|дрейф|перемещ)\p{L}*$/u;
const sendMail = /^(?:достав|развоз|развез|разнош|разнос|разнес|перевоз|отвез|отнести)\p{L}*$/u;
const mailWord = /^(?:письм|конверт)\p{L}*$/u;
const common = /^(?:я|мне|мы|в|во|к|на|по|с|со|у|из|между|и|хочу|сделай|сделать|игру|игра|нужно|надо|пусть|все|всех)$/u;
const lightScenery = /^(?:кноп|окн|разн|нажима|нажат|нажм)\p{L}*$/u;
const mailScenery = /^(?:остров|причал|перелета|лететь)\p{L}*$/u;

export function knownAction(text: string): KnownAction | undefined {
  // Mentioning a mechanic in a quote, or adding a number/negation, is not permission
  // to erase that part of the idea by substituting our existing puzzle.
  const normalized = text.normalize('NFKC').toLowerCase().replace(/ё/gu, 'е');
  if (/[«»"'“”„\p{N}]/u.test(normalized)) return;
  const words: string[] = normalized.match(/\p{L}+/gu) ?? [];
  if (words.includes('все') && words.some(w => /^переключ/u.test(w)) &&
    words.some(w => /^(?:заж|включ)/u.test(w)) && words.some(w => lightWord.test(w)) &&
    words.every(w => common.test(w) || lightWord.test(w) || lampAction.test(w) || lightScenery.test(w))) return 'turn-light';
  if (words.some(w => sendMail.test(w)) && words.some(w => mailWord.test(w)) &&
    words.some((w, i) => /^остров/u.test(w) && (moveIsland.test(words[i-1] ?? '') || moveIsland.test(words[i+1] ?? ''))) &&
    words.every(w => common.test(w) || sendMail.test(w) || mailWord.test(w) || moveIsland.test(w) || mailScenery.test(w))) return 'turn-post';
}
