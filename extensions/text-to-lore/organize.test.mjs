import * as routing from './scene-routing.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { organize, parseModel, readSource, validateDraft, backgroundAfterEdits } from './organize.js';
import { bookStorage, buildIndex, embed, embeddingConfig, embeddingUrl, queryIndex } from './vectors.js';
import { makeWorldBook, publish } from './publish.js';
import { prepareQueue } from './queue.js';
import * as timeline from './timeline.js';

const source = `【林舟】
林舟是雾港领航员。他不善交际。

【世界规则】
所有船只必须悬旗。雾港封航后，只有持银印的船可以离港。银印由海务长的祖母设计。

【旧水道】
旧水道在断桥下面，十九年前的潮灾使它堵塞。`;

async function fixture() {
    const responses = [
        {characters:[{name:'林舟',description:'雾港领航员，不善交际。',whole:true}],rules:[]},
        {characters:[],rules:[
            {id:1,title:'船旗',quote:'所有船只必须悬旗。',always:true,keys:[]},
            {id:1,title:'封航',quote:'雾港封航后，只有持银印的船可以离港。',always:false,keys:['雾港','银印']},
        ]},
        {characters:[],rules:[]},
    ];
    const draft = await organize(source,'',async ()=>JSON.stringify(responses.shift()));
    return {draft,verified:validateDraft(draft)};
}

test('promotes an irreducible card and rules without sending them into the background index', async ()=>{
    const {draft,verified} = await fixture();
    assert.equal(verified.cards[0].name,'林舟');
    const book = makeWorldBook(verified.rules,{});
    assert.equal(book.entries[0].ignoreBudget,true);
    assert.equal(book.entries[0].constant,true);
    assert.equal(book.entries[1].ignoreBudget,false);
    assert.equal(book.entries[1].constant,false);
    assert.deepEqual(book.entries[1].key,['雾港','银印']);
    const data = backgroundAfterEdits(draft,verified);
    assert.deepEqual(data.map(d=>d.body),['银印由海务长的祖母设计。','旧水道在断桥下面，十九年前的潮灾使它堵塞。']);
    const db = await buildIndex(data,{mode:'local'});
    assert.match((await queryIndex(db,'断桥的旧水道'))[0],/潮灾/);
    assert.deepEqual(await queryIndex(db,'电子琴'),[]);
});

test('deleted rules and edited cards return their material to the index', async ()=>{
    const {draft,verified} = await fixture();
    verified.rules.pop();
    verified.cards[0].description = '雾港领航员。';
    const text = backgroundAfterEdits(draft,verified).map(d=>d.body).join('\n');
    assert.match(text,/不善交际/);
    assert.match(text,/可以离港/);
    assert.doesNotMatch(text,/必须悬旗/);
});

test('checks length, conditional keys, and grounded rule quotations', async ()=>{
    const {draft} = await fixture();
    assert.throws(()=>validateDraft({...draft,cards:[{...draft.cards[0],description:'长'.repeat(551)}]}),/550/);
    assert.throws(()=>validateDraft({...draft,rules:[{title:'封航',content:'持银印',always:false,keys:[]}]}),/关键词/);
    const pending = await organize('封航后须持银印。','',async ()=>JSON.stringify({characters:[],rules:[{id:1,quote:'银印始终无效。'}]}));
    assert.equal(pending.pendingRules.length,1);
    assert.deepEqual(pending.rules,[]);
    assert.equal(backgroundAfterEdits(pending,validateDraft(pending))[0].body,'封航后须持银印。');
});

