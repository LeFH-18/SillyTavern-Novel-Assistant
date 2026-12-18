import {
    eventSource,
    event_types,
    extension_prompt_roles,
    extension_prompt_types,
    doNavbarIconClick,
    saveSettingsDebounced,
    setExtensionPrompt,
} from '/script.js';
import {
    extension_settings,
    getContext,
    renderExtensionTemplateAsync,
} from '/scripts/extensions.js';
import { getTokenCountAsync } from '/scripts/tokenizers.js';
import { escapeHtml } from '/scripts/utils.js';
import {
    CHARACTER_STATE_FIELDS,
    MEMORY_UPDATE_START,
    MEMORY_EVENT_FIELDS,
    PRESERVED_RAW_HISTORY_TOKENS,
    PRESET_OPTIONS,
    applyMemoryOutlineMerge,
    applyMemoryUpdate,
    alignMemoryEventSources,
    buildPresetPrompt,
    buildWordLimitNudge,
    clearProtagonistFavorability,
    compactStoryContext,
    createCharacterState,
    createDefaultPreset,
    formatInteractionOptions,
    formatMemoryEventOutline,
    getFavorabilityUpdateIssues,
    getHistoryOutlineTarget,
    getMemoryUpdateIssues,
    normalizePreset,
    parseEmbeddedMemoryUpdate,
    parseInteractionOptions,
    stageMemoryEvent,
    stripInteractionOptions,
} from './core.js';

const MODULE_NAME = 'storyPreset';
const METADATA_KEY = 'storyPreset';
const PROMPT_KEY = 'story_preset';
const WORD_LIMIT_PROMPT_KEY = 'story_preset_word_limit';
const DEFAULT_SETTINGS = {
    enabled: true,
};

const MEMORY_UPDATE_SCHEMA = {
    name: 'story_memory_update',
    description: '根据最新一轮剧情更新主要角色状态并记录一个历史事件',
    strict: true,
    value: {
        type: 'object',
        additionalProperties: false,
        required: ['characterStates', 'event'],
        properties: {
            characterStates: {
                type: 'array',
                maxItems: 20,
                items: {
                    type: 'object',
                    additionalProperties: false,
                    required: CHARACTER_STATE_FIELDS.map(([key]) => key),
                    properties: Object.fromEntries(CHARACTER_STATE_FIELDS.map(([key, label, group]) => [key, {
                        type: 'string',
                        description: key === 'favorability'
                            ? '主人公必须为空；其他角色每轮必须填写数字和简短关系说明，并按本轮互动更新'
                            : (group ? `${group} / ${label}` : label),
                    }])),
                },
            },
            event: {
                type: 'object',
                additionalProperties: false,
                required: MEMORY_EVENT_FIELDS.map(([key]) => key),
                properties: Object.fromEntries(MEMORY_EVENT_FIELDS.map(([key]) => [key, { type: 'string' }])),
            },
        },
    },
};

const memoryTasks = new Map();
const postGenerationTasks = new Map();
const interactionLoadStates = new Map();
const streamingMemoryUpdates = new Map();
const streamingMemoryFallbacks = new Set();

function getSettings() {
    extension_settings[MODULE_NAME] = {
        ...DEFAULT_SETTINGS,
        ...(extension_settings[MODULE_NAME] || {}),
    };
    return extension_settings[MODULE_NAME];
}

function ensurePreset() {
    const context = getContext();
    if (!context.getCurrentChatId()) return null;
    const previous = context.chatMetadata[METADATA_KEY];
    const normalized = normalizePreset(previous || createDefaultPreset());
    const sourcesChanged = alignMemoryEventSources(normalized, context.chat || []);
    context.chatMetadata[METADATA_KEY] = normalized;
    if (!previous || previous.schemaVersion !== normalized.schemaVersion || sourcesChanged) {
        context.saveMetadataDebounced();
    }
    return normalized;
}

function alignPromptMessageIds(promptChat, chat) {
    const userIds = chat
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => message?.is_user)
        .map(({ index }) => index);
    const assistantIds = chat
        .map((message, index) => ({ message, index }))
        .filter(({ message }) => !message?.is_user && !message?.is_system)
        .map(({ index }) => index);
    let userIndex = 0;
    let assistantIndex = 0;
    for (const message of promptChat) {
        if (message?.is_user) message.index = userIds[userIndex++] ?? message.index;
        else if (!message?.is_system) message.index = assistantIds[assistantIndex++] ?? message.index;
    }
}

function savePreset() {
    const context = getContext();
    context.saveMetadataDebounced();
    refreshInjectedPrompt();
    updateStatus();
}

function refreshInjectedPrompt() {
    const settings = getSettings();
    const preset = ensurePreset();
    const enabled = settings.enabled && preset;
    const prompt = enabled ? buildPresetPrompt(preset, {
        includeHistoryEvents: false,
        includeHistoryOpening: false,
        includeWordLimit: false,
        protagonistName: getContext().name1,
    }) : '';
    const wordLimitPrompt = enabled ? buildWordLimitNudge(preset) : '';
    setExtensionPrompt(
        PROMPT_KEY,
        prompt,
        extension_prompt_types.IN_PROMPT,
        0,
        false,
        extension_prompt_roles.SYSTEM,
    );
    setExtensionPrompt(
        WORD_LIMIT_PROMPT_KEY,
        wordLimitPrompt,
        extension_prompt_types.IN_CHAT,
        0,
        false,
        extension_prompt_roles.USER,
    );
    return [prompt, wordLimitPrompt].filter(Boolean).join('\n\n');
}

