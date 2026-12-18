export const generationDefaults = {tokens:4096,retryTokens:8192};

const numericFields = {
    tokens:['输出 token',1,131072,true],
    retryTokens:['重试 token',0,131072,true],
    temperature:['温度',0,2],
    top_p:['Top P',0,1],
    top_k:['Top K',0,10000,true],
    frequency_penalty:['频率惩罚',-2,2],
    presence_penalty:['存在惩罚',-2,2],
    seed:['随机种子',0,2147483647,true],
};

export const generationFields = [...Object.keys(numericFields),'reasoning_effort'];

export function parseGenerationSettings(form) {
    const result = {...generationDefaults};
    for (const [key,[label,min,max,integer]] of Object.entries(numericFields)) {
        const value = form[key];
        if (value == null || String(value).trim() === '') continue;
        const number = Number(value);
        if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
            throw Error(label+'须为 '+min+' 至 '+max+' 的'+(integer?'整数。':'数值。'));
        }
        result[key] = number;
    }
    if (result.retryTokens && result.retryTokens <= result.tokens) throw Error('重试 token 须大于首次输出 token，或填 0 关闭自动重试。');
    if (form.reasoning_effort) {
        if (!['low','medium','high'].includes(form.reasoning_effort)) throw Error('推理强度必须是低、中或高。');
        result.reasoning_effort = form.reasoning_effort;
    }
    return result;
}

const tavernSettingNames = {
    temperature:'temp_openai',
    top_p:'top_p_openai',
    top_k:'top_k_openai',
    frequency_penalty:'freq_pen_openai',
    presence_penalty:'pres_pen_openai',
    seed:'seed',
    reasoning_effort:'reasoning_effort',
};

export function samplingOptions(settings) {
    return Object.fromEntries(Object.keys(tavernSettingNames).filter(key=>settings[key] !== undefined)
        .map(key=>[key,settings[key]]));
}

export function tavernRequestSettings(current, tokens, sampling) {
    const request = {...current,openai_max_tokens:tokens};
    for (const [field,value] of Object.entries(sampling)) request[tavernSettingNames[field]] = value;
    return request;
}
