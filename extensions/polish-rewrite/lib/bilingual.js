const divider = '\n\n---\n\n**中文译文**\n\n';

export function bilingualText(source, translation) {
    return source + divider + translation;
}

// Recognize only unedited messages written by this extension.
export function fingerprint(text) {
    let value = 2166136261;
    for (let i=0; i<text.length; i++) value = Math.imul(value ^ text.charCodeAt(i),16777619);
    return value >>> 0;
}

export function bilingualParts(message) {
    const text = message?.mes, meta = message?.extra?.polish;
    const n = meta?.sourceEnd;
    if (typeof text !== 'string' || !Number.isInteger(n) || !text.startsWith(divider,n)
        || meta.checksum !== fingerprint(text)) return null;
    return {source:text.slice(0,n),translation:text.slice(n+divider.length)};
}

export function compactHistory(chat, original, japanese = false) {
    if (!Array.isArray(chat) || chat===original) return;
    chat.forEach((message,i)=>{
        if (message?.is_user || message?.is_system) return;
        const pair = bilingualParts(message);
        if (pair) chat[i] = {...message,mes:japanese || pair.translation.startsWith('【初译待核对】') ? pair.source : pair.translation};
    });
}
