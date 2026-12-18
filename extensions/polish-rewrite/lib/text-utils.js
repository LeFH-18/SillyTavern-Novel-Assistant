export function cleanOutput(raw) {
    let text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
    if (!text) {
        return '';
    }

    // 整段被 ``` 包裹时去掉围栏
    const fence = text.match(/^```[^\n]*\n([\s\S]*?)\n```$/);
    if (fence) {
        text = fence[1].trim();
    }

    // 去掉首尾的分隔标记
    text = text.replace(/^-{2,}\s*BEGIN\s*-{2,}\s*\n?/i, '');
    text = text.replace(/\n?-{2,}\s*END\s*-{2,}$/i, '');
    text = text.replace(/^<{2,}\s*TEXT\s*\n/i, '');
    text = text.replace(/\nTEXT\s*>{2,}$/i, '');

    // 去掉“润色后：”一类的前缀
    text = text.replace(/^(?:以下是)?(?:润色|修改|重写|改写)(?:后|之后|完成的版本|结果)?[^\n]{0,10}[：:]\s*\n?/u, '');
    text = text.replace(/^(?:polished|rewritten)(?:\s+text)?\s*[:：]\s*\n?/i, '');
    return text.replace(/\n{3,}/g, '\n\n').trim();
}
export function hasJapanese(text) {
    return /[\u3040-\u309F\u30A0-\u30FF\uFF66-\uFF9F]/.test(String(text ?? ''));
}
export function kanaRatio(text) {
    const source = String(text ?? '');
    if (!source) {
        return 0;
    }
    const kana = (source.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length;
    const japanese = (source.match(/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FFF\uFF66-\uFF9F]/g) || []).length;
    if (!japanese) {
        return 0;
    }
    return kana / japanese;
}
export function parseGlossary(text) {
    const entries = [];
    const seen = new Set();
    for (const line of String(text ?? '').split(/\r?\n/)) {
        const trimmed = line.trim().replace(/^[-*・]\s*/, '');
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        const matched = trimmed.match(/^(.+?)\s*(?:=>|＝>|->|→)\s*(.+)$/);
        const zh = (matched ? matched[1] : trimmed).trim();
        const ja = matched ? matched[2].trim() : '';
        if (!zh || seen.has(zh)) {
            continue;
        }
        seen.add(zh);
        entries.push({ zh, ja });
    }
    return { entries, zh: entries.map(entry => entry.zh) };
}
