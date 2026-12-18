import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as t from './timeline.js';
const rows=t.parseTimeline(`2019 | 人物：甲 | 【重要】捡到钥匙
2020 | 人物：甲、乙 | 开始交往
2021 | 人物：甲 | 入学
2022 | 人物：乙、甲 | 分手
2023 | 人物：甲 | 毕业
2023 | 人物：甲 | 走到门口
2024 | 人物：甲、乙 | 复合
2025 | 人物：甲 | 【重要】真相大白`);
test('chronology and latest states survive empty retrieval, no future facts',()=>{
 const out=t.layeredPrompt(rows,{year:2024},[],0,0);
 assert.match(out,/钥匙[\s\S]*分手[\s\S]*毕业/);
 assert.doesNotMatch(out,/复合|真相大白|开始交往|入学|门口/);
 const next=t.layeredPrompt(rows,{year:2024,completed:[t.eventId(rows[6])]},rows,100,1);
 assert.match(next,/门口[\s\S]*复合/);
 assert.doesNotMatch(next,/分手|真相大白/);
});
test('manual label preserves original, changes neither ID nor expansion status',()=>{
 const source=t.withOriginal(rows[5],'完整原文');
 const [edited]=t.parseTimeline(t.formatTimeline([source]).replace('走到','【重要】走到'),[source]);
 assert.equal(edited.original,'完整原文');
 assert.equal(t.eventId(edited),t.eventId(source));
 assert.equal(edited.layer,'重要');
 const scene={year:2023,expanding:t.eventId(source)};
 assert.doesNotMatch(t.layeredPrompt([edited],scene,[edited],10,1),/走到/);
 assert.match(t.expansionPrompt([edited],scene),/完整原文/);
});
test('standalone interceptor clears on switching chat, quiet or binding',()=>{
 let text='',ctx={getCurrentChatId:()=>1,chatMetadata:{novel_timeline_local:{year:2024,events:rows}},setExtensionPrompt:(key,value)=>text=value};
 const sandbox=vm.createContext({...t,getContext:()=>ctx,extension_prompt_types:{NONE:-1,IN_PROMPT:1},document:{getElementById:()=>null},jQuery(){}});
 vm.runInContext(readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,''),sandbox);
 const run=type=>sandbox.novelTimelineInterceptor([{mes:'甲'}],8192,null,type);
 run();assert.match(text,/捡到钥匙/);
 run('quiet');assert.equal(text,'');
 run();sandbox.novelTimelineBinding=()=>'book';run();assert.equal(text,'');
 sandbox.novelTimelineBinding=()=>'';run();assert.match(text,/毕业/);
 ctx.chatMetadata={};run();assert.equal(text,'');
});
