import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { parseGenerationSettings, generationFields, tavernRequestSettings } from './generation-settings.js';
import { completionText, generateWithBudget } from './completion.js';
import { createPoolGenerator } from './api-pool.js';

test('validates persisted settings and keeps zero distinct from unconfigured sampling values', ()=>{
    assert.deepEqual(parseGenerationSettings({}),{tokens:4096,retryTokens:8192});
    const settings = parseGenerationSettings({tokens:'6000',retryTokens:'0',temperature:'0',top_k:'',seed:'0'});
    assert.deepEqual(settings,{tokens:6000,retryTokens:0,temperature:0,seed:0});
    assert.deepEqual(parseGenerationSettings(JSON.parse(JSON.stringify(settings))),settings);
    assert.throws(()=>parseGenerationSettings({tokens:'8192'}),/重试 token 须大于/);
    assert.throws(()=>parseGenerationSettings({top_k:'1.5'}),/整数/);
    assert.throws(()=>parseGenerationSettings({temperature:'2.1'}),/温度/);
    const html = readFileSync(new URL('./settings.html',import.meta.url),'utf8');
    for (const field of generationFields) assert.ok(html.includes('id="ttl21_gen_'+field+'"'),field);
});

test('sends the chosen budgets and sampling to the API pool on both initial and retry calls', async ()=>{
    const settings = parseGenerationSettings({tokens:'3000',retryTokens:'6000',temperature:'0',top_p:'0.84',
        top_k:'25',frequency_penalty:'-0.25',presence_penalty:'0.5',seed:'12',reasoning_effort:'low'});
    const payloads = [];
    const pool = createPoolGenerator([{url:'https://example.com/v1/chat/completions',model:'fixture'}],{
        request:async (_,opts)=>{
            payloads.push(JSON.parse(opts.body));
            return {ok:true,status:200,json:async()=>({choices:[{finish_reason:payloads.length===1?'length':'stop',
                message:{content:payloads.length===1?null:'{"rules":[]}'}}]})};
        },
    });
    await generateWithBudget(pool,{prompt:'同一片',systemPrompt:'整理',responseLength:1800},undefined,settings);
    assert.deepEqual(payloads.map(p=>p.max_tokens),[3000,6000]);
    for (const p of payloads) {
        assert.equal(p.temperature,0);
        assert.equal(p.top_p,0.84);
        assert.equal(p.top_k,25);
        assert.equal(p.reasoning_effort,'low');
        assert.equal(p.frequency_penalty,-0.25);
        assert.equal(p.presence_penalty,0.5);
        assert.equal(p.seed,12);
    }
    const noRetry = parseGenerationSettings({tokens:'2000',retryTokens:'0'});
    await assert.rejects(generateWithBudget(()=>completionText({choices:[{finish_reason:'length'}]}),{},undefined,noRetry),/2000 token/);
});

test('uses per-request Tavern settings and preserves compatibility with the raw generation connection', async ()=>{
    const code = readFileSync(new URL('./index.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
    const current = {temp_openai:1,top_p_openai:0.9,openai_max_tokens:512};
    const observed = [];
    const ctx = {
        mainApi:'openai',chatCompletionSettings:current,getChatCompletionModel:()=>'model',
        ChatCompletionService:{sendRequest:async payload=>{observed.push(payload);return {choices:[{message:{content:'ok'}}]};}},
        extractMessageFromData:data=>data.choices[0].message.content,
        generateRaw:async options=>options.responseLength,
    };
    const sandbox = vm.createContext({jQuery(){},completionText,tavernRequestSettings,tavernOpenAI:{
        createGenerationParameters:async (settings,model,type,messages)=>({generate_data:{settings,model,type,messages}}),
    }});
    vm.runInContext(code,sandbox);
    const options = {sampling:{temperature:0,top_k:7},responseLength:3200,prompt:'切片',systemPrompt:'规则'};
    assert.equal(await sandbox.generateThroughTavern(ctx,options),'ok');
    assert.deepEqual(observed[0].settings,{temp_openai:0,top_p_openai:0.9,openai_max_tokens:3200,top_k_openai:7});
    assert.equal(observed[0].type,'quiet');
    assert.deepEqual(current,{temp_openai:1,top_p_openai:0.9,openai_max_tokens:512});
    assert.equal(await sandbox.generateThroughTavern({...ctx,mainApi:'textgenerationwebui'},options),3200);
});
