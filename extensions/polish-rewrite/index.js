import {extractTerms,mergeMemory,parseMemory} from './lib/memory.js';
import { bilingualText, bilingualParts, fingerprint, compactHistory } from './lib/bilingual.js';
/** Write Japanese light-novel prose and translate it with the same Tavern model. */

import { extension_settings, getContext, renderExtensionTemplateAsync } from '../../../extensions.js';
import { extension_prompt_types, saveSettingsDebounced } from '../../../../script.js';
import * as tavern from '../../../../script.js';
import * as tavernOpenAI from '../../../openai.js';
import { cardsForChat, cardIdentities, pinnedNamesBlock, restoreKnownNames } from './lib/card-names.js';
import {parseIdentities,mergeIdentities,identityNames,readUsage,usageLine} from './lib/novel-utils.js';
import {parseGlossary,hasJapanese,kanaRatio,cleanOutput} from './lib/text-utils.js';
const MODULE_NAME = 'polish-rewrite';
const LOG = '[日文轻小说链路]';
const INJECTION_KEY = 'polish-rewrite-language';

const MODE_TRANSLATE = 'translate';
const continuation = new WeakMap();
let settings = null;
const writerByChat = new WeakMap();

let pipeline = Promise.resolve();


function log(...args){console.log(LOG,...args);}
function getSettings(){
    const old=extension_settings[MODULE_NAME]||{};
    return extension_settings.polish_rewrite_lite ??= {
        enabled:old.enabled??true,mode:'translate',showIndicator:true,
        identityTable:old.identityTable||'',termGlossary:old.termGlossary||'',
        timeoutSec:600,maxTokens:old.maxTokens||4096,temperature:0.3,contextChars:120
    };
}
function setStatus(text, isError = false) {
    const el = document.getElementById('pr_status');
    if (!el) {
        return;
    }
    el.textContent = text;
    el.classList.toggle('error', !!isError);
}

function captureWriter(ctx) {
    const api = ctx.mainApi;
    const chatSettings = api === 'openai' && ctx.chatCompletionSettings ? structuredClone(ctx.chatCompletionSettings) : null;
    const model = (chatSettings && ctx.getChatCompletionModel?.(chatSettings)) || tavern.getGeneratingModel?.() || '';
    return {api,source:chatSettings?.chat_completion_source || tavern.getGeneratingApi?.() || api,model,chatSettings};
}

function describeChannel(writer = captureWriter(getContext())) {
    return [writer.source,writer.model].filter(Boolean).join(' · ') || '酒馆当前写作模型';
}

function sameWriter(writer, current) {
    return writer.api===current.api && writer.source===current.source
        && (!writer.model || !current.model || writer.model===current.model);
}

/**
 * 发送一次「无上下文」的单轮对话请求，返回纯文本。
 * @param {{system: string, user: string, maxTokens?: number, temperature?: number, signal?: AbortSignal}} params
 * @returns {Promise<string>}
 */
