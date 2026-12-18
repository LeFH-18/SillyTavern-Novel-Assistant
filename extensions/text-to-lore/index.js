import {orderSlider} from './timeline.js';
import {readBundle} from './bundle.js';
import { getContext, renderExtensionTemplateAsync } from '../../../extensions.js';
import { extension_prompt_types } from '../../../../script.js';
import * as tavernOpenAI from '../../../openai.js';
import { loadWorldInfo, newWorldInfoEntryTemplate, updateWorldInfoList } from '../../../world-info.js';
import { analysisParts, organize, readSource, validateDraft, backgroundAfterEdits } from './organize.js';
import { bookStorage, buildIndex, embed, embeddingConfig, embeddingUrl, queryIndex } from './vectors.js';
import { makeWorldBook, publish } from './publish.js';
import { prepareQueue, withQueueLock } from './queue.js';
import { createPoolGenerator, poolEntry } from './api-pool.js';
import { completionText, generateWithBudget } from './completion.js';
import { generationFields, parseGenerationSettings, tavernRequestSettings } from './generation-settings.js';
import { sceneFocus, sideRows, sceneRank, selectEvents, activateRules } from './scene-routing.js';
import { annotateEvents } from './event-cast.js';
import { expansionPrompt, withOriginal, eligibleTimeline, timelineKey, timelineFrom, parseTimeline, formatTimeline, eventId, parseYear, layeredPrompt, undatedBackground, filterHistoricalMessages, filterWorldEntries, yearsIn } from './timeline.js';

const slot = 'text_to_lore_rag';
const folder = 'third-party/text-to-lore';
const timelineSlot = 'text-to-lore-yearly-events';
let timelineView = null, timelineTurn = null, ruleTurn = null;
const el = field => document.getElementById('ttl21_'+field);
const value = field => el(field).value.trim();
const status = message => { globalThis.novelTimelineUI?.notice(message); if (el('status')) el('status').textContent = message; };
let storage, revision = 0, formRevision = 0, draft, job, poolRun, generationReady;
const store = () => {
    if (!storage) {
        const ctx = getContext();
        storage = bookStorage(ctx.extensionSettings,ctx.saveSettingsDebounced);
    }
    return storage;
};

function cardBook(ctx) {
    if (ctx.groupId) return '';
    return ctx.characters?.[ctx.characterId]?.data?.extensions?.[slot] || '';
}

function activeBook(ctx) {
    const manual = ctx.chatMetadata?.[slot];
    return manual === false ? '' : manual || cardBook(ctx);
}

function clearInjection(keepReport = false) {
    revision++;
    timelineTurn = ruleTurn = null;
    if (!keepReport) {
        globalThis.novelTimelineUI?.report("");
        usageSnapshot = null;
        for (const id of ['usage','inspectPrompt']) if (el(id)) el(id).textContent = '';
    }
    const ctx = getContext();
    ctx.setExtensionPrompt(slot,'',extension_prompt_types.NONE,0);
    ctx.setExtensionPrompt(timelineSlot,'',extension_prompt_types.NONE,0);
    if (el('hits')) el('hits').textContent = '';
    if (el('routing')) el('routing').textContent = '';
}

const writingLookupMs = 5000;
const profiles = {
    lean:{history:650,events:3,background:550,hits:1,rules:1},
    balanced:{history:1400,events:6,background:1000,hits:2,rules:1},
    full:{history:3500,events:12,background:2200,hits:4,rules:2},
};
function profileName(ctx) {
    const name = ctx.extensionSettings?.text_to_lore_budget;
    return Object.hasOwn(profiles,name) ? name : 'balanced';
}
let usageSnapshot;
function renderUsage(snapshot) {
    if (snapshot!==usageSnapshot || !el('usage')) return;
    const {history,background,rules} = snapshot;
    el('usage').textContent = '年表及约束 '+history.length+' 字，背景 '+background.length+' 字，共 '+(history.length+background.length)+' 字。'
        +'另有世界书补充候选 '+rules.length+' 条，实际发送由酒馆决定。';
    el('inspectPrompt').textContent = [history,background].filter(Boolean).join('\n\n');
}
async function measurePrompt() {
    const snapshot = usageSnapshot;
    if (!snapshot || !(snapshot.history || snapshot.background)) return;
    const ctx = getContext();
    if (typeof ctx.getTokenCountAsync!=='function') throw Error('此酒馆版本未提供 Token 计数器。');
    const text = [snapshot.history,snapshot.background].filter(Boolean).join('\n\n');
    const count = await ctx.getTokenCountAsync(text,0);
    if (snapshot!==usageSnapshot || text!==[snapshot.history,snapshot.background].filter(Boolean).join('\n\n')) return;
    renderUsage(snapshot);
    el('usage').textContent += ' 年表与背景约 '+count+' Token（酒馆分词器估算）。';
}


