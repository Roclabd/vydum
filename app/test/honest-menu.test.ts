import test from 'node:test';
import assert from 'node:assert/strict';
import { honestMenu } from '../src/client/v6/honest-menu.ts';
import { clarificationMenu } from '../src/client/v6/clarification.ts';
import { choiceGame } from '../src/server/clarification.ts';
import { proveAct } from '../src/shared/act/index.ts';
import { proveMix } from '../src/shared/stored.ts';
import { certifyV6, replayWins } from '../src/shared/v6/quality.ts';

const examples = {
  reason: 'hero', because: [], unsupported: [],
  inventChoices: ['sleep', 'paint'].map(act => ({ family:'act', plan:{hero:'cat', act, mode:'walk', law:'step'} })),
};
const spare = (...ids: string[]) => ({ clarify: {
  question:'Выбрать другой вариант?', choices:ids.map(id => ({id, label:'Вместо всей идеи — ' + id})),
} });

function offers(text: string, reply: unknown = examples) {
  const result = honestMenu(text, reply, true);
  assert.ok(result && 'clarify' in result, text);
  const menu = clarificationMenu(result.clarify);
  assert.ok(menu, text);
  assert.equal((menu.question.match(/\?/g) ?? []).length, 1);
  for (const { id, label } of menu.answers) {
    assert.doesNotMatch(label, /\[|\]|Кот · Не разбуди|Два близких/);
    const game = choiceGame(id);
    assert.ok(game, id);
    if (game.version === 6) {
      const cert = certifyV6(game);
      assert.ok(cert && replayWins(game, cert), id);
    } else assert.ok(game.version === 4 ? proveAct(game) : proveMix(game), id);
  }
  return menu.answers;
}

test('Вопрос о действии не подменяет героя; готовые игры, выбор сцены и ответы ИИ не перехватываются', () => {
  const dragon = { ...examples, reason:'action', because:[{part:'hero', word:'дракон'}] };
  assert.equal(honestMenu('Игра про дракона', dragon, true), undefined);
  const text = 'Поверни шарик по лабиринту';
  for (const answer of [
    {...examples, game:{}}, {...examples, id:'draft'}, {...examples, generated:{source:'draft'}},
    {...examples, upgrade:{status:'unchanged'}}, spare('turn-keygate1', 'turn-keygate2', 'turn-keygate3'),
    spare('drive-train','build-rails'), spare('turn-stamps','turn-tower'), {clarify:{}}, {},
  ]) assert.equal(honestMenu(text, answer, true), undefined);
  assert.equal(honestMenu(text, examples, false), undefined);
});

test('Один вопрос о недостающей детали, открываемые планы без повторной отправки идеи', () => {
  const doors = offers('Нужна дверь для входа');
  assert.deepEqual(doors.map(o => o.id), ['act-lever', 'mix-walk']);
  assert.ok(doors.every(o => !o.label.includes('Вместо')));
  assert.equal(offers('Хочу вести маленьких цыплят к дому')[0].id, 'act-follow');
  assert.equal(offers('Малыш ловит яблоки в корзину')[0].id, 'turn-apples');
  assert.equal(offers('Рисую прямую линию чернилами')[0].id, 'turn-ink');
});

test('Вместо чужой игры предлагаем связанное действие и прямо называем, чего не будет', () => {
  for (const [idea, id] of [
    ['Шарик катится в лабиринте с преградами', 'turn-gravity'],
    ['Переключать дорожки для шарика на развилках', 'turn-gravity'],
    ['Остановлю время кнопкой', 'turn-slow'],
    ['Плитки с числами переставить местами', 'turn-code'],
    ['Зажечь маяки на горе', 'turn-beacon-build'],
    ['Каждый мяч по коробкам своего цвета', 'act-sort'],
    ['Отразить луч зеркалом в окошко', 'turn-mirrors'],
    ['Надо попасть мячом в кольцо', 'turn-spring'],
  ]) {
    const choices = offers(idea);
    assert.equal(choices[0].id, id, idea);
    if (idea.includes('кольцо')) assert.ok(choices.every(c => c.label.includes('броска мяча в кольцо') && !c.label.includes('выбора угла')));
    assert.ok(choices.every(c => c.label.startsWith('Вместо ') && c.label.includes(' сделаем ')));
    assert.ok(!choices.some(c => c.id === 'mix-lights' || c.id === 'turn-picturepairs'));
  }
});

test('Убираем лишние примеры именно из старых меню, без смешивания с условиями', () => {
  assert.equal(offers('Посылки между островами', spare('v6-island-search','v6-island-free'))[0].id, 'turn-post');
  assert.equal(offers('Помоги муравью искать еду', spare('space:robot','space:rail'))[0].id, 'turn-crumb');
  assert.equal(offers('Загоняю стадо за калитку', spare('action:herd','action:serve','action:build'))[0].id, 'action:herd');
  assert.equal(offers('Двигаю фишки по доске', spare('turn-rotate','action:serve','action:build'))[0].id, 'mix-knight');
});

test('Отказ от механики и неизвестное действие не дают произвольных игровых кнопок', () => {
  for (const idea of ['Не хочу чернила, придумаю другое', 'Ловлю запахи носом', 'Мне нужна телепортация на Марс']) {
    const answer = honestMenu(idea, examples, true);
    assert.ok(answer && 'refine' in answer);
    assert.doesNotMatch(answer.refine, /телепортация|Марс|носом|чернила/);
  }
});