test('reads enabled entries and does not lose the tail of long source material', async ()=>{
    assert.deepEqual(readSource(JSON.stringify({entries:{0:{content:'海岸。',key:['海滩']},1:{disable:true,content:'停用'}}}))[0].aliases,'海滩');
    let classified = 0;
    const long = '沿岸地形不同。'.repeat(600)+'独特终点。';
    const raw = '【地理】\n青石桥。\n单行换行保留。\n \t\n'+long;
    const parts = readSource(raw);
    assert.deepEqual(parts.map(p=>p.body),['青石桥。\n单行换行保留。',long]);
    assert.deepEqual(readSource(JSON.stringify([{content:'甲\n\n乙'}])).map(p=>p.body),['甲','乙']);
    const draft = await organize(raw,'林舟',async ({prompt})=>{
        if (prompt.includes('逐段识别')) {
            classified++;
            return '{"characters":[],"rules":[]}';
        }
        return '{"name":"林舟","description":"领航员。","covered":[]}';
    });
    assert.equal(classified,2);
    assert.match(backgroundAfterEdits(draft,validateDraft(draft)).at(-1).body,/独特终点/);
});

test('deleting a promoted rule restores its original excerpt even within a covered card passage', ()=>{
    const rule = {sourceId:0,content:'不可掉头。'};
    const card = {name:'林舟',description:'领航员。'};
    const draft = {cards:[{...card,covered:[0]}],rules:[rule],routing:{parts:[{id:0,body:'领航员。不可掉头。'}]}};
    assert.equal(backgroundAfterEdits(draft,{cards:[card],rules:[]})[0].body,'不可掉头。');
});

test('semantic index sends individual requests and empty databases never call the model', async ()=>{
    const data = Array.from({length:17},(_,i)=>({body:'资料 '+i}));
    let calls = 0;
    const embed = async texts=>{
        assert.equal(texts.length,1);
        calls++;
        return texts.map(t=>t.includes('别称')||t.endsWith('16')?[0,1]:[1,0]);
    };
    const index = await buildIndex(data,{mode:'embedding'},()=>{},embed);
    assert.equal(calls,17);
    assert.deepEqual(await queryIndex(index,'别称',2200,embed),['资料 16']);
    const empty = await buildIndex([],{mode:'embedding'},()=>{},embed);
    assert.deepEqual(await queryIndex(empty,'别称',2200,embed),[]);
    assert.equal(calls,18);
});

test('a partial write resumes the same project instead of creating another book or card', async ()=>{
    const trace = [];
    const job = {book:'背景',world:'世界',id:'id',cards:[{name:'第一张'},{name:'第二张'}]};
    let rejected = true;
    const io = {saveIndex:async name=>trace.push(name),saveWorld:async name=>trace.push(name),
        createCard:async value=>{
            trace.push(value.id);
            if (rejected && value.card.name === '第二张') throw Error('offline');
            assert.equal(value.world,'世界');
            assert.equal(value.book,'背景');
            return value.id+'.png';
        }};
    await assert.rejects(publish(job,io,()=>{}),/offline/);
    rejected = false;
    await publish(job,io,()=>{});
    await publish(job,io,()=>{});
    assert.deepEqual(trace,['背景','世界','id-1','id-2','id-2']);
    assert.deepEqual(job.avatars,['id-1.png','id-2.png']);
    assert.ok(job.complete);
});

test('generation uses the card binding and clears it for an opted-out chat', async ()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const {draft,verified} = await fixture();
    const db = await buildIndex(backgroundAfterEdits(draft,verified),{mode:'local'});
    const prompts = [];
    const context = {characters:[{data:{extensions:{text_to_lore_rag:'book'}}}],characterId:0,getCurrentChatId:()=>1,
        chatMetadata:{},setExtensionPrompt:(...args)=>prompts.push(args),
        extensionSettings:{},saveSettingsDebounced(){}};
    const sandbox = vm.createContext({...routing,...timeline,AbortController,setTimeout,clearTimeout,getContext:()=>context,extension_prompt_types:{NONE:-1,IN_PROMPT:1},
        document:{getElementById:()=>null},jQuery(){},bookStorage:()=>({get:async name=>name === 'book'?db:null}),queryIndex});
    vm.runInContext(code,sandbox);
    const run = () => sandbox.textToLoreRagInterceptor([{mes:'旧水道的断桥'}],8192,null,'continue');
    await run();
    assert.match(prompts.at(-1)[1],/潮灾/);
    context.chatMetadata.text_to_lore_rag = false;
    await run();
    assert.equal(prompts.at(-1)[1],'');
});

