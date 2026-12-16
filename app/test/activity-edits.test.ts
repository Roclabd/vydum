import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createActivity,editActivity} from '../src/server/activity.ts';
import {activityForIdea,editExamples} from '../src/shared/activity.ts';
import {isRobotLevel} from '../src/shared/robot.ts';

test('Версии почтового робота сохраняют проходимость и ошибку для отладки',()=>{
  assert.equal(activityForIdea('Робот доставляет письма по карточкам'),'robot');
  assert.equal(activityForIdea('Город роботов на облаках'),undefined);
  for(let seed=0;seed<32;seed++){
    const original=createActivity('robot',seed,'');
    assert.equal(original.theme,'robot');
    const [mirror,more]=editExamples.robot;
    const mirrored=editActivity(original,mirror)!;
    assert.equal(mirrored.theme,'robot');
    assert.deepEqual(editActivity(mirrored,mirror),original);
    assert.ok(mirrored.levels.every(isRobotLevel));
    const expanded=editActivity(mirrored,more)!;
    assert.equal(expanded.theme,'robot');
    assert.ok(expanded.levels.every(isRobotLevel));
    assert.equal(expanded.levels[1].cardLimit,6);
    assert.equal(editActivity(original,'не отрази карту'),undefined);
  }
});

test('Штампы включаются в идее или правке без изменения маршрута',()=>{
  assert.equal(activityForIdea('Робот со штампами'),'robot');
  const plain=createActivity('robot',23,'Почтовый робот без штампов');
  const stamped=createActivity('robot',23,'Робот со штампами');
  assert.equal(stamped.theme,'robot');
  assert.equal(stamped.stamps,true);
  assert.deepEqual(editActivity(plain,'Добавь штампы'),stamped);
  assert.deepEqual(editActivity(stamped,'Убери штампы'),plain);
  assert.equal(editActivity(stamped,'не убери штампы'),undefined);
});

test('Следы включаются отдельно от печати и сохраняют исходную карту',()=>{
  const base=createActivity('robot',23,'Почтовый робот со штампами без следов');
  const trail=createActivity('robot',23,'Почтовый робот со штампами идёт по следам');
  assert.equal(trail.theme,'robot');
  assert.ok(trail.tracks && trail.stamps);
  assert.deepEqual(editActivity(base,'Добавь следы'),trail);
  assert.deepEqual(editActivity(trail,'Убери следы'),base);
});