async function updateMemory(messageId = -1, { notify = false } = {}) {
    const context = getContext();
    const chatId = context.getCurrentChatId();
    if (!chatId) throw new Error('请先打开一个聊天');
    const activeTask = memoryTasks.get(chatId);
    if (activeTask) {
        try {
            await activeTask;
        } catch {
            // The requested message still needs its own attempt after an older update fails.
        }
        if (getContext().getCurrentChatId() !== chatId) {
            throw new Error('聊天已切换，已丢弃排队中的记忆更新');
        }
        return updateMemory(messageId, { notify });
    }

    const chat = context.chat || [];
    const requestedId = Number(messageId);
    const assistantId = Number.isInteger(requestedId) && requestedId >= 0
        ? requestedId
        : chat.findLastIndex(message => !message?.is_user && !message?.is_system);
    const assistantMessage = chat[assistantId];
    if (!assistantMessage || assistantMessage.is_user || assistantMessage.is_system) {
        throw new Error('当前聊天还没有可整理的模型回复');
    }
    const latestUserId = chat
        .slice(0, assistantId)
        .findLastIndex(message => message?.is_user);
    if (latestUserId < 0) throw new Error('当前聊天还没有用户输入');

    const current = ensurePreset();
    if (!current?.memory.enabled || (!notify && (!getSettings().enabled || !current.memory.autoUpdate))) return current;
    if (!notify && current.memory.lastProcessedMessageId >= assistantId) return current;

    const task = (async () => {
        current.memory.status = 'updating';
        current.memory.error = '';
        getContext().saveMetadataDebounced();
        updateStatus();

        try {
            const start = latestUserId;
            const recentMessages = chat.slice(start, assistantId + 1)
                .filter(message => !message?.is_system && message?.mes)
                .map(message => ({
                    role: message.is_user ? 'user' : 'assistant',
                    name: String(message.name || ''),
                    content: stripInteractionOptions(message.mes).slice(0, 12000),
                }));
            const previousMemory = {
                characterStates: current.memory.characterStates.items
                    .filter(item => item.name?.value)
                    .map(item => plainFields(item, CHARACTER_STATE_FIELDS)),
                recentEvents: current.memory.history.events
                    .filter(item => item.event?.value && item.sourceMessageId !== assistantId)
                    .slice(-5)
                    .map(item => plainFields(item, MEMORY_EVENT_FIELDS)),
            };
            const protagonistName = String(context.name1 || '').trim();
            const requiredFavorabilityNames = previousMemory.characterStates
                .map(state => state.name)
                .filter(name => name && name.toLowerCase() !== protagonistName.toLowerCase());
            const participantNames = [...new Set(recentMessages
                .filter(message => message.role === 'assistant' && message.name)
                .map(message => message.name)
                .filter(name => name.toLowerCase() !== protagonistName.toLowerCase()))];
            const outlineTarget = getHistoryOutlineTarget(assistantMessage.mes);
            const updatePrompt = [
                    '请根据“最新消息”更新小说动态记忆。',
                    '只记录原文明确发生或明确变化的内容，不要创造、补全或推断未知信息。',
                    'characterStates 必须返回已有记忆中的全部主要角色，以及本轮新出现的主要角色；除 name 和 favorability 外，未变化字段返回空字符串。',
                    `主人公是“${protagonistName}”。主人公自身的 favorability 必须留空。`,
                    '每轮都必须重新评估所有非主人公角色对主人公的 favorability，并返回非空的“数字（简短关系说明）”，禁止留空或省略。旧值为空时，根据已有记忆和最新消息估算初值；完全没有依据时使用“0（陌生人）”。',
                    '每轮必须根据最新互动重新判定好感度是否发生变化：只有角色对主人公的态度确实改变时才调整数字；没有变化时保留原数字，禁止为了显示更新而机械增减。发生变化时，根据角色的主观感受决定升降：普通互动通常变化 1～3，明显帮助、亲密、冒犯或伤害通常变化 4～10，重大事件可变化 11～20。',
                    `本轮好感度必填角色：${requiredFavorabilityNames.join('、') || '无已有角色'}`,
                    `本轮直接参与、必须重点判断是否变化的角色：${participantNames.join('、') || '无'}`,
                    'event 必须把本轮用户输入和模型续写作为一个历史事件，简洁但保留因果、动机、心情和结果。',
                    `event.outlineAndDetails 应控制在约 ${outlineTarget} 个中文字符，即本轮模型正文的二十分之一左右。`,
                    `已有记忆：\n${JSON.stringify(previousMemory, null, 2)}`,
                    `最新消息：\n${JSON.stringify(recentMessages, null, 2)}`,
                ].join('\n\n');
            let parsed;
            let validationIssues = [];
            for (let attempt = 0; attempt < 2; attempt++) {
                const raw = await context.generateRaw({
                    prompt: [
                        updatePrompt,
                        attempt && validationIssues.length
                            ? `上次返回不合格：${validationIssues.join('；')}。请重新返回完整结果并严格修正。`
                            : '',
                    ].filter(Boolean).join('\n\n'),
                    systemPrompt: '你是小说角色状态和历史事件整理器。严格按照 JSON Schema 返回，不输出解释。',
                    jsonSchema: MEMORY_UPDATE_SCHEMA,
                });
                parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                validationIssues = validateMemoryUpdate(current, parsed, protagonistName);
                if (!validationIssues.length) break;
            }
            if (validationIssues.length) {
                throw new Error(`模型未按要求更新记忆：${validationIssues.join('；')}`);
            }
            if (getContext().getCurrentChatId() !== chatId) {
                throw new Error('聊天已切换，已丢弃本次记忆更新');
            }

            const next = applyMemoryUpdate(ensurePreset(), parsed, assistantId);
            getContext().chatMetadata[METADATA_KEY] = next;
            getContext().saveMetadataDebounced();
            refreshInjectedPrompt();
            renderPresetEditor();
            updateStatus();
            if (notify) toastr.success('角色状态与历史事件已更新', '小说记忆');
            return next;
        } catch (error) {
            if (getContext().getCurrentChatId() === chatId) {
                const preset = ensurePreset();
                preset.memory.status = 'error';
                preset.memory.error = String(error?.message || error);
                getContext().saveMetadataDebounced();
                renderPresetEditor();
                updateStatus();
            }
            if (notify) toastr.error(String(error?.message || error), '小说记忆更新失败');
            throw error;
        }
    })().finally(() => {
        memoryTasks.delete(chatId);
        updateStatus();
    });

    memoryTasks.set(chatId, task);
    return task;
}

async function mergeMemoryOutlines(preset, sourceMessageIds, context, chatId) {
    const ids = new Set(sourceMessageIds);
    const eventByMessageId = new Map(preset.memory.history.events
        .map(event => [event.sourceMessageId, event]));
    const outlines = [...ids].map(messageId => {
        const event = eventByMessageId.get(messageId);
        if (event) return formatMemoryEventOutline(event);
        const raw = stripInteractionOptions(context.chat?.[messageId]?.mes);
        return raw ? `[较早续写原文]\n${raw}` : '';
    }).filter(Boolean);
    const previousSummary = preset.memory.history.condensedSummary.value;
    if (!outlines.length && !previousSummary) throw new Error('没有可合并的剧情大纲');
    const targetCharacters = Math.max(200, Math.min(
        2000,
        Math.ceil([previousSummary, ...outlines].filter(Boolean).join('\n').length / 3),
    ));
    const raw = await context.generateRaw({
        prompt: [
            `把下面较早的剧情大纲合并成一个新的剧情大纲，不超过约 ${targetCharacters} 个中文字符。`,
            '严格保留人物关系变化、关键因果、承诺、伏笔、世界规则、时间顺序和未解决事项；删除重复描写，不得创造新事实。',
            previousSummary
                ? `已有合并大纲：\n${previousSummary}`
                : '',
            outlines.length ? `待合并剧情：\n${outlines.join('\n\n')}` : '',
        ].filter(Boolean).join('\n\n'),
        systemPrompt: '你是小说剧情大纲压缩器。只返回合并后的中文剧情大纲正文。',
        responseLength: 1024,
    });
    if (getContext().getCurrentChatId() !== chatId) {
        throw new Error('聊天已切换，已丢弃本次记忆压缩');
    }
    return applyMemoryOutlineMerge(preset, [...ids], String(raw || ''));
}

