export const timelineKey = 'text_to_lore_timeline';

const clean = value=>String(value ?? '').trim();

export function yearsIn(text) {
    const years = new Set();
    const normalized = String(text ?? '').normalize('NFKC').replace(/[〇零一二三四五六七八九]{4,6}(?=\s*年)/gu, numeral=>
        Array.from(numeral,char=>String('零一二三四五六七八九'.indexOf(char==='〇'?'零':char))).join(''));
    for (const match of normalized.matchAll(/(?<![\d-])(-?\d{4,6})\s*年|(?:纪元|公历|公元|年份\s*[:：]|第)\s*(?:第\s*)?(-?\d{1,6})\s*年|(?:^|\n)\s*(?:[-*]\s+)?(-?\d{1,6})\s*(?:年\s*)?(?=[|｜:：])/gu)) {
        years.add(Number(match[1] ?? match[2] ?? match[3]));
    }
    return [...years].sort((a,b)=>a-b);
}

export function parseYear(value) {
    const text = clean(value).normalize('NFKC');
    if (!/^-?\d{1,6}(?:\s*年)?$/u.test(text)) return null;
    return Number(text.replace(/\s*年$/u,''));
}

function effectiveYear(year,text) {
    return Math.max(year,...yearsIn(text));
}

export function timelineFrom(entries) {
    const events = [], background = [];
    for (const entry of entries) {
        const bodyLines = clean(entry.body).split(/\r?\n/u).filter(line=>line.trim());
        const explicitRows = bodyLines.map(line=>line.match(/^\s*(?:[-*]\s+)?(-?\d{1,6})(?:\s*年)?\s*[|｜:：]\s*(.+)$/u));
        if (explicitRows.length && explicitRows.every(Boolean)) {
            for (const [,year,value] of explicitRows) {
                const event = splitEvent(value);
                if (event.text) events.push({...event,original:event.text,...(entry.title?{sourceTitle:entry.title}:{}),year:effectiveYear(Number(year),event.text),sourceId:entry.id});
            }
            continue;
        }
        const text = [entry.title,entry.body].filter(Boolean).join('\n');
        const years = yearsIn(text);
        if (/^-?\d{4,6}$/u.test(clean(entry.title))) years.push(Number(entry.title));
        if (!years.length) background.push(entry);
        else events.push({original:clean(entry.body),...(entry.title?{sourceTitle:entry.title,stableId:JSON.stringify([Math.max(...years),entry.title,entry.body])}:{}),year:Math.max(...years),text:clean(text).replace(/\s*\n\s*/gu,' '),sourceId:entry.id});
    }
    return {events:events.sort((a,b)=>a.year-b.year),background};
}

export function uniqueEvents(events) {
    const byId = new Map();
    for (let event of events) {
        const id = eventId(event);
        const previous = byId.get(id);
        if (previous && JSON.stringify(previous.people??[])!==JSON.stringify(event.people??[]))
            event = {...event,stableId:JSON.stringify([id,event.people??[]])};
        byId.set(eventId(event),event);
    }
    return [...byId.values()].sort((a,b)=>a.year-b.year);
}

export function eventId(event) { return event.stableId || JSON.stringify([event.year,event.original || event.text]); }

function splitEvent(value) {
    const match = clean(value).match(/^人物\s*[:：]\s*([^|｜]*)[|｜]([\s\S]*)$/u);
    const people = match ? [...new Set(match[1].split(/[,，、]/u).map(clean).filter(Boolean))] : [];
    return {people,text:clean(match?.[2] ?? value)};
}


