import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as routing from './scene-routing.js';
import * as timeline from './timeline.js';
import {annotateEvents} from './event-cast.js';
import {organize} from './organize.js';
import {buildIndex,queryIndex} from './vectors.js';

const step = (_,action)=>action();
const actor = name=>({name,role:'参与',evidence:name});
test('same text under two titles retains two subjects, including a pronoun and an omitted subject',async()=>{
    const source = '【林舟】\n2024 | 入学。\n\n【明璐】\n2024 | 入学。';
    const {events} = await organize(source,'',()=>assert.fail());
    const result = await annotateEvents(events,{step,generate:async({prompt})=>{
        const subject = JSON.parse(prompt.split('\n').at(-1)).原切片标题;
        return JSON.stringify({subject,people:[actor(subject)],summary:subject==='林舟'?'他入学。':'入学。'});
    }});
    assert.deepEqual(result.map(e=>e.text),['林舟入学。','明璐入学。']);
    assert.equal(timeline.parseTimeline(timeline.formatTimeline(result),result).length,2);
});
test('repairs an already annotated event without treating the object as subject',async()=>{
    const event = {year:2024,text:'遇见了明璐。',people:['林舟','明璐'],annotated:true};
    const [fixed] = await annotateEvents([event],{step,generate:async()=>JSON.stringify({subject:'林舟',people:[],summary:event.text})});
    assert.equal(fixed.text,'林舟遇见了明璐。');
    assert.equal(timeline.eventId(fixed),timeline.eventId(event));
});
test('unconfirmed subjects stay out of writing across save and reload',async()=>{
    const events = await annotateEvents([{year:2024,text:'她离开学校。'}],{step,names:['明璐'],
        generate:async()=>JSON.stringify({subject:'明璐',people:[actor('明璐')],summary:'明璐离开学校。'})});
    const stored = timeline.parseTimeline(timeline.formatTimeline(events),events);
    assert.ok(stored[0].castIssue);
    assert.equal(timeline.eligibleTimeline(stored,{year:2026}).length,0);
    assert.equal(timeline.eligibleTimeline(timeline.parseTimeline('2024 | 明璐离开学校。',stored),{year:2026}).length,1);
});
test('non-human subjects are supported',async()=>{
    const [result] = await annotateEvents([{year:2024,text:'旧校舍被拆除。'}],{step,
        generate:async()=>JSON.stringify({subject:'旧校舍',people:[],summary:'旧校舍被拆除。'})});
    assert.equal(result.subject,'旧校舍');
    assert.equal(result.castIssue,undefined);
});
test('aliases, relationship scope and latest location constrain the retrieved material',()=>{
    const chunks = [{scope:{people:['林舟','明璐']}},{scope:{people:['岑冬']}},{scope:{places:['旧馆']}},{scope:{places:['新馆']}}];
    const roster = [{name:'林舟',aliases:['小舟']}];
    const auto = routing.sceneFocus({chunks},null,[{mes:'岑冬在旧馆。'},{mes:'小舟进入新馆。'}],roster);
    assert.deepEqual(chunks.filter(auto.allowed),[chunks[0],chunks[3]]);
    const manual = routing.sceneFocus({chunks},{cast:'岑冬',place:'旧馆'},[{mes:'小舟进入新馆。'}],roster);
    assert.deepEqual(chunks.filter(manual.allowed),[chunks[1],chunks[2]]);
});
const rule = {uid:1,world:'书',comment:'审批',key:['学生会'],content:'社团经费必须审批',constant:false,ignoreBudget:false};
test('semantic matches only apply to the unchanged live rule, never the saved book',()=>{
    const rows = routing.sideRows([],'书',{entries:[rule,{...rule,constant:true},{...rule,disable:true},{...rule,content:'2029年生效'}]});
    assert.equal(rows.length,1);
    const entries = [rule,{...rule,world:'另一本'},{...rule,content:'已编辑'},{...rule,disable:true}];
    routing.activateRules({characterLore:entries},rows);
    assert.deepEqual(entries.map(e=>e.constant),[true,false,false,false]);
    assert.equal(entries[0].ignoreBudget,false);
    assert.equal(rule.constant,false);
});
test('writing uses one query embedding for background, rules and chronological events',async()=>{
    const config={mode:'embedding',url:'https://example.test',model:'mock'};
    const vectors = async()=>[[1,0]];
    const db = await buildIndex([{body:'预算资料'}],config,undefined,vectors);
    db.events = timeline.parseTimeline('2022 | 人物：林舟 | 林舟入学。\n2023 | 人物：林舟 | 林舟加入社团。\n2023 | 人物：明璐 | 明璐退学。\n2024 | 人物：林舟 | 林舟离开。\n2025 | 人物：林舟 | 林舟毕业。');
    db.side = await buildIndex(routing.sideRows(db.events,'书',{entries:[rule]}),config,undefined,vectors);
    const prompts = new Map();
    const ctx = {getCurrentChatId:()=>1,chatMetadata:{text_to_lore_rag:'库',[timeline.timelineKey]:{book:'库',year:2024,cast:'林舟'}},
        setExtensionPrompt:(key,value)=>prompts.set(key,value)};
    let calls=0;
    const sandbox = vm.createContext({...routing,...timeline,queryIndex,AbortController,setTimeout,clearTimeout,
        getContext:()=>ctx,extension_prompt_types:{NONE:-1,IN_PROMPT:1},jQuery(){},document:{getElementById:()=>null},
        bookStorage:()=>({get:async()=>db,keyFor:async()=>''}),embed:async()=>{calls++;return vectors();}});
    vm.runInContext(readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,''),sandbox);
    await sandbox.textToLoreRagInterceptor([{mes:'申请活动资金'}],8192,null,'normal');
    assert.equal(calls,1);
    assert.equal(vm.runInContext('ruleTurn.rules[0].uid',sandbox),1);
    const text = [...prompts.values()].join('\n');
    assert.match(text,/入学[\s\S]*加入社团/);
    assert.match(text,/身份与经历】明璐退学/);
    assert.doesNotMatch(text,/毕业|离开/);
    assert.match(text,/预算资料/);
});
test('manual cast labels disambiguate identical rows and completion checks',()=>{
    const rows = timeline.parseTimeline('2024 | 人物：林舟 | 入学。\n2024 | 人物：明璐 | 入学。');
    assert.equal(rows.length,2);
    assert.deepEqual(timeline.eligibleTimeline(rows,{year:2024,completed:[timeline.eventId(rows[1])]}),[rows[1]]);
});
