import * as memory from './lib/memory.js';
import * as dual from './lib/bilingual.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import * as textUtils from './lib/text-utils.js';
import * as novelUtils from './lib/novel-utils.js';
import * as names from './lib/card-names.js';
const raw = 'ミサキはカイを見て、静かに扉を閉めた。';
const card = (name,description,book)=>({name,data:{name,description,extensions:{text_to_lore_rag:book}}});
function fixture(replies) {
    const record = {mes:raw,name:'美咲',extra:{model:'same-writer'},swipe_id:0,swipes:[raw],swipe_info:[{extra:{}}]};
    const calls = [];
    let active = {
        mainApi:'openai',chatCompletionSettings:{chat_completion_source:'custom',custom_model:'same-writer',custom_url:'https://example.com/v1'},
        getChatCompletionModel:settings=>settings.custom_model,
        ChatCompletionService:{sendRequest:async (payload,_extract)=>{
            calls.push(['request',payload]);
            const reply = replies.shift();
            if (reply instanceof Error) throw reply;
            return typeof reply==='string' ? {choices:[{message:{content:reply},finish_reason:'stop'}]} : reply;
        }},
        extractMessageFromData:value=>value?.choices?.[0]?.message?.content,
        characterId:0,characters:[card('美咲','日文名：ミサキ','story'),card('凯','日文名：カイ','story'),card('他人','日文名：カイ','other')],
        chat:[record],chatMetadata:{},name2:'美咲',
        saveChat:async ()=>calls.push(['save',record.mes]),updateMessageBlock:(_,message)=>calls.push(['display',message.mes]),
        setExtensionPrompt:(...args)=>calls.push(['prompt',...args]),substituteParams:text=>text,
    };
    const status = {classList:{toggle(){}}};
    const row = {classList:{add(){},toggle(){}},dataset:{}};
    const ctx = vm.createContext({
        ...memory,...dual,...textUtils,...novelUtils,...names,
        extension_settings:{},extension_prompt_types:{IN_PROMPT:0,NONE:-1},saveSettingsDebounced(){},
        getContext:()=>active,tavern:{},tavernOpenAI:{createGenerationParameters:async (settings,model,type,messages)=>
            ({generate_data:{settings,model,type,messages}})},
        AbortController,setTimeout,clearTimeout,structuredClone,
        localStorage:{data:new Map(),getItem(k){return this.data.get(k)},setItem(k,v){this.data.set(k,v)},removeItem(k){this.data.delete(k)}},
        console:{log(){},warn(){},error(){}},jQuery(){},
        document:{getElementById:id=>id==='pr_status'?status:null,querySelector:selector=>selector.includes('mesid')?row:null},
    });
    const source = readFileSync(new URL('./index.js',import.meta.url),'utf8');
    vm.runInContext(source.replace(/^import\s+[\s\S]*?;\s*$/gm,''),ctx);
    const run = code=>vm.runInContext(code,ctx);
    run('settings = getSettings(); settings.enabled = true;');
    return {record,calls,active,status,run,switchChat:()=>{active={...active,chat:[{mes:'另一条消息'}]};}};
}

test('a queued event does not process a different chat at the same message index', async ()=>{
    const {record,calls,run,switchChat} = fixture(['美咲关门。']);
    const operation = run("onMessageReceived(0,'normal')");
    switchChat();
    await operation;
    assert.equal(record.mes,raw);
    assert.equal(calls.length,0);
});

test('ambiguous aliases and macros are preserved and known names are restored throughout', ()=>{
    const pinned = [{name:'美咲',ja:'ミサキ'}];
    assert.equal(names.restoreKnownNames('美咲、ミサキ。{{ミサキ}} 与 Mia、Miami。凯伦。',[
        {zh:'美咲',ja:'ミサキ'},{zh:'米娅',ja:'Mia'},{zh:'华',ja:'凯'},
        {zh:'贺',ja:'凯'},
    ],pinned,['凯伦']),'美咲、美咲。{{ミサキ}} 与 米娅、Miami。凯伦。');
});

