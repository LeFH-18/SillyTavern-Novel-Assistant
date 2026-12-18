import { completionText } from './completion.js';

function chatEndpoint(url) {
    let endpoint;
    try { endpoint = new URL(url); } catch { throw Error('请填写完整的 Chat Completions 地址。'); }
    if (!['http:','https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)
        throw Error('接口地址须使用 HTTP 或 HTTPS，密钥请单独填写。');
    const path = endpoint.pathname.replace(/\/+$/,'');
    if (path.endsWith('/v1')) endpoint.pathname = path+'/chat/completions';
    return endpoint.href;
}

export function poolEntry(url, model, key) {
    const endpoint = chatEndpoint(url);
    if (!model.trim()) throw Error('请填写该接口的模型名。');
    return {url:endpoint,model:model.trim(),key:key.trim()};
}

function pause(ms, signal) {
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
        const abort = ()=>{
            clearTimeout(timer);
            reject(signal.reason);
        };
        const timer = setTimeout(()=>{
            signal.removeEventListener('abort',abort);
            resolve();
        },ms);
        signal.addEventListener('abort',abort,{once:true});
    });
}

function isRateLimited(body) {
    const error = body?.error;
    return error?.type === 'rate_limit_exceeded' || error?.code === 'rate_limit_exceeded'
        || error?.code === 429 || error?.code === '429';
}

export function createPoolGenerator(entries, {signal = new AbortController().signal, progress = () => {},
    wait = pause, request = (...args)=>fetch(...args)} = {}) {
    if (!entries.length) throw Error('写作 API 池为空。');
    let cursor = 0;
    return async ({prompt,systemPrompt,responseLength,sampling})=>{
        while (true) {
            for (let attempted=0;attempted<entries.length;attempted++) {
                signal.throwIfAborted();
                const {url,model,key} = entries[cursor];
                const label = '写作 API '+(cursor+1)+' / '+entries.length;
                const endpoint = chatEndpoint(url);
                progress(label+' 正在处理当前切片…');
                const headers = {'Content-Type':'application/json'};
                if (key) headers.Authorization = 'Bearer '+key;
                let response, body;
                try {
                    response = await request(endpoint,{method:'POST',headers,credentials:'omit',redirect:'error',
                        signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),
                        body:JSON.stringify({...sampling,model,stream:false,max_tokens:responseLength,
                            messages:[{role:'system',content:systemPrompt},{role:'user',content:prompt}]})});
                    if (response.status === 404) body = await response.json().catch(()=>null);
                    else if (response.status !== 429 && response.ok) body = await response.json();
                } catch (error) {
                    signal.throwIfAborted();
                    const timeout = error?.name === 'TimeoutError';
                    throw Error(label+(timeout?' 请求超时。':' 连接或响应读取失败。请检查接口地址和浏览器跨域设置。'));
                }
                if (response.status === 429 || isRateLimited(body)) {
                    cursor = (cursor+1)%entries.length;
                    continue;
                }
                if (response.status === 404 || body?.error?.code === 'model_not_found') {
                    if (body?.error?.code === 'model_not_found')
                        throw Error(label+'（HTTP '+response.status+'）：服务商找不到模型「'+model+'」。请核对模型 ID 和该密钥的可用模型。');
                    throw Error(label+' 返回 HTTP 404（'+new URL(endpoint).pathname+'）。请核对 Chat Completions 路径和模型 ID。');
                }
                if (!response.ok || body?.error) throw Error(label+' 请求失败（HTTP '+response.status+'）。请检查模型和密钥。');
                return completionText(body);
            }
            cursor = 0;
            progress('全部写作 API 均返回 429。等待 60 秒后从第一个接口继续当前切片…');
            await wait(60000,signal);
        }
    };
}
