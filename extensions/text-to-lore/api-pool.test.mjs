import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPoolGenerator, poolEntry } from './api-pool.js';

const endpoints = ['first','second','third'].map(name=>poolEntry('https://'+name+'.example/v1/chat/completions',name,'key-'+name));
const input = prompt=>({prompt,systemPrompt:'整理设定',responseLength:800});
const reply = (status,body)=>({status,ok:status===200,json:async()=>body});
const success = content=>reply(200,{choices:[{message:{content}}]});

test('rotates on 429, reuses the working API, and sends each API only its own key', async ()=>{
    const trace = [];
    const call = createPoolGenerator(endpoints,{wait:()=>assert.fail('no cooldown needed'),request:async (url,options)=>{
        const entry = endpoints.find(api=>api.url===url);
        const payload = JSON.parse(options.body);
        assert.equal(options.headers.Authorization,'Bearer '+entry.key);
        assert.equal(options.redirect,'error');
        assert.equal(payload.model,entry.model);
        assert.equal(payload.stream,false);
        trace.push([entry.model,payload.messages[1].content]);
        return entry.model==='first'?reply(429):success('已整理');
    }});
    assert.equal(await call(input('切片一')),'已整理');
    assert.equal(await call(input('切片二')),'已整理');
    assert.deepEqual(trace,[['first','切片一'],['second','切片一'],['second','切片二']]);
});

test('all APIs throttle through two rounds, then restart from the first without skipping the current slice', async ()=>{
    const trace = [];
    let n = 0;
    const call = createPoolGenerator(endpoints,{wait:async ms=>trace.push(ms),request:async (url,options)=>{
        assert.equal(JSON.parse(options.body).messages[1].content,'原切片');
        trace.push(new URL(url).hostname.split('.')[0]);
        n++;
        if (n===1) return reply(200,{error:{code:'rate_limit_exceeded'}});
        return n<=6?reply(429):success('完成');
    }});
    assert.equal(await call(input('原切片')),'完成');
    assert.deepEqual(trace,['first','second','third',60000,'first','second','third',60000,'first']);
});

test('pool stops on an authentication error and allows pausing during cooldown', async ()=>{
    let n = 0;
    const bad = createPoolGenerator(endpoints,{request:async ()=>{n++;return reply(401);}});
    await assert.rejects(bad(input('片')),/401/);
    assert.equal(n,1);
    const controller = new AbortController();
    let waiting;
    const cooldown = new Promise(resolve=>{waiting=resolve;});
    const paused = createPoolGenerator(endpoints,{signal:controller.signal,request:async ()=>reply(429),
        progress:message=>{if (message.includes('等待 60 秒')) waiting();}});
    const task = paused(input('暂停'));
    await cooldown;
    controller.abort(Error('已暂停'));
    await assert.rejects(task,/已暂停/);
});

test('reasoning that consumes the entire first budget retries the same slice at 8192 tokens', async ()=>{
    const { generateWithBudget } = await import('./completion.js');
    const requests = [];
    const call = createPoolGenerator([endpoints[0]],{request:async (_,options)=>{
        const data = JSON.parse(options.body);
        requests.push([data.max_tokens,data.messages[1].content]);
        if (requests.length === 1) return reply(200,{
            choices:[{finish_reason:'length',message:{content:null,reasoning_content:'推理'}}],
            usage:{completion_tokens:4096,completion_tokens_details:{reasoning_tokens:4096}},
        });
        return success('{"core":[],"rules":[]}');
    }});
    assert.equal(await generateWithBudget(call,input('同一个切片')),'{"core":[],"rules":[]}');
    assert.deepEqual(requests,[[4096,'同一个切片'],[8192,'同一个切片']]);
});

test('the higher budget retries only once and leaves unrelated failures alone', async ()=>{
    const { generateWithBudget } = await import('./completion.js');
    const budgets = [];
    await assert.rejects(generateWithBudget(async ({responseLength})=>{
        budgets.push(responseLength);
        throw Error('No message generated');
    },input('切片')),/8192 token/);
    assert.deepEqual(budgets,[4096,8192]);
    let attempts = 0;
    await assert.rejects(generateWithBudget(async ()=>{
        attempts++;
        throw Error('HTTP 401');
    },input('切片')),/401/);
    assert.equal(attempts,1);
});

test('accepts a versioned base address and fixes cached base addresses at request time', async ()=>{
    assert.equal(poolEntry('https://example.com/proxy/v1/','model','key').url,
        'https://example.com/proxy/v1/chat/completions');
    assert.equal(poolEntry('https://example.com/completions/custom','model','key').url,
        'https://example.com/completions/custom');
    const pool = createPoolGenerator([{url:'https://example.com/v1/',model:'model',key:'key'}],{
        request:async url=>{
            assert.equal(url,'https://example.com/v1/chat/completions');
            return success('完成');
        },
    });
    assert.equal(await pool(input('测试')),'完成');
});

test('reports a missing model distinctly from a missing endpoint', async ()=>{
    const missingModel = createPoolGenerator([endpoints[0]],{
        request:async ()=>reply(404,{error:{code:'model_not_found'}}),
    });
    await assert.rejects(missingModel(input('片')),/找不到模型「first」/);
    const missingRoute = createPoolGenerator([endpoints[0]],{
        request:async ()=>({status:404,ok:false,json:async ()=>{throw Error('HTML');}}),
    });
    await assert.rejects(missingRoute(input('片')),/HTTP 404（\/v1\/chat\/completions）/);
});