test('retranslation updates the Chinese section once with version storage off',async()=>{
    const {run,active,record,calls}=fixture(['美咲看了凯一眼，关上门。','美咲望着凯，轻轻关上门。']);
    run('settings.keepOriginal=false');
    await run("onMessageReceived(0,'normal')");
    await run("onMessageReceived(0,'normal')");
    await run("processMessageAt(getContext(),0,{retranslate:true})");
    assert.equal(calls.filter(e=>e[0]==='request').length,2);
    assert.equal(record.mes,raw+'\n\n---\n\n**中文译文**\n\n美咲望着凯，轻轻关上门。');
    const chat=active.chat.slice();
    dual.compactHistory(chat,active.chat);
    assert.equal(chat[0].mes,'美咲望着凯，轻轻关上门。');
    assert.equal(active.chat[0].mes,record.swipes[0]);
    record.mes+='修改';
    assert.equal(dual.bilingualParts(record),null);
});

test('quick action skips user and system turns and retries 429 twice at 60s',async()=>{
    const {active,run,record,calls}=fixture([new Error('HTTP 429'),{error:{message:'Too Many Requests'}},'美咲望向凯，轻轻把门关上。']);
    active.chat.push({is_user:true,mes:'继续'},{is_system:true,mes:'提示'});
    run('const delays=[], realTimer=setTimeout; setTimeout=(fn,ms)=>ms===60000?(delays.push(ms),realTimer(fn,0)):realTimer(fn,ms)');
    await run('polishLastMessage()');
    assert.equal(run('delays.join()'),'60000,60000');
    assert.equal(calls.filter(c=>c[0]==='request').length,3);
    assert.match(record.mes,/美咲望向凯/);
});
test('writing retries only matching body and preserves request',async()=>{
    const {run,active}=fixture([]);
    const hooks={};
    active.eventTypes={GENERATION_AFTER_COMMANDS:'start',CHAT_COMPLETION_SETTINGS_READY:'ready'};
    active.eventSource={on:(key,fn)=>hooks[key]=fn};
    const sent=[];
    active.mock=async(url,init)=>{
        sent.push(init.body);
        return sent.length===1 ? Response.json({error:{message:'Too Many Requests'}}) :
            sent.length===2 ? new Response('',{status:429}) : Response.json({choices:[]});
    };
    run("globalThis.location={origin:'https://test'};globalThis.fetch=getContext().mock;const delays=[], realTimer=setTimeout;setTimeout=(fn,ms)=>{delays.push(ms);return realTimer(fn,0)};watchWriting(getContext())");
    hooks.start('normal',{},false);
    hooks.ready({model:'writer'});
    await run(`fetch('/api/backends/chat-completions/generate',{method:'POST',body:JSON.stringify({model:'writer'})})`);
    assert.equal(run('delays.join()'),'60000,60000');
    assert.equal(sent.length,3);
    assert.equal(new Set(sent).size,1);
});
test('cancel waiting releases the queue and leaves the original intact',async()=>{
    const {run,record,calls}=fixture([new Error('429')]);
    const job=run("onMessageReceived(0,'normal')");
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(run('waiting.size'),1);
    run('cancelCooldowns()');
    await job;
    assert.equal(record.mes,raw);
    assert.equal(calls.filter(c=>c[0]==='request').length,1);
});

