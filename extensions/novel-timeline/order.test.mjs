import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as t from './timeline.js';
test('reorder survives text round trip, retains originals and enforces chronology',()=>{
 const before=t.parseTimeline('2022 | 早年\n2023 | 入城\n2023 | 敲门\n2023 | 开门\n2024 | 返乡');
 before[3]=t.withOriginal(before[3],'推开旧木门');
 const moved=t.moveInYear(before,2023,2,0);
 const rows=t.parseTimeline(t.formatTimeline(moved),moved);
 assert.deepEqual(rows.map(e=>e.text),['早年','开门','入城','敲门','返乡']);
 assert.equal(rows[1].original,'推开旧木门');
 assert.equal(t.eventId(rows[1]),t.eventId(before[3]));
 const scene={year:2023,completed:[t.eventId(rows[2])]};
 assert.throws(()=>t.expansionPrompt(rows,scene),/连续/);
 assert.throws(()=>t.expansionPrompt(rows,{year:2023,expanding:t.eventId(rows[2])}),/连续/);
 assert.match(t.expansionPrompt(rows,{year:2023,expanding:t.eventId(rows[1])}),/第1项[\s\S]*推开旧木门/);
 scene.completed.unshift(t.eventId(rows[1]));
 const prompt=t.layeredPrompt(rows,scene,[...rows].reverse(),500,5);
 assert.match(prompt,/第1项.*开门[\s\S]*第2项.*入城/);
 assert.doesNotMatch(prompt,/敲门|返乡/);
});
test('range previews the destination and commits on release',()=>{
 const old=globalThis.document;
 try {
  globalThis.document={createElement:()=>({style:{},setAttribute(){},append(...nodes){this.children=nodes}})};
  const events=t.parseTimeline('2025 | 初见\n2025 | 见面\n2025 | 相识');
  let bar,saved;
  t.orderSlider({after:node=>bar=node},events,events[2],next=>saved=next);
  const [label,slider]=bar.children;
  assert.equal(slider.type,'range');
  slider.value='1';slider.oninput();
  assert.match(label.textContent,/第 1/);
  assert.equal(saved,undefined);
  slider.onchange();
  assert.deepEqual(saved.map(e=>e.text),['相识','初见','见面']);
 } finally {globalThis.document=old}
});