test('upgrades a v1 index, retains endpoint-specific keys across reopen, and forgets only the selected key', async (t)=>{
    const existing = {config:{mode:'local'},chunks:[],entries:0};
    const tables = new Map([['books',new Map([['旧库',existing]])]]);
    let version = 1;
    const db = {
        objectStoreNames:{contains:name=>tables.has(name)},
        createObjectStore:name=>tables.set(name,new Map()),
        transaction(name) {
            const rows = tables.get(name);
            assert.ok(rows);
            const tx = {objectStore:()=>({
                put(value,key) { rows.set(key,value); return {result:key}; },
                get:key=>({result:rows.get(key)}),
                delete(key) { rows.delete(key); return {}; },
            })};
            queueMicrotask(()=>tx.oncomplete());
            return tx;
        },
    };
    const previous = globalThis.indexedDB;
    globalThis.indexedDB = {open(name,requested) {
        assert.equal(name,'text_to_lore_rag-test-scope');
        const request = {result:db};
        queueMicrotask(()=>{
            if (requested > version) {
                request.onupgradeneeded();
                version = requested;
            }
            request.onsuccess();
        });
        return request;
    }};
    t.after(()=>{
        if (previous) globalThis.indexedDB = previous;
        else delete globalThis.indexedDB;
    });
    const settings = {text_to_lore_rag:{scope:'test-scope'}};
    const first = bookStorage(settings,()=>assert.fail('must keep the existing scope'));
    assert.equal(await first.get('旧库'),existing);
    const a = embeddingConfig('https://example.com/v1/embeddings','model-a');
    const b = embeddingConfig('https://other.example/v1/embeddings','model-b');
    await first.saveEmbedding(a,'test-key-a');
    tables.get('embedding').set('key:https://legacy.example/proxy/v1/','legacy-key');
    assert.equal(await first.keyFor('https://legacy.example/proxy/v1/embeddings'),'legacy-key');
    await first.forgetKey('https://legacy.example/proxy/v1');
    assert.equal(await first.keyFor('https://legacy.example/proxy/v1/embeddings'),undefined);
    await first.saveEmbedding(b,'test-key-b');
    const reopened = bookStorage(settings,()=>assert.fail('must keep the existing scope'));
    assert.deepEqual(await reopened.lastEmbedding(),b);
    assert.equal(await reopened.keyFor(a.url),'test-key-a');
    assert.equal(await reopened.keyFor(b.url),'test-key-b');
    assert.equal(await reopened.keyFor('https://example.com/different-path'),undefined);
    await reopened.forgetKey(b.url);
    assert.equal(await first.keyFor(b.url),undefined);
    assert.equal(await first.keyFor(a.url),'test-key-a');
    assert.deepEqual(await reopened.lastEmbedding(),b);
    assert.equal(await reopened.get('旧库'),existing);
});

