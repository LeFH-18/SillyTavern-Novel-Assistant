import { rankIndex } from './vectors.js';
import { eligibleTimeline, eventId, yearsIn } from './timeline.js';

const norm = s=>String(s??'').normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const includes = (text,key)=>Boolean(key && norm(text).includes(norm(key)));
const list = value=>String(value||'').split(/[、,，\n]/u).map(s=>s.trim()).filter(Boolean);
const same = (a,b)=>norm(a)===norm(b);
const yearless = row=>!yearsIn([row.title,row.aliases,row.body].join('\n')).length;

export function sceneFocus(index,scene,chat,roster) {
    const recent = chat.filter(m=>!m?.is_system && typeof m?.mes==='string').slice(-3).map(m=>m.mes.slice(-450));
    const last = recent.at(-1) || '';
    const people = list(scene?.cast), places = list(scene?.place);
    const scoped = [...index.chunks,...(index.side?.chunks??[]).filter(c=>c.kind==='rule')];
    const names = [...new Set([...roster.map(r=>r.name),...(index.events??[]).flatMap(e=>e.people??[]),
        ...scoped.flatMap(c=>c.scope?.people??[])].filter(Boolean))];
    const owners = new Map();
    for (const r of roster) for (const a of r.aliases??[]) {
        const k = norm(a);
        owners.set(k,owners.has(k) && owners.get(k)!==r.name ? null : r.name);
    }
    const variants = new Map(roster.map(r=>[norm(r.name),[r.name,...(r.aliases??[]).filter(a=>owners.get(norm(a))===r.name)]]));
    const aliases = name=>variants.get(norm(name))??[name];
    const mentioned = text=>{
        const target = norm(text);
        return names.filter(name=>aliases(name).some(a=>target.includes(norm(a))));
    };
    const focus = people.length?people:mentioned(last).length?mentioned(last):mentioned(recent.slice(-2).join('\n'));
    const active = name=>focus.some(person=>aliases(person).some(a=>same(a,name)) || aliases(name).some(a=>same(a,person)));
    const sites = [...new Set(scoped.flatMap(c=>c.scope?.places??[]))];
    const location = places.length ? places : [...recent].reverse().map(text=>sites.filter(p=>includes(text,p))).find(group=>group.length)??[];
    const allowed = chunk=>{
        const actors = chunk.scope?.people?.length ? chunk.scope.people : mentioned([chunk.title,chunk.body].join('\n'));
        if (actors.length && !actors.some(active)) return false;
        const sites = chunk.scope?.places ?? [];
        if (sites.length && (location.length || chunk.kind!=='rule') && !sites.some(p=>location.some(l=>includes(l,p)||includes(p,l)))) return false;
        return true;
    };
    const query = [...focus,...location,last.length<15 && !location.length && !people.length ? recent.join('\n') : last].filter(Boolean).join('\n');
    return {active,focus,location,allowed,query};
}

export function sideRows(events,world,data,scopes=[]) {
    const rows = events.filter(e=>!e.castIssue).map(e=>({kind:'event',id:eventId(e),title:e.people?.join('、')||'',body:e.text}));
    for (const entry of Object.values(data?.entries??{})) {
        if (!world || entry.disable || entry.constant || !entry.content || !entry.key?.length || entry.keysecondary?.length) continue;
        const row = {kind:'rule',scope:scopes.find(r=>r.body===entry.content)?.scope,world,uid:entry.uid,title:entry.comment||'',aliases:entry.key.join(' '),body:entry.content};
        if (yearless(row)) rows.push(row);
    }
    return rows;
}

export async function sceneRank(index,events,scene,focus,embed) {
    const eligible = eligibleTimeline(events,scene);
    const matches = e=>!focus.focus.length || !e.people?.length || e.people.some(focus.active);
    const allowed = new Map(eligible.filter(matches).map(e=>[eventId(e),e]));
    const scores = new Map(), rules = [];
    if (index.side) {
        const chunks = index.side.chunks.filter(row=>row.kind==='event'
            ? allowed.has(row.id) && allowed.get(row.id).text===row.body : focus.allowed(row));
        const local = index.side.config.mode==='local';
        for (const {i,score} of await rankIndex({...index.side,chunks},focus.query,embed)) {
            const row = chunks[i];
            if (row.kind==='event') scores.set(row.id,score);
            else if (score>=(local?0.24:0.55) && rules.length<2) rules.push(row);
        }
    }
    return {events:selectEvents([...allowed.values()],focus,scores),rules};
}

export function selectEvents(events,focus,scores=new Map()) {
    const score = e=>(scores.get(eventId(e))||0)+(e.people?.some(focus.active)?0.45:0);
    const candidates = events.filter(e=>!focus.focus.length || !e.people?.length || e.people.some(focus.active));
    return candidates.sort((a,b)=>score(b)-score(a)||b.year-a.year);
}

// Replace only the temporary copy used by this world-info scan. Native budgets still apply.
export function activateRules(sources,rows) {
    for (const entries of Object.values(sources)) {
        if (!Array.isArray(entries)) continue;
        entries.forEach((e,i)=>{
            if (e.disable || e.constant || e.keysecondary?.length || !e.key?.length) return;
            if (rows.some(r=>r.world===e.world && r.uid===e.uid && r.body===e.content &&
                r.title===(e.comment||'') && r.aliases===e.key.join(' '))) entries[i]={...e,constant:true};
        });
    }
}
