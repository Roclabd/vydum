import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyProgress,type Job,type Kind,type Space} from '../src/shared/space.ts';
import {spaceGame} from '../src/shared/space-game.ts';
import {generateSpace,validSpace,wantsSpace} from '../src/shared/space-gen.ts';

const examples=[
  ['Хочу город на облаках, где я работаю почтальоном и летаю на драконе','cloud','fly','deliver','house'],
  ['Я маленький муравей в огромной квартире, мне нужно найти сахар','flat','walk','collect','sugar'],
  ['Хочу подводный город, где я спасаю потерявшихся рыбок','reef','swim','rescue','fish'],
  ['Я управляю космической станцией и выращиваю инопланетные растения','orbit','walk','grow','plant'],
  ['Хочу парк аттракционов, который я сам строю','park','walk','build','ride'],
  ['Я кот, который ночью исследует огромный супермаркет','market','walk','explore','secret'],
  ['Когда мой дракон ест мороженое, он замораживает воду, и по ней можно ходить','ice','walk','freeze','gate'],
  ['Хочу свободно исследовать вулканы','volcano','fly','explore','secret'],
  ['Хочу лес и открытый мир с тайниками','forest','walk','explore','secret']
] satisfies [string,Space['theme'],Space['move'],Job,Kind][];

test('the nine spatial themes deliver their intended actions across all three strategies',()=>{
  for(const [phrase,theme,move,job,goal] of examples){
    assert.equal(wantsSpace(phrase),true);
    for(const mode of ['economy','creative','auto'] as const){
      for(const seed of [1,7,23,127,1441,2147483647]){
        const world=generateSpace(phrase,seed,mode);
        assert.ok(world,`${theme} ${mode} ${seed}`);
        assert.ok(validSpace(world));
        assert.equal(world.theme,theme);
        assert.equal(world.move,move);
        assert.deepEqual(world.jobs,[job]);
        assert.ok(world.items.filter(item=>item.kind===goal).length>=world.target);
      }
    }
  }
});

test('generation is deterministic, seed-dependent and returns an independent snapshot',()=>{
  const request=examples[0][0];
  const one=generateSpace(request,3,'economy')!;
  assert.deepEqual(one,generateSpace(request,3,'economy'));
  assert.notDeepEqual(one.lands,generateSpace(request,33,'economy')!.lands);
  assert.notDeepEqual(one.items,generateSpace(request,33,'economy')!.items);
  one.lands[0].height=0;
  assert.notDeepEqual(one,generateSpace(request,3,'economy'));
});

test('auto chooses economy for a simple request and creative for compound gameplay',()=>{
  const simple=examples[0][0],seed=18;
  assert.deepEqual(generateSpace(simple,seed,'auto'),generateSpace(simple,seed,'economy'));
  const phrase='Хочу быть маленьким драконом, который открывает кафе на летающих островах и доставляет мороженое другим драконам';
  const world=generateSpace(phrase,seed,'auto')!;
  const economical=generateSpace(phrase,seed,'economy')!;
  assert.deepEqual(world,generateSpace(phrase,seed,'creative'));
  assert.ok(world.lands.length>economical.lands.length);
  assert.deepEqual(world.jobs,['deliver','cook']);
  assert.ok(world.items.some(item=>item.kind==='cafe'));
  assert.ok(world.items.filter(item=>item.kind==='dragon').length>=world.target);
});

test('old journeys and 2D café ideas remain eligible for the existing generators',()=>{
  for(const phrase of ['Летать между вулканами и зажигать маяки теплом из кратеров','Нырять в подводные пещеры и выводить китёнка на свет','Хочу гонку на облаках','Кафе дракона, добавь сахар','Найти двух малышей на спине великана']){
    assert.equal(wantsSpace(phrase),false);
    assert.equal(generateSpace(phrase,3,'creative'),undefined);
  }
});

test('on-foot validation rejects an inaccessible quest item and accepts it with flight',()=>{
  const world=generateSpace(examples[1][0],1,'economy')!;
  const item=world.items.find(item=>item.kind==='sugar')!;
  world.lands.push({x:55,z:56,r:4,height:1,stretch:1});
  Object.assign(item,{x:55,z:56,land:world.lands.length-1});
  assert.equal(validSpace(world),false);
  world.move='fly';
  assert.equal(validSpace(world),true);
  item.x=62;
  assert.equal(validSpace(world),false);
});