test('startup restores config and generation queries the index with the key for its endpoint', async ()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const last = embeddingConfig('https://last.example/v1/embeddings','last-model');
    const bound = embeddingConfig('https://bound.example/v1/embeddings','bound-model');
    const fields = new Map();
    const ui = id=>{
        if (!fields.has(id)) fields.set(id,{value:'',replaceChildren(){},textContent:''});
        return fields.get(id);
    };
    const ctx = {characters:[],getCurrentChatId:()=>1,chatMetadata:{},
        setExtensionPrompt(){},extensionSettings:{},saveSettingsDebounced(){}};
    const calls = [];
    const sandbox = vm.createContext({
        ...routing,...timeline,AbortController,setTimeout,clearTimeout,getContext:()=>ctx,extension_prompt_types:{NONE:-1,IN_PROMPT:1},
        document:{getElementById:ui},jQuery(){},Option:function(){},
        bookStorage:()=>({names:async()=>['bound'],lastEmbedding:async()=>last,
            keyFor:async url=>url === last.url?'key-last':'key-bound',
            get:async ()=>({config:bound,chunks:[{vector:[1],body:'背景'}]})}),
        queryIndex,embeddingUrl,
        embed:async (input,config,key)=>{ calls.push({config,key}); return [[1]]; },
    });
    vm.runInContext(code,sandbox);
    await sandbox.refreshBinding(true,true);
    assert.equal(ui('ttl21_model').value,'last-model');
    assert.equal(ui('ttl21_key').value,'key-last');
    ctx.chatMetadata.text_to_lore_rag = 'bound';
    await sandbox.textToLoreRagInterceptor([{mes:'背景'}],8192,null,'continue');
    assert.deepEqual(calls,[{config:bound,key:'key-bound'}]);
    await sandbox.refreshBinding(true);
    assert.equal(ui('ttl21_model').value,'bound-model');
    assert.equal(ui('ttl21_key').value,'key-bound');
});

test('Embedding request sends only the selected Bearer key and refuses redirects', async (t)=>{
    const settings = embeddingConfig('https://example.com/v1/embeddings','model');
    t.mock.method(globalThis,'fetch',async (url,opts)=>{
        assert.equal(url,settings.url);
        assert.equal(opts.headers.Authorization,'Bearer key-for-this-service');
        assert.equal(opts.redirect,'error');
        return {ok:true,json:async()=>({data:[{index:0,embedding:[3,4]}]})};
    });
    assert.deepEqual(await embed(['文本'],settings,'key-for-this-service'),[[0.6,0.8]]);
});

test('a stalled Embedding lookup times out, aborts its request, and lets writing proceed', async ()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const config = embeddingConfig('https://slow.example/v1/embeddings','model');
    const fields = new Map();
    const prompts = [];
    const ctx = {getCurrentChatId:()=>1,chatMetadata:{text_to_lore_rag:'book'},extensionSettings:{},
        setExtensionPrompt:(_,text)=>prompts.push(text)};
    let expire, signal, complete;
    const network = new Promise(resolve=>{complete=resolve;});
    const sandbox = vm.createContext({
        ...routing,...timeline,getContext:()=>ctx,extension_prompt_types:{NONE:-1,IN_PROMPT:1},
        document:{getElementById:id=>{
            if (!fields.has(id)) fields.set(id,{textContent:''});
            return fields.get(id);
        }},jQuery(){},AbortController,setTimeout:(fn,ms)=>{assert.equal(ms,5000);expire=fn;},clearTimeout(){},
        bookStorage:()=>({keyFor:async()=>'',get:async()=>({config,chunks:[{vector:[1],body:'过期结果'}]})}),
        queryIndex,embed:async (_,__,___,abortSignal)=>{signal=abortSignal;return network;},
    });
    vm.runInContext(code,sandbox);
    const run = sandbox.textToLoreRagInterceptor([{mes:'背景'}],8192,()=>assert.fail('must not abort writing'),'continue');
    await new Promise(resolve=>setImmediate(resolve));
    assert.ok(signal);
    expire();
    await run;
    assert.equal(signal.aborted,true);
    assert.match(fields.get('ttl21_status').textContent,/继续生成正文/);
    complete([[1]]);
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(prompts,['','']);
});

test('extracts fenced JSON after a reasoning block and distinguishes empty and truncated output', ()=>{
    const expected = {core:[],rules:[]};
    assert.deepEqual(parseModel('<think>推理</think>\n结果如下：\n```json\n'+JSON.stringify(expected)+'\n```'),expected);
    assert.throws(()=>parseModel('<think>只有推理</think>'),/空内容/);
    assert.throws(()=>parseModel('{"core":[0],"rules":['),/完整的 JSON/);
});

