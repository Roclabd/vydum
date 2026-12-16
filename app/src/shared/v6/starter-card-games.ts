import { starfallGame } from './starfall.ts';
import { lanternGame } from './lanterns.ts';
import { hedgehogGame } from './hedgehog.ts';
import { puzzleGame, puzzles } from '../mechanics/puzzles.ts';
import { validateV6, type GameV6 } from './contract.ts';
import { starterCardFromText } from './starter-card-list.ts';

export function starterCardGame(text:string,seed=1) {
  const card=starterCardFromText(text);
  if (!card || card.dimension!=='2d') return;
  let game:GameV6|undefined;
  if (card.id==='night-lanterns') game=lanternGame();
  if (card.id==='starfall-cafe') game=starfallGame(seed);
  if (card.id==='hedgehog') game=hedgehogGame();
  if (card.id==='wind-mail') {
    const p=puzzles.get('turn-windmail');
    if(p) {
      const relay=puzzleGame(p,seed);
      game=validateV6({...relay,intent:{...relay.intent,role:'cloud'},presentation:{...relay.presentation,hero:'cloud'}});
    }
  }
  return game ? {...card,game,kept:[card.sample]} : undefined;
}