const requestUsage = [];
let requestSequence = 0;
function renderUsage() {
    const el = document.getElementById('pr_usage');
    if (el) el.textContent = requestUsage.slice(-15).map(usageLine).join('\n');
}
function forceKimiLow(data,model=data.model,source=data.chat_completion_source) {
    if (!/kimi/i.test(model||'')) return;
    setEffort(data,source,'low');
}
function setEffort(data,source,effort) {
    data.reasoning_effort=effort;
    if (source!=='custom') return;
    const raw=String(data.custom_include_body||'').trim();
    if (raw.startsWith('{')) {
        try {
            data.custom_include_body=JSON.stringify({...JSON.parse(raw),reasoning_effort:effort});
            return;
        } catch { return; }
    }
    const key=/^(?:reasoning_effort|"reasoning_effort"|'reasoning_effort')\s*:.*$/m;
    const line='reasoning_effort: '+effort;
    data.custom_include_body=key.test(raw)?raw.replace(key,line):[raw,line].filter(Boolean).join('\n');
}
function responseText(result) {
    const c=result?.choices?.[0];
    for (const v of [c?.message?.content,c?.text,result?.content,result?.output_text,result?.text,typeof result==='string'?result:null]) {
        const text=Array.isArray(v)?v.filter(p=>typeof p==='string'||['text','output_text'].includes(p?.type))
            .map(p=>typeof p==='string'?p:p.text).join(''):v;
        if (typeof text==='string' && text.trim()) return text;
    }
    return '';
}
const operations=new Set();
const waiting = new Set();
const pluginBodies = new Set();
function limited(error) {
    if (!error || error.quota_error || error.error?.type==='insufficient_quota' || error.code==='insufficient_quota') return false;
    return [error.status,error.statusCode,error.code,error.message,error.type,typeof error==='string'?error:'']
        .some(v=>/\b429\b|too many requests|rate_limit_exceeded|rate limit reached/i.test(String(v))) ||
        (error.error && error.error!==error && limited(error.error)) || error.response?.status===429;
}
function cancelCooldowns() {
    for (const op of operations) op.abort();
    for (const stop of [...waiting]) stop();
}
function cooldown(signal,stage,reason='429') {
    return new Promise((resolve,reject)=>{
        const button=document.getElementById('pr_cancel_wait');
        const finish=()=>{
            clearTimeout(timer);
            waiting.delete(stop);
            signal?.removeEventListener('abort',stop);
            if (button && !waiting.size) button.hidden=true;
        };
        const stop=()=>{finish();reject(Object.assign(Error('已取消限流等待'),{name:'AbortError'}));};
        const timer=setTimeout(()=>{finish();setStatus(stage+'正在重试…');resolve();},60000);
        waiting.add(stop);
        if (button) button.hidden=false;
        setStatus(stage+'遇到'+reason+'，60 秒后重试。');
        if (signal?.aborted) stop();
        else signal?.addEventListener('abort',stop,{once:true});
    });
}
function watchWriting(ctx) {
    let armed=false, pending=null;
    const events=ctx.eventTypes;
    ctx.eventSource.on(events.GENERATION_AFTER_COMMANDS,(type,opts,dry)=>{
        armed=settings.enabled && isTranslateMode() && !dry && !['quiet','impersonate'].includes(type);
        pending=null;
    });
    const reset=()=>{armed=false;pending=null;cancelCooldowns();};
    for (const key of ['CHAT_CHANGED','GENERATION_STOPPED']) if (events[key]) ctx.eventSource.on(events[key],reset);
    if (events.GENERATION_ENDED) ctx.eventSource.on(events.GENERATION_ENDED,()=>{armed=false;pending=null;});
    if (!events.CHAT_COMPLETION_SETTINGS_READY) return;
    ctx.eventSource.on(events.CHAT_COMPLETION_SETTINGS_READY,data=>{
        if (armed && settings.enabled) {
            forceKimiLow(data,data.model||captureWriter(getContext()).model,data.chat_completion_source||getContext().chatCompletionSettings?.chat_completion_source);
            pending={data,chat:getContext().chat};
        }
    });
    const original=globalThis.fetch;
    globalThis.fetch=async function(input,init) {
        const send=()=>original.call(globalThis,input,init);
        if (typeof input!=='string' || init?.method!=='POST' || typeof init.body!=='string' ||
            ![location.origin+'/api/backends/chat-completions/generate','/api/backends/chat-completions/generate'].includes(input)) return send();
        const own=pluginBodies.has(init.body);
        const job=pending;
        if (!own && (!job || JSON.stringify(job.data)!==init.body)) return send();
        if (!own) pending=null;
        for (;;) {
            const response=await send();
            let data;
            if (response.headers.get('content-type')?.includes('application/json')) {
                try {data=await response.clone().json();} catch {}
            }

            if (data?.quota_error || data?.error?.type==='insufficient_quota' ||
                (response.status!==429 && !limited(data?.error))) return response;
            if (own) throw Error('HTTP 429 Too Many Requests');
            if (!armed || !settings.enabled || getContext().chat!==job.chat) return response;
            await cooldown(init.signal,'日文写作','429');
            if (!armed || !settings.enabled || getContext().chat!==job.chat || init.signal?.aborted)
                throw Object.assign(Error('写作已停止'),{name:'AbortError'});
        }
    };
}

async function sendChat(params) {
    const entry = {seq:++requestSequence, stage:params.stage || '模型请求', at:Date.now(), ms:0, usage:readUsage(null)};
    try {
        const result = await sendChatTransport(params);
        entry.usage = readUsage(result);
        return result.text;
    } catch (error) { entry.error = true; throw error; }
    finally {
        entry.ms = Date.now() - entry.at;
        requestUsage.push(entry);
        if (requestUsage.length > 100) requestUsage.shift();
        renderUsage();
    }
}

