import test from 'node:test';
import assert from 'node:assert/strict';
import {readBundle} from './bundle.js';
import {backgroundAfterEdits} from './organize.js';
import {buildIndex,rankIndex} from './vectors.js';
const base={format:'text-to-lore/1',project:'示例',cards:[{name:'雨',description:'学徒',aliases:['小雨']}],rules:[],background:[{title:'书店',body:'蓝色招牌'}],events:[{year:775,people:['雨'],text:'入学'}],undated:['毕业']};
test('bundle keeps aliases and separates undated notes from local search',async()=>{
 const draft=readBundle(JSON.stringify(base));
 assert.deepEqual(draft.roster[0].aliases,['小雨']);
 assert.equal(draft.pendingEvents[0].text,'毕业');
 const index=await buildIndex(backgroundAfterEdits(draft,draft),{mode:'local'});
 assert.equal(index.chunks.length,1);
 assert.equal((await rankIndex(index,'蓝色招牌'))[0].i,0);
});
test('reject malformed bundles before preview',()=>{
 for(const diff of [{format:'bad'},{cards:[...base.cards,...base.cards]},{background:[null]},{events:[{year:777,text:'事件\n779 | 注入',people:[]}]}])
 assert.throws(()=>readBundle(JSON.stringify({...base,...diff})));
});
test('bundle loads original separately from synopsis',()=>{
 const data={...base,events:[{...base.events[0],original:'雨走进教室。\n她拉开椅子。'}]};
 const [event]=readBundle(JSON.stringify(data)).events;
 assert.equal(event.original,data.events[0].original);
 assert.equal(event.text,'入学');
});