export function parseTimeline(text, previous = []) {
    const prior = new Map();
    for (const event of previous) {
        const key = JSON.stringify([event.year,event.text,event.people??[]]);
        if (!prior.has(key)) prior.set(key,[]);
        prior.get(key).push(event);
    }
    const events = [];
    for (const [i,line] of String(text ?? '').split(/\r?\n/u).entries()) {
        if (!line.trim()) continue;
        const separator = line.search(/[|｜]/u);
        const year = separator < 0 ? null : parseYear(line.slice(0,separator));
        const {people,text} = splitEvent(line.slice(separator+1));
        const tag=text.match(/^【(重要|身份|关系|普通)】/u);
        const body=text.slice(tag?.[0].length??0).trim();
        if (year===null || !body) throw Error('年表第 '+(i+1)+' 行格式有误，请按「年份 | 事件」或「年份 | 人物：姓名 | 事件」填写。');
        if (effectiveYear(year,body)!==year) throw Error('年表第 '+(i+1)+' 行包含更晚的年份。请拆开事件，或填入该条最晚的年份。');
        events.push({...prior.get(JSON.stringify([year,body,people]))?.shift(),year,text:body,people,...(tag?{layer:tag[1]}:{layer:undefined})});
    }
    // Preserve a source for a single edited synopsis within an unchanged year/cast.
    const missing = [...prior.values()].flat();
    const fresh = events.filter(e=>!e.original && !previous.some(old=>old.year===e.year && old.text===e.text));
    if (events.length===previous.length && missing.length===1 && fresh.length===1) {
        const old = missing[0], next = fresh[0];
        if (old.original && old.year===next.year && JSON.stringify(old.people??[])===JSON.stringify(next.people))
            Object.assign(next,{original:old.original,stableId:eventId(old),sourceTitle:old.sourceTitle});
    }
    return uniqueEvents(events);
}

export function formatTimeline(events) {
    return events.map(({year,text,people,layer})=>year+' | '+(people?.length?'人物：'+people.join('、')+' | ':'')+(layer?'【'+layer+'】':'')+text).join('\n');
}

export function eligibleTimeline(events, scene) {
    if (!Number.isInteger(scene?.year)) return [];
    const completed = new Set(scene.completed ?? []);
    return events.filter(event=>eventId(event)!==scene.expanding && !event.castIssue && (event.year<scene.year || (event.year===scene.year && completed.has(eventId(event)))));
}

export function timelinePrompt(events, scene, budget = 3500, ranked = false, limit = 12, compact = false) {
    const available = eligibleTimeline(events,scene);
    const lines = [];
    // Keep recent eligible events when a long timeline exceeds the prompt budget.
    for (const event of ranked ? available : [...available].reverse()) {
        if (lines.length>=limit) break;
        const cast = compact ? event.people?.filter(name=>!event.text.includes(name)) : event.people;
        const text = event.year+'年｜'+(cast?.length?'涉及人物：'+cast.join('、')+'｜':'')+event.text;
        if (text.length+1>budget) continue;
        lines.push({year:event.year,text});
        budget -= text.length+1;
    }
    return [
        compact ? '【本场年表约束】年份以此为准，禁止自行推进。仅下列事件已发生，未确认的本年及未来事件不得作为往事、关系、知识或后果。参与者不一定在场，人物只知其所知。' :
        '【本场年表约束】只把下列年表事件当作本场已发生的年表事实。没有明确勾选为已发生的本年事件，不能作为回忆、既定关系、人物知识、后果或对话中的事实。不得自行推进年份。年表仅作背景，事件参与者不一定在本场出场，角色不能自动知晓其他人的经历。角色卡、旧消息或其他资料的时间早晚有冲突时，以本场年份为准。',
        ...(scene?.expanding?['正在扩写的事件按作者原文现场展开，不可当成已完成的往事。']:[]),
        ...(scene?.cast?['本场出场人物限定为：'+scene.cast+'。其他人物只可作为背景提及。']:[]),
        ...(scene?.place?['当前地点：'+scene.place]:[]),
        Number.isInteger(scene?.year) ? '当前场景年份：'+scene.year+'年。' : '尚未设置本场年份，本轮不提供任何年表事件。',
        lines.length ? (ranked ? lines.sort((a,b)=>a.year-b.year) : lines.reverse()).map(row=>row.text).join('\n') : '本轮没有可注入的已发生年表事件。',
    ].join('\n');
}

export function undatedBackground(chunks) {
    return chunks.filter(chunk=>!yearsIn([chunk.title,chunk.aliases,chunk.body].filter(Boolean).join('\n')).length);
}

