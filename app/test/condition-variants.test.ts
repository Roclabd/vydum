import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { choiceGame, conditionChoices, conditionGame, conditionIntent } from '../src/server/clarification.ts';
import { openStore } from '../src/server/db.ts';
import type { GameV6 } from '../src/shared/v6/contract.ts';
import { puzzleOf } from '../src/shared/mechanics/puzzles.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange, ruleState } from '../src/shared/v6/rule-edit.ts';
import { run, startState, tick } from '../src/shared/v6/sim.ts';

type Paths = {
  scene: string; negative: string; notice: string; win: string;
  also?: string; edit?: string[]; target?: string; win2?: string;
};
const fixtures = <T>(name: string): Record<string,T> =>
  JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const prompts = fixtures<string[]>('condition-variants.json');
const paths = fixtures<Paths>('condition-paths.json');

// Реальные порядковые номера кнопок, а не прыжок в состояние победы.
function press(game: GameV6, path: string) {
  let s = startState(game);
  for (const n of path) {
    assert.ok(!s.won && !s.error);
    const cell = Number(n);
    s = tick(game, tick(game, s, {cell, down:true}).state, {cell, down:false}).state;
  }
  return s;
}

test('19 × 3 независимые формулировки; D20 и D29 только записаны', () => {
  assert.equal(new Set(Object.values(prompts).flat()).size, 57);
  assert.equal(Object.keys(prompts).length, 19);
  assert.deepEqual(Object.keys(prompts).filter(id => !paths[id]), ['D20', 'D29']);
  for (const phrases of Object.values(prompts)) assert.equal(phrases.length, 3);
});

for (const [id, p] of Object.entries(paths)) prompts[id].forEach((text, i) => {
  test(id + '.' + (i + 1) + ': ' + text, () => {
    const route = conditionIntent(text);
    // «Когда я стою» требует удержания, а не однократного наступания.
    // Явную замену проверяем отдельно и не считаем точным совпадением.
    let base: GameV6;
    if (id === 'D05' && i === 1) {
      assert.ok(route?.mode === 'choose' && route.family === 'crate');
      const {choices} = conditionChoices(route);
      assert.ok(choices.length && choices.every(c => c.label.startsWith('Вместо')));
      const selected = choiceGame(choices.find(c => c.id === 'turn-' + p.scene)!.id);
      assert.ok(selected && 'version' in selected && selected.version === 6);
      base = selected;
    } else {
      assert.ok(route?.mode === 'play');
      assert.equal(route.id, 'turn-' + p.scene);
      base = conditionGame(route.id, i + 1)!;
    }
    const bad = press(base, p.negative);
    assert.ok(!bad.won && !bad.error && ruleState(base,bad).includes(p.notice));
    assert.ok(press(base,p.win).won);
    if (p.also) assert.ok(press(base,p.also).won);
    const store = openStore(':memory:');
    try {
      const me = store.createSession('Мягкий Снег 10',60_000).session;
      const friend = store.createSession('Тихий Ёжик 7',60_000).session;
      const draft = store.saveV6(me.id,base,null,randomUUID());
      // Восемь сцен без парного правила: проверяем отдельную правку
      // лимита, не выдавая её за смену основного условия.
      const edited = changeRule(base,draft.id,p.edit?.[i] ?? 'Пройти за 20 ходов')!;
      assert.equal(puzzleOf(edited)?.id,'turn-' + (p.target ?? p.scene));
      assert.deepEqual(base.world,edited.world);
      const a = certifyV6(base)!, b = certifyV6(edited)!;
      const replay = replayRuleChange(base,edited,a,b)!;
      const same = (g:GameV6) => run(g,replay.segments,replay.ticks).state;
      const before = same(base), after = same(edited);
      assert.notEqual(ruleState(base,before),ruleState(edited,after));
      if (p.edit) assert.equal(edited.revision.edit,'rule-gate');
      else {
        assert.equal(before.error,null);
        assert.equal(after.error,'limit');
      }
      const saved = store.saveV6(me.id,edited,draft.id,randomUUID());
      const published = store.publishV6(me,saved.id,randomUUID(),true)!;
      const shared = store.publishedV6(published.id)!;
      assert.ok(shared.allowCopy);
      const copy = store.saveV6(friend.id,{...shared.game,revision:{...shared.game.revision,
        edit:'copy',parent:null}},null,randomUUID());
      assert.notEqual(copy.id,saved.id);
      for (const g of [edited,shared.game,copy.game]) {
        assert.deepEqual(g.rules,edited.rules);
        assert.deepEqual(g.limit,edited.limit);
        assert.ok(press(g,p.win2 ?? p.win).won && replayWins(g,b));
      }
    } finally { store.close(); }
  });
});