async function writingLookup(chat, book, contextSize, onTimeline, limits) {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject)=>{
        timer = setTimeout(()=>{
            const error = Error('检索超过 5 秒');
            reject(error);
            controller.abort(error);
        },writingLookupMs);
    });
    const lookup = async ()=>{
        const index = await store().get(book);
        controller.signal.throwIfAborted();
        if (!index) throw Error('当前浏览器没有这份背景索引');
        const {scene,events,show,roster} = onTimeline(index);
        const focus = sceneFocus(index,scene,chat,roster);
        show(selectEvents(eligibleTimeline(events,scene),focus),[],focus);
        if (!focus.query.trim()) return [];
        const budget = Math.min(limits.background,Math.floor((contextSize||8192)*0.18));
        let pending;
        const embedOnce = (input,config)=>pending ??= storedEmbed(input,config,controller.signal);
        const ranked = await sceneRank(index,events,scene,focus,embedOnce);
        controller.signal.throwIfAborted();
        show(ranked.events,ranked.rules,focus);
        const chunks = (scene ? undatedBackground(index.chunks) : index.chunks).filter(focus.allowed);
        return queryIndex({...index,chunks},focus.query,budget,embedOnce,limits.hits);
    };
    try {
        return await Promise.race([lookup(),deadline]);
    } finally {
        clearTimeout(timer);
    }
}

globalThis.textToLoreRagInterceptor = async (chat, contextSize, abort, type) => {
    let turn;
    try {
        clearInjection(type==='quiet');
        turn = revision;
        const ctx = getContext();
        const chatId = ctx.getCurrentChatId(), book = activeBook(ctx);
        if (!book || !chatId || type === 'quiet') return;
        const limits = profiles[profileName(ctx)];
        const snapshot = usageSnapshot = {history:'',background:'',rules:[]};
        const sameTurn = ctx=>turn===revision && chatId===ctx.getCurrentChatId() && book===activeBook(ctx);
        const readScene = index=>{
            const current = getContext();
            if (!sameTurn(current)) throw Error('聊天已切换');
            const saved = sceneFor(current,book);
            const events = index.events ?? (saved ? timelineFrom(index.chunks).events : []);
            const scene = saved ?? (events.length ? {} : null);
            if (scene) {
                timelineTurn = {book,chatId};
                filterHistoricalMessages(chat,events,scene);
            }
            let expansion;
            try { expansion = expansionPrompt(events,scene); }
            catch (error) {
                if (typeof abort==='function') abort(true);
                throw error;
            }
            const roster = index.roster ?? boundRoster(current,book);
            const show = (selected,rules,focus)=>{
                if (!sameTurn(getContext())) return;
                rules = rules.slice(0,limits.rules);
                snapshot.rules = rules;
                ruleTurn = {book,chatId,rules};
                const budget = Math.min(limits.history,Math.floor((contextSize||8192)*0.20));
                if (scene) {
                    snapshot.history = layeredPrompt(events,scene,selected,budget,limits.events,limits!==profiles.full)+(expansion?'\n\n'+expansion:'');
                    globalThis.novelTimelineUI?.report(snapshot.history);
                    current.setExtensionPrompt(timelineSlot,snapshot.history,extension_prompt_types.IN_PROMPT,0);
                }
                renderUsage(snapshot);
                if (el('routing')) el('routing').textContent = '人物线索：'+(focus.focus.join('、')||'未识别')+' · 地点：'+(focus.location.join('、')||'未指定')+
                    ' · 世界书补充候选：'+(rules.map(r=>r.title).join('、')||'无');
            };
            return {scene,events,show,roster};
        };
        const hits = await writingLookup(chat,book,contextSize,readScene,limits);
        const current = getContext();
        if (!sameTurn(current)) return;
        snapshot.background = hits.length ? '小说背景资料（按当前剧情取用）\n'+hits.join('\n\n') : '';
        renderUsage(snapshot);
        if (hits.length) current.setExtensionPrompt(slot,snapshot.background,
            extension_prompt_types.IN_PROMPT,0);
        if (el('hits')) el('hits').textContent = hits.join('\n\n') || '本轮没有相关背景。';
    } catch (error) {
        if (turn !== undefined && turn !== revision) return;
        const reason = errorMessage(error);
        const notice = reason.includes('扩写') ? reason : '跳过本轮背景检索，继续生成正文。'+reason;
        if (el('hits')) el('hits').textContent = notice;
        status(notice);
    }
};

function errorMessage(error) {
    const message = error?.message || error?.error?.message || error?.error || error?.response;
    return typeof message === 'string' && message.trim() ? message
        : typeof error === 'string' && error.trim() ? error : '接口未提供详细错误。';
}

async function storedEmbed(input, config, signal) {
    const key = await store().keyFor(config.url);
    signal?.throwIfAborted();
    return embed(input,config,key,signal);
}

async function buildWithSettings(entries) {
    if (value('mode') === 'local') return buildIndex(entries,{mode:'local'},status);
    const config = embeddingConfig(value('url'),value('model'));
    const key = value('key') || await store().keyFor(config.url) || '';
    const queue = await prepareQueue(store(),'embedding',{config,entries},()=>entries);
    const db = await buildIndex(entries,config,status,(items,settings)=>embed(items,settings,key),queue);
    await store().saveEmbedding(config,key);
    return db;
}

async function showEmbedding(config, revision) {
    const key = await store().keyFor(config.url);
    if (revision !== formRevision) return;
    el('mode').value = 'embedding';
    el('url').value = embeddingUrl(config.url);
    el('model').value = config.model;
    el('key').value = key || '';
    toggleMode();
}
function checkProject() {
    const name = value('project');
    if (!name || Array.from(name).length>80) throw Error('请填写 1 至 80 字的作品／资料库名称。');
    return name;
}
function toggleMode() { el('remote').hidden = value('mode') === 'local'; }

async function post(path, data) {
    const response = await fetch(path,{method:'POST',headers:getContext().getRequestHeaders(),body:JSON.stringify(data)});
    if (!response.ok) throw Error(path+' 返回 HTTP '+response.status+'。');
    return response;
}

