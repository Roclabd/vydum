import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { STARTER_CARDS, starterCardFromText } from '../src/shared/v6/starter-card-list.ts';
import { starterCardGame } from '../src/shared/v6/starter-card-games.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';
import { changeRule, replayRuleChange, ruleOptions } from '../src/shared/v6/rule-edit.ts';
import { rendererFor } from '../src/shared/v6/board.ts';
import { openStore } from '../src/server/db.ts';

test('пять точных названий, других фраз карточки не захватывают',()=>{
  assert.equal(STARTER_CARDS.length,5);
  assert.deepEqual(STARTER_CARDS.map(c=>c.title),
    ['Сад ночных фонарей','Звездопад над кафе','Почта по ветру','Выручи ёжика','Тропа над облаками']);
  for (const c of STARTER_CARDS) {
    assert.equal(starterCardFromText('  '+c.text.toUpperCase()+'!')?.id,c.id);
    assert.equal(starterCardFromText(c.text+' и море'),undefined);
    assert.equal(starterCardFromText(c.sample)?.id,c.id);
  }
  assert.equal(starterCardGame('Тропа над облаками'),undefined,'3D идёт через динамику Space, не подменяется 2D');
});
for (const c of STARTER_CARDS.filter(c=>c.dimension==='2d')) test(c.title+': исходник и правка в обычном v6-рендерере',()=>{
  const game=starterCardGame(c.text)?.game;
  assert.ok(game && rendererFor(game));
  const baseline=certifyV6(game);
  assert.ok(baseline && replayWins(game,baseline));
  const store=openStore(':memory:');
  try {
    const {session:author}=store.createSession('Добрый Енот 3',60_000);
    const {session:friend}=store.createSession('Тихий Ёжик 7',60_000);
    const original=store.saveV6(author.id,game,null,randomUUID());
    assert.ok(ruleOptions(game).some(s=>s.toLowerCase()===c.change.toLowerCase()));
    const edited=changeRule(game,original.id,c.change);
    assert.ok(edited,c.change);
    const proof=certifyV6(edited);
    assert.ok(proof && replayWins(edited,proof));
    const witness=replayRuleChange(game,edited,baseline,proof);
    assert.ok(witness,'одинаковый ввод должен дать два видимо отличающихся исхода');
    const changed=store.saveV6(author.id,edited,original.id,randomUUID());
    const publicId=store.publishV6(author,changed.id,randomUUID(),true)?.id;
    assert.ok(publicId);
    const published=store.publishedV6(publicId);
    assert.ok(published?.allowCopy && store.canRemix(publicId));
    const copied=store.saveV6(friend.id,{...published.game,revision:{...published.game.revision,edit:'copy'}},null,randomUUID());
    assert.ok(store.withdraw(author.id,publicId) && !store.publishedV6(publicId));
    assert.ok(replayWins(copied.game,proof));
    assert.deepEqual(store.v6Draft(author.id,original.id)?.game,game);
  } finally {store.close();}
});