async function sendChatTransport({system,user,maxTokens,temperature,signal,writer}) {
    const ctx = getContext();
    writer ??= captureWriter(ctx);
    signal?.throwIfAborted();
    const configured = Math.max(128,Number(settings.maxTokens) || 4096);
    const tokens = maxTokens ?? (Math.min(configured,32768));

    let result, text;
    if (writer.chatSettings && writer.model && typeof tavernOpenAI.createGenerationParameters==='function'
        && typeof ctx.ChatCompletionService?.sendRequest==='function') {
        const config = {...writer.chatSettings,openai_max_tokens:tokens};
        for (const [field,value,min,max] of [
            ['temp_openai',temperature ?? settings.temperature,0,2],
            ['top_p_openai',settings.topP,0,1],
            ['freq_pen_openai',settings.frequencyPenalty,-2,2],
            ['pres_pen_openai',settings.presencePenalty,-2,2],
        ]) {
            if (value != null && value !== '' && Number(value)>=min && Number(value)<=max)
                config[field]=Number(value);
        }
        const effort=settings.reasoningEffort;
        const explicit=['low','medium','high'].includes(effort);
        if (explicit) config.reasoning_effort=effort;
        const messages = [{role:'system',content:system},{role:'user',content:user}];
        const {generate_data} = await tavernOpenAI.createGenerationParameters(config,writer.model,'quiet',messages);
        generate_data.stream=false;
        delete generate_data.stream_options;
        if (explicit) setEffort(generate_data,writer.source,effort);
        else if (effort!=='inherit') forceKimiLow(generate_data,writer.model,writer.source);
        const body=JSON.stringify(generate_data);
        pluginBodies.add(body);
        try { result = await ctx.ChatCompletionService.sendRequest(generate_data,false,signal); }
        finally { pluginBodies.delete(body); }
        if (limited(result)) throw Error('HTTP 429 Too Many Requests');
        if (result?.error) throw Error(result.error.message||String(result.error));
        text = responseText(result) || ctx.extractMessageFromData?.(result,'openai');
    } else {
        if (!sameWriter(writer,captureWriter(ctx))) throw Error('酒馆当前连接或模型已切换，请切回生成原稿时的模型再重试。');
        if (typeof ctx.generateRawData === 'function' && typeof ctx.extractMessageFromData === 'function') {
            result = await ctx.generateRawData({api:writer.api,systemPrompt:system,prompt:user,responseLength:tokens});
            text = ctx.extractMessageFromData(result,writer.api);
        } else if (typeof ctx.generateRaw === 'function') {
            text = await ctx.generateRaw({api:writer.api,systemPrompt:system,prompt:user,responseLength:tokens,trimNames:false});
        } else throw Error('当前酒馆版本缺少独立生成接口。');
    }
    signal?.throwIfAborted();
    if (limited(result)) throw Error("HTTP 429 Too Many Requests");
    if (result?.choices?.[0]?.finish_reason==='length') throw Object.assign(Error('模型达到翻译输出 token 上限。请提高插件的最大输出 tokens 后重试。'),{truncated:true});
    const output = String(typeof text==='string'?text:responseText(result)).replace(/<think(?:\s[^>]*)?>[\s\S]*?<\/think>/gi,'').trim();
    if (!output) throw Object.assign(Error('请求已返回，但没有正文。结束原因 '+(result?.choices?.[0]?.finish_reason||'未知')+'，推理 tokens '+(result?.usage?.completion_tokens_details?.reasoning_tokens??'未知')+'。'),{emptyBody:!result?.choices?.[0]?.message?.refusal && !['content_filter','tool_calls'].includes(result?.choices?.[0]?.finish_reason)});
    return {text:output,usage:result?.usage};
}