test('caches all paragraphs before sending and resumes with only unfinished sequential requests', async ()=>{
    let state;
    const results = new Map(), trace = [];
    const store = {
        queueInfo:async()=>state,
        resetQueue:async (_,batch)=>{state=structuredClone(batch);results.clear();trace.push('cached');},
        queueResult:async (_,key)=>results.get(key),
        saveQueueResult:async (_,key,result)=>{
            await new Promise(resolve=>setImmediate(resolve));
            results.set(key,structuredClone(result));
            trace.push('saved '+key);
        },
    };
    const text = '林舟是领航员。\n\n旧港在北边。';
    const first = await prepareQueue(store,'analysis',{source:text},()=>readSource(text).map((p,id)=>({...p,id})),{pause:0});
    let active = false, fail = true;
    async function send({prompt}) {
        assert.equal(active,false);
        active = true;
        await new Promise(resolve=>setImmediate(resolve));
        active = false;
        if (prompt.includes('逐段识别')) {
            const [part] = JSON.parse(prompt.split('\n').at(-1));
            trace.push('sent '+part.id);
            assert.equal(state.parts.length,2);
            if (part.id === 1) {
                assert.ok(results.has('cast:classify:0'));
                if (fail) throw Error('429');
            }
            return JSON.stringify({characters:part.id===0?[{name:'林舟',description:'领航员。',whole:true}]:[],rules:[]});
        }
        trace.push('sent card');
        return '{"name":"林舟","description":"领航员。","covered":[0]}';
    }
    await assert.rejects(organize(text,'',send,()=>{},first),/429/);
    fail = false;
    const resumed = await prepareQueue(store,'analysis',{source:text},()=>assert.fail('must restore saved slices'),{pause:0});
    const draft = await organize(text,'',send,()=>{},resumed);
    assert.equal(draft.cards[0].name,'林舟');
    assert.deepEqual(trace,['cached','sent 0','saved cast:classify:0','sent 1','sent 1','saved cast:classify:1']);
});

test('creates five distinct profiles, merges explicit aliases, and keeps the event in the shared background', async ()=>{
    const source = [
        '【林舟】林舟又名银帆，是领航员。',
        '【银帆】银帆不善交际。',
        '【岑冬】岑冬是修船匠。',
        '【明璐】明璐是港口医师。',
        '【莫宁】莫宁是巡逻队长。',
        '【贺春】贺春是药商。',
        '【失火】林舟和岑冬赶到码头，路人阿奇递来水桶。',
    ].join('\n\n');
    const definitions = [
        ['林舟','领航员。',['银帆']], ['银帆','不善交际。',[]], ['岑冬','修船匠。',[]],
        ['明璐','港口医师。',[]], ['莫宁','巡逻队长。',[]], ['贺春','药商。',[]],
    ];
    const draft = await organize(source,'莫宁',async ({prompt})=>{
        if (prompt.includes('合并成一张')) {
            assert.match(prompt,/林舟/);
            assert.match(prompt,/不善交际/);
            return '{"description":"领航员，不善交际。","covered":[0,1]}';
        }
        const [part] = JSON.parse(prompt.split('\n').at(-1));
        const entry = definitions[part.id];
        return JSON.stringify({characters:entry?[{name:entry[0],description:entry[1],aliases:entry[2],whole:true}]:[],rules:[]});
    });
    const verified = validateDraft(draft);
    assert.deepEqual(verified.cards.map(c=>c.name),['莫宁','林舟','岑冬','明璐','贺春']);
    assert.match(verified.cards[1].description,/不善交际/);
    const background = backgroundAfterEdits(draft,verified);
    assert.equal(background.length,7);
    assert.match(background.at(-1).body,/阿奇递来水桶/);
    assert.throws(()=>validateDraft({...draft,cards:[draft.cards[0],draft.cards[0]]}),/重名/);
});

