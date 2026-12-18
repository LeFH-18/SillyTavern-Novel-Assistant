import { parseYear, yearsIn } from './timeline.js';

const clean = value=>typeof value === 'string' ? value.trim() : '';
const normalize = value=>clean(value).normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
const agePattern = /([0-9]{1,3}|[零〇一二两兩三四五六七八九十百]{1,5})\s*[岁歲才]/gu;
const birth = /出生|生于|生於|诞生|誕生/u;
const milestones = /入学|入學|转学|轉學|转入|轉入|首次出现|首次出現|登场|登場|到场|到場|毕业|畢業|加入|结婚|結婚|离开|離開|死亡|去世|搬家/u;
const digits = '零一二三四五六七八九';
const numberOf = text=>{
    if (/^\d+$/u.test(text)) return Number(text);
    let total = 0, value = 0;
    for (const char of text.replace(/[两兩]/gu,'二').replace(/〇/gu,'零')) {
        if (char==='十' || char==='百') {
            total += (value || 1)*(char==='十'?10:100);
            value = 0;
        } else value = digits.indexOf(char);
    }
    return total+value;
};
const agesIn = text=>[...clean(text).normalize('NFKC').matchAll(agePattern)].map(match=>numberOf(match[1]));

export function couldInferYear(part) {
    const source = [part.title,part.body].filter(Boolean).join('\n');
    return agesIn(source).length>0 || (birth.test(source) && yearsIn(source).length>0);
}

function validatedEvidence(items,part,extractQuote,withYear) {
    const evidence = [];
    for (const item of items) {
        const person = clean(item?.person), quote = extractQuote(part.body,clean(item?.quote));
        const personInText = normalize(part.title)+normalize(quote);
        if (!person || !quote || !personInText.includes(normalize(person))) continue;
        const age = item.age;
        if (!Number.isInteger(age) || age<0 || age>999) continue;
        if (!agesIn(quote).includes(age) && !(age===0 && birth.test(quote))) continue;
        const year = withYear ? parseYear(String(item.year ?? '')) : null;
        if (withYear && (year===null || !yearsIn([part.title,quote].filter(Boolean).join('\n')).includes(year))) continue;
        evidence.push({person,age,year,quote,sourceId:part.id});
    }
    return evidence;
}

export function yearInferenceEvidence(reply,part,extractQuote) {
    if (!Array.isArray(reply?.anchors) || !Array.isArray(reply?.events)) throw Error('模型未返回有效的年龄与年份字段。');
    const events = validatedEvidence(reply.events,part,extractQuote,false);
    const hasUnresolvedMilestone = !reply.events.length && !yearsIn([part.title,part.body].join('\n')).length &&
        part.body.split(/[。！？；\n]+/u).some(line=>agesIn(line).length && milestones.test(line));
    return {
        anchors:validatedEvidence(reply.anchors,part,extractQuote,true),
        events,
        invalidEvents:reply.events.length-events.length+Number(hasUnresolvedMilestone),
    };
}

export function resolveYears(parts, evidence, explicitEvents) {
    const offsets = new Map();
    const proposals = evidence.flatMap(e=>e.events);
    const ambiguous = new Set(evidence.filter(e=>e.invalidEvents>0).map(e=>e.sourceId));
    const moved = new Set(proposals.map(event=>event.sourceId));
    for (const {person,year,age} of evidence.flatMap(e=>e.anchors)) {
        const key = normalize(person);
        if (!offsets.has(key)) offsets.set(key,new Set());
        offsets.get(key).add(year-age);
    }
    const names = new Set(proposals.map(event=>normalize(event.person)));
    let relative = false;
    if (!explicitEvents.length && !offsets.size && !ambiguous.size && names.size===1 && new Set(proposals.map(e=>e.age)).size>1) {
        relative = true;
        offsets.set(names.values().next().value,new Set([1-Math.min(...proposals.map(e=>e.age))]));
    }
    const inferred = [], pending = [];
    const partById = new Map(parts.map(part=>[part.id,part]));
    const pendingEvent = (event,reason)=>({sourceId:event.sourceId,text:event.quote || partById.get(event.sourceId)?.body || '',reason});
    for (const event of proposals) {
        const years = offsets.get(normalize(event.person));
        if (years?.size!==1) {
            pending.push(pendingEvent(event,years?.size ? '同一人物的年份锚点互相冲突' : '缺少此人物的公历年份锚点'));
            continue;
        }
        const year = years.values().next().value+event.age;
        if (yearsIn(event.quote).some(sourceYear=>sourceYear!==year)) {
            pending.push(pendingEvent(event,'推算年份和引文中的年份不一致'));
            continue;
        }
        inferred.push({year,text:event.quote.replace(/\s*\n\s*/gu,' '),sourceId:event.sourceId});
    }
    for (const id of ambiguous) {
        moved.add(id);
        pending.push(pendingEvent({sourceId:id},'模型给出的年龄或引文无法核对'));
    }
    return {inferred,pending,moved,relative};
}