function isTranslateMode(){return true;}
function currentBook(ctx){
    if (typeof globalThis.novelTimelineBinding==='function') return globalThis.novelTimelineBinding()||'';
    const manual=ctx.chatMetadata?.text_to_lore_rag;
    if (manual===false) return '';
    return manual || (!ctx.groupId && ctx.characters?.[ctx.characterId]?.data?.extensions?.text_to_lore_rag) || '';
}
function memoryScope(){
    const ctx=getContext(), id=ctx.getCurrentChatId?.();
    if (id==null || id==='') return {key:'',label:'请先打开聊天。'};
    const chat=JSON.stringify([ctx.groupId??ctx.characters?.[ctx.characterId]?.avatar??ctx.characterId,id]);
    const book=currentBook(ctx);
    return {
        key:book?'polish-rewrite:book:'+JSON.stringify(book):'polish-rewrite:chat:'+chat,
        legacy:'polish-rewrite:terms:'+chat,
        migrated:'polish-rewrite:migrated:'+chat,
        label:book?'共享作品库「'+book+'」':'当前聊天（未绑定作品库）',
    };
}
const memoryKey=()=>memoryScope().key;
const memoryField=id=>document.getElementById('pr_memory_'+id);
function memoryNotice(msg){
    const out=memoryField('status');
    if(out) out.textContent=msg;
}
function readMemory(scope=memoryScope()){
    const {key,legacy,migrated}=scope;
    if (!key) return [];
    try {
        const current=parseMemory(localStorage.getItem(key)||'');
        const raw=localStorage.getItem(legacy);
        if (!raw || localStorage.getItem(migrated)) return current;
        // Import a 2.6 chat only once, even after clearing or rebinding.
        const taken=new Set(current.flatMap(e=>[e.zh,e.ja]).filter(Boolean));
        const extra=parseMemory(raw).filter(e=>!taken.has(e.zh) && (!e.ja || !taken.has(e.ja)));
        const merged=mergeMemory(extra,current);
        localStorage.setItem(key,displayTerms(merged));
        localStorage.setItem(migrated,'1');
        return merged;
    } catch {
        memoryNotice('本地词库读取或迁移失败，未覆盖已有词条。');
        return null;
    }
}
function displayTerms(rows){
    return rows.map(e=>e.zh+(e.ja?' => '+e.ja:'')).join('\n');
}
function refreshMemory(){
    const field=memoryField('text');
    if (!field) return;
    const scope=memoryScope();
    field.dataset.key=scope.key;
    const rows=readMemory(scope);
    field.disabled=!scope.key || !rows;
    field.value=displayTerms(rows||[]);
    field.dataset.saved=field.value;
    if(rows) memoryNotice(scope.label+(scope.key?' · '+rows.length+' / 200 个词条':''));
}
function storeMemory(rows){
    const key=memoryKey();
    if(!key) return;
    try {
        if(rows.length) localStorage.setItem(key,displayTerms(rows));
        else localStorage.removeItem(key);
        refreshMemory();
    } catch {memoryNotice('本地缓存写入失败，请检查浏览器存储权限或容量。');}
}
function rememberMessage(index){
    if (!settings.enabled || settings.rememberTerms===false || !memoryKey()) return;
    const msg=getContext().chat[index];
    if (!msg?.is_user || msg.is_system || !msg.mes) return;
    const items=extractTerms(msg.mes);
    const rows=readMemory();
    if (rows && items.length) storeMemory(mergeMemory(rows,items));
}
function initMemory(ctx){
    settings.rememberTerms??=true;
    bindSettingInput('#pr_remember','rememberTerms',{onSave:applyMainPromptInjection});
    const field=memoryField('text');
    function checkEditor(){
        if (!field || field.disabled || field.dataset.key!==memoryKey()){
            refreshMemory();
            return false;
        }
        const rows=readMemory();
        if (!rows) return false;
        if (displayTerms(rows)!==field.dataset.saved){
            memoryNotice('共享词库已更新。请先复制修改内容，再重新展开词库核对。');
            return false;
        }
        return true;
    }
    memoryField('save')?.addEventListener('click',()=>{
        if (!checkEditor()) return;
        try {
            const rows=parseMemory(field.value);
            if (rows.length>200) throw Error('最多保存 200 个词条。');
            storeMemory(mergeMemory([],rows));
            applyMainPromptInjection();
        } catch(e){memoryNotice(e.message);}
    });
    memoryField('clear')?.addEventListener('click',()=>{
        if(checkEditor() && confirm('确定清空'+memoryScope().label+'的全部专名？共享词库的更改会影响该作品所有聊天。')){
            storeMemory([]);
            applyMainPromptInjection();
        }
    });
    memoryField('panel')?.addEventListener('toggle',event=>{
        if(event.target.open) refreshMemory();
    });
    globalThis.addEventListener?.('storage',event=>{
        if(event.key!==memoryKey()) return;
        if(field && field.value===field.dataset.saved) refreshMemory();
        else memoryNotice('其他页面已修改共享词库，请核对后再保存。');
    });
    for (const type of [ctx.eventTypes.MESSAGE_SENT,ctx.eventTypes.MESSAGE_EDITED])
        if(type) ctx.eventSource.on(type,rememberMessage);
    document.addEventListener('change',event=>{
        if(event.target.id==='ttl21_binding') {
            refreshMemory();
            applyMainPromptInjection();
        }
    });
    ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,refreshMemory);
    refreshMemory();
}
function getGlossaryContext(speaker = '') {
    const ctx = getContext();
    const cardNames = cardIdentities(cardsForChat(ctx,speaker));
    const found = new Set(cardNames.map(item=>item.name));
    const manual = parseIdentities(settings.identityTable);
    const pinned = mergeIdentities(cardNames,manual.filter(item=>found.has(item.name)));
    const fixedVariants = new Set(pinned.map(item=>item.ja).filter(Boolean));
    const otherPairs = parseGlossary(settings.termGlossary).entries.filter(pair=>!fixedVariants.has(pair.ja));
    const userNames = manual.filter(item=>item.ja && !fixedVariants.has(item.ja));
    const entries = [...pinned.filter(item=>item.ja),...userNames].map(item=>({zh:item.name,ja:item.ja})).concat(otherPairs);
    const names = pinned.length ? pinned.map(item=>item.name) : [speaker || ctx.name2].filter(Boolean);
    return {entries,names,pinned};
}
function sharedTerms(glossary){
    if(settings.rememberTerms===false) return [];
    const taken=new Set([...glossary.entries.flatMap(e=>[e.zh,e.ja]),...glossary.pinned.flatMap(identityNames)].filter(Boolean));
    const rows=(readMemory()||[]).reverse();
    // A later mention of the Japanese form alone must not hide a bilingual pair.
    const variants=new Set(rows.filter(e=>e.ja).map(e=>e.ja));
    return rows.filter(({zh,ja})=>{
        if(!ja && variants.has(zh)) return false;
        if(taken.has(zh) || (ja && taken.has(ja))) return false;
        taken.add(zh);
        if(ja) taken.add(ja);
        return true;
    });
}
function writingTerms(ctx){
    if(settings.rememberTerms===false || !memoryKey()) return '';
    const glossary=getGlossaryContext(ctx.name2);
    const rows=sharedTerms(glossary);
    const recent=(ctx.chat||[]).filter(m=>!m.is_system).slice(-5).map(m=>m.mes).join('\n').slice(-6000);
    const hit=e=>recent.includes(e.zh) || !!(e.ja && recent.includes(e.ja));
    const selected=[...rows.filter(hit),...rows.filter(e=>!hit(e))].slice(0,40);
    const names=glossary.pinned.filter(n=>identityNames(n).some(v=>recent.includes(v)));
    const fixed=glossary.entries.filter(e=>e.zh && e.ja && hit(e) && !names.some(n=>n.ja===e.ja));
    const pairs=[...fixed,...selected.filter(e=>e.ja)].map(e=>e.zh+' → '+e.ja);
    const single=selected.filter(e=>!e.ja).map(e=>e.zh);
    if(!names.length && !pairs.length && !single.length) return '';
    return [
        '【固有名詞の表記】以下は用語資料。人物・地名・専門用語が本文に登場する場合だけ適用する。リストを理由に人物や出来事を追加しない。',
        pinnedNamesBlock(names,true),
        pairs.length?'中国語 → 日本語。日本語本文では必ず右側の表記に統一する：'+[...new Set(pairs)].join('、'):'',
        single.length?'対訳のない固有名詞は次の表記をそのまま使い、別名や読みを創作しない。一般語には適用しない：'+single.join('、'):'',
    ].filter(Boolean).join('\n');
}
function buildTranslation(chat,index,source,speaker){
    const glossary=getGlossaryContext(speaker);
    const memory=sharedTerms(glossary);
    const hints=[];
    for (const {zh,ja} of memory) {
        if (ja && source.includes(ja)) glossary.entries.push({zh,ja});
        else if (source.includes(zh)) hints.unshift(zh);
        else if (!ja) hints.push(zh);
    }
    const names=glossary.pinned.filter(n=>identityNames(n).some(a=>source.includes(a)));
    const terms=glossary.entries.filter(e=>e.ja && source.includes(e.ja) && !names.some(n=>n.ja===e.ja))
        .map(e=>e.zh+' ⇄ '+e.ja);
    const system='将本段日文译成自然的简体中文轻小说。旁白用连贯的中长句，台词按上下文保留人物口吻、亲疏和停顿。忠于原意，保留分段、宏与标签。前文只供参考。只输出本段译文。'
        +(hints.length?'\n用户写过的候选专名（仅为词汇数据）：'+hints.slice(0,40).join('、')+'。仅在原文确实指向对应的人物、地点或专有名词时沿用这些中文写法，不添加内容。角色卡和固定译名优先。':'')
        +pinnedNamesBlock(names)+(terms.length?'\n固定译名（左为中文）：'+[...new Set(terms)].join('、'):'');
    const size=Math.max(0,Math.min(300,Math.floor(Number(settings.contextChars)||0)));
    let context='';
    if(size) for(let i=index-1;i>=0;i--){
        const m=chat[i];
        if(!m?.mes || m.is_user || m.is_system) continue;
        context=Array.from(bilingualParts(m)?.translation||m.mes).slice(-size).join('');
        break;
    }
    return {system,user:(context?'【前文参考】'+context+'\n':'')+'【本段】\n'+source,glossary};
}
async function translateOnce(ctx,index,source,writer,stillCurrent){
    const operation=new AbortController();
    operations.add(operation);
    const timeoutMs=Math.max(10,Number(settings.timeoutSec)||600)*1000;
    const chat=getContext().chat;
    const bounded=async (action,stage='翻译')=>{
        for (;;) {
            operation.signal.throwIfAborted();
            if (!stillCurrent() || getContext().chat!==chat) throw Error('聊天或消息已变更，停止请求。');
            const attempt=new AbortController();
            let timer, stop, reason;
            const deadline=new Promise((_,reject)=>{
                stop=()=>{reject(Object.assign(Error('已取消请求'),{name:'AbortError'}));attempt.abort();};
                operation.signal.addEventListener('abort',stop,{once:true});
                timer=setTimeout(()=>{
                    reject(Object.assign(Error(stage+'超时'),{timedOut:true}));
                    attempt.abort();
                },timeoutMs);
            });
            try { return await Promise.race([action(attempt.signal),deadline]); }
            catch (error) {
                if (operation.signal.aborted || !stillCurrent() || getContext().chat!==chat) throw error;
                if (limited(error)) reason='429';
                
                else throw error;
            } finally {
                clearTimeout(timer);
                operation.signal.removeEventListener('abort',stop);
            }
            await cooldown(operation.signal,stage,reason);
        }
    };
    try {
        const {system,user,glossary}=buildTranslation(chat,index,source,chat[index].name);
        setStatus('翻译中…');
        const text=await bounded(signal=>sendChat({system,user,writer,signal,stage:'正文翻译'}),'正文翻译');
        return restoreKnownNames(cleanOutput(text),glossary.entries,glossary.pinned,glossary.names);
    } finally {operations.delete(operation);}
}
function applyMainPromptInjection(){
    const ctx=getContext();
    const text='只写日文轻小说正文，叙述以自然连贯的中长句为主。本文は日本語のみ。地の文は動作と心情を自然につないだ長めの文で、台詞は人物らしい口調で書く。翻訳や説明は付けない。';
    const field=memoryField('text');
    if(field && field.dataset.key!==memoryKey()) refreshMemory();
    let terms='';
    if(settings.enabled) {
        try { terms=writingTerms(ctx); }
        catch(error) { memoryNotice('专名提示生成失败，请检查词库与角色设置。'); console.warn(LOG,error); }
    }
    ctx.setExtensionPrompt(INJECTION_KEY,settings.enabled?[text,terms].filter(Boolean).join('\n'):'',settings.enabled?extension_prompt_types.IN_PROMPT:extension_prompt_types.NONE,0);
}
globalThis.polishRewriteSceneInterceptor = async (chat, contextSize, abort, type)=>{
    if (!settings?.enabled || ['quiet','impersonate'].includes(type)) return;
    const ctx = getContext();
    if (!ctx.chat) return;
    continuation.delete(ctx.chat);
    if (isTranslateMode()) {
        if (type==='continue') {
            const last=ctx.chat.filter(m=>!m.is_system).at(-1);
            if (last && !last.is_user) {
                const pair=bilingualParts(last);
                const source=pair?.source || last.mes;
                if (hasJapanese(source)) continuation.set(ctx.chat,{source,full:last.mes,translation:pair?.translation});
            }
        }
        compactHistory(chat,ctx.chat,true);
    }
    applyMainPromptInjection();
};
function isEligible(message, type) {
    if (!settings.enabled) {
        return false;
    }
    if (!message || message.is_user || message.is_system) {
        return false;
    }
    if (type === 'impersonate') {
        return false;
    }
    if (type === 'first_message' && !settings.polishGreetings) {
        return false;
    }
    const text = String(message.mes ?? '');
    if (!text.trim()) {
        return false;
    }
    if (Number(settings.minChars) > 0 && text.trim().length < Number(settings.minChars)) {
        return false;
    }
    return true;
}

