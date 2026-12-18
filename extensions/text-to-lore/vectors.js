export function embeddingUrl(url) {
    let endpoint;
    try { endpoint = new URL(url); } catch { throw Error('请填写 Embeddings 接口地址或 /v1 基础地址。'); }
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)
        throw Error('请输入有效的 Embeddings 接口地址。');
    const path = endpoint.pathname.replace(/\/+$/,'');
    if (path.endsWith('/v1')) endpoint.pathname = path+'/embeddings';
    return endpoint.href;
}

function embeddingKeyUrls(url) {
    const canonical = embeddingUrl(url);
    if (!canonical.endsWith('/v1/embeddings')) return [canonical];
    const base = canonical.slice(0,-'/embeddings'.length);
    return [canonical,base,base+'/'];
}

export function embeddingConfig(url, model) {
    const endpoint = embeddingUrl(url);
    if (!model.trim()) throw Error('请填写 Embedding 模型名。');
    return {mode:'embedding',url:endpoint,model:model.trim()};
}

function embeddingFailure(body) {
    const error = body?.error;
    const details = Array.isArray(body?.detail) ? body.detail : [];
    const message = [error?.message,error,body?.message,body?.detail,details.map(issue=>{
        if (typeof issue?.msg !== 'string') return '';
        const field = Array.isArray(issue.loc) && issue.loc.includes('input') ? 'input: ' : '';
        return field+issue.msg;
    }).filter(Boolean).join('；')].find(value=>typeof value==='string' && value.trim()) || '';
    const code = [error?.code,error?.type,body?.code].find(value=>typeof value==='string' && /^[a-z0-9_.-]{1,70}$/i.test(value)) || '';
    return {message,code};
}

function expectsStringInput({message}) {
    return /\binput\b.{0,60}\b(?:must be|expects?|should be|expected|requires?)\s+(?:a\s+)?(?:valid\s+)?(?:plain\s+)?string\b/i.test(message)
        || /\b(?:expected|expects?|requires?)\s+(?:a\s+)?(?:valid\s+)?string\b.{0,35}\binput\b/i.test(message);
}