async function createCard({card,world,book,id}) {
    const fileName = 'novel-'+id;
    const response = await post('/api/characters/create',{
        file_name:fileName,ch_name:card.name,description:card.description,world,
        creator_notes:'由小说设定整理扩展从完整设定生成。背景库：'+book,
        first_mes:'',personality:'',scenario:'',mes_example:'',
        extensions:JSON.stringify({[slot]:book}),
    });
    const avatar = (await response.text()).trim();
    if (avatar !== fileName+'.png') throw Error('酒馆未返回预期的角色卡文件名。');
    return avatar;
}

function sceneFor(ctx,book) {
    const scene = ctx.chatMetadata?.[timelineKey];
    return scene?.book===book ? scene : null;
}

function renderYearChecklist(events, year, selected = [], expanding = el('expanding').value) {
    const menu = el('expanding');
    menu.replaceChildren(new Option('普通写作（不加载事件原文）',''));
    for (const event of events.filter(e=>e.year===year && !e.castIssue)) {
        const key = eventId(event);
        menu.add(new Option(event.text.slice(0,90),key,false,key===expanding));
    }
    showOriginal();
    const list = el('sceneCompleted');
    list.replaceChildren();
    for (const event of events.filter(event=>event.year===year)) {
        const label = document.createElement('label');
        label.className = 'checkbox_label';
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = eventId(event);
        input.checked = selected.includes(input.value);
        const people = event.people?.length ? event.people.join('、')+' · ' : '';
        label.append(input,document.createTextNode(people+event.text));
        list.append(label);
        orderSlider(label,events,event,next=>{
            const selected=Array.from(list.querySelectorAll('input:checked'),box=>box.value);
            timelineView.events=next;
            el('yearbook').value=formatTimeline(next);
            renderTimelineSources(next,'savedEventOriginals','savedOriginalText');
            renderYearChecklist(next,year,selected,menu.value);
            el('timelineHint').textContent='顺序已调整，请保存年表和本场进度。';
        });
    }
}

function showOriginal() {
    const key = el('expanding').value;
    const field = el('expansionText');
    field.disabled = !key;
    field.value = timelineView?.sources.get(key) ?? '';
    el('expansionHint').textContent = !key?'':field.value?'将额外发送完整原文，共 '+field.value.length+' 字。':'此事件没有独立原文，请粘贴完整过程。';
}

function editorEvents() {
    return parseTimeline(value('yearbook'),timelineView.events).map(event=>{
        const key = eventId(event);
        return timelineView.sources.has(key) && timelineView.sources.get(key)!==event.original
            ? withOriginal(event,timelineView.sources.get(key)) : event;
    });
}

function renderTimelineSources(events, drawer, output) {
    const originals = events.filter(event=>event.castIssue || (event.original && event.original!==event.text));
    el(drawer).hidden = !originals.length;
    el(output).textContent = originals.map(event=>event.year+'年｜'+event.text
        +(event.castIssue?'\n待核对：'+event.castIssue:'')
        +(event.original?'\n原文：'+event.original:'')).join('\n\n');
}

async function refreshTimeline(ctx,book,loaded) {
    const id = ctx.getCurrentChatId();
    const index = loaded ?? (book ? await store().get(book) : null);
    const current = getContext();
    if (activeBook(current)!==book || current.getCurrentChatId()!==id) return;
    globalThis.novelTimelineUI?.sync();
    const events = index?.events ?? (index ? timelineFrom(index.chunks).events : []);
    timelineView = index ? {book,id,events,savedEvents:events,sources:new Map(events.filter(e=>e.original).map(e=>[eventId(e),e.original]))} : null;
    const scene = sceneFor(current,book);
    el('yearbook').value = formatTimeline(events);
    el('undated').hidden = !index?.undated?.length;
    el('undatedText').textContent = (index?.undated??[]).join('\n\n');
    renderTimelineSources(events,'savedEventOriginals','savedOriginalText');
    el('sceneYear').value = scene?.year ?? '';
    el('sceneCast').value = scene?.cast ?? '';
    el('scenePlace').value = scene?.place ?? '';
    el('yearbook').readOnly = !index || !id;
    el('sceneYear').disabled = !index || !id;
    el('saveScene').disabled = !index || !id;
    el('timelineHint').textContent = index && id
        ? '本聊天绑定「'+book+'」。'+(events.length ? '已有 '+events.length+' 条年表事件。' : '可从「年份 | 事件」开始填写。')
        : '请先打开聊天并绑定背景库。';
    renderYearChecklist(events,parseYear(value('sceneYear')),scene?.completed ?? [],scene?.expanding??'');
}

