import type { ArtMotif, ArtSlot } from './venice.ts';

type Slots = Partial<Readonly<Record<ArtSlot, readonly string[]>>>;
const locales: Readonly<Record<ArtMotif,readonly string[]>> = {
  garden:['сад','цветочный сад'], river:['берег реки','речной берег','речной причал'],
  moon:['луна','поверхность луны'], snow:['снежная поляна'], forest:['лес','лесная поляна'],
  workshop:['мастерская','деревянная мастерская'], kitchen:['кухня'], city:['городская площадь','пешеходная площадь'],
  castle:['двор замка','замковый двор'], circus:['цирковая арена','арена цирка'],
  dino:['доисторическая поляна','поляна папоротников'],
};
// Keep synchronized with the fixed objects in venice.ts: no keyword/stem
// matching; unlisted objects, states and subjects keep the game emoji.
const subjects: Readonly<Record<ArtMotif,Slots>> = {
  garden:{hero:['ежик','еж'],collectible:['желудь'],target:['закрытый цветочный ящик'],transformed:['цветущий открытый ящик'],obstacle:['гладкий камень'],zone:['круглый зеленый коврик']},
  river:{hero:['выдра'],collectible:['жемчужина'],target:['закрытый деревянный сундук'],transformed:['открытый деревянный сундук'],obstacle:['гладкий речной камень'],zone:['синяя плитка причала']},
  moon:{hero:['пингвин-астронавт','пингвин-космонавт'],collectible:['лунный кристалл'],target:['ракета без огня'],transformed:['ракета с огнем'],obstacle:['лунный камень'],zone:['круглая посадочная площадка']},
  snow:{hero:['белый медведь'],collectible:['жетон-снежинка'],target:['погасший фонарь'],transformed:['горящий фонарь'],obstacle:['сугроб'],zone:['круглая узорная ледяная плитка']},
  forest:{hero:['лиса','лисенок'],collectible:['шишка','сосновая шишка'],target:['закрытые деревянные ворота'],transformed:['открытые деревянные ворота'],obstacle:['пень'],zone:['круглый коврик из мха']},
  workshop:{hero:['игрушечный робот'],collectible:['деревянная шестеренка'],target:['погасший маяк'],transformed:['горящий маяк'],obstacle:['деревянный блок'],zone:['круглый рабочий коврик']},
  kitchen:{hero:['медведь-повар'],collectible:['яблоко'],target:['пустая тарелка'],transformed:['тарелка с яблоком'],obstacle:['кухонный табурет'],zone:['круглый кухонный коврик']},
  city:{hero:['курьер на велосипеде','велокурьер'],collectible:['конверт'],target:['закрытый почтовый ящик'],transformed:['открытый почтовый ящик'],obstacle:['дорожный конус'],zone:['круглая метка на тротуаре']},
  castle:{hero:['кролик-рыцарь'],collectible:['золотой ключ'],target:['закрытые ворота замка'],transformed:['открытые ворота замка'],obstacle:['гладкий камень'],zone:['круглый ковер замка']},
  circus:{hero:['тюлень'],collectible:['полосатый мяч'],target:['погасший фонарь'],transformed:['горящий фонарь'],obstacle:['деревянный ящик'],zone:['круглый цирковой коврик']},
  dino:{hero:['трицератопс'],collectible:['лист папоротника'],target:['закрытое гнездо'],transformed:['открытое гнездо'],obstacle:['круглый валун'],zone:['круглый песчаный участок']},
};
const normalize = (label:string) => label.trim().toLowerCase().replace(/ё/gu,'е').replace(/ +/gu,' ').replace(/[‐‑]/gu,'-');
export function motifForQuestLocation(location:string):ArtMotif|undefined {
  const clean=normalize(location);
  return (Object.keys(locales) as ArtMotif[]).find(m=>locales[m].includes(clean));
}
export const artHeroSlot = 'hero' as const;
export const artBackgroundSlot = 'background' as const;
export function spriteSlotForKind(motif:ArtMotif,role:ArtSlot,displayName:string):ArtSlot|undefined {
  if(!Object.hasOwn(subjects,motif)||!Object.hasOwn(subjects[motif],role))return;
  return subjects[motif][role]?.includes(normalize(displayName))?role:undefined;
}
