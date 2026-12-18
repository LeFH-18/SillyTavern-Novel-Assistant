import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as routing from './scene-routing.js';
import * as timeline from './timeline.js';
import {buildIndex,queryIndex} from './vectors.js';

test('profiles limit the live prompt, retain chronology, and count only on demand',async()=>{
    const db=await buildIndex(Array.from({length:6},(_,i)=>({title:'图书馆'+i,body:'图书馆'.repeat(185)})),{mode:'local'});
    db.events=Array.from({length:16},(_,i)=>({year:2010+i,text:'林舟到图书馆'+i+'。'+'查阅资料'.repeat(48),people:['林舟']}));
    const fields={}, prompts=new Map();
    let calls=0;
    const ctx={getCurrentChatId:()=>1,chatMetadata:{text_to_lore_rag:'库',[timeline.timelineKey]:{book:'库',year:2024,cast:'林舟'}},
        extensionSettings:{},getTokenCountAsync:async text=>{calls++;return text.length;},setExtensionPrompt:(k,v)=>prompts.set(k,v)};
    const sandbox=vm.createContext({...routing,...timeline,queryIndex,AbortController,setTimeout,clearTimeout,
        getContext:()=>ctx,extension_prompt_types:{NONE:-1,IN_PROMPT:1},jQuery(){},document:{getElementById:id=>fields[id]??={}},
        bookStorage:()=>({get:async()=>db})});
    vm.runInContext(readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,''),sandbox);
    const sizes=[];
    for(const [mode,count,cap] of [['lean',3,550],[undefined,6,1000],['full',12,2200]]) {
        ctx.extensionSettings.text_to_lore_budget=mode;
        await sandbox.textToLoreRagInterceptor([{mes:'林舟在图书馆'}],65536,null,'normal');
        const history=prompts.get('text-to-lore-yearly-events');
        assert.doesNotMatch(history,/202[45]年｜/);
        assert.match(history,/2023年｜/);
        assert.equal(history.match(/年｜/g).length,count);
        const bg=prompts.get('text_to_lore_rag');
        assert.ok(bg.length<=cap+25);
        assert.equal(fields.ttl21_inspectPrompt.textContent,[history,bg].join('\n\n'));
        sizes.push(history.length+bg.length);
    }
    console.log('profile chars',sizes);
    assert.ok(sizes[0]<sizes[1] && sizes[1]<sizes[2]);
    assert.equal(calls,0);
    await sandbox.measurePrompt();
    assert.equal(calls,1);
    assert.match(fields.ttl21_usage.textContent,/Token/);
});
test('identical background passages consume one hit',async()=>{
    const index=await buildIndex([{body:'图书馆'},{body:'图书馆'},{body:'图书馆东门'}],{mode:'local'});
    assert.equal((await queryIndex(index,'图书馆',120,undefined,2)).length,2);
    assert.equal(new Set(await queryIndex(index,'图书馆',120,undefined,2)).size,2);
});