function plainFields(item, definitions) {
    return Object.fromEntries(definitions.map(([key]) => [key, String(item?.[key]?.value || '')]));
}

function validateMemoryUpdate(preset, update, protagonistName) {
    clearProtagonistFavorability(update?.characterStates, protagonistName);
    return [
        ...getFavorabilityUpdateIssues(
            preset.memory.characterStates.items.map(item => plainFields(item, CHARACTER_STATE_FIELDS)),
            update?.characterStates,
            protagonistName,
        ),
        ...getMemoryUpdateIssues(update),
    ];
}

function applyStreamingMemoryUpdate(text) {
    const embedded = parseEmbeddedMemoryUpdate(text);
    const context = getContext();
    const chatId = context.getCurrentChatId();
    const messageId = context.chat.length - 1;
    const taskKey = `${chatId}:${messageId}`;
    if (!chatId || messageId < 0) return;
    const preset = ensurePreset();
    if (!getSettings().enabled || !preset?.memory.enabled || !preset.memory.autoUpdate) return;
    if (embedded.update && !streamingMemoryUpdates.has(taskKey)) {
        const issues = validateMemoryUpdate(preset, embedded.update, context.name1);
        if (!issues.length) streamingMemoryUpdates.set(taskKey, embedded.update);
        return;
    }
    if (!/^### 下一步互动选项\s*$/mu.test(text)
        || streamingMemoryFallbacks.has(taskKey)) return;
    streamingMemoryFallbacks.add(taskKey);
    setTimeout(() => {
        if (getContext().getCurrentChatId() !== chatId || streamingMemoryUpdates.has(taskKey)) return;
        updateMemoryIfEnabled(messageId).catch(error => {
            console.error('[Story Preset] Failed to prefetch memory during option streaming', error);
        });
    }, 0);
}

async function updateMemoryIfEnabled(messageId) {
    const preset = ensurePreset();
    if (getSettings().enabled && preset?.memory.enabled && preset.memory.autoUpdate) {
        await updateMemory(Number(messageId));
    }
}

async function appendInteractionOptions(messageId) {
    const context = getContext();
    const chatId = context.getCurrentChatId();
    const preset = ensurePreset();
    const message = context.chat?.[Number(messageId)];
    if (!chatId || !preset?.style.enabled || !preset.style.nextStepOptions
        || !message || message.is_user || message.is_system) return;

    const existingOptions = parseInteractionOptions(message.mes);
    if (existingOptions.nextOptions) return;

    const recentMessages = context.chat.slice(-8)
        .filter(item => !item?.is_system && item?.mes)
        .map(item => ({
            role: item.is_user ? 'user' : 'assistant',
            content: stripInteractionOptions(item.mes).slice(-8000),
        }));
    const raw = await context.generateRaw({
        prompt: [
            '根据最新小说上下文生成请求的选项，不要续写正文。',
            '每组必须恰好四项，彼此有实质差异，符合角色已知信息、动机和当前处境，不剧透幕后真相。',
            '选项应能直接作为用户下一轮输入；不要添加编号、标题或解释。',
            `最新上下文：\n${JSON.stringify(recentMessages, null, 2)}`,
        ].join('\n\n'),
        systemPrompt: '你是角色扮演小说的分支选项整理器。严格按 JSON Schema 返回，不输出解释。',
        jsonSchema: {
            name: 'story_interaction_options',
            description: '生成小说续写后的交互选项',
            strict: true,
            value: {
                type: 'object',
                additionalProperties: false,
                required: ['nextOptions'],
                properties: {
                    nextOptions: {
                        type: 'array',
                        minItems: 4,
                        maxItems: 4,
                        items: { type: 'string' },
                        description: '四个可作为用户下一轮输入的不同互动行动',
                    },
                },
            },
        },
    });
    if (getContext().getCurrentChatId() !== chatId) return;
    const options = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const block = formatInteractionOptions(options);
    if (!block) return;

    const current = getContext().chat?.[Number(messageId)];
    if (!current) return;
    current.mes = `${stripInteractionOptions(current.mes)}\n\n${block}`;
    if (Array.isArray(current.swipes) && Number.isInteger(current.swipe_id)) {
        current.swipes[current.swipe_id] = current.mes;
    }
    getContext().updateMessageBlock(Number(messageId), current);
    renderInteractionOptions(messageId);
    await getContext().saveChat();
}

function renderInteractionOptions(messageId) {
    const context = getContext();
    const message = context.chat?.[Number(messageId)];
    if (!message) return;
    const groups = parseInteractionOptions(message.mes);
    const root = $(`#chat .mes[mesid="${Number(messageId)}"] .mes_text`);
    let heading = $();
    if (groups.nextOptions) {
        heading = root.find('h3').filter((_, element) => $(element).text().trim() === '下一步互动选项').first();
        const items = heading.nextAll('ol').first().children('li');
        items.slice(0, 4).each((index, element) => {
            $(element)
                .addClass('story-preset-interaction-option')
                .attr({ role: 'button', tabindex: 0, title: '点击填入输入框' })
                .data('storyPresetOption', groups.nextOptions[index]);
        });
    }

    root.children('.story-preset-interaction-progress').remove();
    const taskKey = `${context.getCurrentChatId()}:${messageId}`;
    const state = interactionLoadStates.get(taskKey);
    const optionStart = heading;
    const optionContent = optionStart?.add(optionStart.nextAll()) || $();
    optionContent.toggleClass('story-preset-options-hidden', state?.options === 'pending');
    if (!state) return;

    const finished = status => ['ready', 'skipped'].includes(status);
    const completed = [state.memory, state.options].filter(finished).length;
    const failed = state.memory === 'error' || state.options === 'error';
    const optionsReady = finished(state.options);
    const title = state.options === 'error'
        ? '选项生成失败'
        : state.memory === 'error'
            ? '记忆更新失败，选项仍可使用'
            : optionsReady && state.memory === 'pending'
                ? '选项已就绪，记忆正在后台更新'
                : '正在准备下一步交互';
    const label = status => ({
        pending: '处理中',
        ready: '已完成',
        skipped: '已跳过',
        error: '失败',
    })[status] || status;
    const progress = $(`
        <section class="story-preset-interaction-progress" role="status" aria-live="polite">
            <div class="story-preset-interaction-progress-head">
                <span><i class="fa-solid ${failed ? 'fa-triangle-exclamation' : 'fa-hourglass-half'}" aria-hidden="true"></i> ${title}</span>
                <b>${completed}/2</b>
            </div>
            <progress max="2" value="${completed}" aria-label="记忆和选项加载进度"></progress>
            <div class="story-preset-interaction-progress-steps">
                <span data-state="${state.memory}">记忆更新：${label(state.memory)}</span>
                <span data-state="${state.options}">选项更新：${label(state.options)}</span>
            </div>
            ${failed ? `<button type="button" class="menu_button story-preset-interaction-retry" data-message-id="${Number(messageId)}">重新加载</button>` : ''}
            ${state.error ? `<small>${escapeHtml(state.error)}</small>` : ''}
        </section>
    `);
    if (optionStart?.length) progress.insertBefore(optionStart);
    else root.append(progress);
}