const relativeCue = /大[一二三四]|[一二三四]年[级級]|次年|翌年|同年|那年|上一年|下一年|[0-9零一二两兩三四五六七八九十]+年(?:后|後|前)/u;

export function crossSliceCandidates(parts, result, references) {
    const pending = new Set(result.pending.map(item=>item.sourceId));
    const conflicts = new Set(result.pending.filter(item=>/冲突|不一致/u.test(item.reason)).map(item=>item.sourceId));
    const anchored = new Set(references.map(item=>item.sourceId));
    return parts.filter(part=>{
        if (conflicts.has(part.id)) return false;
        const relative = relativeCue.test(part.body) && milestones.test(part.body);
        return (pending.has(part.id) && (references.length || relative))
            || (!result.moved.has(part.id) && !anchored.has(part.id) && relative);
    });
}

export function chooseYearContext(target, parts, references) {
    const tokens = clean(target.body).match(/[\p{Script=Han}]+|[A-Za-z0-9]+/gu) ?? [];
    const grams = new Set(tokens.flatMap(token=>/^[A-Za-z0-9]+$/u.test(token) ? (token.length>=2?[token]:[])
        : Array.from(token).slice(0,-1).map((char,index)=>char+token[index+1])));
    const score = (text,id)=>{
        let matches = 0;
        for (const gram of grams) if (text.includes(gram)) matches++;
        return Math.min(matches,40)*10 + Math.max(0,9-Math.abs(target.id-id));
    };
    return {
        references:references.map((event,index)=>({anchor:index,year:event.year,sourceId:event.sourceId,text:event.text}))
            .sort((a,b)=>score(b.text,b.sourceId)-score(a.text,a.sourceId)).slice(0,18),
        nearby:parts.filter(part=>part.id!==target.id)
            .sort((a,b)=>score(b.title+' '+b.body,b.id)-score(a.title+' '+a.body,a.id)).slice(0,8)
            .map(part=>({id:part.id,title:part.title,body:part.body.slice(0,1200)})),
    };
}

export function verifyCrossSlice(reply,target,context,extractQuote,allowOrigin,relative = false) {
    if (!Array.isArray(reply?.events)) return {events:[],unresolved:true};
    const result = [], origins = new Map();
    let unresolved = reply.unresolved===true;
    for (const entry of reply.events) {
        const quote = extractQuote(target.body,clean(entry?.quote));
        const delta = entry?.delta, reason = clean(entry?.reason);
        if (!quote || !reason || !Number.isInteger(delta) || Math.abs(delta)>120) { unresolved = true; continue; }
        let ref = context.references.find(item=>item.anchor===entry.anchor);
        if (!ref && allowOrigin && !origins.size && delta>=0) {
            const start = entry.origin?.id===target.id ? target : context.nearby.find(p=>p.id===entry.origin?.id);
            const original = start ? extractQuote(start.body,clean(entry.origin?.quote)) : '';
            if (original && (start.id!==target.id || original!==quote) && !yearsIn(original).length) {
                const origin = {year:1,text:original.replace(/\s*\n\s*/gu,' '),sourceId:start.id,basis:'以最早明确的参照事件作为故事第 1 年'};
                origins.set(original,origin);
                ref = origin;
            }
        } else if (!ref && allowOrigin && delta>=0) {
            ref = [...origins.values()].find(item=>item.sourceId===entry.origin?.id &&
                item.text===clean(entry.origin?.quote).replace(/\s*\n\s*/gu,' '));
        }
        if (!ref) { unresolved = true; continue; }
        const year = ref.year+delta;
        if (parseYear(String(year))===null || ((relative || origins.size) && year<1) || yearsIn(quote).some(mark=>mark>year)) {
            unresolved = true;
            continue;
        }
        const text = quote.replace(/\s*\n\s*/gu,' ');
        result.push({year,text,sourceId:target.id,basis:'参照第 '+(ref.sourceId+1)+' 片的 '+ref.year+
            ' 年，'+(delta===0?'同年':delta>0?delta+' 年后':Math.abs(delta)+' 年前')+
            '。'+reason.slice(0,160)});
    }
    return {events:result.length ? [...origins.values(),...result] : [],unresolved:unresolved || !result.length};
}