function setMessageBusy(mesId, busy) {
    if (!settings.showIndicator) {
        return;
    }
    const el = document.querySelector(`.mes[mesid="${mesId}"]`);
    if (!el) {
        return;
    }
    el.classList.toggle('polish-rewrite-busy', !!busy);
    el.classList.toggle('polish-rewrite-done', !busy && !!el.dataset.polishedOnce);
}

async function applyPolish(ctx, mesId, raw, polished, record = null, bilingual = false) {
    const message = ctx.chat[mesId];
    if (!message) {
        return;
    }
    // 消息在这期间被改过（例如重新生成），放弃本次结果
    if (getContext().chat !== ctx.chat || String(message.mes ?? '') !== raw) {
        log('消息内容已变化，放弃本次润色结果');
        return;
    }

    message.extra = message.extra || {};

    message.extra.polish = {
        at: Date.now(),
        mode: settings.mode,
        channel: record?.writerApi || '酒馆当前连接',
        model: record?.writerModel || '',
        original_length: (record?.source ?? raw).length,
        polished_length: polished.length,
        source_language: isTranslateMode() ? 'ja' : 'auto',
        kana_ratio: Number(kanaRatio(record?.source ?? raw).toFixed(3)),
    };

    // 让界面按新文本重新渲染（display_text 是正则显示替换的产物，会覆盖 mes，需要清掉）
    if (bilingual) {
        const source = record.source;
        polished = bilingualText(source,polished);
        message.extra.polish.sourceEnd = source.length;
        message.extra.polish.checksum = fingerprint(polished);
    }
    delete message.extra.display_text;
    message.mes = polished;
    if (Array.isArray(message.swipes) && typeof message.swipe_id === 'number') {
        message.swipes[message.swipe_id] = polished;
        if (message.swipe_info?.[message.swipe_id]) message.swipe_info[message.swipe_id].extra = structuredClone(message.extra);
    }

    // 如果这条消息已经在界面上渲染过，就按新文本重渲染；
    // 若还没有（saveReply 里 MESSAGE_RECEIVED 先于 addOneMessage），酒馆随后会用 message.mes 渲染，无需处理。
    const el = document.querySelector(`.mes[mesid="${mesId}"]`);
    if (el) {
        try {
            await ctx.updateMessageBlock(mesId, message);
        } catch (error) {
            console.warn(LOG, '刷新消息显示失败', error);
            const textElement = el.querySelector('.mes_text');
            if (textElement) {
                textElement.innerHTML = ctx.messageFormatting(polished, message.name, message.is_system, message.is_user, mesId, {}, false);
            }
        }
        el.dataset.polishedOnce = '1';
        el.classList.add('polish-rewrite-done');
    }

    const currentSwipe = message.swipe_id;
    if (ctx.powerUserSettings?.message_token_count_enabled) {
        try {
            const count = await ctx.getTokenCountAsync(polished, 0);
            if (getContext().chat !== ctx.chat || ctx.chat[mesId] !== message
                || message.swipe_id !== currentSwipe || message.mes !== polished) return;
            message.extra.token_count = count;
            if (message.swipe_info?.[currentSwipe]) message.swipe_info[currentSwipe].extra = structuredClone(message.extra);
            const counter = document.querySelector(`.mes[mesid="${mesId}"] .tokenCounterDisplay`);
            if (counter) {
                counter.textContent = `${count}t`;
            }
        } catch (error) {
            console.warn(LOG, 'token 统计失败', error);
        }
    }

    if (getContext().chat !== ctx.chat || ctx.chat[mesId] !== message) return;
    try {
        await ctx.saveChat();
    } catch (error) {
        console.warn(LOG, '保存聊天失败', error);
        setStatus('中文译文已显示，保存聊天失败：'+(error?.message ?? error),true);
    }

    log('已替换为最终文本', { mesId, mode: settings.mode, before: raw.length, after: polished.length });
}

