import {test} from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

test('Каталог TIM-150 содержит все ID ровно один раз, сводка соответствует строкам',()=>{
  const base=resolve(import.meta.dirname,'..');
  const doc=readFileSync(resolve(base,'MECHANICS.md'),'utf8').replace(/\r\n/g,'\n');
  const table=doc.slice(doc.indexOf('## Перемещение (M001'));
  const rows=[...table.matchAll(/^\| (M\d{3}) \| [^|]+ \| (есть|частично|нет) \| (.*)$/gm)];
  assert.deepEqual(rows.map(r=>r[1]),Array.from({length:150},(_,i)=>'M'+String(i+1).padStart(3,'0')));
  const count=(status:string)=>rows.filter(r=>r[2]===status).length;
  assert.ok(doc.includes(`Реализовано ${count('есть')}, частично ${count('частично')}, отсутствует ${count('нет')}`));
  const checked=doc.split('## История')[0].match(/\bM\d{3}\b/g)??[];
  assert.ok(doc.includes(`реализованных ${checked.length} прошли`));
  assert.equal(checked.length,new Set(checked).size);
  for(const id of checked){
    const row=rows.find(r=>r[1]===id)!;
    assert.equal(row[2],'есть',id);
    const paths=[...row[3].matchAll(/`((?:src|test)\/[^\x60]+\.ts)`/g)].map(m=>m[1]);
    for(const prefix of ['src/client/','src/shared/','test/']){
      assert.ok(paths.some(p=>p.startsWith(prefix)&&existsSync(resolve(base,p))),id+' '+prefix);
    }
  }
});

test('Карточки робота ссылаются на существующий код и содержат распознаваемые идеи',async()=>{
  const {activityForIdea}=await import('../src/shared/activity.ts');
  const {createActivity}=await import('../src/server/activity.ts');
  const docs=resolve(import.meta.dirname,'../docs');
  const doc=readFileSync(resolve(docs,'ROBOT-MECHANICS.md'),'utf8').replace(/\r\n/g,'\n');
  const cards=[...doc.matchAll(/^## (M\d{3}) .*\n\n«([^»]+)» или «([^»]+)»/gm)];
  assert.deepEqual(cards.map(match=>match[1]),['M022','M131','M132','M134','M136','M139']);
  for(const [,id,first,second] of cards){
    for(const idea of [first,second]){
      assert.equal(activityForIdea(idea),'robot',id+' '+idea);
      const world=createActivity('robot',23,idea);
      assert.equal(world.theme,'robot');
      if(id==='M022')assert.ok(world.tracks,idea);
      if(id==='M134'||id==='M139')assert.ok(world.stamps,idea);
    }
  }
  for(const [,path] of doc.matchAll(/\]\((\.\.\/[^)]+)\)/g)){
    assert.ok(existsSync(resolve(docs,path)),path);
  }
});