function hideStreamingMemoryPayload(root) {
    const text = root?.textContent || '';
    const embedded = parseEmbeddedMemoryUpdate(text);
    if (!embedded.range) return;
    const [markerIndex, removeThrough] = embedded.range;
    const boundary = offset => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let consumed = 0;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const end = consumed + node.data.length;
            if (offset <= end) return [node, Math.max(0, offset - consumed)];
            consumed = end;
        }
        return [root, root.childNodes.length];
    };
    const [startNode, startOffset] = boundary(markerIndex);
    const [endNode, endOffset] = boundary(removeThrough);
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    range.deleteContents();
}

function settleInteractionLoad(taskKey, messageId, part, status, error = '') {
    const state = interactionLoadStates.get(taskKey);
    if (!state) return;
    state[part] = status;
    if (error) state.error = error;
    if (['ready', 'skipped'].includes(state.memory) && ['ready', 'skipped'].includes(state.options)) {
        interactionLoadStates.delete(taskKey);
    }
    renderInteractionOptions(messageId);
}

function schedulePostGeneration(messageId, type) {
    if (!getSettings().enabled || type === 'first_message') return;
    const context = getContext();
    const chatId = context.getCurrentChatId();
    const taskKey = `${chatId}:${messageId}`;
    if (!chatId || postGenerationTasks.has(taskKey)) return;
    let preset = ensurePreset();
    const message = context.chat?.[Number(messageId)];
    if (!preset || !message || message.is_user || message.is_system) return;
    const memoryEnabled = preset.memory.enabled && preset.memory.autoUpdate;
    const embeddedMemory = parseEmbeddedMemoryUpdate(message.mes);
    const streamedMemory = streamingMemoryUpdates.get(taskKey);
    streamingMemoryUpdates.delete(taskKey);
    let embeddedMemoryReady = false;
    let messageChanged = false;
    if (embeddedMemory.found) {
        message.mes = embeddedMemory.body;
        if (Array.isArray(message.swipes) && Number.isInteger(message.swipe_id)) {
            message.swipes[message.swipe_id] = message.mes;
        }
        context.updateMessageBlock(Number(messageId), message);
        messageChanged = true;
    }
    const memoryUpdate = message.gen_finished ? (streamedMemory || embeddedMemory.update) : null;
    if (memoryEnabled && memoryUpdate) {
        const issues = validateMemoryUpdate(preset, memoryUpdate, context.name1);
        if (!issues.length) {
            preset = applyMemoryUpdate(preset, memoryUpdate, Number(messageId));
            context.chatMetadata[METADATA_KEY] = preset;
            context.saveMetadataDebounced();
            refreshInjectedPrompt();
            renderPresetEditor();
            embeddedMemoryReady = true;
        } else {
            console.warn('[Story Preset] Embedded memory is incomplete; using background fallback', issues);
        }
    } else if (embeddedMemory.error) {
        console.warn('[Story Preset] Embedded memory is invalid; using background fallback', embeddedMemory.error);
    }
    const loadState = {
        memory: memoryEnabled ? (embeddedMemoryReady ? 'ready' : 'pending') : 'skipped',
        options: preset.style.enabled && preset.style.nextStepOptions
            ? 'pending'
            : 'skipped',
        error: '',
    };
    if (loadState.memory === 'pending' || loadState.options === 'pending') {
        interactionLoadStates.set(taskKey, loadState);
    }
    renderInteractionOptions(messageId);

    if (memoryEnabled && !embeddedMemoryReady) {
        context.chatMetadata[METADATA_KEY] = stageMemoryEvent(preset, message.mes, Number(messageId));
        context.saveMetadataDebounced();
        refreshInjectedPrompt();
        renderPresetEditor();
    }

    const task = (async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (getContext().getCurrentChatId() !== chatId) {
            settleInteractionLoad(taskKey, messageId, 'memory', 'error', '聊天已切换，请返回后重新加载。');
            settleInteractionLoad(taskKey, messageId, 'options', 'error');
            return;
        }
        if (messageChanged) await getContext().saveChat();
        await (loadState.memory === 'pending'
            ? updateMemoryIfEnabled(Number(messageId))
                .then(() => settleInteractionLoad(taskKey, messageId, 'memory', 'ready'))
                .catch(error => {
                    console.error('[Story Preset] Failed to update memory', error);
                    settleInteractionLoad(taskKey, messageId, 'memory', 'error', String(error?.message || error));
                })
            : Promise.resolve());
        if (getContext().getCurrentChatId() !== chatId) {
            settleInteractionLoad(taskKey, messageId, 'options', 'error', '聊天已切换，请返回后重新加载。');
            return;
        }
        await (loadState.options === 'pending'
            ? appendInteractionOptions(Number(messageId))
                .then(() => settleInteractionLoad(taskKey, messageId, 'options', 'ready'))
                .catch(error => {
                    console.error('[Story Preset] Failed to generate interaction options', error);
                    settleInteractionLoad(taskKey, messageId, 'options', 'error', String(error?.message || error));
                    toastr.warning(String(error?.message || error), '续写选项生成失败');
                })
            : Promise.resolve());
    })().finally(() => {
        postGenerationTasks.delete(taskKey);
        streamingMemoryFallbacks.delete(taskKey);
        updateStatus();
    });

    postGenerationTasks.set(taskKey, task);
    updateStatus();
}

