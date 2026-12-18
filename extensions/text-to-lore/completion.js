import { generationDefaults, samplingOptions } from './generation-settings.js';

export function completionText(data, text = data?.choices?.[0]?.message?.content) {
    if (data?.choices?.[0]?.finish_reason === 'length') {
        const error = Error('模型达到输出 token 上限，未能完整返回整理结果。');
        error.code = 'completion_length';
        throw error;
    }
    if (typeof text !== 'string' || !text.trim()) throw Error('模型返回了空内容。');
    return text;
}

export async function generateWithBudget(generate, options, progress = () => {}, settings = generationDefaults) {
    const {tokens:budget,retryTokens:retryBudget} = settings;
    const request = {...options,sampling:samplingOptions(settings)};
    try {
        return await generate({...request,responseLength:budget});
    } catch (error) {
        if (error?.code !== 'completion_length' && error?.message !== 'No message generated') throw error;
        if (!retryBudget) throw Error('在 '+budget+' token 的输出预算内未返回完整结果。请调整整理参数后继续缓存。');
    }
    progress('本步没有完整输出，正将输出预算提高到 '+retryBudget+' token 重试同一切片…');
    try {
        return await generate({...request,responseLength:retryBudget});
    } catch (error) {
        if (error?.code !== 'completion_length' && error?.message !== 'No message generated') throw error;
        throw Error('同一步提高到 '+retryBudget+' token 后仍未返回完整结果。请调低模型的推理强度或改用非推理模型，再继续缓存。');
    }
}