test('Continue uses Japanese in prompt copy and replaces only one bilingual pair',async()=>{
    const {run,active,record,calls}=fixture(['美咲看向凯，轻轻关上门。','美咲看向凯，轻轻关上门后走了出去。']);
    await run("onMessageReceived(0,'normal')");
    const prior=record.mes;
    active.copy=active.chat.slice();
    await run("polishRewriteSceneInterceptor(getContext().copy,8192,null,'continue')");
    assert.equal(active.copy[0].mes,raw);
    assert.equal(record.mes,prior);
    const prompt=calls.find(c=>c[0]==='prompt')[2];
    assert.match(prompt,/本文は日本語のみ/);
    assert.match(prompt,/中长句/);
    assert.doesNotMatch(prompt,/短句多/);
    record.mes+='そして外へ出た。';
    await run("onMessageReceived(0,'appendFinal')");
    assert.equal(dual.bilingualParts(record).source,raw+'そして外へ出た。');
    assert.equal(record.mes.split('**中文译文**').length,2);
});
test('Kimi uses low on both writing and translation and reads only text blocks',async()=>{
    const {active,run,record,calls}=fixture([{choices:[{message:{content:[{type:'reasoning',text:'推理不可见'},{type:'text',text:'美咲看了凯一眼，轻轻关上门。'}]}}]}]);
    active.chatCompletionSettings.custom_model=record.extra.model='kimi-k3.1-pro';
    const hooks={};
    active.eventTypes={GENERATION_AFTER_COMMANDS:'start',CHAT_COMPLETION_SETTINGS_READY:'ready'};
    active.eventSource={on:(k,f)=>hooks[k]=f};
    run('watchWriting(getContext())');
    hooks.start('normal',{},false);
    const body={model:'kimi-k3.1-pro',reasoning_effort:'min',custom_include_body:'foo: 1\nreasoning_effort: max'};
    hooks.ready(body);
    assert.equal(body.reasoning_effort,'low');
    assert.equal(body.custom_include_body,'foo: 1\nreasoning_effort: low');
    await run("onMessageReceived(0,'normal')");
    const request=calls.find(c=>c[0]==='request')[1];
    assert.equal(request.reasoning_effort,'low');
    assert.equal(request.custom_include_body,'reasoning_effort: low');
    assert.equal(request.stream,false);
    assert.match(record.mes,/轻轻关上门/);
    assert.doesNotMatch(record.mes,/推理不可见/);
});
test('non-Kimi effort is not changed and an empty extractor cannot hide valid content',async()=>{
    const {active,run,record,calls}=fixture(['美咲看了凯一眼，轻轻关上门。']);
    active.extractMessageFromData=()=>'';
    await run("onMessageReceived(0,'normal')");
    assert.equal(calls.find(c=>c[0]==='request')[1].reasoning_effort,undefined);
    assert.match(record.mes,/中文译文/);
});
test('one translation even with old review settings, missing terms, short output and residual kana',async()=>{
    const {run,calls,record}=fixture(['她说「まだ」。']);
    run("settings.reviewMode='always';settings.genderReview=true;settings.translationVoice='温柔克制'");
    record.mes=raw.repeat(12)+'\n\n夜になった。';
    await run("onMessageReceived(0,'normal')");
    const requests=calls.filter(c=>c[0]==='request');
    assert.equal(requests.length,1);
    assert.doesNotMatch(requests[0][1].messages[0].content,/温柔克制/);
    assert.equal(dual.bilingualParts(record).translation,'她说「まだ」。');
    assert.equal(record.swipes[0],record.mes);
});
test('usage retains nested counters without adding them to total',()=>{
    const usage=novelUtils.readUsage({usage:{prompt_tokens:13765,completion_tokens:4792,total_tokens:18557,completion_tokens_details:{reasoning_tokens:778},prompt_tokens_details:{cached_tokens:1792,cache_write_tokens:11776}}});
    assert.match(novelUtils.usageLine({usage,stage:'正文翻译'}),/18557.*778.*1792.*13.0%.*11776/);
});
test('translation excludes world book and irrelevant glossary entries',async()=>{
    const {run,calls,active}=fixture(['美咲关上了门。']);
    active.characters.push(card('不相关的人名','日文名：タナカ','story'));
    run("settings.termGlossary='不相关的词 => アイス';");
    await run("processMessageAt(getContext(),0,{scene:{prompt:'时间线资料示例',blocked:[]}})");
    const sys=calls.find(c=>c[0]==='request')[1].messages[0].content;
    assert.doesNotMatch(sys,/不相关|タナカ|时间线资料示例/);
    assert.match(sys,/美咲 ⇄ ミサキ/);
});
test('no background request on Chinese text, empty response, truncation or gateway errors',async()=>{
 for (const response of [{choices:[{finish_reason:'length',message:{content:null}}]},new Error('503'),{choices:[]}]) {
    const {calls,run,record,active}=fixture([response]);
    active.chatCompletionSettings.custom_model=record.extra.model='kimi-k3.1-pro';
    await run("onMessageReceived(0,'normal')");
    assert.equal(record.mes,raw);
    record.mes='中文正文。';
    await run("onMessageReceived(0,'normal')");
    assert.equal(calls.filter(c=>c[0]==='request').length,1);
 }
});
test('one request on duplicate delivery, limited prior context, no extra role descriptions',async()=>{
 const {calls,run,active}=fixture(['美咲看向凯。']);
 active.chat.unshift({mes:'前'.repeat(500)},{mes:'用户内容',is_user:true});
 await Promise.all([run("onMessageReceived(2,'normal')"),run("onMessageReceived(2,'normal')")]);
 const requests=calls.filter(c=>c[0]==='request');
 assert.equal(requests.length,1);
 const input=requests[0][1].messages[1].content;
 assert.equal(input.match(/前{10,}/)[0].length,120);
 assert.doesNotMatch(input,/用户内容/);
});