async function storyPresetIntercept(_chat, _contextSize, _abort, type) {
    const currentChatId = getContext().getCurrentChatId();
    alignPromptMessageIds(_chat, getContext().chat || []);
    if (currentChatId && type === 'continue') {
        const context = getContext();
        const messageId = context.chat.findLastIndex(message => !message?.is_user && !message?.is_system);
        const message = context.chat[messageId];
        const body = stripInteractionOptions(message?.mes);
        if (message && body !== String(message.mes || '').trimEnd()) {
            message.mes = body;
            if (Array.isArray(message.swipes) && Number.isInteger(message.swipe_id)) {
                message.swipes[message.swipe_id] = body;
            }
            context.updateMessageBlock(messageId, message);
            await context.saveChat();
            const promptMessage = _chat.find(item => item?.index === messageId);
            if (promptMessage) promptMessage.mes = body;
        }
    }

    const settings = getSettings();
    if (!settings.enabled || ['quiet', 'impersonate'].includes(type)) {
        refreshInjectedPrompt();
        return;
    }

    let preset = ensurePreset();
    if (!preset) return;
    let prompt = refreshInjectedPrompt();
    let plan;
    let summaryOnlyRetried = false;
    try {
        for (let attempt = 0; attempt < 8; attempt++) {
            plan = await compactStoryContext(
                _chat,
                preset,
                _contextSize,
                text => getTokenCountAsync(text, 0),
                { basePrompt: prompt, preserveRawTokens: PRESERVED_RAW_HISTORY_TOKENS },
            );
            if (!plan.overBudget) break;

            const hasSummary = Boolean(preset.memory.history.condensedSummary.value);
            if (!plan.mergeSourceMessageIds.length) {
                if (!hasSummary || summaryOnlyRetried) break;
                summaryOnlyRetried = true;
            }
            preset = await mergeMemoryOutlines(
                preset,
                plan.mergeSourceMessageIds,
                getContext(),
                currentChatId,
            );
            getContext().chatMetadata[METADATA_KEY] = preset;
            getContext().saveMetadataDebounced();
            prompt = refreshInjectedPrompt();
        }
    } catch (error) {
        _abort(true);
        toastr.error(String(error?.message || error), '小说上下文压缩失败');
        throw error;
    }

    if (!plan || plan.overBudget) {
        const error = `基础设置与最近 ${PRESERVED_RAW_HISTORY_TOKENS.toLocaleString()} token 原文无法同时放入当前上下文预算`;
        console.error(`[Story Preset] ${error}`);
        toastr.error(error, '小说上下文预算不足');
        _abort(true);
        return;
    }
    _chat.splice(0, _chat.length, ...plan.messages);
    renderPresetEditor();
    updateStatus();
}

function renderPresetEditor() {
    const container = $('#story_preset_editor');
    if (!container.length) return;
    const hasChat = Boolean(getContext().getCurrentChatId());
    const preset = ensurePreset() || createDefaultPreset();
    const eventCount = preset.memory.history.events.filter(event => event?.event?.value).length;
    const selectedTagCount = Object.values(preset.style.tags).filter(Boolean).length
        + Number(preset.style.customStyle.enabled && preset.style.customStyle.value.trim());

    const foundation = [
        `<div class="story-preset-source-policy">
            <i class="fa-solid fa-book-bookmark" aria-hidden="true"></i>
            <div>
                <strong>角色卡与世界书使用原文</strong>
                <p>由 SillyTavern 放在对话历史之前；本扩展不再提取、改写、删除或压缩这些内容。</p>
            </div>
        </div>`,
        renderSection('开头提示词', 'opening-section', true, renderField(
            '开头提示词',
            'opening',
            preset.opening,
            { rows: 4 },
        )),
    ].join('');
    const writing = [
        renderStyle(preset),
        renderSection(
            '目标字数（软限制）',
            'word-limit',
            true,
            `${renderSimpleInput('每轮正文建议字数', 'wordLimit.value', preset.wordLimit.value, 'number', '默认 2000')}
            <p class="story-preset-note">只作为写作目标传给模型；不会自动续写、截断正文或修改模型的回复 token 上限。</p>`,
        ),
    ].join('');
    const memory = [
        renderCheckbox('每次续写自动更新记忆（可能产生额外请求）', 'memory.autoUpdate', preset.memory.autoUpdate),
        '<p class="story-preset-note">关闭后继续使用已有记忆。需要记录最近一轮时，点击「立即更新记忆」。</p>',
        renderCharacterStates(preset),
        renderHistory(preset),
        renderCompression(preset),
    ].join('');

    container.html(`
        ${hasChat ? '' : '<div class="story-preset-preview-note"><i class="fa-solid fa-eye"></i> 当前为完整预览；打开聊天后即可编辑并按聊天独立保存。</div>'}
        <fieldset class="story-preset-editor-fields" ${hasChat ? '' : 'disabled'}>
            ${renderOverview(eventCount, selectedTagCount)}
            ${renderModule('01', 'foundation', '原文设定', '角色卡与世界书始终保持原文并置于对话历史之前。', foundation)}
            ${renderModule('02', 'writing', '写作方式', '控制语言、题材、叙事倾向与篇幅。', writing)}
            ${renderModule('03', 'memory', '动态记忆', '跟踪角色变化与历史事件。', memory)}
        </fieldset>
    `);
}

function renderOverview(eventCount, selectedTagCount) {
    return `
        <nav class="story-preset-overview" aria-label="小说预设分区">
            <a href="#story_preset_module_foundation">
                <span>01</span>
                <b>原文设定</b>
                <small>角色卡与世界书原文</small>
            </a>
            <a href="#story_preset_module_writing">
                <span>02</span>
                <b>写作方式</b>
                <small id="story_preset_style_count">${selectedTagCount} 个标签 · 文风与篇幅</small>
            </a>
            <a href="#story_preset_module_memory">
                <span>03</span>
                <b>动态记忆</b>
                <small>${eventCount} 个事件 · 动态记忆</small>
            </a>
        </nav>
        <div class="story-preset-quick-actions">
            <button type="button" id="story_preset_memory_update" class="menu_button">
                <i class="fa-solid fa-rotate" aria-hidden="true"></i> 立即更新记忆
            </button>
        </div>
    `;
}

function renderModule(number, id, title, description, content) {
    return `
        <section class="story-preset-module" id="story_preset_module_${id}">
            <header class="story-preset-module-header">
                <span class="story-preset-module-number" aria-hidden="true">${number}</span>
                <div>
                    <h3>${escapeHtml(title)}</h3>
                    <p>${escapeHtml(description)}</p>
                </div>
            </header>
            <div class="story-preset-module-content">${content}</div>
        </section>
    `;
}

