import {validateDraft} from './organize.js';
import {formatTimeline,parseTimeline,yearsIn} from './timeline.js';

export function readBundle(raw) {
    const fail = () => {throw Error('资料包格式错误，请检查版本、人物、背景及年表字段。');};
    const str = v => typeof v==='string' && !!v.trim();
    const list = a => Array.isArray(a) && a.every(str);
    const b = JSON.parse(raw.replace(/^\uFEFF/,''));
    if(b?.format!=='text-to-lore/1'||!str(b.project)||[...b.project].length>80||
        !Array.isArray(b.background)||!Array.isArray(b.events)) fail();
    if(!list(b.undated??[])) fail();
    const pendingEvents=(b.undated??[]).map((text,sourceId)=>({text,sourceId,reason:'年份待确认'}));
    const {cards,rules}=validateDraft(b);
    const roster=cards.map(({name},i)=>{
        const aliases=b.cards[i].aliases??[];
        if(!list(aliases)) fail();
        return {name,aliases};
    });
    const background=b.background.map(row=>{
        if(!str(row?.title)||!str(row.body)||!list(row.people??[])||!list(row.places??[])||
            !list(row.aliases??[])) fail();
        return {title:row.title,body:row.body,aliases:(row.aliases??[]).join(' '),
            scope:{people:row.people??[],places:row.places??[]}};
    });
    for(const e of b.events) if(!Number.isSafeInteger(e?.year)||!str(e.text)||!list(e.people)||
        /[\r\n]/.test(e.text)||e.people.some(p=>/[|｜\r\n]/.test(p))) fail();
    const previous=b.events.map(({year,text,people,original})=>{
        if(original!==undefined && (!str(original)||yearsIn(original).some(y=>y>year))) fail();
        return {year,text,people,...(original?{original,stableId:JSON.stringify([year,text,people])}:{})};
    });
    const events=parseTimeline(formatTimeline(previous),previous);
    if(events.length!==b.events.length||!(cards.length+rules.length+background.length+events.length)) fail();
    if(events.length&&[...cards.map(c=>c.description),...rules.map(r=>r.content),...background.map(r=>r.body)]
        .some(s=>yearsIn(s).length)) throw Error('带年份的内容请移入年表。');
    return {project:b.project.trim(),preferred:cards[0]?.name??'',source:raw.trim(),cards,rules,
        roster,events,pendingEvents,undated:b.undated??[],importedBackground:background,routing:{parts:[]}};
}
