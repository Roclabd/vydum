import { spatialMismatch } from '../../shared/spatial-intent.ts';
import { faithfulGame, requestIdea } from '../../shared/fidelity.ts';
import { componentsOf } from '../../shared/mechanics/compose.ts';
import { parseV6 } from '../../shared/v6/index.ts';
import { starterCardFromText } from '../../shared/v6/starter-card-list.ts';

// This is evidence from the local dispatcher, not a model score or proof of arbitrary semantics.
export type LocalCoverage = 'covered' | 'unverified';
const words = (value:string) => value.normalize('NFC').trim().toLowerCase().replace(/ё/gu,'е')
  .replace(/\s+/gu,' ').replace(/[.!?]+$/u,'');
const mechanismMarker = /(?:^|[^а-я\d])(?:только|лишь|когда|тогда|если|после|пока|прежде|сначала|сперва|затем|потом|через|сами?|сама|само|автоматически|касани[а-я]*|нажати[а-я]*|нельзя|не|ни|один|одна|одно|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять|обоих|оба|всех|все|[0-9]+)(?![а-я\d])/u;

// The old generators may still make an enjoyable game while omitting a rule.
export function legacyLocalAiCoverage(text:string, draft:object):LocalCoverage|undefined {
  if (spatialMismatch(text)) return 'unverified';
  const shape=draft as {game?:{because?:{part:string}[];missing?:string[]};};
  if (shape.game?.because?.some(b=>b.part==='missing'||b.part==='unsupported') ||
      shape.game?.missing?.length || mechanismMarker.test(words(text)) ||
      requestIdea(text).coverage.condition) return 'unverified';
  return undefined;
}

export function localAiCoverage(text:string, draft:object):LocalCoverage {
  if (spatialMismatch(text)) return 'unverified';
  const shape=draft as {game?:unknown; generated?: {source?:string};};
  const game=parseV6(shape.game);
  if (!game) return 'unverified';
  if (shape.generated?.source === 'draft') return 'unverified';
  // This phrase is the team's proven short alias for a known cafe, not a loose substring.
  const textN=words(text);
  if (words(game.presentation.title)==='кафе дракона на островах') {
    if (textN==='дракон развозит мороженое по островам') return 'covered';
    // Exact built-in cafe card, including the supported consume-and-freeze rule.
    const cafeCard = 'Я дракон, открыл кафе на летающих островах и развожу мороженое. Если съем порцию, смогу заморозить воду.';
    const ids = componentsOf(game);
    if (textN===words(cafeCard) && ids.includes('cook') && ids.includes('order') && ids.includes('freeze')) return 'covered';
  }
  const starter=starterCardFromText(text);
  if (starter && starter.dimension===game.world.dim &&
      (shape.generated?.source==='card' || words(starter.title)===words(game.presentation.title))) return 'covered';
  // General library matching does not prove a separate explicit condition, order or prohibition.
  // Leave them unverified unless an exact authored template above specializes on that entire text.
  if (mechanismMarker.test(textN)) return 'unverified';
  const req=requestIdea(text);
  return req.coverage.condition || !faithfulGame(req,game) ? 'unverified' : 'covered';
}