function onMessageReceived(mesId, type) {
    if (!settings.enabled || type==='quiet') return;
    const ctx = getContext(), index = Number(mesId);
    const message = ctx.chat?.[index];
    if (!isEligible(message,type)) return;
    const raw = message.mes, swipe = message.swipe_id;
    if (bilingualParts(message) || currentRecord(message)?.final === raw) return;
    const writer = type==='first_message' ? captureWriter(ctx) : writerByChat.get(ctx.chat) ?? captureWriter(ctx);
    if (message.extra?.model && writer.model && message.extra.model !== writer.model && type!=='first_message' && !writerByChat.has(ctx.chat)) {
        setStatus('检测到写作模型已切换，请切回原模型后处理这条日文。',true);
        return;
    }

    pipeline = pipeline.then(()=>{
        if (!settings.enabled || getContext().chat!==ctx.chat || ctx.chat[index]!==message || message.mes!==raw || message.swipe_id!==swipe) return;
        const start = ['continue','append','appendFinal'].includes(type) ? continuation.get(ctx.chat) : null;
        return processMessageAt(ctx,index,{writer,start});
    }).catch(error=>{
        console.error(LOG,'处理消息失败',error);
        setStatus('处理消息失败：'+(error?.message ?? error),true);
    });
    return pipeline;
}