test('translation overrides preserve zero and leave writer settings intact', async ()=>{
    const {run,calls,active}=fixture(['译文','译文']);
    active.chatCompletionSettings.temp_openai=1;
    await run("Object.assign(settings,{temperature:0,topP:0.8,frequencyPenalty:-1,presencePenalty:0,reasoningEffort:'high'}); sendChatTransport({system:'s',user:'u'})");
    const payload=calls[0][1];
    assert.equal(payload.settings.temp_openai,0);
    assert.equal(payload.settings.top_p_openai,0.8);
    assert.equal(payload.settings.freq_pen_openai,-1);
    assert.equal(payload.settings.pres_pen_openai,0);
    assert.equal(payload.reasoning_effort,'high');
    assert.match(payload.custom_include_body,/reasoning_effort: high/);
    assert.equal(active.chatCompletionSettings.temp_openai,1);
    await run("settings.temperature=''; settings.topP=4; sendChatTransport({system:'s',user:'u'})");
    assert.equal(calls[1][1].settings.temp_openai,1);
    assert.equal(calls[1][1].settings.top_p_openai,undefined);
});

test('parameter inputs restore invalid edits and reset saved values',()=>{
    const {run}=fixture([]);
    run(`
        const elements={};
        document.getElementById=id=>elements[id]??={
            type:'number',validity:{valid:true},events:{},
            addEventListener(name,fn){(this.events[name]??=[]).push(fn)},
            emit(name){this.events[name].forEach(fn=>fn())}
        };
        bindTranslationParameters();
        const input=elements.pr_temperature;
        input.value='0'; input.valueAsNumber=0; input.emit('input');
    `);
    assert.equal(run('settings.temperature'),0);
    assert.equal(run("input.validity.valid=false; input.value='5'; input.emit('input'); input.emit('blur'); input.value"),0);
    assert.equal(run("elements.pr_reset_params.emit('click'); settings.temperature"),0.3);
    assert.equal(run('settings.maxTokens'),4096);
});

test('local terms follow sent user messages and respect chat boundaries and overrides',()=>{
    const {active,run}=fixture([]);
    active.chatMetadata.text_to_lore_rag=false;
    let id='one';
    active.getCurrentChatId=()=>id;
    active.chat.push({is_user:true,mes:'林舟和明璐在星落城见面，随后前往白鹭学院，使用星辰之剑。露娜 => ルナ。假名 => ミサキ。'});
    const prompt=()=>run("buildTranslation([],0,'ルナとミサキが来た。','美咲').system");
    run('rememberMessage(0);rememberMessage(1)');
    for(const term of ['林舟','明璐','星落城','白鹭学院','星辰之剑','露娜 ⇄ ルナ']) assert.ok(prompt().includes(term),term);
    assert.doesNotMatch(prompt(),/假名|静かに/);
    id='two';assert.doesNotMatch(prompt(),/星落城/);
    id='one';run("settings.termGlossary='露娜酱 => ルナ'");
    assert.match(prompt(),/露娜酱 ⇄ ルナ/);
    assert.doesNotMatch(prompt(),/露娜 ⇄ ルナ/);
    run('settings.rememberTerms=false');assert.doesNotMatch(prompt(),/星落城/);
    run('settings.rememberTerms=true;storeMemory([])');assert.equal(run('readMemory().length'),0);
});
test('editable vocabulary is bounded and keeps explicit aliases',()=>{
    const rows=memory.mergeMemory([],Array.from({length:230},(_,i)=>({zh:'城市'+i,ja:''})));
    assert.equal(rows.length,200);
    assert.deepEqual(memory.mergeMemory(memory.parseMemory('月城 => ツキシロ'),[{zh:'月城',ja:''}]),[{zh:'月城',ja:'ツキシロ'}]);
    assert.throws(()=>memory.parseMemory('<invalid>'));
});
test('parenthesized aliases exclude preceding particles',()=>{
    assert.deepEqual(memory.extractTerms('请让林舟（リン）和明璐（メイ）前往东京。'),[
        {zh:'林舟',ja:'リン'},{zh:'明璐',ja:'メイ'},{zh:'东京',ja:''}
    ]);
});