test('completes a versioned Embeddings base URL while preserving custom routes', async (t)=>{
    assert.equal(embeddingConfig('https://example.com/proxy/v1/','embed').url,'https://example.com/proxy/v1/embeddings');
    assert.equal(embeddingUrl('https://example.com/api/embed'),'https://example.com/api/embed');
    t.mock.method(globalThis,'fetch',async (url,options)=>{
        assert.equal(url,'https://example.com/v1/embeddings');
        assert.equal(options.headers.Authorization,'Bearer fixture');
        return {ok:true,json:async()=>({data:[{index:0,embedding:[1,0]}]})};
    });
    assert.deepEqual(await embed(['设定'],{url:'https://example.com/v1',model:'embed'},'fixture'),[[1,0]]);
});

test('distinguishes an explicitly missing Embedding model from an unknown endpoint', async (t)=>{
    let modelError = true;
    t.mock.method(globalThis,'fetch',async ()=>({ok:false,status:404,json:async()=>{
        if (modelError) return {error:{code:'model_not_found'}};
        throw new SyntaxError('HTML');
    }}));
    const config = embeddingConfig('https://example.com/v1','model-fixture');
    await assert.rejects(embed(['设定'],config),/找不到模型「model-fixture」/);
    modelError = false;
    await assert.rejects(embed(['设定'],config),/HTTP 404（\/v1\/embeddings）/);
});

test('uses a single string only if the Embedding service rejects the array format', async (t)=>{
    const payloads = [];
    t.mock.method(globalThis,'fetch',async (_,options)=>{
        payloads.push(JSON.parse(options.body).input);
        if (payloads.length === 1) return {ok:false,status:400,json:async()=>({
            detail:[{loc:['body','input'],msg:'Input should be a valid string'}],
        })};
        return {ok:true,status:200,json:async()=>({data:[{index:0,embedding:[1,0]}]})};
    });
    assert.deepEqual(await embed(['设定'],embeddingConfig('https://example.com/v1','model')),[[1,0]]);
    assert.deepEqual(payloads,[['设定'],'设定']);
});

test('surfaces 400 length errors with the slice position, without retrying or displaying the key', async (t)=>{
    let calls = 0;
    const settings = embeddingConfig('https://example.com/v1','model');
    t.mock.method(globalThis,'fetch',async ()=>{
        calls++;
        return {ok:false,status:400,json:async()=>({error:{code:'context_length_exceeded',
            message:'Input exceeds maximum tokens. Authorization: Bearer fixture-test-key'}})};
    });
    await assert.rejects(buildIndex([{body:'超长设定片段'}],settings,()=>{},(items,config)=>embed(items,config,'fixture-test-key')),
        error=>/第 1 \/ 1 个背景切片.*HTTP 400.*context_length_exceeded.*maximum tokens/.test(error.message)
            && !error.message.includes('fixture-test-key'));
    assert.equal(calls,1);
});

test('ignores invalid model numbering and restores the exact source punctuation and whitespace', async ()=>{
    const original = '封航后，只有持银印的船可以离港。';
    const output = await organize(original,'',async ()=>JSON.stringify({characters:[],rules:[
        {id:999,title:'封航',quote:'封航后, 只有持银印的船可以离港.',always:true},
    ]}));
    assert.equal(output.rules[0].sourceId,0);
    assert.equal(output.rules[0].content,original);
    assert.equal(output.pendingRules.length,0);
});

test('an unverified rule never enters the world book or causes the original to disappear', async ()=>{
    const original = '林舟是领航员。林舟无权离港。';
    const draft = await organize(original,'',async ()=>JSON.stringify({
        characters:[{name:'林舟',description:original,whole:true}],
        rules:[{title:'权限',quote:'林舟有权离港。',always:true}],
    }));
    const verified = validateDraft(draft);
    assert.deepEqual(verified.rules,[]);
    assert.equal(draft.pendingRules[0].quote,'林舟有权离港。');
    assert.equal(backgroundAfterEdits(draft,verified)[0].body,original);
});
