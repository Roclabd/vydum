import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artBackgroundSlot, artHeroSlot, motifForQuestLocation, spriteSlotForKind } from '../src/server/quest-art/mapping.ts';
test('exact canonical locales resolve to approved backdrops, not substring matches',()=>{
 for(const [label,motif] of [['  ПОВЕРХНОСТЬ  ЛУНЫ  ','moon'],['Кухня','kitchen'],['Двор замка','castle'],['Арена цирка','circus'],['Поляна папоротников','dino'],['Пешеходная площадь','city']]){
  assert.equal(motifForQuestLocation(label),motif);
 }
 assert.equal(motifForQuestLocation('Лес на Луне'),undefined);
 assert.equal(artBackgroundSlot,'background');
});
test('roles and exact semantics, otherwise keep emoji',()=>{
 assert.equal(spriteSlotForKind('moon',artHeroSlot,'Пингвин‑космонавт'),'hero');
 assert.equal(spriteSlotForKind('moon','hero','Робот'),undefined);
 assert.equal(spriteSlotForKind('moon','hero','Пингвин'),undefined);
 assert.equal(spriteSlotForKind('garden','hero','Ёжик'),'hero');
 assert.equal(spriteSlotForKind('kitchen','collectible','Яблоко'),'collectible');
 assert.equal(spriteSlotForKind('kitchen','collectible','Зелёное яблоко'),undefined);
 assert.equal(spriteSlotForKind('castle','target','Открытые ворота замка'),undefined);
 assert.equal(spriteSlotForKind('castle','transformed','Открытые ворота замка'),'transformed');
 assert.equal(spriteSlotForKind('city','collectible','Конверт'),'collectible');
 assert.equal(spriteSlotForKind('circus','hero','Тюлень'),'hero');
 assert.equal(spriteSlotForKind('dino','hero','Трицератопс'),'hero');
});