async function saveScene() {
    const ctx = getContext(), book = activeBook(ctx), id = ctx.getCurrentChatId();
    if (!book || !id || timelineView?.book!==book || timelineView.id!==id) throw Error('请先打开聊天并绑定背景库。');
    const year = parseYear(value('sceneYear'));
    if (value('sceneYear') && year===null) throw Error('当前场景年份须为整数。');
    const cast = value('sceneCast'), place = value('scenePlace');
    const events = editorEvents();
    const expanding = el('expanding').value;
    const removed = (timelineView.savedEvents??timelineView.events).filter(e=>e.original && !events.some(n=>eventId(n)===eventId(e)));
    if (removed.length && !globalThis.confirm('有 '+removed.length+' 条原文因删除或改写年表而失去关联。继续保存将移除这些原文。确定继续？')) return;
    const selected = new Set([...el('sceneCompleted').querySelectorAll('input:checked')].map(input=>input.value));
    const completed = events.filter(event=>event.year===year && selected.has(eventId(event))).map(eventId);
    if (completed.includes(expanding)) throw Error('正在扩写的事件不能同时勾选为已发生。完成后请选择普通写作。');
    expansionPrompt(events,{year,completed,expanding});
    const index = await store().get(book);
    if (!index) throw Error('当前浏览器没有这份背景索引。');
    await store().put(book,{...index,events});
    const current = getContext();
    if (current.getCurrentChatId()!==id || activeBook(current)!==book) throw Error('年表已保存。聊天已切换，请在写作聊天重新设置当前年份。');
    current.chatMetadata[timelineKey] = {book,year,completed,cast,place,expanding};
    await current.saveMetadata();
    clearInjection();
    await refreshTimeline(current,book,{...index,events});
    status('已保存 '+events.length+' 条年表事件。'+(year===null?'尚未设定当前年份。':'当前 '+year+' 年，本年已发生 '+completed.length+' 条。'));
}

const auto = 'a', off = 'o';
async function refreshBinding(loadConfig = false, startup = false) {
    const currentForm = loadConfig ? ++formRevision : formRevision;
    const names = await store().names();
    const ctx = getContext();
    const select = el('binding'), manual = ctx.chatMetadata?.[slot], automatic = cardBook(ctx);
    select.replaceChildren(new Option(automatic?'随角色卡 · '+automatic:'随角色卡',auto),
        new Option('关闭背景检索',off),...names.map(n=>new Option(n,'b:'+n)));
    if (typeof manual === 'string' && manual && !names.includes(manual))
        select.add(new Option(manual+'（当前浏览器缺少索引）','b:'+manual));
    select.value = manual === false ? off : manual ? 'b:'+manual : auto;
    select.disabled = !ctx.getCurrentChatId();

    const book = activeBook(ctx);
    const index = book ? await store().get(book) : null;
    await refreshTimeline(ctx,book,index);
    if (!loadConfig) return;
    if (activeBook(getContext()) !== book || currentForm !== formRevision) return;
    if (index?.config?.mode === 'embedding') await showEmbedding(index.config,currentForm);
    else if (startup) {
        const saved = await store().lastEmbedding();
        if (saved) await showEmbedding(saved,currentForm);
    }
}

async function setBinding(book) {
    const ctx = getContext();
    if (!ctx.getCurrentChatId()) throw Error('请先打开写作聊天。');
    clearInjection();
    if (book === undefined) delete ctx.chatMetadata[slot];
    else ctx.chatMetadata[slot] = book;
    await ctx.saveMetadata();
}

function renderBackground(verified = draft) {
    const background = backgroundAfterEdits(draft,verified);
    el('count').textContent = '向量库背景预览 · '+background.length+' 段';
    el('background').textContent = background.slice(0,12)
        .map(p=>[p.title,p.body].filter(Boolean).join('\n')).join('\n\n')
        +(background.length>12?'\n\n其余 '+(background.length-12)+' 段会一并入库。':'');
}

function updateCardPreview(initial = false) {
    const count = el('cards').childElementCount;
    el('cardCount').textContent = '角色卡预览 · '+count+' 张';
    try { renderBackground(previewDraft()); } catch { if (initial === true) renderBackground(); }
}

function appendCardPreview({name='',description=''} = {}) {
    const row = document.createElement('fieldset');
    const label = document.createElement('legend');
    label.textContent = name || '角色卡';
    const nameInput = document.createElement('input');
    nameInput.className = 'text_pole';
    nameInput.setAttribute('aria-label','角色名称');
    nameInput.placeholder = '角色名称';
    nameInput.value = name;
    nameInput.dataset.cardName = '';
    const content = document.createElement('textarea');
    content.className = 'text_pole';
    content.rows = 4;
    content.setAttribute('aria-label','核心描述（最多 550 字）');
    content.placeholder = '核心描述（最多 550 字）';
    content.value = description;
    content.dataset.cardDescription = '';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'menu_button';
    remove.textContent = '移除此卡';
    nameInput.addEventListener('change',()=>{
        label.textContent = nameInput.value.trim() || '角色卡';
        updateCardPreview();
    });
    content.addEventListener('change',updateCardPreview);
    remove.addEventListener('click',()=>{row.remove();updateCardPreview();});
    row.append(label,nameInput,content,remove);
    el('cards').append(row);
}

function previewDraft() {
    let rules;
    try { rules = JSON.parse(value('rules')); } catch { throw Error('规则预览的 JSON 格式有误。'); }
    const cards = [...el('cards').children].map(row=>({
        name:row.querySelector('[data-card-name]').value,
        description:row.querySelector('[data-card-description]').value,
    }));
    const events = parseTimeline(value('eventDraft'),draft?.events);
    if (events.length && [...cards.map(card=>card.description),...rules.map(rule=>rule?.content)].some(text=>yearsIn(text).length)) {
        throw Error('角色卡或世界书预览中含有带年份的事件。请把这些段落移到年表，以便按时间筛选。');
    }
    return {...validateDraft({cards,rules}),events};
}

function lockPreview(locked) {
    for (const input of el('cards').querySelectorAll('input, textarea')) input.readOnly = locked;
    for (const button of el('cards').querySelectorAll('button')) button.disabled = locked;
    el('addCard').disabled = locked;
    el('rules').readOnly = locked;
    el('eventDraft').readOnly = locked;
}

function readGenerationForm() {
    return parseGenerationSettings(Object.fromEntries(generationFields.map(field=>[field,value('gen_'+field)])));
}

