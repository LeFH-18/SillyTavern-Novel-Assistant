// Shared pure helpers, shipped with each plugin so either can be installed alone.
export function parseIdentities(text) {
    const value = String(text || '').trim();
    if (!value) return [];
    if (value.startsWith('[')) return normalizeIdentities(JSON.parse(value));
    return normalizeIdentities(value.split(/\r?\n/).filter(x => x.trim() && !x.trim().startsWith('#')).map(line => {
        const [name = '', ja = '', alias = '', gender = '', pronoun = '', relations = ''] = line.split('|').map(x => x.trim());
        if (!name) throw new Error('人物身份表每行必须有姓名');
        return {name, ja, aliases: alias.split(/[,，、]/).filter(Boolean), gender, pronoun, relations};
    }));
}
export function normalizeIdentities(value) {
    if (!Array.isArray(value)) throw new Error('人物身份表须为数组或每行一个人物');
    return value.filter(x => x && typeof x.name === 'string' && x.name.trim()).map(x => ({
        name: x.name.trim(), ja: String(x.ja || '').trim(),
        aliases: [...new Set((Array.isArray(x.aliases) ? x.aliases : []).map(String).map(x => x.trim()).filter(Boolean))],
        gender: String(x.gender || ''), pronoun: String(x.pronoun || ''),
        relations: String(x.relations || ''), evidence: String(x.evidence || ''),
    }));
}
export function mergeIdentities(...tables) {
    const map = new Map();
    for (const item of tables.flatMap(x => normalizeIdentities(x || []))) {
        // Same alias does not establish identity. Only equal canonical names merge.
        const prev = map.get(item.name);
        if (!prev) { map.set(item.name, item); continue; }
        const merged = {...prev};
        for (const key of ['ja', 'gender', 'pronoun', 'relations', 'evidence']) if (!merged[key]) merged[key] = item[key];
        merged.aliases = [...new Set([...prev.aliases, ...item.aliases])];
        map.set(item.name, merged);
    }
    return [...map.values()];
}
export function identityNames(item) { return [item.name, item.ja, ...(item.aliases || [])].filter(Boolean); }
export function readUsage(result) {
    const usage = result?.usage ?? result?.data?.usage;
    const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    return {input:number(usage?.prompt_tokens ?? usage?.input_tokens), output:number(usage?.completion_tokens ?? usage?.output_tokens), total:number(usage?.total_tokens),reasoning:number(usage?.completion_tokens_details?.reasoning_tokens),cached:number(usage?.prompt_tokens_details?.cached_tokens??usage?.cached_tokens),written:number(usage?.prompt_tokens_details?.cache_write_tokens)};
}
export function usageLine(entry) {
    const u = entry.usage || {};
    const counts = u.input != null || u.output != null || u.total != null
        ? `输入 ${u.input ?? '未返回'} / 输出 ${u.output ?? '未返回'} / 合计 ${u.total ?? (u.input != null && u.output != null ? u.input + u.output : '未返回')} tokens`
        : '接口未返回 token 用量';
    const detail=[u.reasoning!=null?'推理 '+u.reasoning:'',u.cached!=null?'缓存命中 '+u.cached+(u.input?' ('+(100*u.cached/u.input).toFixed(1)+'%)':''):'',u.written!=null?'缓存写入 '+u.written:''].filter(Boolean);
    return `${entry.stage} · ${Number.isFinite(entry.ms) ? (entry.ms / 1000).toFixed(1) + ' 秒' : '耗时未返回'} · ${counts}${detail.length?' · '+detail.join(' / '):''}${entry.error ? ' · 失败' : ''}`;
}