function renderStyle(preset) {
    const style = preset.style;
    const body = [
        renderField('语言', 'style.language', style.language, { rows: 2 }),
        renderTagLibrary(style),
        renderRadioGroup('叙事人称', 'style.pointOfView.value', style.pointOfView.value, PRESET_OPTIONS.pointOfView),
        renderContentRatios(style),
        renderRadioGroup('剧情发展自由度', 'style.plotFreedom', style.plotFreedom, PRESET_OPTIONS.levels),
        renderChoiceGroup('段落设置', 'style.paragraphRules', style.paragraphRules, PRESET_OPTIONS.paragraphRules),
        renderField('自然段字数限制', 'style.paragraphLength', style.paragraphLength, { rows: 1 }),
        renderField('语气与情感符号', 'style.symbols', style.symbols, { rows: 8 }),
        `<details class="story-preset-subsection" open>
            <summary><b>续写后的交互</b></summary>
            <div class="story-preset-section-content">
                ${renderCheckbox('每次续写完成后提供 4 个下一步互动选项', 'style.nextStepOptions', style.nextStepOptions)}
                <p class="story-preset-note">选项会随正文一起显示在末尾；点击即可填入输入框，也可以拒绝并自由输入。</p>
            </div>
        </details>`,
    ].join('');
    return renderSection('文风', 'style', style.enabled, body, 'style.enabled');
}

function renderCharacterStates(preset) {
    const protagonistName = String(getContext().name1 || '').trim().toLowerCase();
    const cards = preset.memory.characterStates.items.map((state, index) => {
        const isProtagonist = protagonistName
            && String(state.name.value || '').trim().toLowerCase() === protagonistName;
        const fields = CHARACTER_STATE_FIELDS.filter(([key]) => key !== 'favorability' || !isProtagonist);
        return `
        <details class="story-preset-character story-preset-record">
            <summary>
                <b>${index + 1}. ${state.name.value ? escapeHtml(state.name.value) : '未命名角色'}</b>
                ${isProtagonist ? '<span>主人公</span>' : ''}
            </summary>
            <div class="story-preset-record-content">
                <div class="story-preset-character-header">
                    <span>当前状态</span>
                    <button type="button" class="menu_button story-preset-delete-state" data-index="${index}" aria-label="删除角色状态 ${index + 1}">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
                ${renderGroupedRequiredFields(
                    fields,
                    `memory.characterStates.items.${index}`,
                    state,
                    key => key === 'favorability' ? '例如：35（朋友）；表示该角色对主人公的态度' : '',
                )}
            </div>
        </details>
    `;
    }).join('');

    const favorabilityGuide = `
        <details class="story-preset-guide">
            <summary>好感度区间说明</summary>
            <div class="story-preset-guide-grid">
                <span>-100～-80：生死之仇</span><span>-79～-60：强烈报复</span>
                <span>-59～-40：敌对</span><span>-39～-20：厌恶</span>
                <span>-19～-1：看不顺眼</span><span>0：陌生人</span>
                <span>1～20：普通关系</span><span>21～40：朋友</span>
                <span>41～60：亲密或萌生恋情</span><span>61～80：挚友、亲人或恋人</span>
                <span>81～100：感情深厚</span><span>101+：失去自我的极端依附</span>
            </div>
        </details>
    `;
    const body = `
        <p class="story-preset-note">这里只保存会随剧情变化的当前状态。主人公不记录自身好感度；其他角色的好感度均表示其对主人公的态度。</p>
        <div class="story-preset-toolbar">
            <button type="button" id="story_preset_add_state" class="menu_button">
                <i class="fa-solid fa-user-plus"></i> 添加主要角色状态
            </button>
        </div>
        ${favorabilityGuide}
        ${cards}
    `;
    return renderSection(
        '角色当前状态',
        'character-states',
        true,
        body,
    );
}

function renderHistory(preset) {
    const history = preset.memory.history;
    const contextFields = [
        renderArchiveField('更早剧情的合并大纲', history.condensedSummary),
    ].filter(Boolean).join('');
    const events = history.events
        .filter(event => event.event?.value)
        .map((event, index) => `
        <details class="story-preset-record story-preset-archive-entry">
            <summary>
                <b>${index + 1}. ${escapeHtml(event.event.value.slice(0, 56))}</b>
                <span>自动提取</span>
            </summary>
            <div class="story-preset-record-content">
                <dl class="story-preset-archive-fields">
                    ${MEMORY_EVENT_FIELDS.map(([key, label]) => renderArchiveField(label, event[key])).join('')}
                </dl>
            </div>
        </details>
    `).join('');

    const body = `
        <p class="story-preset-note">以下内容由模型自动整理并用于续写，只读展示，不需要手工添加或维护。</p>
        ${contextFields ? `<dl class="story-preset-archive-fields story-preset-archive-context">${contextFields}</dl>` : ''}
        ${events || '<p class="story-preset-empty">生成回复后，历史事件会自动出现在这里。</p>'}
    `;
    return renderSection('历史上下文', 'history', true, body, '', false);
}

function renderArchiveField(label, value) {
    const text = String(value?.value || '').trim();
    if (!text) return '';
    return `<div class="story-preset-archive-field">
        <dt>${escapeHtml(label)}</dt>
        <dd>${escapeHtml(text).replaceAll('\n', '<br>')}</dd>
    </div>`;
}

function renderCompression() {
    const body = `
        <p class="story-preset-note">只保留当前用户输入；最近 ${PRESERVED_RAW_HISTORY_TOKENS.toLocaleString()} token 的续写原文始终保持原样。超过上下文预算时，较早原文会依次替换为事件详情；仍不足时，从后往前只保留剧情大纲；再不足时，合并最早的一批剧情大纲。</p>
        <p class="story-preset-note">这里只整理扩展自己的动态记忆，角色卡与世界书永不参与压缩。</p>
    `;
    return renderSection(
        '记忆更新与归档',
        'compression',
        true,
        body,
        '',
    );
}

function renderSection(title, id, enabled, content, enabledPath = '', open = true) {
    const toggle = enabledPath
        ? `<label class="checkbox_label story-preset-section-control">
                <input type="checkbox" data-preset-path="${enabledPath}" ${enabled ? 'checked' : ''}>
                <span>在生成时使用${escapeHtml(title)}</span>
            </label>`
        : '';
    return `
        <details class="story-preset-section" id="story_preset_${id}" ${open ? 'open' : ''}>
            <summary>
                <b>${escapeHtml(title)}</b>
                ${enabledPath ? '<span class="story-preset-section-state" aria-hidden="true"></span>' : ''}
            </summary>
            <div class="story-preset-section-content">
                ${toggle}
                ${content}
            </div>
        </details>
    `;
}

function renderField(label, path, value, { rows = 3, placeholder = '' } = {}) {
    return `
        <div class="story-preset-field">
            <label class="checkbox_label">
                <input type="checkbox" data-preset-path="${path}.enabled" ${value.enabled ? 'checked' : ''}>
                <span>${escapeHtml(label)}</span>
            </label>
            <textarea class="text_pole" rows="${rows}" data-preset-path="${path}.value" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value.value)}</textarea>
        </div>
    `;
}