function canOverrideTavernSampling(ctx) {
    return ctx.mainApi === 'openai' && typeof tavernOpenAI.createGenerationParameters === 'function'
        && typeof ctx.ChatCompletionService?.sendRequest === 'function' && typeof ctx.getChatCompletionModel === 'function'
        && typeof ctx.extractMessageFromData === 'function' && !!ctx.chatCompletionSettings;
}

async function generateThroughTavern(ctx, {sampling, ...options}) {
    if (Object.keys(sampling).length && canOverrideTavernSampling(ctx)) {
        const settings = tavernRequestSettings(ctx.chatCompletionSettings,options.responseLength,sampling);
        const messages = [{role:'system',content:options.systemPrompt},{role:'user',content:options.prompt}];
        const {generate_data} = await tavernOpenAI.createGenerationParameters(settings,ctx.getChatCompletionModel(settings),'quiet',messages);
        const data = await ctx.ChatCompletionService.sendRequest(generate_data,false);
        return completionText(data,ctx.extractMessageFromData(data,'openai'));
    }
    if (ctx.mainApi === 'openai' && typeof ctx.generateRawData === 'function' && typeof ctx.extractMessageFromData === 'function') {
        const data = await ctx.generateRawData(options);
        return completionText(data,ctx.extractMessageFromData(data,'openai'));
    }
    return ctx.generateRaw({...options,trimNames:false});
}

async function runModelJob(task) {
    const ctx = getContext();
    const apis = await store().getChatPool() || [];
    await generationReady;
    const generation = readGenerationForm();
    await store().saveGenerationSettings(generation);
    el('genHint').textContent = apis.length || canOverrideTavernSampling(ctx) ? ''
        : '当前酒馆连接仅应用此处的 token 设置，其余参数使用酒馆预设。';
    if (!apis.length && typeof ctx.generateRaw !== 'function') throw Error('当前酒馆版本缺少整理所需的生成接口。');
    const controller = apis.length ? new AbortController() : null;
    poolRun = controller;
    el('poolPause').hidden = !controller;
    const generate = controller
        ? createPoolGenerator(apis,{signal:controller.signal,progress:message=>{el('poolStatus').textContent = message;}})
        : async options=>{
            try {
                return await generateThroughTavern(ctx,options);
            } catch (error) {
                if (error?.status === 404 || /\b(?:404|not found|model_not_found)\b/i.test(errorMessage(error))) {
                    const hint = ctx.chatCompletionSettings?.chat_completion_source === 'custom'
                        ? ' 自定义 OpenAI 请填写服务商的基础地址（例如 https://服务地址/v1），酒馆会拼接 /chat/completions。'
                        : '';
                    throw Error('酒馆当前连接返回未找到。请检查生成接口和模型 ID。'+hint);
                }
                throw error;
            }
        };
    try {
        const request = async options=>{
            try {
                return await generateWithBudget(generate,options,status,generation);
            } catch (error) {
                throw Error('整理已暂停，已保存的步骤可继续处理。'+errorMessage(error));
            }
        };
        const progress = message=>{
            controller?.signal.throwIfAborted();
            status(message);
        };
        return await task(request,progress);
    } finally {
        poolRun = null;
        el('poolPause').hidden = true;
        el('poolStatus').textContent = '';
    }
}

async function enrichYearbook() {
    const ctx = getContext(), book = activeBook(ctx), id = ctx.getCurrentChatId();
    if (!book || !id || timelineView?.book!==book || timelineView.id!==id) throw Error('请先打开聊天并绑定背景库。');
    const editor = value('yearbook');
    const events = editorEvents();
    if (!events.length) throw Error('请先填写或导入年表事件。');
    const queue = await prepareQueue(store(),'timeline-cast',{book,events},()=>events);
    const names = (ctx.characters ?? []).filter(card=>card.data?.extensions?.[slot]===book)
        .map(card=>card.data?.name || card.name).filter(Boolean);
    const result = await runModelJob((generate,progress)=>annotateEvents(queue.parts,{generate,progress,step:queue.step,names}));
    const current = getContext();
    if (current.getCurrentChatId()!==id || activeBook(current)!==book || value('yearbook')!==editor) {
        throw Error('年表或聊天已切换。已保存本次提取缓存，可返回后继续。');
    }
    const selected = [...el('sceneCompleted').querySelectorAll('input:checked')].map(input=>input.value);
    timelineView.events = result;
    timelineView.sources = new Map(result.filter(e=>e.original).map(e=>[eventId(e),e.original]));
    el('yearbook').value = formatTimeline(result);
    renderTimelineSources(result,'savedEventOriginals','savedOriginalText');
    renderYearChecklist(result,parseYear(value('sceneYear')),selected);
    const issues = result.filter(e=>e.castIssue).length;
    status('年表预览已更新。'+(issues?'有 '+issues+' 条主语待核对，暂不注入。':'')+'核对后请点「保存年表和本场进度」。');
}