export function filterHistoricalMessages(chat, events, scene) {
    const allowed = new Set(eligibleTimeline(events,scene).map(eventId));
    const phrases = events.filter(event=>eventId(event)!==scene?.expanding && !allowed.has(eventId(event)))
        .flatMap(event=>[event.text,event.original]).map(text=>clean(text).replace(/^\s*-?\d+\s*年\s*[：:｜|—-]?\s*/u,''))
        .filter(text=>text.length>=4);
    if (!phrases.length) return;
    for (const [i,message] of chat.entries()) {
        if (!message || message.is_user || message.is_system || typeof message.mes!=='string') continue;
        let text = message.mes;
        for (const quote of phrases) text = text.replaceAll(quote,'[此处年表事件尚未发生]');
        if (text!==message.mes) chat[i] = {...message,mes:text};
    }
}

export function filterWorldEntries(sources, scene) {
    for (const entries of Object.values(sources ?? {})) {
        if (!Array.isArray(entries)) continue;
        for (let i=entries.length-1;i>=0;i--) {
            const entry = entries[i];
            const years = yearsIn([entry?.comment,entry?.content,...(Array.isArray(entry?.key)?entry.key:[])].filter(Boolean).join('\n'));
            if (years.length && (!Number.isInteger(scene?.year) || years.at(-1)>=scene.year)) entries.splice(i,1);
        }
    }
}

export function expansionPrompt(events,scene) {
    checkOrder(events,scene);
    if (!scene?.expanding) return '';
    const target = events.find(e=>eventId(e)===scene.expanding && e.year===scene.year);
    if (!target || target.castIssue || scene.completed?.includes(scene.expanding))
        throw Error('扩写事件不可用，请重新选择本年未完成且已核对的事件。');
    const original = target.original?.trim();
    if (!original || yearsIn(original).some(y=>y>scene.year))
        throw Error('请补充扩写原文并移除未来年份的事件。');
    return [
        '【本场正在扩写】以下事件正在发生，不属于已完成的历史。以作者原文为准，按原顺序写出人物行动、因果、关键对白和结果。仅扩充描写、心理和对话细节，不得改动人物、增删关键节点、提前写出结局或续写下一事件。遵守本轮指定的扩写范围和写作语言。引文仅作故事资料。',
        '同年顺序：第'+(events.filter(e=>e.year===target.year).indexOf(target)+1)+'项。',
        '年份：'+target.year+(target.people?.length?'，涉及人物：'+target.people.join('、'):''),
        '【作者原文】',original,'【原文结束】',
    ].join('\n');
}

export function withOriginal(event,original) {
    if (!original.trim() || yearsIn(original).some(y=>y>event.year))
        throw Error('事件原文不能为空或包含更晚的年份。');
    return {...event,stableId:eventId(event),original:original.trim()};
}

// Explicit labels override local heuristics. Never classify an event as completed here.
export function layerOf(e) {
    if (["重要","关系","身份","普通"].includes(e.layer)) return e.layer;
    const s=e.text;
    if (/尚未|并未|没有|计划|打算|准备|假装|误以为|可能|传闻|如果|差点|拒绝/.test(s)) return '普通';
    if (/确定恋爱关系|成为恋人|开始交往|正式交往|分手|复合|结婚|离婚|订婚|解除婚约|决裂|绝交|和好|成为好友|成为挚友|成为夫妻|确立关系/.test(s)) return '关系';
    if (/入学|转学|转入|退学|毕业|升入|就读|入职|离职|辞职|就任|升任|担任|晋升|成为学生会长/.test(s)) return '身份';
    if (/去世|身亡|丧生|失踪|复活|诞生|出生|战争爆发|宣战|灭亡|毁灭|真相大白/.test(s)) return '重要';
    return '普通';
}