test('validator checks usable goals, unique object IDs, and the ice-gated crossing',()=>{
  const ice=generateSpace(examples[6][0],1,'creative')!;
  assert.ok(validSpace(ice));
  const gate=ice.items.find(item=>item.kind==='gate')!;
  Object.assign(gate,ice.start,{land:0});
  assert.equal(validSpace(ice),false);

  const world=generateSpace(examples[5][0],1,'economy')!;
  world.target++;
  assert.equal(validSpace(world),false);
  world.target--;
  world.items[1].id=world.items[0].id;
  assert.equal(validSpace(world),false);
});


test('the generated sources and destinations support a full run of every quest',()=>{
  const plans:Partial<Record<Job,Kind[]>>={
    deliver:['mail','house'],
    collect:['sugar'],
    rescue:['fish','nest'],
    grow:['water','plant'],
    build:['battery','ride'],
    explore:['secret'],
    freeze:['icecream','water','gate']
  };
  const requests:[string,Kind[]][]=[
    ...examples.map(([phrase,,,job])=>[phrase,plans[job]!] as [string,Kind[]]),
    ['Хочу кафе на летающих островах и доставлять мороженое другим драконам',['cafe','cafe','dragon']],
    ['Хочу кафе в городе на облаках, где я готовлю мороженое',['cafe','cafe']],
    ['Хочу готовить мороженое в кафе, чтобы замораживать воду',['cafe','cafe','water','gate']]
  ];
  for(const [phrase,plan] of requests){
    const world=generateSpace(phrase,23,'creative')!;
    assert.ok(world,phrase);
    const progress=emptyProgress();
    const hero={...world.start,y:0,yaw:0};
    const game=spaceGame(world,hero,progress);
    function act(kind:Kind){
      const choices=world.items.filter(item=>item.kind===kind&&!progress.done.includes(item.id));
      const item=choices.find(item=>item.behavior==='quest')??choices[0];
      assert.ok(item,`${world.theme} ${kind}`);
      hero.x=item.x;hero.z=item.z;
      assert.notEqual(game.prompt,'',`${world.theme} ${kind} ${progress.cargo}`);
      game.action();
    }
    if(world.jobs.includes('explore')&&world.items.some(item=>item.kind==='lamp'))act('lamp');
    for(let count=0;count<world.target;count++){
      for(const kind of plan)act(kind);
    }
    assert.equal(game.won,true,phrase);
  }
});

test('острова в небе называют по-разному, развоз — тоже доставка (замечание владельца 14.12 12:08)',()=>{
  for(const text of ['Хочу летать между облачными островами и развозить мороженое','Дракон развозит почту по небесным островам','Острова в облаках, я отвожу письма']){
    for(const mode of ['economy','creative','auto'] as const){
      const world=generateSpace(text,7,mode);
      assert.ok(world,text+' '+mode);
      assert.equal(world.theme,'cloud');
      assert.ok(world.jobs.includes('deliver'),text);
    }
  }
  // Просто доставка без островов — не пространство (её собирает сборщик механик), остров без неба — тоже.
  assert.equal(wantsSpace('Хочу развозить мороженое гостям'),false);
  assert.equal(wantsSpace('Остров с пиратами и сундук'),false);
});

// O1 / протокол D4: «движущиеся острова» с доставкой — облачный мир с дрейфом (T011), а не почта v6 без движения.
// Главная форма спрашивает wantsSpace из общего кода: разбор и подбор шаблона должны совпадать.
test('D4: moving islands with delivery open the drifting cloud space in every strategy; living on an island does not',()=>{
  for(const text of ['Хочу доставлять письма на движущиеся острова','Развожу посылки по плывущим островам','Острова движутся, а я разношу почту']){
    assert.equal(wantsSpace(text),true,text);
    for(const mode of ['economy','auto','creative'] as const){
      const world=generateSpace(text,7,mode);
      assert.ok(world&&validSpace(world),text+' '+mode);
      assert.equal(world.theme,'cloud');
      assert.equal(world.drift,true,'острова движутся: момент доставки выбирает игрок');
      assert.ok(world.jobs.includes('deliver'));
    }
  }
  assert.equal(wantsSpace('Хочу жить на плавучем острове'),false,'без доставки — не этот шаблон');
});