async function analyze(resume = false) {
    const previous = resume ? await store().queueInfo('analysis') : null;
    if (resume && !previous) throw Error('还没有可继续的切片缓存。');
    if (previous) {
        el('project').value = previous.metadata.project;
        el('source').value = previous.metadata.source;
        el('protagonist').value = previous.metadata.preferred;
    }
    const project = checkProject();
    const source = value('source'), preferred = value('protagonist');
    const metadata = {source,preferred,project};
    const queue = await prepareQueue(store(),'analysis',metadata,()=>{
        const parts = analysisParts(source);
        if (!parts.length) throw Error('没有可整理的设定。');
        return parts;
    },{restart:!resume});
    status('已缓存 '+queue.parts.length+' 个设定切片');
    el('resume').hidden = false;
    const next = await runModelJob(async (generate,progress)=>{
        const organized = await organize(source,preferred,generate,progress,queue);
        organized.events = await annotateEvents(organized.events,{
            generate,progress,step:queue.step,parts:queue.parts,names:organized.cards.map(card=>card.name),
        });
        return organized;
    });
    showDraft({...next,source,preferred,project});
}

function showDraft(next) {
    draft = next;
    job = null;
    el('cards').replaceChildren();
    for (const card of draft.cards) appendCardPreview(card);
    el('rules').value = JSON.stringify(draft.rules.map(({sourceId,...rule})=>rule),null,2);
    el('eventDraft').value = formatTimeline(draft.events);
    renderTimelineSources(draft.events,'eventOriginals','originalText');
    const pendingEvents = draft.pendingEvents ?? [];
    const inferredYears = draft.inferredYears || 0;
    const contextual = draft.contextualYears ?? [];
    el('yearEvidence').hidden = !contextual.length;
    el('yearEvidenceText').textContent = contextual.map(event=>event.year+'年｜'+event.text+'\n'+event.basis).join('\n\n');
    el('inferenceNote').textContent = (inferredYears ? '已推算 '+inferredYears+' 条'+(draft.relativeYears?'故事纪年':'年份')+'事件。请核对后写入。' : '')
        +(pendingEvents.length ? ' 有 '+pendingEvents.length+' 条年份待确认。' : '');
    el('pendingEvents').hidden = !pendingEvents.length;
    if (pendingEvents.length) el('pendingEvents').open = true;
    el('pendingEventText').textContent = pendingEvents.map(event=>'第 '+(event.sourceId+1)+' 片 · '+event.reason+'\n'+event.text).join('\n\n');
    const pending = draft.pendingRules ?? [];
    const parts = new Map(draft.routing.parts.map(part=>[part.id,part]));
    el('pendingRules').hidden = !pending.length;
    if (pending.length) el('pendingRules').open = true;
    el('pendingRuleCount').textContent = '待核对规则 · '+pending.length+' 条';
    el('pendingRuleText').textContent = pending.map(rule=>{
        const part = parts.get(rule.sourceId);
        return '第 '+(rule.sourceId+1)+' 片 · '+rule.title+'\n模型给出：'+(rule.quote || '无引文')+'\n本段原文：\n'+(part?.body || '');
    }).join('\n\n');
    el('preview').hidden = false;
    el('publish').textContent = '写入角色卡、世界书和向量库';
    lockPreview(false);
    updateCardPreview(true);
    status('整理完成。已识别 '+draft.cards.length+' 张角色卡。'+(draft.events.some(e=>e.castIssue)?'有主语待核对，请查看年表摘要与原文对照。':'')+
        (pending.length ? '有 '+pending.length+' 条规则需核对，原文已保留在背景预览。' : '请核对预览后再写入酒馆。'));
}

async function publishDraft() {
    if (!draft) throw Error('请先整理完整设定。');
    if (!job) {
        const project = checkProject();
        if (draft.source !== value('source') || draft.preferred !== value('protagonist') || draft.project !== project)
            throw Error('来源或作品已变更，请重新识别。');
        const verified = previewDraft();
        lockPreview(true);
        let index;
        try {
            index = await buildWithSettings(backgroundAfterEdits(draft,verified));
            index.events = verified.events;
            index.undated = draft.undated??[];
        } catch (error) {
            lockPreview(false);
            throw error;
        }
        const id = Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
        const suffix = id.slice(0,12);
        const world = '小说规则-'+id;
        const worldData = {name:project+' · 关键规则',...makeWorldBook(verified.rules,newWorldInfoEntryTemplate)};
        index.world = world;
        const parts = new Map(draft.routing.parts.map(part=>[part.id,part.scope]));
        index.ruleScopes = draft.rules.map(rule=>({body:rule.content,scope:parts.get(rule.sourceId)})).filter(r=>r.scope);
        index.roster = verified.cards.map(({name})=>draft.roster?.find(r=>r.name===name)??{name,aliases:[]});
        try { index.side = await buildSide(index,world,worldData); }
        catch (error) { lockPreview(false); throw error; }
        job = {id,index,cards:verified.cards,book:project+' · 背景 '+suffix,world,worldData};
    }
    try {
        await publish(job,{
            saveIndex:(name,index)=>store().put(name,index),
            saveWorld:async (name,data)=>{ await post('/api/worldinfo/edit',{name,data}); },
            createCard,
        },status);
    } catch(error) {
        const saved = [job.indexWritten && '向量库',job.worldWritten && '世界书',
            job.avatars?.length && job.avatars.length+' 张角色卡'].filter(Boolean);
        el('publish').textContent = '继续写入本次整理';
        throw Error('写入中断。'+(saved.length?'已保存 '+saved.join('、')+'。':'')+'可以继续写入。'+error.message);
    }
    el('publish').textContent = '已写入';
    el('publish').disabled = true;
    status('已生成 '+job.cards.length+' 张角色卡、规则世界书和 '+job.index.chunks.length+' 个背景切片。'
        +(job.cards.length ? '可在角色列表打开新角色卡写作。' : '可在现有聊天手动绑定背景库。'));
    try {
        await updateWorldInfoList();
        await getContext().getCharacters();
        await refreshBinding();
    } catch (error) {
        status('已写入全部资料。列表刷新失败，请刷新酒馆页面后查看。');
    }
}