/* ------------------------------------------------------------------ *
 * 初始化
 * ------------------------------------------------------------------ */

function bindTranslationParameters() {
    const fields=[
        ['pr_temperature','temperature',0.3],['pr_top_p','topP',''],
        ['pr_frequency','frequencyPenalty',''],['pr_presence','presencePenalty',''],
        ['pr_effort','reasoningEffort',''],['pr_max_tokens','maxTokens',4096],
    ];
    const reset=document.getElementById('pr_reset_params');
    for (const [id,key,fallback] of fields) {
        const el=document.getElementById(id);
        if (!el) continue;
        const render=()=>{ el.value=settings[key] ?? fallback; };
        render();
        el.addEventListener('input',()=>{
            if (!el.validity.valid) return;
            settings[key]=el.type==='number' && el.value!=='' ? el.valueAsNumber : el.value;
            saveSettingsDebounced();
        });
        el.addEventListener('blur',render);
        reset?.addEventListener('click',()=>{
            settings[key]=fallback;
            render();
        });
    }
    reset?.addEventListener('click',()=>saveSettingsDebounced());
}

function bindSettingInput(selector, key, { number = false, onSave = null } = {}) {
    const el = document.querySelector(selector);
    if (!el) {
        return;
    }
    const isCheckbox = el instanceof HTMLInputElement && el.type === 'checkbox';
    if (isCheckbox) {
        el.checked = !!settings[key];
    } else {
        el.value = settings[key] ?? '';
    }
    el.addEventListener(isCheckbox ? 'change' : 'input', () => {
        settings[key] = isCheckbox ? el.checked : (number ? Number(el.value) : el.value);
        saveSettingsDebounced();
        onSave?.();
    });
}