function displayEmbeddingFailure(status, endpoint, model, failure, input, key) {
    const prefix = 'Embedding 接口返回 HTTP '+status;
    if (failure.code === 'model_not_found') return prefix+'，服务商找不到模型「'+model+'」。请核对向量模型 ID 和密钥权限。';
    if (status === 404) return prefix+'（'+new URL(endpoint).pathname+'）。请核对服务商的 Embeddings 路径和模型 ID。';
    let detail = failure.message;
    if (key) detail = detail.replaceAll(key,'[已隐藏]');
    for (const text of input) {
        if (typeof text === 'string' && text.length >= 8) detail = detail.replaceAll(text,'[输入已隐藏]');
    }
    detail = detail.replace(/\bBearer\s+[^\s"',;]+/gi,'Bearer [已隐藏]').replace(/\s+/g,' ').trim().slice(0,320);
    const code = failure.code ? '（'+failure.code+'）' : '';
    return prefix+code+'。'+(detail || '服务商未提供可显示的原因，可在浏览器 Network 中查看该请求的响应。');
}

export async function embed(input, {url, model}, key = '', signal = AbortSignal.timeout(35000)) {
    const headers = {'Content-Type':'application/json'};
    if (key) headers.Authorization = 'Bearer '+key;
    const endpoint = embeddingUrl(url);
    const request = payload=>fetch(endpoint,{method:'POST',headers,credentials:'omit',redirect:'error',
        signal,body:JSON.stringify({model,input:payload})});
    let response = await request(input);
    if (!response.ok) {
        let failure = embeddingFailure(await response.json().catch(()=>null));
        if (response.status === 400 && input.length === 1 && expectsStringInput(failure)) {
            response = await request(input[0]);
            if (!response.ok) failure = embeddingFailure(await response.json().catch(()=>null));
        }
        if (!response.ok) throw Error(displayEmbeddingFailure(response.status,endpoint,model,failure,input,key));
    }
    const {data} = await response.json();
    if (!Array.isArray(data) || data.length !== input.length) throw Error('Embedding 向量数量与输入不符。');
    return data.sort((a,b)=>a.index-b.index).map(({index,embedding}, i)=>{
        if (i !== index || !Array.isArray(embedding) || !embedding.every(Number.isFinite)) throw Error('Embedding 向量格式无效。');
        const mag = Math.hypot(...embedding);
        if (!mag || !Number.isFinite(mag)) throw Error('Embedding 接口返回了零向量或无效向量。');
        return embedding.map(x=>x/mag);
    });
}

function counts(text) {
    const counts = new Map();
    const add = term => counts.set(term,(counts.get(term)||0)+1);
    for (const token of text.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+|[\p{L}\p{N}]+/gu) || []) {
        if (/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(token)) {
            let previous = '';
            for (const char of token) {
                add(char);
                if (previous) add(previous+char);
                previous = char;
            }
        } else add(token);
    }
    return counts;
}

function sparse(bag, idf) {
    const weighted = [...bag].filter(([k])=>idf.has(k)).map(([k,n])=>[k,(1+Math.log(n))*idf.get(k)]);
    const mag = Math.sqrt(weighted.reduce((total,[,v])=>total+v*v,0)) || 1;
    return weighted.map(([k,v])=>[k,v/mag]);
}

export async function buildIndex(entries, config, progress = () => {}, getVectors = embed, queue) {
    const segments = (queue?.parts ?? entries).map((entry,index)=>({...entry,entry:index,part:1}));
    const texts = segments.map(c=>[c.title,c.title,c.aliases,c.body].filter(Boolean).join('\n'));
    let idf;
    if (config.mode === 'local') {
        const bags = texts.map(counts), freq = new Map();
        for (const bag of bags) for (const k of bag.keys()) freq.set(k,(freq.get(k)||0)+1);
        idf = new Map([...freq].map(([k,n])=>[k,1+Math.log((1+bags.length)/(1+n))]));
        segments.forEach((c,i)=>{ c.vector = sparse(bags[i],idf); });
    } else {
        let dim;
        for (const [i,text] of texts.entries()) {
            progress('生成向量 '+(i+1)+' / '+texts.length);
            const request = async ()=>{
                let vector;
                try {
                    [vector] = await getVectors([text],config);
                } catch (error) {
                    throw Error('第 '+(i+1)+' / '+texts.length+' 个背景切片：'+error.message);
                }
                if (!vector?.length || (dim !== undefined && vector.length !== dim))
                    throw Error('Embedding 模型返回了不一致的向量维度。');
                return vector;
            };
            const vector = queue ? await queue.step('vector:'+i,request) : await request();
            dim ??= vector.length;
            segments[i].vector = vector;
        }
    }
    return {config,idf,chunks:segments,entries:entries.length};
}

export async function rankIndex(index, query, getVectors = embed) {
    if (!index.chunks.length || !query.trim()) return [];
    const local = index.config.mode === 'local';
    const vector = local ? new Map(sparse(counts(query),index.idf)) : (await getVectors([query],index.config))[0];
    if (!local && vector.length !== index.chunks[0].vector.length) throw Error('Embedding 模型维度变化，请用同一模型重新建库。');
    return index.chunks.map((c,i)=>({i,score:local
        ? c.vector.reduce((sum,[k,v])=>sum+(vector.get(k)||0)*v,0)
        : c.vector.reduce((sum,v,j)=>sum+vector[j]*v,0)}))
        .filter(h=>h.score >= (local?0.08:0.3)).sort((a,b)=>b.score-a.score);
}

export async function queryIndex(index, query, budget = 2200, getVectors = embed, limit = 4) {
    if (budget < 40) return [];
    const hit = await rankIndex(index,query,getVectors);
    const results = [], seen = new Set();
    for (const {i} of hit) {
        if (budget < 40 || results.length >= limit) break;
        const c = index.chunks[i];
        const key = JSON.stringify([c.title,c.body]);
        if (seen.has(key)) continue;
        seen.add(key);
        const segment = Array.from((c.title ? '【'+c.title+'】\n' : '')+c.body).slice(0,budget);
        results.push(segment.join(''));
        budget -= segment.length+2;
    }
    return results;
}

export function bookStorage(extensionSettings, save) {
    const slot = 'text_to_lore_rag';
    if (!extensionSettings[slot]?.scope) {
        extensionSettings[slot] = {scope:Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')};
        save();
    }
    const scope = extensionSettings[slot].scope;
    let opening;
    function open() {
        opening ??= new Promise((resolve,reject)=>{
            const req = indexedDB.open(slot+'-'+scope,3);
            let blocked = false;
            req.onsuccess = ()=>{
                const db = req.result;
                if (blocked) { db.close(); return; }
                db.onversionchange = ()=>{ db.close(); opening = null; };
                resolve(db);
            };
            req.onerror = ()=>{ if (!blocked) { opening = null; reject(req.error); } };
            req.onblocked = ()=>{
                blocked = true;
                opening = null;
                reject(Error('请关闭还在使用旧版插件的酒馆标签页，然后重试。'));
            };
            req.onupgradeneeded = ()=>{
                const db = req.result;
                if (!db.objectStoreNames.contains('books')) db.createObjectStore('books');
                if (!db.objectStoreNames.contains('embedding')) db.createObjectStore('embedding');
                if (!db.objectStoreNames.contains('queues')) db.createObjectStore('queues');
            };
        });
        return opening;
    }
    async function access(table, operation, write = false) {
        const db = await open();
        return new Promise((resolve,reject)=>{
            const tx = db.transaction(table,write?'readwrite':'readonly');
            const req = operation(tx.objectStore(table));
            tx.oncomplete = ()=>resolve(req?.result);
            tx.onabort = ()=>reject(tx.error || Error('本地资料缓存操作失败。'));
        });
    }
    return {
        scope,
        getGenerationSettings:()=>access('queues',s=>s.get(['generation-settings',''])),
        saveGenerationSettings:settings=>access('queues',s=>s.put(settings,['generation-settings','']),true),
        getChatPool:()=>access('queues',s=>s.get(['api-pool',''])),
        saveChatPool:entries=>access('queues',s=>s.put(entries,['api-pool','']),true),
        queueInfo:kind=>access('queues',s=>s.get([kind,''])),
        resetQueue:(kind,batch)=>access('queues',s=>{
            s.delete(IDBKeyRange.bound([kind,''],[kind,'\uffff']));
            return s.put(batch,[kind,'']);
        },true),
        queueResult:(kind,key)=>access('queues',s=>s.get([kind,key])),
        saveQueueResult:(kind,key,result)=>access('queues',s=>s.put(result,[kind,key]),true),
        get:key=>access('books',s=>s.get(key)),
        names:()=>access('books',s=>s.getAllKeys()),
        put:(key,index)=>access('books',s=>s.put(index,key),true),
        lastEmbedding:()=>access('embedding',s=>s.get('last')),
        keyFor:async url=>{
            for (const address of embeddingKeyUrls(url)) {
                const key = await access('embedding',s=>s.get('key:'+address));
                if (key) return key;
            }
        },
        saveEmbedding:(config,key)=>access('embedding',s=>{
            const settings = embeddingConfig(config.url,config.model);
            s.put(settings,'last');
            for (const address of embeddingKeyUrls(settings.url)) s.delete('key:'+address);
            if (key) s.put(key,'key:'+settings.url);
        },true),
        forgetKey:url=>access('embedding',s=>{
            for (const address of embeddingKeyUrls(url)) s.delete('key:'+address);
        },true),
    };
}