function boundRoster(ctx,book) {
    return (ctx.characters??[]).filter(c=>c?.data?.extensions?.[slot]===book)
        .map(c=>({name:c.data.name||c.name,aliases:[]})).filter(c=>c.name);
}

async function buildSide(index,world,data) {
    const rows = sideRows(index.events??[],world,data,index.ruleScopes);
    const config = index.config;
    const queue = config.mode==='local' ? null : await prepareQueue(store(),'scene-index',{config,rows},()=>rows);
    return buildIndex(rows,config,status,storedEmbed,queue);
}

async function refreshSceneIndex() {
    const ctx = getContext(), book = activeBook(ctx);
    if (!book) throw Error('请先绑定背景库。');
    const index = await store().get(book);
    if (!index) throw Error('当前浏览器没有这份背景索引。');
    if (value('yearbook')!==formatTimeline(index.events??[]).trim()) throw Error('请先保存年表和本场进度。');
    const linked = (ctx.characters??[]).find(c=>c?.data?.extensions?.[slot]===book && c.data.extensions.world);
    const world = index.world || linked?.data.extensions.world;
    const data = world ? await loadWorldInfo(world) : null;
    if (world && !data?.entries) throw Error('读取绑定的世界书失败，已保留原索引。');
    const side = await buildSide(index,world,data);
    await store().put(book,{...index,side,world,roster:index.roster??boundRoster(ctx,book)});
    clearInjection();
    status('已更新「'+book+'」的年表和场景检索，共 '+side.chunks.length+' 条。'+(world?'':'没有关联的规则世界书。'));
}

async function vectorOnly() {
    const name = checkProject(), chatId = getContext().getCurrentChatId();
    if (await store().get(name) && !globalThis.confirm('用当前设定更新同名资料库？')) return;
    const entries = readSource(value('source'));
    if (!entries.length) throw Error('没有可入库的正文。');
    const {events,background} = timelineFrom(entries);
    const db = await buildWithSettings(background);
    db.events = events;
    db.side = await buildSide(db);
    await store().put(name,db);
    if (chatId && chatId === getContext().getCurrentChatId()) await setBinding(name);
    await refreshBinding();
    status('已保存「'+name+'」和 '+db.chunks.length+' 个切片。');
}

async function renderApiPool() {
    const entries = await store().getChatPool() || [];
    const list = el('poolList');
    list.replaceChildren();
    entries.forEach(({url,model},index)=>{
        const li = document.createElement('li');
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'menu_button';
        remove.textContent = '移除';
        remove.addEventListener('click',async ()=>{
            try {
                await withQueueLock(store().scope,async ()=>{
                    const current = await store().getChatPool() || [];
                    if (JSON.stringify(current) !== JSON.stringify(entries)) throw Error('API 池已变更，请重新选择。');
                    await store().saveChatPool(current.filter((_,i)=>i!==index));
                });
            } catch (error) { status(errorMessage(error)); }
            await renderApiPool().catch(error=>status(errorMessage(error)));
        });
        li.append(document.createTextNode(model+' · '+url+' '),remove);
        list.append(li);
    });
    el('poolHint').textContent = entries.length ? '设定整理将使用池中的 '+entries.length+' 个接口。' : 'API 池为空，设定整理使用酒馆当前连接。';
}

