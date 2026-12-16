// Эталон «Луна под столом» (night/world.json, paper-moon-01). Изменения карты — только с синхронизацией клиента.
import type { WorldSpec } from '../index.ts';

export const moonWorld: WorldSpec = {"id":"paper-moon-01","start":0,"goal":17,"limit":6,"nodes":[{"id":0,"xyz":[0,0,0]},{"id":1,"xyz":[1,0,0]},{"id":3,"xyz":[0,0,1]},{"id":6,"xyz":[0,0,2]},{"id":7,"xyz":[1,0,2]},{"id":10,"xyz":[1,1,0]},{"id":11,"xyz":[2,1,0]},{"id":12,"xyz":[0,1,1]},{"id":14,"xyz":[2,1,1]},{"id":15,"xyz":[0,1,2]},{"id":16,"xyz":[1,1,2]},{"id":17,"xyz":[2,1,2]}],"edges":[[0,1],[0,3],[3,12],[12,15],[6,7],[7,16],[16,17],[10,11],[11,14],[14,17]],"transfer":{"lift":{"1":10,"6":15},"sink":{"10":1,"15":6}},"laws":["lift","sink"]};
