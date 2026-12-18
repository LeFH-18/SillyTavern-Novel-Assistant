import * as routing from './scene-routing.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as timeline from './timeline.js';
import {organize, readSource, backgroundAfterEdits, validateDraft} from './organize.js';
import {buildIndex,queryIndex} from './vectors.js';

test('routes explicitly dated events separately without passing them to card or world-book classification', async ()=>{
    const source = '【雾港】这里总是多雾。\n\n2024年：A入学。\n2025 | B转入学校。\n\n【历史】2026年离港。2028年才归来。';
    assert.equal(readSource(source).length,3);
    const result = await organize(source,'',async ({prompt})=>{
        assert.match(prompt,/这里总是多雾/);
        assert.doesNotMatch(prompt,/B转入学校|才归来/);
        return '{"characters":[],"rules":[]}';
    });
    assert.deepEqual(result.events.map(e=>e.year),[2024,2025,2028]);
    assert.deepEqual(backgroundAfterEdits(result,validateDraft(result)).map(p=>p.body),['这里总是多雾。']);
    assert.doesNotMatch(timeline.timelinePrompt(result.events,{year:2026,completed:[]}),/离港|才归来/);
});

test('requires same-year completion and injects past years in order', ()=>{
    const events = timeline.parseTimeline('2025 | B登场\n2023 | 开工\n2024 | A入学\n2024 | 旧楼拆除');
    assert.deepEqual(timeline.eligibleTimeline(events,{}),[]);
    const scene = {year:2024,completed:[timeline.eventId(events[2])]};
    const prompt = timeline.timelinePrompt(events,scene);
    assert.ok(prompt.indexOf('开工')<prompt.indexOf('旧楼拆除'));
    assert.doesNotMatch(prompt,/B登场|A入学/);
    assert.throws(()=>timeline.parseTimeline('2024 | 角色在2025年转入'),/更晚/);
});

test('filters future world-book entries and replaces copied future facts only in prompt history', ()=>{
    const world = {characterLore:[{content:'2023年开工'},{content:'2024年A入学'},{content:'2025年B登场'},{content:'这里总是多雾'}]};
    timeline.filterWorldEntries(world,{year:2024});
    assert.deepEqual(world.characterLore.map(e=>e.content),['2023年开工','这里总是多雾']);
    const original = {mes:'角色B已经入学。'};
    const promptChat = [original,{mes:'角色B已经入学。',is_user:true}];
    timeline.filterHistoricalMessages(promptChat,[{year:2025,text:'角色B已经入学。'}],{year:2024});
    assert.equal(original.mes,'角色B已经入学。');
    assert.match(promptChat[0].mes,/尚未发生/);
    assert.equal(promptChat[1].mes,original.mes);
});

test('the writing hook injects the eligible timeline and omits dated legacy RAG results', async ()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const index = await buildIndex([{body:'2025年凯终于转入学校。'},{body:'学校大门是木制的。'}],{mode:'local'});
    index.events = timeline.parseTimeline('2023 | 学校建成\n2024 | A入学\n2025 | 凯终于转入学校');
    const prompts = new Map();
    const context = {
        getCurrentChatId:()=>1,
        chatMetadata:{text_to_lore_rag:'fixture',[timeline.timelineKey]:{book:'fixture',year:2024,completed:[timeline.eventId(index.events[1])]}},
        setExtensionPrompt:(key,value)=>prompts.set(key,value),
    };
    const sandbox = vm.createContext({...routing,...timeline,AbortController,setTimeout,clearTimeout,document:{getElementById:()=>null},
        getContext:()=>context,extension_prompt_types:{NONE:-1,IN_PROMPT:1},queryIndex,jQuery(){},bookStorage:()=>({get:async()=>index})});
    vm.runInContext(code,sandbox);
    await sandbox.textToLoreRagInterceptor([{mes:'学校的大门',is_user:true}],8192,null,'normal');
    assert.match(prompts.get('text-to-lore-yearly-events'),/学校建成[\s\S]*A入学/);
    assert.doesNotMatch([...prompts.values()].join(' '),/凯终于转入/);
    assert.match(prompts.get('text_to_lore_rag'),/大门是木制的/);
});

test('maps an age event to the same character’s calendar anchor across slices', async ()=>{
    const source = '艾琳于二〇二四年满十八岁。\n\n艾琳二十岁时，凯才转入学校。\n\n港口总有雾。';
    const output = await organize(source,'',async ({prompt})=>{
        const [part] = JSON.parse(prompt.split('\n').at(-1));
        if (part.id===0) return JSON.stringify({
            anchors:[{person:'艾琳',age:18,year:2024,quote:part.body}],events:[],
        });
        if (part.id===1) return JSON.stringify({anchors:[],events:[{person:'艾琳',age:20,quote:part.body}]});
        return '{"characters":[],"rules":[]}';
    });
    assert.equal(output.inferredYears,1);
    assert.deepEqual(output.events.map(item=>item.year),[2024,2026]);
    assert.deepEqual(output.pendingEvents,[]);
    assert.doesNotMatch(timeline.timelinePrompt(output.events,{year:2025}),/凯才转入/);
    assert.doesNotMatch(JSON.stringify(backgroundAfterEdits(output,validateDraft(output))),/凯才转入/);
});

