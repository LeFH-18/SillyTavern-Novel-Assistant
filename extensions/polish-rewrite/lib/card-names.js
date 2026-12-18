import { normalizeIdentities } from './novel-utils.js';

const text = value => String(value ?? '').trim();

export function cardsForChat(ctx, speaker = '') {
    const cards = ctx.characters || [];
    const active = cards[ctx.characterId];
    if (ctx.groupId) {
        const group = ctx.groups?.find(item=>String(item.id)===String(ctx.groupId));
        return cards.filter(card=>group?.members?.includes(card.avatar)
            || (speaker && [card.name,card.data?.name].includes(speaker)));
    }
    if (!active) return [];
    const book = active.data?.extensions?.text_to_lore_rag;
    const related = book ? cards.filter(card=>card!==active && card.data?.extensions?.text_to_lore_rag===book) : [];
    return [active,...related];
}

export function cardIdentities(cards) {
    return cards.flatMap(card=>{
        const data = card.data ?? card;
        const name = text(data.name || card.name);
        if (!name) return [];
        const metadata = data.extensions?.['text-to-lore'] ?? {};
        const description = [data.description ?? card.description,data.personality ?? card.personality].filter(Boolean).join('\n');
        const explicit = description.match(/(?:^|\n)\s*(?:[-*]\s*)?(?:日文名|日语名|日本語名|Japanese name)\s*[:：]\s*([^\n。；;]+)/iu);
        const ja = text(explicit?.[1]).replace(/^[「『“"'\s]+|[」』”"'\s]+$/g,'');
        const same = Array.isArray(metadata.identity_table)
            ? normalizeIdentities(metadata.identity_table).filter(item=>item.name===name) : [];
        return [...same,{name,ja,aliases:[card.name].filter(value=>value && value!==name)}];
    });
}

export function pinnedNamesBlock(names, writing = false) {
    if (!names.length) return '';
    const list = names.map(name=>name.ja && name.ja!==name.name ? name.name+' ⇄ '+name.ja : name.name);
    return writing
        ? '\n角色卡固定姓名（叙述与对白都按表使用。有明确日文名时可用右侧日文名，其余保持角色卡姓名的写法）：'+list.join('、')
        : '\n人物姓名以角色卡为准。下列对应关系优先于保留日文写法等通用规则，简体中文译文在所有位置都使用左侧姓名：'+list.join('、');
}

export function restoreKnownNames(source, entries, pinned = [], protectedNames = []) {
    const targets = new Map(), canonical = new Set([...protectedNames,...pinned.map(item=>item.name)]);
    for (const {zh,ja} of entries) {
        if (!zh || !ja || zh===ja) continue;
        if (!targets.has(ja)) targets.set(ja,new Set());
        targets.get(ja).add(zh);
    }
    const pairs = [...targets].filter(([ja,zh])=>zh.size===1 && !canonical.has(ja));
    if (!pairs.length) return source;
    const escape = value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const variants = new Map(pairs.map(([ja,[zh]])=>[ja,zh]));
    const protectedSpelling = [...canonical].filter(name=>[...variants.keys()].some(variant=>name.includes(variant)));
    const needles = [...new Set([...variants.keys(),...protectedSpelling])].sort((a,b)=>b.length-a.length);
    const pattern = needles.map(name=>{
        const left = /^[A-Za-z0-9_]/.test(name) ? '(?<![A-Za-z0-9_])' : '';
        const right = /[A-Za-z0-9_]$/.test(name) ? '(?![A-Za-z0-9_])' : '';
        return left+escape(name)+right;
    }).join('|');
    return source.split(/(```[\s\S]*?```|\{\{[^}]*\}\}|<\/?[A-Za-z][^>]*>)/g)
        .map((part,index)=>index%2 ? part : part.replace(new RegExp(pattern,'gu'),name=>variants.get(name) || name)).join('');
}
