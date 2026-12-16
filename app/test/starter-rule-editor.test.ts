import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { V6Draft } from '../src/server/db.ts';
import { hedgehogGame } from '../src/shared/v6/hedgehog.ts';
import { lanternGame } from '../src/shared/v6/lanterns.ts';
import { certifyV6 } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { starterCardGame } from '../src/shared/v6/starter-card-games.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';

// The controller and simulation are pure here; only Vite consumes the editor stylesheet.
const styles = registerHooks({
  load(url, context, next) {
    return url.endsWith('/starter-rule-edit.css')
      ? { format: 'module', source: '', shortCircuit: true }
      : next(url, context);
  },
});
const { matchesStarterSave, starterEditRequests, starterRuleChoices, starterRuleFrames } =
  await import('../src/client/v6/rule-edit.ts');
styles.deregister();

const id = '650f570a-0021-45ab-8c11-ccb43a34f252';
function preview(base: GameV6, text: string) {
  const game = changeRule(base, id, text);
  assert.ok(game);
  const proof = replayRuleChange(base, game, certifyV6(base), certifyV6(game));
  assert.ok(proof);
  return { game, replay: { segments: proof.segments, ticks: proof.ticks },
    before: ruleState(base, proof.before), after: ruleState(game, proof.after) };
}

test('the starter picker gets the current value from the actual game rules', () => {
  for (const need of [2,3,4] as const) {
    const game = hedgehogGame(need);
    const menu = starterRuleChoices(game)!;
    assert.equal(menu.kind,'hedgehog');
    assert.equal(menu.picks.length,3);
    assert.deepEqual(menu.picks.filter(pick => !pick.text).map(pick => pick.label), [need + ' · сейчас']);
    for (const pick of menu.picks.filter(pick => pick.text)) assert.ok(changeRule(game, id, pick.text!));
  }
  assert.equal(starterRuleChoices(lanternGame()), undefined);
});

test('two actual firefly taps leave the old cage locked and win only in the two-firefly version', () => {
  const game = hedgehogGame();
  const base = structuredClone(game);
  const result = preview(game, 'Нужно 2 светлячка');
  const frames = starterRuleFrames(starterRuleChoices(game)!, game, result);
  assert.equal(frames.length, 3);
  assert.equal(frames[1].before.won, false);
  assert.equal(frames[1].after.won, false);
  assert.deepEqual(frames[2].before, {status:'Клетка закрыта',progress:'Светлячки: 2 из 3',won:false});
  assert.deepEqual(frames[2].after, {status:'Ёжик в норке!',progress:'Светлячки: 2 из 2',won:true});
  assert.deepEqual(game, base);
});

test('the same four Wind Mail buttons can be tested in both directions without changing the map', () => {
  const game = starterCardGame('Почта по ветру')!.game;
  const starter = starterRuleChoices(game)!;
  const result = preview(game, starter.picks.find(p => p.text)!.text!);
  assert.deepEqual(result.game.world, game.world);
  const frames = starterRuleFrames(starter, game, result);
  assert.deepEqual(frames.slice(1).map(f => f.action), ['Вверх','Вниз','Вниз','Вверх']);
  assert.match(frames.at(-1)!.before.progress, /Писем: 2 · Клеток пути: 4/);
  assert.equal(frames.at(-1)!.after.status, 'Письма доставлены!');
  const fast = starterRuleChoices(result.game)!;
  const reverted = preview(result.game, fast.picks.find(p => p.text)!.text!);
  const backwards = starterRuleFrames(fast, result.game, reverted);
  assert.equal(backwards.at(-1)!.before.won, true);
  assert.equal(backwards.at(-1)!.after.won, false);
});

test('bad or identical witness results do not authorize a comparison', () => {
  const game = hedgehogGame();
  const menu = starterRuleChoices(game)!;
  const result = preview(game, 'Нужно 2 светлячка');
  assert.deepEqual(starterRuleFrames(menu, game, {...result, game}), []);
  assert.deepEqual(starterRuleFrames(menu, game, {...result, replay:{...result.replay, ticks:0}}), []);
});

test('last preview wins, cancel invalidates it, and an in-flight save cannot duplicate', () => {
  const requests = starterEditRequests();
  const old = requests.preview()!;
  const selected = requests.preview()!;
  assert.equal(old.aborted, true);
  assert.equal(requests.isCurrent(old), false);
  assert.equal(requests.save(old), false);
  assert.equal(requests.save(selected), true);
  assert.equal(requests.save(selected), false);
  assert.equal(requests.preview(), undefined);
  requests.cancel();
  assert.equal(requests.isCurrent(selected), true);
  requests.settled(false);
  assert.equal(requests.save(selected), true);
  requests.settled(true);
  assert.equal(requests.isCurrent(selected), false);
  const canceled = requests.preview()!;
  requests.cancel();
  assert.equal(requests.isCurrent(canceled), false);
  assert.equal(requests.save(canceled), false);
});

test('only a distinct child matching the preview may be opened after save', () => {
  const game = hedgehogGame();
  const base: V6Draft = { id, parentId:null, game };
  const predicted = preview(game, 'Нужно 2 светлячка').game;
  const saved = { id: 'b465f31b-4ce7-449b-b187-3f845d9a8dae', parentId:id, game: predicted };
  assert.equal(matchesStarterSave(base, predicted, saved), true);
  assert.equal(matchesStarterSave(base, predicted, {...saved,id}), false);
  assert.equal(matchesStarterSave(base, predicted, {...saved,parentId:null}), false);
  assert.equal(matchesStarterSave(base, predicted, {...saved,game}), false);
});