test('uses relative story years for comparable ages when calendar years are unavailable', async ()=>{
    const source = 'A 18岁时入学。\n\nB 在 A 20岁时入学。';
    const result = await organize(source,'',async ({prompt})=>{
        assert.match(prompt,/识别当前切片/);
        const [part] = JSON.parse(prompt.split('\n').at(-1));
        return JSON.stringify({anchors:[],events:[{person:'A',age:part.id===0?18:20,quote:part.body}]});
    });
    assert.equal(result.relativeYears,true);
    assert.deepEqual(result.events.map(item=>item.year),[1,3]);
    assert.doesNotMatch(timeline.timelinePrompt(result.events,{year:1,completed:[timeline.eventId(result.events[0])]}),/B 在/);
});

test('holds unresolved events and rejects fabricated age evidence', async ()=>{
    const result = await organize('余冬18岁时离开故乡。\n\n凯22岁时加入文学社。','',async ({prompt})=>{
        const [part] = JSON.parse(prompt.split('\n').at(-1));
        return JSON.stringify({anchors:[],events:[
            {person:part.id===0?'余冬':'凯',age:part.id===0?18:21,quote:part.body},
        ]});
    });
    assert.deepEqual(result.events,[]);
    assert.equal(result.pendingEvents.length,2);
    assert.ok(result.pendingEvents.some(item=>item.reason.includes('无法核对')));
    assert.deepEqual(backgroundAfterEdits(result,validateDraft(result)),[]);
});

test('fills a school-year event from a dated event in a separate slice and keeps its basis visible', async ()=>{
    const source = '2024年：A进入大学。\n\nB在A大二时入学。';
    const result = await organize(source,'',async ({prompt})=>{
        assert.match(prompt,/跨切片补全/);
        const {目标,已知年份} = JSON.parse(prompt.split('\n').at(-1));
        assert.equal(已知年份[0].year,2024);
        return JSON.stringify({events:[{quote:目标.body,anchor:已知年份[0].anchor,delta:1,reason:'大学大二比入学晚一年'}],unresolved:false});
    });
    assert.deepEqual(result.events.map(e=>e.year),[2024,2025]);
    assert.match(result.contextualYears[0].basis,/大学大二比入学晚一年/);
    assert.deepEqual(result.pendingEvents,[]);
    assert.doesNotMatch(timeline.timelinePrompt(result.events,{year:2024}),/B在A大二/);
});

test('uses one common story-year origin when no date is given', async ()=>{
    const source = 'A进入大学。\n\nB在A大二时入学。\n\nC在B入学次年转入。';
    const result = await organize(source,'',async ({prompt})=>{
        assert.match(prompt,/跨切片补全/);
        const {目标,已知年份,参考切片} = JSON.parse(prompt.split('\n').at(-1));
        if (目标.id===1) {
            const root = 参考切片.find(part=>part.id===0);
            return JSON.stringify({events:[{quote:目标.body,origin:{id:root.id,quote:root.body},delta:1,reason:'A入学后一年读大二'}],unresolved:false});
        }
        const previous = 已知年份.find(item=>item.sourceId===1);
        return JSON.stringify({events:[{quote:目标.body,anchor:previous.anchor,delta:1,reason:'原文说明是B入学次年'}],unresolved:false});
    });
    assert.equal(result.relativeYears,true);
    assert.deepEqual(result.events.map(event=>event.year),[1,2,3]);
    assert.deepEqual(result.pendingEvents,[]);
    assert.deepEqual(result.routing.parts,[]);
});

test('rejects a fabricated reference and withholds the event for review', async ()=>{
    const source = '2040年：A进入大学。\n\nB在A大二时入学。';
    const result = await organize(source,'',async ({prompt})=>{
        const {目标} = JSON.parse(prompt.split('\n').at(-1));
        return JSON.stringify({events:[{quote:目标.body,anchor:999,delta:1,reason:'不存在的参照'}],unresolved:false});
    });
    assert.deepEqual(result.events.map(e=>e.year),[2040]);
    assert.match(result.pendingEvents[0].text,/B在A大二/);
    assert.deepEqual(result.routing.parts,[]);
});

