/** Existing local activities are offered explicitly. Never label them as newly generated maps. */
export function activityFor(text: string) {
  const t = text.toLowerCase().replaceAll('ё', 'е');
  if (/полив|дожд/.test(t) && /облач|облак|гряд|цвет/.test(t)) return 'garden';
  if (!/вулкан|архипелаг|остров|великан|дракон/.test(t)) return;
  if (/мост/.test(t) && /стро|соедин/.test(t) && !/не (?:хочу )?(?:стро|постро)/.test(t)) return 'build';
  if (/без (?:гон|таймер)|не (?:хочу )?(?:гон|догон)|убери гон|никого не догон/.test(t)) return;
  if (/гонк|гоня|наперегонки|обогна/.test(t)) return 'race';
  if (/по голосу|по звуку|на зов/.test(t) && /малыш|детеныш/.test(t)) return 'search';
}

export function prefersWorld(text: string) {
  if (activityFor(text)) return true;
  const t = text.toLowerCase().replaceAll('ё', 'е');
  return /(?:вулкан|кратер|маяк)/.test(t) && /заж|тепл|строй|строи|летат/.test(t)
    || /китен/.test(t) && /пещер|ныр|плава|спас/.test(t)
    || /великан/.test(t) && /малыш|маршрут|водопад/.test(t);
}