function wirePanel() {
    let busy = false;
    const buttons = ['bundle','analyze','resume','publish','build','test','auth','forget','poolAdd','genSave','enrichYearbook','refreshSceneIndex'];
    const on = (field,event,fn) => el(field).addEventListener(event,async ()=>{
        try { await fn(); } catch(error) { status(errorMessage(error)); }
    });
    const run = fn => async () => {
        if (busy) return;
        busy = true;
        for (const b of buttons) el(b).disabled = true;
        try { await fn(); } finally {
            busy = false;
            for (const b of buttons) el(b).disabled = b === 'publish' && !!job?.complete;
        }
    };
    const queued = task => run(()=>withQueueLock(store().scope,task));
    let formEdited = false;
    for (const field of generationFields) on('gen_'+field,'input',()=>{formEdited = true;});
    generationReady = store().getGenerationSettings().then(saved=>{
        if (saved && !formEdited) for (const field of generationFields) el('gen_'+field).value = saved[field] ?? '';
    }).catch(e=>status(errorMessage(e)));
    on('genSave','click',run(async ()=>{
        await generationReady;
        await store().saveGenerationSettings(readGenerationForm());
        status('已保存设定整理参数。');
    }));

    on('poolAdd','click',queued(async ()=>{
        const entry = poolEntry(value('poolUrl'),value('poolModel'),value('poolKey'));
        const entries = await store().getChatPool() || [];
        if (entries.some(api=>api.url===entry.url && api.model===entry.model && api.key===entry.key))
            throw Error('这个接口、模型和密钥已在池中。');
        await store().saveChatPool([...entries,entry]);
        el('poolKey').value = '';
        await renderApiPool();
    }));
    on('poolPause','click',()=>poolRun?.abort(Error('已手动暂停。')));
    on('bundle','change',run(async ()=>{
        const file=el('bundle').files[0];
        el('bundle').value='';
        if(!file) return;
        if(file.size>32*1024*1024) throw Error('资料包不能超过 32 MB。');
        const next=readBundle(await file.text());
        if((draft||value('source'))&&!confirm('替换当前预览和来源？已写入的资料会保留，未完成的写入进度将丢失。')) return;
        for(const field of ['project','source']) el(field).value=next[field];
        el('protagonist').value=next.preferred;
        ++formRevision;
        el('mode').value='local';
        toggleMode();
        showDraft(next);
        status('已导入预览：'+next.cards.length+' 张人物卡、'+next.rules.length+' 条世界书、'+next.importedBackground.length+' 段背景、'+next.events.length+' 条年表。默认本地生成向量，核对后点击写入。');
    }));
    on('analyze','click',queued(analyze));
    on('resume','click',queued(()=>analyze(true)));
    on('publish','click',queued(publishDraft));
    on('build','click',queued(vectorOnly));
    on('file','change',async ()=>{
        const file = el('file').files[0];
        if (file) {
            if (!value('project')) el('project').value = file.name.replace(/\.[^.]+$/,'');
            el('source').value = await file.text();
        }
    });
    on('mode','change',()=>{ formRevision++; toggleMode(); });
    on('model','input',()=>{ formRevision++; });
    on('key','input',()=>{ formRevision++; });
    on('url','input',()=>{ formRevision++; el('key').value = ''; });
    on('url','change',async ()=>{
        let url;
        try { url = embeddingUrl(value('url')); } catch { return; }
        const currentForm = formRevision;
        const key = await store().keyFor(url);
        if (currentForm === formRevision) el('key').value = key || '';
    });
    on('auth','click',run(async ()=>{
        const config = embeddingConfig(value('url'),value('model'));
        await store().saveEmbedding(config,value('key') || await store().keyFor(config.url));
        status('已保存 Embedding 配置，下次启动会自动恢复。');
    }));
    on('forget','click',run(async ()=>{
        const url = embeddingUrl(value('url'));
        const currentForm = ++formRevision;
        await store().forgetKey(url);
        if (currentForm === formRevision) el('key').value = '';
        status('已清除该接口保存的密钥。');
    }));
    on('binding','change',async ()=>{
        const selected = value('binding');
        await setBinding(selected === auto ? undefined : selected === off ? false : selected.slice(2));
        await refreshBinding(true);
    });
    on('test','click',run(async ()=>{
        const name = activeBook(getContext()) || job?.book || value('project');
        const db = await store().get(name);
        if (!db) throw Error('请先建库或选择背景库。');
        const scene = sceneFor(getContext(),name);
        const focus = sceneFocus(db,scene,[{mes:value('query')}],db.roster??boundRoster(getContext(),name));
        const visible = {...db,chunks:(db.events?.length || scene ? undatedBackground(db.chunks) : db.chunks).filter(focus.allowed)};
        el('hits').textContent = (await queryIndex(visible,focus.query,2200,storedEmbed)).join('\n\n') || '没有相关背景。';
    }));
    on('refreshSceneIndex','click',queued(refreshSceneIndex));
    on('saveScene','click',queued(saveScene));
    on('enrichYearbook','click',queued(enrichYearbook));
    const updateYear = ()=>{
        const selected = [...el('sceneCompleted').querySelectorAll('input:checked')].map(input=>input.value);
        renderYearChecklist(parseTimeline(value('yearbook'),timelineView?.events ?? []),parseYear(value('sceneYear')),selected);
    };
    on('expanding','change',showOriginal);
    on('expansionText','input',()=>{
        const key = el('expanding').value;
        if (key && timelineView) timelineView.sources.set(key,el('expansionText').value);
        el('expansionHint').textContent = '待保存原文 '+value('expansionText').length+' 字。';
    });
    on('sceneYear','change',updateYear);
    on('yearbook','change',updateYear);
    on('addCard','click',()=>{appendCardPreview();updateCardPreview();});
    on('rules','change',updateCardPreview);
    const ctx = getContext();
    el('budget').value = profileName(ctx);
    on('budget','change',()=>{
        const current = getContext();
        current.extensionSettings.text_to_lore_budget = value('budget');
        current.saveSettingsDebounced();
        status('检索用量设置已保存，下次写作生效。');
    });
    on('measure','click',measurePrompt);
    const entriesLoaded = ctx.eventTypes.WORLDINFO_ENTRIES_LOADED;
    if (entriesLoaded) ctx.eventSource.on(entriesLoaded,sources=>{
        const current = getContext(), book = activeBook(current), chatId = current.getCurrentChatId();
        if (!book || !chatId) return;
        const scene = sceneFor(current,book);
        if (scene || (timelineTurn?.book===book && timelineTurn.chatId===chatId)) filterWorldEntries(sources,scene);
        if (ruleTurn?.book===book && ruleTurn.chatId===chatId) {
            activateRules(sources,ruleTurn.rules);
            ruleTurn = null;
        }
    });
    ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,()=>{
        clearInjection();
        refreshBinding(true).catch(e=>status(e.message));
    });
    refreshBinding(true,true).catch(e=>status(e.message));
    renderApiPool().catch(e=>status(errorMessage(e)));
    store().queueInfo('analysis').then(batch=>{ if (batch) el('resume').hidden = false; }).catch(e=>status(e.message));
}

jQuery(async ()=>{
    try {
        const html = await renderExtensionTemplateAsync(folder,'settings');
        $('#extensions_settings2').append(html);
        globalThis.novelTimelineBinding = ()=>activeBook(getContext());
        wirePanel();
        globalThis.novelTimelineUI?.sync();
    } catch(error) { console.error('[小说设定整理]',error); }
});
