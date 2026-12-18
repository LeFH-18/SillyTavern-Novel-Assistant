import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {demo} from './demo.mjs';
const file=path=>new URL('../extensions/'+path,import.meta.url);
test('Every extension ships its manifest entry points',()=>{
  for(const name of ['novel-timeline','text-to-lore','sillytavern-story-preset','polish-rewrite']){
    const m=JSON.parse(readFileSync(file(name+'/manifest.json'),'utf8'));
    for(const path of [m.js,m.css].filter(Boolean)) assert.ok(existsSync(file(name+'/'+path)));
    assert.ok(readFileSync(file(name+'/'+m.js),'utf8').includes(m.generate_interceptor));
  }
});
test('Bound and standalone timeline logic is identical',()=>{
  assert.equal(readFileSync(file('novel-timeline/timeline.js'),'utf8'),readFileSync(file('text-to-lore/timeline.js'),'utf8'));
});
test('Harbor demo preserves the letter handoff and excludes the departure',()=>{
  const output=demo();
  assert.match(output,/没有邮戳[\s\S]*成为搭档[\s\S]*没有拆开就把它递给遥/);
  assert.doesNotMatch(output,/离开雾港|2025/);
});
