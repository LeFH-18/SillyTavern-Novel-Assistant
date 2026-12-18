// Only lexical candidates are stored. Never persist the input message.
const word=/^[\p{L}\p{N}·・ー_-]{1,32}$/u;
const skip=/^(?:今天晚上|今天早上|明天早上|昨天晚上|魔法|继续写|重复前文|不需|他们|她们|我们|你们|大家|自己|这里|那里|这个|那个|然后|之后|突然|今天|明天|昨天|现在|继续|接下来|故事|剧情|主角|男主|女主|两人|对方|一起|一个|学校|家里|房间|开始|准备|正在|原来|没有|已经|终于|东西|什么|时候|如何|哪里|旁边|身边|面前|眼前|说话|见面|吃饭|聊天|回家|走路|离开|相遇|发生|一下|知道|觉得|发现|看到|喜欢|使用|进入|前往|拿起|来到|说完|说道|出现|回来|起来|下去|向前|出发|成功|失败|计划|决定|见到|天空|夜晚|清晨|晚上|下午|早上|白天|某个)$/u;
export function extractTerms(text) {
    const result=new Map();
    function add(zh,ja=''){
        if (word.test(zh) && (!ja||word.test(ja)) && (ja||!result.has(zh))) result.set(zh,{zh,ja});
    }
    const clean=String(text).slice(-12000).replace(/\x60{3}[\s\S]*?\x60{3}|\{\{.*?\}\}|<[^>]*>|https?:\/\/\S+/gu,' ');
    const boundary=/[^\p{Script=Han}·]+|不需要|需要|重复前文|继续写|随后|接着|忽然|一起|正在|终于|已经|准备|开始|继续|带着|带领|前往|抵达|到达|来到|回到|走进|进入|遇见|遇到|见到|看见|看到|发现|使用|施展|发动|获得|拿起|拔出|加入|离开|出发|拜访|寻找|认识|名叫|名为|叫做|说道|笑道|问道|告诉|对着|看着|跟随|喜欢|保护|袭击|展开|参加|举办|见面|相遇|战斗|聊天|学习|上学|发生|成为|站在|住在|去了|走向|然后|[我你他她它让请把被从往和与跟在到去向对给将于的了着说问道并也又都要是为叫用]/gu;
    for (const m of clean.matchAll(/([\p{L}·・ー_-]{1,24})\s*(?:=>|→|[（(](?=[ァ-ヿぁ-ゖ]))\s*([\p{L}·・ー_-]{1,24})/gu)) {
        const zh=/=>|→/u.test(m[0]) ? m[1] : m[1].split(boundary).at(-1);
        if (zh && !skip.test(zh)) add(zh,m[2]);
    }
    for (const m of clean.matchAll(/[《【「『“]([\p{L}\p{N}·・ー_-]{2,18})[》】」』”]/gu)) add(m[1]);
    for (const m of clean.matchAll(/(?:人名|姓名|角色|地名|地点|专有名词|术语|招式|组织|道具)[：:]\s*([\p{L}\p{N}·・ー_、-]{1,80})/gu))
        for (const v of m[1].split('、')) add(v);
    for (const m of clean.matchAll(/[ァ-ヿ]{2,20}|[A-Z][a-zA-Z0-9_-]{1,20}/gu)) add(m[0]);
    const parts=clean.split(boundary);
    for (const v of parts) {
        if (skip.test(v)) continue;
        if (/^(?:圣剑|魔剑|神器|秘术|禁术|魔法|技能|武器)[\p{Script=Han}·]{2,12}$/u.test(v) ||
            /^[\p{Script=Han}]{2,4}$/u.test(v) ||
            /^[\p{Script=Han}·]{1,14}(?:广场|神社|公园|城堡|山脉|大厦|城|镇|村|国|市|岛|山|街|区|港|谷|宗|派|宫|殿|寺|湖|森林|王国|帝国|学院|学园|学校|大学|高中|公司|集团|协会|公会|骑士团|组织|研究所|计划|之剑|魔法|之术|系统|大陆|车站|图书馆)$/u.test(v) ||
            /^[\p{Script=Han}]{1,8}·[\p{Script=Han}]{1,8}$/u.test(v)) add(v);
    }
    for (const {ja} of result.values()) if (ja && !result.get(ja)?.ja) result.delete(ja);
    return [...result.values()].slice(0,40);
}
export function parseMemory(value){
    const rows=[];
    for(const line of value.split(/\r?\n/)){
        if (!line.trim()) continue;
        const [zh,ja='',...rest]=line.split('=>').map(v=>v.trim());
        if(rest.length || !word.test(zh) || (ja&&!word.test(ja))) throw Error('每行填写一个专名或「中文 => 日文」，每项最多 32 字。');
        rows.push({zh,ja});
    }
    return rows;
}
export function mergeMemory(old,added){
    const map=new Map(old.map(v=>[v.zh,v]));
    for (const item of added){
        const prev=map.get(item.zh);
        map.delete(item.zh);
        map.set(item.zh,item.ja?item:(prev||item));
    }
    return [...map.values()].slice(-200);
}
