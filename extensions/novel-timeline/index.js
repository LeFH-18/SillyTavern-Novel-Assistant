import {orderSlider} from './timeline.js';
import {getContext} from '../../../extensions.js';
import {doNavbarIconClick,extension_prompt_types} from '/script.js';
import {parseYear,parseTimeline,formatTimeline,eligibleTimeline,layeredPrompt,expansionPrompt,eventId,withOriginal,filterHistoricalMessages,filterWorldEntries} from './timeline.js';

const slot='novel_timeline_local';
const bound=()=>globalThis.novelTimelineBinding?.() || '';
const el=id=>document.getElementById('nt'+id);
const notice=text=>{if(el('Status')) el('Status').textContent=text;};
const report=text=>{if(el('Report')) el('Report').textContent=text||'尚无本轮记录';};
let draft, sources, chatId, mode;
function clear() {
    getContext().setExtensionPrompt(slot,'',extension_prompt_types.NONE,0);
    report('');
}
function sync() {
    const ctx=getContext(), book=bound(), id=ctx.getCurrentChatId();
    const panel=document.getElementById('ttl21_yearbook')?.closest('details');
    if(panel && panel.parentNode!==el('Linked')) {
        panel.open=true;
        el('Linked').append(panel);
    }
    el('Linked').hidden=!book;
    el('Local').hidden=!!book;
    el('Mode').textContent=book?'共用作品库 · '+book:'独立年表 · 仅保存在当前聊天';
    if (chatId===id && mode===book && draft) return;
    clear(); notice('');
    mode=book; chatId=id;
    const saved=ctx.chatMetadata?.[slot]??{};
    draft=saved.events??[];
    sources=new Map(draft.map(e=>[eventId(e),e.original??'']));
    el('Rows').value=formatTimeline(draft);
    el('Year').value=saved.year??'';
    el('Cast').value=saved.cast??'';
    el('Place').value=saved.place??'';
    el('Save').disabled=!id;
    checklist(saved.completed??[],saved.expanding??'');
}
function original(){
    const key=el('Target').value;
    el('Source').disabled=!key;
    el('Source').value=sources.get(key)??'';
}
function checklist(done, target) {
    const year=parseYear(el('Year').value);
    const events=parseTimeline(el('Rows').value,draft);
    el('Checks').replaceChildren();
    el('Target').replaceChildren(new Option('普通写作',''));
    for(const e of events.filter(e=>e.year===year && !e.castIssue)){
        const key=eventId(e), title=[...(e.people??[]),e.text].join(' · ');
        el('Target').add(new Option(title,key,false,target===key));
        const box=document.createElement('input'),label=document.createElement('label');
        box.type='checkbox';box.value=key;box.checked=done.includes(key);
        label.className='checkbox_label';label.append(box,document.createTextNode(title));
        el('Checks').append(label);
        orderSlider(label,events,e,next=>{
            const selected=checked(), key=el('Target').value;
            draft=next;
            el('Rows').value=formatTimeline(next);
            checklist(selected,key);
            notice('顺序已调整，请保存年表和本场进度。');
        });
    }
    original();
}
const checked=()=>Array.from(el('Checks').querySelectorAll('input:checked'),e=>e.value);
async function save(){
    const ctx=getContext();
    if(!chatId || chatId!==ctx.getCurrentChatId() || bound()) throw Error('请重新打开当前聊天。');
    const year=parseYear(el('Year').value);
    if(year===null) throw Error('请填写整数年份。');
    const events=parseTimeline(el('Rows').value,draft).map(e=>{
        const text=sources.get(eventId(e));
        return text!==undefined && text!==(e.original??'')?withOriginal(e,text):e;
    });
    if((ctx.chatMetadata?.[slot]?.events??[]).some(e=>e.original && !events.some(n=>eventId(e)===eventId(n))) && !confirm('部分原文将失去关联，确认保存？')) return;
    const done=checked(), completed=events.filter(e=>e.year===year && done.includes(eventId(e))).map(eventId);
    const data={year,events,completed,expanding:el('Target').value,cast:el('Cast').value.trim(),place:el('Place').value.trim()};
    expansionPrompt(events,data);
    ctx.chatMetadata[slot]=data;
    draft=null;sync();
    await ctx.saveMetadata();
    if(ctx.getCurrentChatId()===chatId) notice('已保存 '+events.length+' 条事件。');
}
globalThis.novelTimelineInterceptor=(chat,size,abort,type)=>{
    const ctx=getContext();
    ctx.setExtensionPrompt(slot,'',extension_prompt_types.NONE,0);
    if(bound() || type==='quiet' || !ctx.getCurrentChatId()) return;
    const scene=ctx.chatMetadata?.[slot];
    if(!scene) return;
    const events=scene.events;
    filterHistoricalMessages(chat,events,scene);
    const query=scene.cast || chat.filter(m=>!m.is_system).slice(-2).map(m=>m.mes).join(' ').slice(-900);
    const terms=new Set(Array.from(query.matchAll(/(?=(..))/gu),m=>m[1]));
    const score=e=>(e.people?.some(n=>query.includes(n))?100:0)+[...terms].filter(t=>e.text.includes(t)).length;
    const ranked=eligibleTimeline(events,scene).map(e=>({e,s:score(e)})).sort((a,b)=>b.s-a.s||b.e.year-a.e.year).map(x=>x.e);
    try {
        const prompt=[layeredPrompt(events,scene,ranked,Math.min(1400,Math.floor((size||8192)*.2)),6),expansionPrompt(events,scene)].filter(Boolean).join('\n\n');
        ctx.setExtensionPrompt(slot,prompt,extension_prompt_types.IN_PROMPT,0);
        report(prompt);
    } catch(error) {notice(error.message);abort?.(true);}
};
jQuery(()=>{
    $('#extensions-settings-button').after(`
    <div class="drawer" id="ntDrawer">
      <div class="drawer-toggle"><div class="drawer-icon fa-solid fa-calendar-days fa-fw closedIcon interactable" tabindex="0" role="button" title="小说年表" aria-label="小说年表"></div></div>
      <div id="ntDrawerContent" class="drawer-content closedDrawer fillRight"><div id="ntBody" class="scrollableInner">
        <header><h2>小说年表</h2><small id="ntMode"></small></header>
        <details><summary>分层规则与手动标记</summary>
        <p>按本地关键词识别。重要往事常驻，关系按同组人物取最新，身份按同组人物分别保留最新学籍和其他身份。同年按行序更新。缺少人物的状态无法合并，请补全姓名。</p>
        <p>在梗概开头写【重要】【关系】【身份】【普通】可覆盖判断。长期影响剧情的经历请标重要。常驻条目和扩写原文额外占用上下文。</p>
        <pre>2022 | 人物：林舟、明璐 | 【关系】两人开始交往
2023 | 人物：林舟 | 【重要】找到父亲的信</pre></details>
        <details><summary>查看最近一次年表注入</summary><pre id="ntReport"></pre></details>
        <output id="ntStatus" role="status"></output>
        <div id="ntLinked" hidden></div>
        <div id="ntLocal">
          <label>当前年份<input id="ntYear" type="number" class="text_pole"></label>
          <label>出场人物<input id="ntCast" placeholder="可选，用顿号分隔" class="text_pole"></label>
          <label>地点<input id="ntPlace" class="text_pole"></label>
          <label>作品年表<textarea id="ntRows" class="text_pole" rows="9" placeholder="2024 | 人物：林舟 | 入学"></textarea></label>
          <p>勾选本年已发生的事件。往年自动纳入，普通事件最多 6 条、约 1400 字。拖动滑块调整本年顺序，松开后更新年表。排序后请从第一项连续勾选，扩写仅限下一项。请保存后再写作。</p><div id="ntChecks"></div>
          <label>正在扩写<select id="ntTarget" class="text_pole"></select></label>
          <label>扩写原文<textarea id="ntSource" class="text_pole" rows="5"></textarea></label>
          <button class="menu_button" id="ntSave">保存年表和本场进度</button>
        </div>
      </div></div>
    </div>`);
    $('#ntDrawer .drawer-toggle').on('click',doNavbarIconClick);
    $('#ntDrawer .drawer-icon').on('keydown',e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();$('#ntDrawer .drawer-toggle').trigger('click');}});
    for(const key of ['Year','Rows']) el(key).onchange=()=>{
        try{checklist(checked(),el('Target').value);notice('更改尚未保存');}catch(e){notice(e.message);}
    };
    el('Target').onchange=original;
    el('Source').oninput=()=>sources.set(el('Target').value,el('Source').value);
    el('Save').onclick=()=>save().catch(e=>notice(e.message));
    globalThis.novelTimelineUI={sync,report,notice};
    const ctx=getContext();
    ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,()=>{draft=null;sync();});
    if(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED) ctx.eventSource.on(ctx.eventTypes.WORLDINFO_ENTRIES_LOADED,rows=>{
        const scene=getContext().chatMetadata?.[slot];
        if(!bound() && scene) filterWorldEntries(rows,scene);
    });
    sync();
});