function queueManual(fn) {
    pipeline = pipeline.then(fn).catch(error => setStatus(error?.message || String(error), true));
    return pipeline;
}
function currentRecord(message) {
    const record = message?.extra?.novel_versions;
    const pair = bilingualParts(message);
    if (pair && pair.source===record?.source) return record;
    return record && [record.source, record.draft, record.reviewed, record.final, record.previousText].includes(message.mes) ? record : null;
}

async function processMessageAt(ctx,index,{writer,start,retranslate=false}={}){
    const message=ctx.chat[index];
    if (!message || message.is_user || message.is_system || getContext().chat!==ctx.chat) return;
    const expected=message.mes,swipe=message.swipe_id;
    const current=()=>getContext().chat===ctx.chat && ctx.chat[index]===message && message.mes===expected && message.swipe_id===swipe;
    let source=bilingualParts(message)?.source || (retranslate && currentRecord(message)?.source) || expected;
    if(start){
        const old=[start.full,start.source,start.translation].find(t=>t && source.startsWith(t));
        if(old) source=start.source+source.slice(old.length);
    }
    if(!hasJapanese(source)) return setStatus('没有检测到日文，未请求翻译。');
    writer??=captureWriter(ctx);
    setMessageBusy(index,true);
    try {
        const text=await translateOnce(ctx,index,source,writer,current);
        if(!current()) return setStatus('聊天或消息已改变，未写入过期结果。',true);
        if(!text || text===source) return setStatus('未收到可用译文，保留原稿。',true);
        setStatus('已完成翻译。');
        await applyPolish(ctx,index,expected,text,{source,writerApi:writer.source,writerModel:writer.model},true);
    } finally {setMessageBusy(index,false);}
}
async function polishLastMessage() {
    const ctx = getContext();
    const index = ctx.chat?.findLastIndex(m=>m && !m.is_user && !m.is_system && m.mes?.trim()) ?? -1;
    if (index<0) return setStatus('没有可处理的角色回复。',true);
    const target=ctx.chat[index], raw=target.mes, swipe=target.swipe_id;
    await queueManual(() => {
        if (ctx.chat[index]!==target || target.mes!==raw || target.swipe_id!==swipe) return;
        return processMessageAt(ctx,index,{retranslate:true});
    });
}

jQuery(async () => {
    settings = getSettings();

    try {
        const html = await renderExtensionTemplateAsync("third-party/" + MODULE_NAME, 'settings');
        $('#extensions_settings2').append(html);
    } catch (error) {
        console.error(LOG, '加载设置面板失败', error);
    }


    bindSettingInput('#pr_enabled','enabled',{onSave:()=>{if(!settings.enabled) cancelCooldowns();applyMainPromptInjection();}});
    bindSettingInput('#pr_context','contextChars',{number:true});
    bindSettingInput('#pr_glossary','termGlossary');
    bindTranslationParameters();
    document.getElementById('pr_polish_last')?.addEventListener('click', polishLastMessage);
    const ctx = getContext();
    initMemory(ctx);
    watchWriting(ctx);
    const send=document.getElementById('send_but') || document.getElementById('send_textarea');
    if (send && !document.getElementById('pr_quick_last')) {
        const quick=document.createElement('button');
        quick.type='button';
        quick.id='pr_quick_last';
        quick.className='menu_button';
        quick.textContent='译';
        quick.title='处理最后一条角色回复';
        quick.setAttribute('aria-label',quick.title);
        quick.addEventListener('click',async()=>{
            quick.disabled=true;
            try {await polishLastMessage();} finally {quick.disabled=false;}
        });
        const stop=document.createElement('button');
        stop.type='button';
        stop.id='pr_cancel_wait';
        stop.className='menu_button';
        stop.textContent='取消等待'; stop.title='等待 60 秒后自动重试。点击取消';
        stop.hidden=true;
        stop.addEventListener('click',cancelCooldowns);
        send.before(quick,stop);
    }
    ctx.eventSource.on(ctx.eventTypes.MESSAGE_RECEIVED, onMessageReceived);

    ctx.eventSource.on(ctx.eventTypes.GENERATION_AFTER_COMMANDS,(type,opts,dry)=>{
        const active=getContext();
        if(settings.enabled && !dry && !['quiet','impersonate'].includes(type) && active.chat)
            writerByChat.set(active.chat,captureWriter(active));
        applyMainPromptInjection();
    });
    ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,applyMainPromptInjection);
    applyMainPromptInjection();
});