function renderRequiredField(label, path, value, { rows = 3, placeholder = '' } = {}) {
    return `
        <label class="story-preset-required-field">
            <span>${escapeHtml(label)}</span>
            <textarea class="text_pole" rows="${rows}" data-preset-path="${path}" placeholder="${escapeHtml(placeholder)}">${escapeHtml(value)}</textarea>
        </label>
    `;
}

function renderGroupedRequiredFields(definitions, basePath, item, placeholderFor = () => '') {
    let previousGroup = '';
    return definitions.map(([key, label, group = '']) => {
        const heading = group && group !== previousGroup
            ? `<h5 class="story-preset-field-group">${escapeHtml(group)}</h5>`
            : '';
        previousGroup = group;
        return heading + renderRequiredField(
            label,
            `${basePath}.${key}.value`,
            item[key].value,
            { placeholder: placeholderFor(key) },
        );
    }).join('');
}

function renderSimpleInput(label, path, value, type = 'text', placeholder = '') {
    return `
        <label class="story-preset-simple-input">
            <span>${escapeHtml(label)}</span>
            <input class="text_pole" type="${type}" min="1" data-preset-path="${path}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">
        </label>
    `;
}

function renderCheckbox(label, path, checked) {
    return `
        <label class="checkbox_label story-preset-option">
            <input type="checkbox" data-preset-path="${path}" ${checked ? 'checked' : ''}>
            <span>${escapeHtml(label)}</span>
        </label>
    `;
}

function renderChoiceGroup(label, basePath, values, labels) {
    return `
        <fieldset class="story-preset-choices">
            <legend>${escapeHtml(label)}</legend>
            <div class="story-preset-choice-grid">
                ${Object.entries(labels).map(([key, text]) => `
                    <label class="checkbox_label">
                        <input type="checkbox" data-preset-path="${basePath}.${key}" ${values[key] ? 'checked' : ''}>
                        <span>${escapeHtml(text)}</span>
                    </label>
                `).join('')}
            </div>
        </fieldset>
    `;
}

function renderContentRatios(style) {
    return `
        <details class="story-preset-subsection" open>
            <summary><b>文本内容占比</b></summary>
            <div class="story-preset-section-content">
                <p class="story-preset-note">开启的项目只作为低、中、高写作倾向传给模型，不做硬性比例检测。</p>
                ${Object.entries(PRESET_OPTIONS.contentRatios).map(([key, label]) =>
                    renderToggleRadioGroup(label, `style.contentRatios.${key}`, style.contentRatios[key], PRESET_OPTIONS.levels)
                ).join('')}
            </div>
        </details>
    `;
}

function renderToggleRadioGroup(label, basePath, setting, labels) {
    const name = `story_preset_${basePath.replace(/[^a-z0-9]+/gi, '_')}`;
    return `
        <fieldset class="story-preset-choices">
            <legend>${escapeHtml(label)}</legend>
            <div class="story-preset-choice-grid">
                <label class="checkbox_label">
                    <input type="checkbox" data-preset-path="${basePath}.enabled" ${setting.enabled ? 'checked' : ''}>
                    <span>启用</span>
                </label>
                ${Object.entries(labels).map(([key, text]) => `
                    <label class="checkbox_label">
                        <input type="radio" name="${name}" data-preset-path="${basePath}.level" value="${escapeHtml(key)}" ${setting.level === key ? 'checked' : ''}>
                        <span>${escapeHtml(text)}</span>
                    </label>
                `).join('')}
            </div>
        </fieldset>
    `;
}

function renderTagLibrary(style) {
    return `
        <fieldset class="story-preset-tag-library">
            <legend>小说标签</legend>
            <p class="story-preset-note">可叠加多个标签；每个标签单独选档。500 档适合日常使用，2000 档会占用更多上下文。</p>
            <div class="story-preset-tag-list">
                ${Object.entries(PRESET_OPTIONS.tags).map(([key, label]) => `
                    <div class="story-preset-tag-row">
                        <label class="story-preset-tag-toggle">
                            <input type="checkbox" data-preset-path="style.tags.${key}" ${style.tags[key] ? 'checked' : ''}>
                            <span class="story-preset-tag-name">${escapeHtml(label)}</span>
                            <span class="story-preset-tag-state" aria-hidden="true"></span>
                        </label>
                        <fieldset class="story-preset-tag-levels">
                            <legend class="story-preset-visually-hidden">${escapeHtml(label)}档位</legend>
                            ${(PRESET_OPTIONS.tagAvailability[key] || []).map(level => `
                                <label>
                                    <input
                                        type="radio"
                                        name="story_preset_tag_${key}_level"
                                        data-preset-path="style.tagLevels.${key}"
                                        value="${escapeHtml(level)}"
                                        ${style.tagLevels[key] === level ? 'checked' : ''}
                                    >
                                    <span>${escapeHtml(PRESET_OPTIONS.tagLevels[level])}<small>${escapeHtml(level)}</small></span>
                                </label>
                            `).join('')}
                        </fieldset>
                    </div>
                `).join('')}
            </div>
            <div class="story-preset-custom-style">
                <span class="story-preset-custom-style-kicker"><i class="fa-solid fa-pen-nib" aria-hidden="true"></i> 自定义旁批</span>
                ${renderField('加入自定义文风', 'style.customStyle', style.customStyle, {
                    rows: 4,
                    placeholder: '填写你自己的叙事、语言或节奏要求',
                })}
            </div>
        </fieldset>
    `;
}

function renderRadioGroup(label, path, value, labels) {
    const name = `story_preset_${path.replace(/[^a-z0-9]+/gi, '_')}`;
    return `
        <fieldset class="story-preset-choices">
            <legend>${escapeHtml(label)}</legend>
            <div class="story-preset-choice-grid">
                ${Object.entries(labels).map(([key, text]) => `
                    <label class="checkbox_label">
                        <input type="radio" name="${name}" data-preset-path="${path}" value="${escapeHtml(key)}" ${value === key ? 'checked' : ''}>
                        <span>${escapeHtml(text)}</span>
                    </label>
                `).join('')}
            </div>
        </fieldset>
    `;
}

function setPath(target, path, value) {
    const parts = path.split('.');
    const last = parts.pop();
    let current = target;
    for (const part of parts) {
        if (current?.[part] === undefined) return false;
        current = current[part];
    }
    if (!current || last === undefined || !Object.hasOwn(current, last)) return false;
    current[last] = value;
    return true;
}

