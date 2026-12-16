import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyQuestTheme, clearQuestTheme, questThemeClass } from '../src/client/v6/quest-board-theme.ts';

function mockBoard(...classes: string[]) {
  const names=new Set(classes);
  const el={ classList:{
    contains:(value:string)=>names.has(value),
    add:(...value:string[])=>value.forEach(x=>names.add(x)),
    remove:(...value:string[])=>value.forEach(x=>names.delete(x)),
  }} as unknown as HTMLElement;
  return {el,names};
}

test('only four exact catalogue IDs map to known themes, never labels or arbitrary classes', () => {
  for(const name of ['space','reef','forest','garden']) assert.equal(questThemeClass(name),'awb-quest-'+name);
  for(const value of [undefined,null,'Космос','Space',' space','space\n','forest awb-goal','__proto__','constructor',{},['space']]) {
    assert.equal(questThemeClass(value),'awb-quest-neutral');
  }
});

test('apply and clear affect only the used quest board, and switching to neutral drops stale classes', () => {
  const a=mockBoard('ai-world-board','layout-existing');
  const unrelated=mockBoard('v6-board');
  const standalone=mockBoard('ai-world-board','old-scene');
  assert.equal(applyQuestTheme(unrelated.el,'space'),undefined);
  assert.deepEqual([...unrelated.names],['v6-board']);
  assert.equal(applyQuestTheme(a.el,'space'),'awb-quest-space');
  assert.equal(applyQuestTheme(a.el,'reef'),'awb-quest-reef');
  assert.equal(applyQuestTheme(a.el,undefined),'awb-quest-neutral');
  assert.deepEqual([...a.names],['ai-world-board','layout-existing','awb-quest-skin','awb-quest-neutral']);
  assert.deepEqual([...standalone.names],['ai-world-board','old-scene']);
  clearQuestTheme(a.el);
  assert.deepEqual([...a.names],['ai-world-board','layout-existing']);
});

test('quest palette does not add layout, motion, asset URLs or rule-tile backgrounds', () => {
  const s=readFileSync(new URL('../src/client/v6/quest-board-theme.css',import.meta.url),'utf8').replace(/\/\*[\s\S]*?\*\//g,'');
  assert.doesNotMatch(s,/(?<![\w-])(?:padding(?:-[\w-]+)?|margin(?:-[\w-]+)?|width|height|grid[\w-]*|z-index|position|transform|animation|transition)\s*:/u);
  assert.doesNotMatch(s,/\burl\s*\(/u);
  assert.match(s,/\.awb-tile\[data-zone=""\]\[data-dir=""\]:not\(\.awb-risk\):not\(\.awb-goal\)/u);
  for (const selector of s.split('}').slice(0,-1).map(rule=>rule.split('{')[0].trim())) assert.match(selector,/^\.ai-world-board\.awb-quest-/u);
});