test('same book shares names, places and terms across characters, groups and both languages',()=>{
    const {run,active,calls}=fixture([]);
    let id='one';
    active.getCurrentChatId=()=>id;
    active.chat.push({is_user:true,mes:'露娜 => ルナ。星落城 => 星降りの城。《苍蓝之焰》'});
    run('rememberMessage(1)');
    id='two';
    active.characterId=1;
    active.chat=[{is_user:true,mes:'ルナ'}];
    run('rememberMessage(0);applyMainPromptInjection()');
    const injected=calls.at(-1)[2];
    assert.match(injected,/露娜 → ルナ/);
    assert.match(injected,/星落城 → 星降りの城/);
    assert.match(injected,/苍蓝之焰/);
    const prompt=()=>run("buildTranslation([],0,'ルナが星降りの城で苍蓝之焰を放つ。','凯')");
    assert.match(prompt().system,/露娜 ⇄ ルナ/);
    assert.match(prompt().system,/星落城 ⇄ 星降りの城/);
    assert.equal(names.restoreKnownNames('ルナ来到了星降りの城。',prompt().glossary.entries),'露娜来到了星落城。');
    active.characterId=2;
    assert.doesNotMatch(prompt().system,/星落城|露娜|苍蓝之焰/);
    assert.doesNotMatch(run('writingTerms(getContext())'),/星落城/);
    active.groupId='team';
    active.chatMetadata.text_to_lore_rag='story';
    assert.match(prompt().system,/星落城/);
    run('settings.rememberTerms=false;applyMainPromptInjection()');
    assert.doesNotMatch(calls.at(-1)[2],/星落城/);
    assert.doesNotMatch(prompt().system,/星落城/);
});
test('legacy chat imports once and cannot overwrite a shared spelling or reappear on rebind',()=>{
    const {run,active}=fixture([]);
    let id='a';
    active.getCurrentChatId=()=>id;
    run("localStorage.setItem(memoryScope().legacy,'露娜 => ルナ');readMemory()");
    id='b';
    run("localStorage.setItem(memoryScope().legacy,'旧名 => ルナ\\n白鹭学院');readMemory()");
    assert.equal(run('displayTerms(readMemory())'),'白鹭学院\n露娜 => ルナ');
    active.chatMetadata.text_to_lore_rag='new';
    assert.equal(run('readMemory().length'),0);
    delete active.chatMetadata.text_to_lore_rag;
    run('storeMemory([])');
    id='a';
    assert.equal(run('readMemory().length'),0);
});
test('live binding, fixed terms and older relevant vocabulary take priority',()=>{
    const {run,active}=fixture([]);
    active.getCurrentChatId=()=>'a';
    active.chat=[{is_user:true,mes:'露娜在白鹭学院见到美咲'}];
    run(`globalThis.novelTimelineBinding=()=>'new';
        settings.termGlossary='露娜 => ルーナ';
        storeMemory([{zh:'白鹭学院',ja:'白鷺学園'},{zh:'露娜',ja:'ルナ'},{zh:'美咲',ja:'別名'},
        ...Array.from({length:60},(_,i)=>({zh:'地名'+i,ja:''}))]);`);
    const terms=run('writingTerms(getContext())');
    assert.match(terms,/白鹭学院 → 白鷺学園/);
    assert.match(terms,/露娜 → ルーナ/);
    assert.match(terms,/美咲 ⇄ ミサキ/);
    assert.doesNotMatch(terms,/美咲 → 別名|ルナ/);
    run("globalThis.novelTimelineBinding=()=>''");
    assert.equal(run('readMemory().length'),0);
});