function statusDetails() {
    const settings = getSettings();
    const preset = ensurePreset();
    const chatId = getContext().getCurrentChatId();
    if (!chatId) return ['no-chat', '小说预设：请先打开聊天'];
    if (!settings.enabled) return ['disabled', '小说预设：已停用'];
    if (!preset) return ['empty', '小说预设：待初始化'];
    if ([...postGenerationTasks.keys()].some(key => key.startsWith(`${chatId}:`))) return ['updating', '小说预设：正在完成记忆与选项更新…'];
    if (memoryTasks.has(chatId)) return ['updating', '小说记忆：正在更新角色状态与历史事件…'];
    if (preset.memory.status === 'updating') return ['updating', '小说记忆：正在更新角色状态与历史事件…'];
    if (preset.memory.status === 'error') return ['error', `小说记忆：更新失败（${preset.memory.error}）`];
    return ['ready', '小说预设：角色卡与世界书使用原文；文风与记忆已启用'];
}

function updateStatus() {
    const [status, text] = statusDetails();
    const statusElements = $('#story_preset_status_text, #story_preset_panel_status');
    statusElements.text(text);
    $('#story_preset_panel_status').attr('data-status', status);
    $('#story_preset_status_bar')
        .attr('data-status', status)
        .attr('title', text);
    const hasChat = Boolean(getContext().getCurrentChatId());
    const busy = status === 'updating';
    $('#story_preset_reset').prop('disabled', !hasChat);
    $('#story_preset_memory_update').prop('disabled', !hasChat || busy);
}

function bindUi() {
    $('#story_preset_enabled').on('change', function () {
        getSettings().enabled = this.checked;
        saveSettingsDebounced();
        refreshInjectedPrompt();
        updateStatus();
    });

    $('#story_preset_editor').on('input change', '[data-preset-path]', function () {
        const preset = ensurePreset();
        if (!preset) return;
        const value = this.type === 'checkbox' ? this.checked : this.value;
        if (setPath(preset, this.dataset.presetPath, value)) {
            savePreset();
            if (this.dataset.presetPath.startsWith('style.tags.')
                || this.dataset.presetPath.startsWith('style.customStyle.')) {
                const count = Object.values(preset.style.tags).filter(Boolean).length
                    + Number(preset.style.customStyle.enabled && preset.style.customStyle.value.trim());
                $('#story_preset_style_count').text(`${count} 个标签 · 文风与篇幅`);
            }
        }
    });

    $('#story_preset_editor').on('click', '#story_preset_add_state', () => {
        const preset = ensurePreset();
        if (!preset) return;
        preset.memory.characterStates.items.push(createCharacterState());
        savePreset();
        renderPresetEditor();
    });

    $('#story_preset_editor').on('click', '.story-preset-delete-state', function () {
        const preset = ensurePreset();
        const index = Number(this.dataset.index);
        if (!preset || !Number.isInteger(index)) return;
        if (!window.confirm(`删除主要角色 ${index + 1} 的全部动态状态？`)) return;
        preset.memory.characterStates.items.splice(index, 1);
        savePreset();
        renderPresetEditor();
    });

    $('#story_preset_editor').on('click', '#story_preset_memory_update', async () => {
        try {
            await updateMemory(-1, { notify: true });
        } catch {
            // updateMemory already exposes the visible error state.
        }
    });

    $('#chat').on('click keydown', '.story-preset-interaction-option', function (event) {
        if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        $('#send_textarea')
            .val(String($(this).data('storyPresetOption') || $(this).text()).trim())
            .trigger('input')
            .trigger('focus');
    });

    $('#chat').on('click', '.story-preset-interaction-retry', function () {
        schedulePostGeneration(Number(this.dataset.messageId), 'retry');
    });

    $('#story_preset_reset').on('click', () => {
        if (!getContext().getCurrentChatId()) return;
        if (!window.confirm('清空当前聊天的全部小说预设并恢复当前默认值？')) return;
        getContext().chatMetadata[METADATA_KEY] = createDefaultPreset();
        getContext().saveMetadataDebounced();
        refreshInjectedPrompt();
        renderPresetEditor();
        updateStatus();
    });

    const openSidebar = () => {
        if (!$('#story_preset_drawer_content').hasClass('openDrawer')) {
            $('#story_preset_drawer .drawer-toggle').trigger('click');
        }
    };
    $('#story_preset_status_bar').on('click', event => {
        if ($(event.target).closest('button').length) return;
        openSidebar();
    });
    $('#story_preset_status_bar').on('keydown', event => {
        if ($(event.target).closest('button').length) return;
        if (['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            openSidebar();
        }
    });
}

async function init() {
    const settings = getSettings();
    const html = await renderExtensionTemplateAsync('third-party/sillytavern-story-preset', 'settings');
    $('#extensions-settings-button').after(`
        <div id="story_preset_drawer" class="drawer">
            <div class="drawer-toggle">
                <div
                    id="story_preset_drawer_icon"
                    class="drawer-icon fa-solid fa-feather-pointed fa-fw closedIcon interactable"
                    title="小说预设"
                    role="button"
                    aria-label="打开小说预设侧边栏"
                    tabindex="0"
                ></div>
            </div>
            <div id="story_preset_drawer_content" class="drawer-content closedDrawer fillRight">
                ${html}
            </div>
        </div>
    `);
    $('#story_preset_drawer .drawer-toggle').on('click', doNavbarIconClick);
    $('#story_preset_drawer_icon').on('keydown', event => {
        if (['Enter', ' '].includes(event.key)) {
            event.preventDefault();
            $('#story_preset_drawer .drawer-toggle').trigger('click');
        }
    });
    $('#form_sheld').prepend(`
        <div id="story_preset_status_bar" role="status" aria-live="polite" tabindex="0">
            <span id="story_preset_status_text"></span>
        </div>
    `);
    const chatElement = document.getElementById('chat');
    new MutationObserver(() => {
        hideStreamingMemoryPayload(chatElement.querySelector('.mes:last-child .mes_text'));
    }).observe(chatElement, { childList: true, characterData: true, subtree: true });

    $('#story_preset_enabled').prop('checked', settings.enabled);
    bindUi();
    renderPresetEditor();
    refreshInjectedPrompt();
    updateStatus();

    eventSource.on(event_types.CHAT_CHANGED, () => {
        streamingMemoryUpdates.clear();
        streamingMemoryFallbacks.clear();
        renderPresetEditor();
        refreshInjectedPrompt();
        updateStatus();
        setTimeout(() => getContext().chat.forEach((_, index) => renderInteractionOptions(index)), 0);
    });
    eventSource.on(event_types.STREAM_TOKEN_RECEIVED, applyStreamingMemoryUpdate);
    eventSource.on(event_types.CHARACTER_MESSAGE_RENDERED, schedulePostGeneration);
}

globalThis.storyPresetIntercept = storyPresetIntercept;
jQuery(init);