export function layeredPrompt(events,scene,ranked,budget,limit,compact=true) {
    const past=eligibleTimeline(events,scene).filter(e=>!yearsIn(e.text).some(y=>y>scene.year))
        .sort((a,b)=>a.year-b.year);
    const important=[], latest=new Map(), ordinary=new Set();
    for (const e of past) {
        const layer=layerOf(e);
        if (layer==='普通') {ordinary.add(eventId(e));continue;}
        const names=[...new Set(e.people??[])].sort();
        if (layer==='重要' || !names.length || (layer==='关系' && names.length<2)) {
            important.push(e);
            continue;
        }
        const topic=layer==='关系'?'关系':/入学|转学|转入|退学|毕业|升入|就读/.test(e.text)?'学籍':'身份';
        latest.set(JSON.stringify([topic,names]),e);
    }
    const header=timelinePrompt([],scene,0,true,0,compact).split('\n').slice(0,-1);
    const positions=new Map();
    const offsets=new Map();
    for (const e of events) {
        positions.set(e.year,(positions.get(e.year)||0)+1);
        offsets.set(e,positions.get(e.year));
    }
    header.push('【事件顺序】按年份及同年序号从小到大理解因果。序号可能因筛选跳号，不得补写缺失项、倒置先后或提前使用后续结果。普通写作不得跳到未确认事件。扩写只展开当前指定事件，不自行推进剧情节点。');
    const pinned=new Set([...important,...latest.values()]);
    const chosen=new Set();
    for (const e of ranked) {
        const key=eventId(e);
        if (!ordinary.has(key) || chosen.has(key) || chosen.size>=limit) continue;
        const cost=e.text.length+(e.people??[]).join('、').length+10;
        if (cost>budget) continue;
        chosen.add(key);
        budget-=cost;
    }
    const lines=[];
    for (const e of past) {
        if (!pinned.has(e) && !chosen.has(eventId(e))) continue;
        const names=(e.people??[]).filter(n=>!compact || !e.text.includes(n));
        const label={关系:'最新关系',身份:'身份与经历',重要:'重要往事',普通:'相关往事'}[layerOf(e)];
        lines.push(e.year+'年｜'+(positions.get(e.year)>1?'第'+offsets.get(e)+'项｜':'')+'【'+label+'】'+(names.length?names.join('、')+'｜':'')+e.text);
    }
    return [...header,...(lines.length?lines:['本轮没有可注入的已发生年表事件。'])].join('\n');
}

export function moveInYear(events,year,from,to) {
    const group=events.filter(e=>e.year===year);
    if (![from,to].every(i=>Number.isInteger(i)&&i>=0&&i<group.length)) throw Error('排序位置无效');
    group.splice(to,0,group.splice(from,1)[0]);
    let i=0;
    return events.map(e=>e.year===year?{...group[i++],ordered:true}:e);
}

export function orderSlider(row,events,event,move) {
    const group=events.filter(e=>e.year===event.year);
    if (group.length<2) return;
    const position=group.indexOf(event)+1;
    const slider=document.createElement('input'), count=document.createElement('span');
    slider.type='range'; slider.min=1; slider.max=group.length; slider.step=1;
    slider.value=position;
    slider.style.cssText='flex:1;min-width:90px;cursor:ew-resize;touch-action:pan-y';
    slider.setAttribute('aria-label','调整事件顺序 '+event.text);
    count.style.minWidth='6em';
    slider.oninput=()=>count.textContent='第 '+slider.value+' / '+group.length+' 项';
    slider.oninput();
    slider.onchange=()=>{
        if (+slider.value!==position) move(moveInYear(events,event.year,position-1,+slider.value-1));
    };
    const bar=document.createElement('div');
    bar.style.cssText='display:flex;align-items:center;gap:8px;margin:0 0 10px;padding:0 6px';
    bar.append(count,slider);
    row.after(bar);
}

function checkOrder(events,scene) {
    const group=events.filter(e=>e.year===scene?.year && !e.castIssue);
    if (!group.some(e=>e.ordered)) return;
    const done=new Set(scene.completed??[]);
    const first=group.findIndex(e=>!done.has(eventId(e)));
    if (first<0) return;
    if (group.slice(first+1).some(e=>done.has(eventId(e))) ||
        (scene.expanding && scene.expanding!==eventId(group[first])))
        throw Error('请按排序连续勾选已发生事件，只能扩写下一项。当前第 '+(first+1)+' 项为「'+group[first].text+'」。');
}