test('keeps the original event id, preserves participant edits, and sends names with eligible facts only', async ()=>{
    const {annotateEvents} = await import('./event-cast.js');
    const previous = timeline.parseTimeline('2024 | 林舟在开学当天和明璐相识。\n2025 | 岑冬转入学校。');
    const edited = await annotateEvents(previous,{
        step:(_,action)=>action(),generate:async ({prompt})=>{
            const {事件原文} = JSON.parse(prompt.split('\n').at(-1));
            if (事件原文.includes('岑冬')) return '{"people":[{"name":"岑冬","role":"参与","evidence":"岑冬转入学校"}],"summary":"岑冬转学入校。"}';
            return JSON.stringify({people:[
                {name:'林舟',role:'参与',evidence:'林舟在开学当天'},
                {name:'明璐',role:'参与',evidence:'和明璐相识'},
                {name:'路人',role:'参与',evidence:'和明璐相识'},
            ],subject:'林舟',summary:'林舟和明璐在开学当天相识。'});
        },
    });
    assert.deepEqual(edited[0].people,['林舟','明璐']);
    assert.equal(edited[0].original,previous[0].text);
    assert.equal(timeline.eventId(edited[0]),timeline.eventId(previous[0]));
    const reparsed = timeline.parseTimeline(timeline.formatTimeline(edited),edited);
    assert.deepEqual(reparsed,edited);
    const current = {year:2024,completed:[timeline.eventId(previous[0])]};
    const prompt = timeline.timelinePrompt(reparsed,current);
    assert.match(prompt,/涉及人物：林舟、明璐｜林舟和明璐在开学当天/);
    assert.doesNotMatch(prompt,/岑冬/);
});

test('leaves temporal references out of the cast and falls back on invalid summaries', async ()=>{
    const {annotateEvents} = await import('./event-cast.js');
    const original = '在林舟大二时，岑冬转入学校。';
    const [event] = await annotateEvents([{year:2025,text:original}],{step:(_,action)=>action(),
        generate:async ()=>JSON.stringify({people:[
            {name:'林舟',role:'纪年参照',evidence:'林舟大二时'},
            {name:'岑冬',role:'参与',evidence:'岑冬转入学校'},
            {name:'陌生导师',role:'参与',evidence:'由陌生导师陪同'},
        ],summary:'2026年，陌生导师陪同岑冬转学。'}),
    });
    assert.deepEqual(event.people,['岑冬']);
    assert.equal(event.text,original);
    const [fallback] = await annotateEvents([{year:2025,text:original}],{step:(_,action)=>action(),generate:async ()=>'无法输出 JSON'});
    assert.equal(fallback.text,original);
    assert.match(fallback.castIssue,/未返回/);
});

test('recognizes a manually labeled cast without sending another model request', async ()=>{
    const {annotateEvents} = await import('./event-cast.js');
    const {events} = timeline.timelineFrom([{body:'2024 | 人物：A、B | A 与 B 相识。'}]);
    assert.deepEqual(events[0].people,['A','B']);
    assert.deepEqual(await annotateEvents(events,{step:()=>assert.fail('already annotated')}),events);
});

test('expansion bypasses compact history, preserves multiline text and never sends the target synopsis',async()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const original='林舟推门。\n\n'+ '看向窗外。'.repeat(240)+'他把信交给明璐。';
    const target=timeline.withOriginal({year:2024,text:'梗概占位',people:['林舟']},original);
    const db=await buildIndex([],{mode:'local'});
    db.events=[target,{year:2025,text:'未来毕业仪式'},{year:2023,text:'历史摘要',original:'历史全文'}];
    const prompts=new Map();
    const ctx={getCurrentChatId:()=>1,extensionSettings:{text_to_lore_budget:'lean'},chatMetadata:{text_to_lore_rag:'库',
        [timeline.timelineKey]:{book:'库',year:2024,expanding:timeline.eventId(target)}},setExtensionPrompt:(k,v)=>prompts.set(k,v)};
    const sandbox=vm.createContext({...routing,...timeline,queryIndex,AbortController,setTimeout,clearTimeout,getContext:()=>ctx,
        extension_prompt_types:{NONE:-1,IN_PROMPT:1},document:{getElementById:()=>null},jQuery(){},bookStorage:()=>({get:async()=>db})});
    vm.runInContext(code,sandbox);
    await sandbox.textToLoreRagInterceptor([{mes:'扩写这段'}],8192,null,'normal');
    const text=prompts.get('text-to-lore-yearly-events');
    assert.ok(text.includes(original));
    assert.match(text,/历史摘要/);
    assert.doesNotMatch(text,/未来毕业仪式|梗概占位|历史全文/);
});
test('source remains separate across a summary edit; rejects wrong year and completed targets',()=>{
    const event=timeline.withOriginal({year:2024,text:'入学',people:['林舟']},'林舟走进校门。');
    const [edited]=timeline.parseTimeline('2024 | 人物：林舟 | 林舟入学。',[event]);
    assert.equal(edited.original,event.original);
    const expanding=timeline.eventId(event);
    assert.throws(()=>timeline.expansionPrompt([edited],{year:2023,expanding}));
    assert.throws(()=>timeline.expansionPrompt([edited],{year:2024,expanding,completed:[expanding]}));
    assert.throws(()=>timeline.withOriginal(event,'2025年毕业'));
});
