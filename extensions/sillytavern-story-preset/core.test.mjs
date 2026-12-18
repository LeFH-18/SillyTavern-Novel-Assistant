import test from 'node:test';
import assert from 'node:assert/strict';
import {
    CHARACTER_FIELDS,
    CHARACTER_INITIALIZATION_SCHEMA,
    CHARACTER_STATE_FIELDS,
    DEFAULT_OPENING_PROMPT,
    DEFAULT_SYMBOL_PROMPT,
    PREVIOUS_DEFAULT_OPENING_PROMPT,
    PRESERVED_RAW_HISTORY_TOKENS,
    PRESET_OPTIONS,
    WORLD_FIELDS,
    applyExtraction,
    applyMemoryOutlineMerge,
    applyMemoryUpdate,
    alignMemoryEventSources,
    buildCharacterInitializationPrompt,
    buildPresetPrompt,
    buildWordLimitNudge,
    clearProtagonistFavorability,
    compactStoryContext,
    countBodyCharacters,
    countStoryCharacters,
    createDefaultPreset,
    createMemoryEvent,
    fingerprintSource,
    formatInteractionOptions,
    formatMemoryEventDetail,
    formatMemoryEventOutline,
    getFavorabilityUpdateIssues,
    getHistoryOutlineTarget,
    getMemoryUpdateIssues,
    hasRequiredCharacters,
    normalizePreset,
    parseEmbeddedMemoryUpdate,
    parseInteractionOptions,
    parseCharacterInitialization,
    stageMemoryEvent,
    stripInteractionOptions,
} from './core.js';
import { STYLE_TAGS } from './style-presets.js';

const plainFields = (definitions, values = {}) => Object.fromEntries(
    definitions.map(([key]) => [key, String(values[key] || '')]),
);

test('文风档位不覆盖专用人称选项', () => {
    const personGuidance = /人称|视角|限知|全知|叙述者|上帝之眼/;
    for (const tag of Object.values(STYLE_TAGS)) {
        for (const [level, content] of Object.entries(tag.levels)) {
            assert.doesNotMatch(content, personGuidance, `${tag.label} ${level} 档包含人称或视角提示`);
        }
    }
});

test('每轮好感度必须重新判定并补齐空值', () => {
    const previous = [
        { name: '陈莫', favorability: '' },
        { name: '莉绪', favorability: '35（朋友）' },
        { name: '店长', favorability: '' },
    ];
    assert.deepEqual(getFavorabilityUpdateIssues(previous, [
        { name: '陈莫', favorability: '100（自恋）' },
        { name: '莉绪', favorability: '35（朋友）' },
        { name: '店长', favorability: '' },
    ], '陈莫'), [
        '店长：缺少数字好感度',
    ]);
    assert.deepEqual(getFavorabilityUpdateIssues(previous, [
        { name: '陈莫', favorability: '' },
        { name: '莉绪', favorability: '35（朋友）' },
        { name: '店长', favorability: '0（陌生人）' },
    ], '陈莫'), []);
});

test('记忆更新不能在历史事件未完成时标记成功', () => {
    assert.deepEqual(getMemoryUpdateIssues({ event: {} }), ['缺少发生事件', '缺少剧情大纲']);
    assert.deepEqual(getMemoryUpdateIssues({
        event: { event: '完成试穿', outlineAndDetails: '次日收尾并完成试穿。' },
    }), []);
});

test('v15 默认值、文本占比和提示词构建', () => {
    const initial = createDefaultPreset();
    assert.equal(initial.schemaVersion, 15);
    assert.equal(PRESERVED_RAW_HISTORY_TOKENS, 10000);
    assert.equal(initial.opening.value, DEFAULT_OPENING_PROMPT);
    assert.match(initial.opening.value, /^你是本次角色扮演小说的叙事与角色核心/);
    assert.match(initial.opening.value, /小说标签及其档位文风是本轮高优先级写作要求，必须完整阅读并严格遵守/);
    assert.ok([...initial.opening.value].filter(character => /\p{Script=Han}/u.test(character)).length <= 210);
    assert.equal(initial.worldview.specialPowersAndRules.value, '');
    assert.equal(initial.style.tags.urban, false);
    assert.equal(initial.style.tags.lightNovel, false);
    assert.equal(initial.style.customStyle.value, '');
    assert.equal(initial.style.tagLevels.urban, '500');
    assert.equal(initial.style.pointOfView.value, '3');
    assert.equal(initial.style.contentRatios.dialogue.enabled, false);
    assert.equal(initial.style.contentRatios.dialogue.level, 'medium');
    assert.equal(initial.style.plotFreedom, 'medium');
    assert.equal(Object.hasOwn(initial.style, 'fateLine'), false);
    assert.doesNotMatch(buildPresetPrompt(initial), /### 文本内容占比/);
    assert.match(buildPresetPrompt(initial), /中：在不违背用户意图和既有设定的前提下/);
    assert.equal(initial.style.symbols.enabled, true);
    assert.equal(initial.style.symbols.value, DEFAULT_SYMBOL_PROMPT);
    assert.match(DEFAULT_SYMBOL_PROMPT, /^# 常用语气与情感符号/);
    assert.match(DEFAULT_SYMBOL_PROMPT, /符号：“\(づ｡◕‿‿◕｡\)づ”/);
    assert.equal(initial.wordLimit.value, '2000');

    const fingerprint = fingerprintSource({ description: '银发调查员' });
    const extracted = applyExtraction(initial, {
        worldview: plainFields(WORLD_FIELDS, {
            specialPowersAndRules: '说谎会付出代价。',
            lawAndOrder: '调查局负责异常案件。',
            worldStructure: '现代都市。',
        }),
        characters: [plainFields(CHARACTER_FIELDS, {
            name: '林澈',
            sex: '女',
            age: '26',
            identity: '调查员',
            appearanceFaceHair: '银色长发',
            appearanceBuildLegs: '修长',
            personality: '谨慎',
            goalsAndIdeals: '查明真相',
        })],
        characterStates: [plainFields(CHARACTER_STATE_FIELDS, {
            name: '林澈',
            currentIdentity: '调查员',
            currentLocation: '旧车站',
        })],
    }, fingerprint);
    extracted.style.language = { enabled: true, value: '简体中文' };
    extracted.style.tags.urban = true;
    extracted.style.tags.romanceLightNovel = true;
    extracted.style.tagLevels.urban = '100';
    const ratioLevels = {
        dialogue: 'low',
        environmentAtmosphere: 'medium',
        characterDescription: 'high',
        psychology: 'low',
        sensory: 'medium',
        lyricism: 'high',
        exposition: 'low',
    };
    for (const [key, level] of Object.entries(ratioLevels)) {
        extracted.style.contentRatios[key] = { enabled: true, level };
    }
    extracted.style.plotFreedom = 'high';
    extracted.style.paragraphRules.dialogueOnNewLine = true;
    extracted.style.paragraphLength = { enabled: true, value: '180' };
    extracted.style.symbols = { enabled: true, value: '克制使用感叹号' };
    extracted.style.customStyle = { enabled: true, value: '对白像雨夜电台，留出停顿和杂音。' };
    extracted.style.nextStepOptions = true;
    extracted.memory.autoUpdate = true;

    const prompt = buildPresetPrompt(extracted);
    assert.ok(prompt.indexOf(DEFAULT_OPENING_PROMPT) < prompt.indexOf('## 文风'));
    assert.ok(prompt.indexOf('## 文风') < prompt.indexOf('### 都市 · 提要 100 档'));
    assert.ok(prompt.indexOf('### 恋爱 · 标准 500 档') < prompt.indexOf('- 自定义文风：'));
    assert.ok(prompt.indexOf('### 恋爱 · 标准 500 档') < prompt.indexOf('- 语气与情感符号：'));
    assert.doesNotMatch(prompt, /特殊力量与世界规则：说谎会付出代价/);
    assert.doesNotMatch(prompt, /## 世界观/);
    assert.doesNotMatch(prompt, /## 固定角色设定/);
    assert.match(prompt, /都市、恋爱/);
    assert.match(prompt, /都市 · 提要 100 档/);
    assert.match(prompt, /都市文以现代城市的制度、职业、住房/);
    assert.match(prompt, /恋爱 · 标准 500 档/);
    assert.match(prompt, /恋爱文风的核心/);
    assert.match(prompt, /自定义文风：对白像雨夜电台/);
    assert.match(prompt, /第三人称/);
    assert.match(prompt, /### 文本内容占比/);
    assert.match(prompt, /对话：低/);
    assert.match(prompt, /环境、氛围描写：中/);
    assert.match(prompt, /人物、神态、外貌描写：高/);
    assert.match(prompt, /心理描写：低/);
    assert.match(prompt, /感官描写：中/);
    assert.match(prompt, /抒情：高/);
    assert.match(prompt, /说明：低/);
    assert.match(prompt, /### 剧情发展自由度/);
    assert.match(prompt, /高：可依据角色动机和世界规则主动发展支线、新事件与明显转折/);
    assert.doesNotMatch(prompt, /心里话|对话自由度|对话长度|命运线/);
    assert.match(prompt, /对话单独成行/);
    assert.match(prompt, /完成小说正文后，必须立刻在同一次回复末尾追加以下格式/);
    assert.match(prompt, /### 下一步互动选项/);
    assert.match(prompt, /将约 2000 字作为本轮正文的明确篇幅目标/);
    assert.match(prompt, /<!--STORY_MEMORY_UPDATE/);
    assert.match(buildPresetPrompt(extracted, { protagonistName: '陈莫' }), /主人公是“陈莫”/);
    assert.match(prompt, /即使用户输入很短，也应主动展开场景/);
    assert.match(prompt, /只写几句或明显远短于目标不符合本预设/);
    assert.doesNotMatch(prompt, /必须达到|不得超过 2200|不得结束/);
    const nudge = buildWordLimitNudge(extracted);
    assert.match(nudge, /^\[本轮正文篇幅要求\]/);
    assert.match(nudge, /最终可见正文以约 2000 个中文字符为目标/);
    assert.match(nudge, /建议范围为 1800–2200 个中文字符/);
    assert.match(nudge, /本轮写成完整的小说章节片段/);
    assert.match(nudge, /最终可见正文以约 2000 个中文字符为目标/);
    assert.match(nudge, /完成约 28–31 个有实质内容的自然段后再收束/);
    assert.match(nudge, /不要刻意碎段/);
    assert.match(nudge, /不要用一句问话或等待用户继续输入来提前结束/);
    assert.match(nudge, /发送前在内部复核篇幅与内容量/);
    assert.match(nudge, /并在末尾按预设格式附加四个下一步互动选项/);
    assert.match(nudge, /隐藏记忆注释/);
    assert.match(nudge, /必须先输出从 <!--STORY_MEMORY_UPDATE/);
    assert.match(nudge, /不可省略、解释或改写标记/);
    assert.match(nudge, /隐藏记忆 JSON 注释 → 完整小说正文 → ### 下一步互动选项/);
    assert.doesNotMatch(buildPresetPrompt(extracted, { includeWordLimit: false }), /本轮小说正文建议字数/);
    assert.equal(extracted.memory.characterStates.items[0].currentLocation.value, '旧车站');

    extracted.style.plotFreedom = 'low';
    assert.match(buildPresetPrompt(extracted), /低：严格沿着用户明确意图和既有剧情推进/);

    const remembered = applyMemoryUpdate(extracted, {
        characterStates: [{
            name: '林澈',
            favorability: '35（朋友）',
            physicalStatus: '左臂轻伤',
            mood: '谨慎但振奋',
            speechAndBehaviorChanges: '说话比之前放松',
            currentClothing: '黑色风衣',
            currentActivity: '整理线索',
            currentLocation: '旧车站',
        }],
        event: {
            timeLocationWeather: '深夜，旧车站，暴雨',
            mainCharacters: '林澈、用户',
            event: '两人找到了失踪案的新线索',
            motivationAndMood: '林澈谨慎但振奋',
            resultState: '决定前往仓库',
            outlineAndDetails: '线索指向城西废弃仓库',
        },
    }, 12);
    assert.equal(createDefaultPreset().memory.autoUpdate, false);
    const upgraded = normalizePreset({ ...remembered, schemaVersion: 14 });
    assert.equal(upgraded.memory.autoUpdate, false);
    assert.match(buildPresetPrompt(upgraded), /两人找到了失踪案的新线索/);
    assert.doesNotMatch(buildPresetPrompt(upgraded) + buildWordLimitNudge(upgraded), /STORY_MEMORY_UPDATE|隐藏记忆注释/);
    upgraded.memory.autoUpdate = true;
    assert.equal(normalizePreset(normalizePreset(upgraded)).memory.autoUpdate, true);
    upgraded.memory.autoUpdate = false;
    assert.equal(normalizePreset(upgraded).memory.autoUpdate, false);
    const memoryPrompt = buildPresetPrompt(remembered);
    assert.match(memoryPrompt, /角色当前状态/);
    assert.match(memoryPrompt, /身体状态：左臂轻伤/);
    assert.match(memoryPrompt, /心情：谨慎但振奋/);
    assert.match(memoryPrompt, /对主人公的好感度：35（朋友）/);
    assert.match(memoryPrompt, /35（朋友）/);
    assert.match(memoryPrompt, /两人找到了失踪案的新线索/);
    assert.doesNotMatch(buildPresetPrompt(remembered, { includeHistoryEvents: false }), /两人找到了失踪案的新线索/);
    assert.equal(remembered.memory.history.events[0].sourceMessageId, 12);

});

test('首次初始化严格提取世界观、两个角色和两个状态', () => {
    const sourceCharacter = {
        characterName: '莉绪',
        userName: '陈莫',
        description: '莉绪是流浪辣妹，麦色肌肤，金色长发。',
        personality: '表面开朗，内心缺乏安全感。',
        scenario: '现代城市，故事从雨夜车站开始。',
        userPersona: '陈莫，学生，温柔体贴，常年健身。',
        systemPrompt: '不得无缘无故知道秘密。',
        firstMessage: '雨水落在空荡的站台上。',
        worldbookEntries: ['不应发送'],
        recentUserMessage: '不应发送',
    };
    const response = {
        worldview: plainFields(WORLD_FIELDS, { worldStructure: '现代城市' }),
        dialogueCharacter: plainFields(CHARACTER_FIELDS, {
            name: '莉绪',
            identity: '流浪辣妹',
            appearanceFaceHair: '金色长发',
            appearanceSkin: '麦色肌肤',
            personality: '表面开朗，内心缺乏安全感',
        }),
        userCharacter: plainFields(CHARACTER_FIELDS, {
            name: '陈莫',
            identity: '学生',
            appearanceNotes: '常年健身',
            personality: '温柔体贴',
        }),
        dialogueCharacterState: plainFields(CHARACTER_STATE_FIELDS, {
            name: '莉绪',
            currentIdentity: '流浪辣妹',
            physicalStatus: '健康',
            mood: '警惕',
        }),
        userCharacterState: plainFields(CHARACTER_STATE_FIELDS, {
            name: '陈莫',
            currentIdentity: '学生',
            currentLocation: '雨夜车站',
        }),
    };

    const prompt = buildCharacterInitializationPrompt(sourceCharacter);
    assert.match(prompt, /特殊力量与世界规则/);
    assert.match(prompt, /当前状态 \/ 身体状态/);
    assert.match(prompt, /不得无缘无故知道秘密/);
    assert.doesNotMatch(prompt, /不应发送/);
    assert.equal(CHARACTER_INITIALIZATION_SCHEMA.value.properties.worldview.additionalProperties, false);
    assert.match(
        CHARACTER_INITIALIZATION_SCHEMA.value.properties.dialogueCharacter.properties.appearanceFaceHair.description,
        /外貌与身材 · 脸/,
    );

    const parsed = parseCharacterInitialization(JSON.stringify(response), sourceCharacter);
    assert.equal(parsed.worldview.worldStructure, '现代城市');
    assert.deepEqual(parsed.characters.map(item => item.name), ['莉绪', '陈莫']);
    assert.deepEqual(parsed.characterStates.map(item => item.name), ['莉绪', '陈莫']);
    assert.throws(() => parseCharacterInitialization('{不是 JSON}', sourceCharacter), /不是合法 JSON/);
    assert.throws(() => parseCharacterInitialization(JSON.stringify({
        ...response,
        userCharacter: { ...response.userCharacter, name: '莉绪' },
    }), sourceCharacter), /不对应/);
    assert.throws(
        () => parseCharacterInitialization(JSON.stringify({ ...response, extra: '' }), sourceCharacter),
        /额外字段/,
    );

    const empty = createDefaultPreset();
    empty.extracted = true;
    assert.equal(hasRequiredCharacters(empty, sourceCharacter), false);
    const extracted = applyExtraction(empty, parsed, 'source');
    assert.equal(hasRequiredCharacters(extracted, sourceCharacter), true);
    assert.equal(extracted.worldview.worldStructure.value, '现代城市');
});

test('v7 数据迁移保留自定义内容并重新触发严格提取', () => {
    const legacy = createDefaultPreset();
    legacy.schemaVersion = 7;
    legacy.extracted = true;
    legacy.sourceFingerprint = 'old';
    legacy.opening.value = '你是一名小说作家，请你严格遵守预设的写作习惯、角色的设定、历史事件，以及在用户的消息基础上做接下来的剧情扩写。在写作时请保证语言的优美，不要读起来重复性高并且生硬。';
    legacy.worldview.fixedRules = { enabled: true, value: '魔法必须支付代价' };
    legacy.style.genres = { urban: true, romance: true, fantasy: true };
    legacy.style.dialogue = { innerVoice: true, freeDevelopment: true };
    legacy.characters.items[0].name = { enabled: true, value: '林澈' };
    legacy.characters.items[0].appearanceAndBuild = { enabled: true, value: '银发，身形修长' };
    legacy.memory.characterStates.items[0].name = { enabled: true, value: '林澈' };
    legacy.memory.characterStates.items[0].physicalInfo = { enabled: true, value: '左臂有旧伤' };
    legacy.wordLimit.value = '';

    const migrated = normalizePreset(legacy);
    assert.equal(migrated.schemaVersion, 15);
    assert.equal(migrated.extracted, false);
    assert.equal(migrated.sourceFingerprint, '');
    assert.equal(migrated.status, 'empty');
    assert.equal(migrated.opening.value, DEFAULT_OPENING_PROMPT);
    assert.match(migrated.worldview.otherInformation.value, /固定规则：魔法必须支付代价/);
    assert.equal(migrated.style.tags.urban, true);
    assert.equal(migrated.style.tags.romanceLightNovel, true);
    assert.equal(Object.hasOwn(migrated.style.tags, 'romance'), false);
    assert.equal(migrated.style.tags.magic, true);
    assert.equal(Object.hasOwn(migrated.style, 'dialogueFreedom'), false);
    assert.equal(migrated.characters.items[0].appearanceNotes.value, '银发，身形修长');
    assert.match(migrated.memory.characterStates.items[0].other.value, /左臂有旧伤/);
    assert.equal(migrated.wordLimit.value, '2000');
    assert.equal(migrated.style.symbols.value, DEFAULT_SYMBOL_PROMPT);

    legacy.opening.value = '保留我的自定义开头';
    assert.equal(normalizePreset(legacy).opening.value, '保留我的自定义开头');
});

test('v9 空表情符号补入默认原文，自定义内容保持不变', () => {
    const old = createDefaultPreset();
    old.schemaVersion = 9;
    old.style.symbols = { enabled: false, value: '' };
    const migrated = normalizePreset(old);
    assert.equal(migrated.style.symbols.enabled, true);
    assert.equal(migrated.style.symbols.value, DEFAULT_SYMBOL_PROMPT);

    old.style.symbols = { enabled: true, value: '只使用自定义符号' };
    assert.equal(normalizePreset(old).style.symbols.value, '只使用自定义符号');
});

test('v12 旧默认开头迁移为短提示词且保留自定义开头', () => {
    const old = createDefaultPreset();
    old.schemaVersion = 12;
    old.opening.value = PREVIOUS_DEFAULT_OPENING_PROMPT;
    const migrated = normalizePreset(old);
    assert.equal(migrated.schemaVersion, 15);
    assert.equal(migrated.opening.value, DEFAULT_OPENING_PROMPT);

    old.opening.value = '保留我的自定义开头';
    assert.equal(normalizePreset(old).opening.value, '保留我的自定义开头');
});

test('v13 旧默认字数迁移到 2000 且保留自定义值', () => {
    const old = createDefaultPreset();
    old.schemaVersion = 13;
    old.wordLimit.value = '1500';
    assert.equal(normalizePreset(old).wordLimit.value, '2000');

    old.wordLimit.value = '2600';
    assert.equal(normalizePreset(old).wordLimit.value, '2600');
});

test('v10 迁移固定自动历史并精简角色当前状态', () => {
    const old = createDefaultPreset();
    old.schemaVersion = 10;
    old.style.tags.romance = true;
    old.style.tagLevels.romance = '2000';
    old.memory.autoUpdate = false;
    old.memory.history.enabled = false;
    old.memory.history.mode = 'raw';
    old.memory.history.opening = { enabled: true, value: '旧用户消息' };
    old.memory.characterStates.items = [{
        ...createDefaultPreset().memory.characterStates.items[0],
        name: { enabled: true, value: '林澈' },
        favorability: { enabled: true, value: '35（朋友）' },
        bodyFaceHair: { enabled: true, value: '银色长发' },
        currentLocation: { enabled: true, value: '旧车站' },
    }];

    const migrated = normalizePreset(old);
    assert.equal(migrated.schemaVersion, 15);
    assert.equal(migrated.style.tags.romanceLightNovel, true);
    assert.equal(migrated.style.tagLevels.romanceLightNovel, '2000');
    assert.equal(Object.hasOwn(migrated.style.tags, 'romance'), false);
    assert.equal(migrated.memory.autoUpdate, false);
    assert.equal(migrated.memory.history.enabled, true);
    assert.equal(migrated.memory.history.mode, 'auto');
    assert.equal(migrated.memory.history.opening.value, '');
    assert.equal(migrated.memory.history.condensedThroughMessageId, -1);
    assert.equal(Object.hasOwn(migrated.memory.characterStates.items[0], 'bodyFaceHair'), false);
    assert.equal(migrated.memory.characterStates.items[0].favorability.value, '35（朋友）');
    assert.equal(migrated.memory.characterStates.items[0].currentLocation.value, '旧车站');
});

test('小说标签素材与可用档位完整对应', () => {
    assert.equal(Object.keys(STYLE_TAGS).length, 14);
    assert.equal(Object.hasOwn(STYLE_TAGS, 'romance'), false);
    assert.equal(STYLE_TAGS.romanceLightNovel.label, '恋爱');
    for (const [key, tag] of Object.entries(STYLE_TAGS)) {
        assert.ok(tag.label);
        assert.ok(Object.keys(tag.levels).length >= 2, `${key} 至少应有两个档位`);
        assert.ok(Object.values(tag.levels).every(text => text.length >= 100));
    }
    assert.match(STYLE_TAGS.urban.levels['500'], /^都市是时空舞台/);
    assert.match(STYLE_TAGS.erotic.levels['500'], /^该文风以感官至上/);
    assert.deepEqual(Object.keys(STYLE_TAGS.erotic.levels), ['500', '2000', '5000']);
    assert.deepEqual(PRESET_OPTIONS.tagAvailability.erotic, ['500', '2000', '5000']);
    assert.equal(PRESET_OPTIONS.tagLevels['5000'], '超完整');
    assert.equal(PRESET_OPTIONS.tagAvailability.urban.includes('5000'), false);
    assert.match(STYLE_TAGS.erotic.levels['5000'], /^# 黄文写作范式大总结/);
    assert.ok(STYLE_TAGS.erotic.levels['5000'].length > 7000);
});

test('正文软目标不参与硬控制，并校验四项输出', () => {
    const body = '正文，A1！\n';
    assert.equal(countBodyCharacters(body), 4);

    const options = formatInteractionOptions({
        nextOptions: ['追上她', '留在原地', '检查信件', '向路人询问'],
    });
    const combined = `${body}补足四字\n\n${options}`;
    assert.match(options, /### 下一步互动选项/);
    assert.doesNotMatch(options, /命运线/);
    assert.equal(stripInteractionOptions(combined), `${body}补足四字`.trimEnd());
    assert.equal(countStoryCharacters(combined), 8);
    assert.deepEqual(parseInteractionOptions(combined), {
        nextOptions: ['追上她', '留在原地', '检查信件', '向路人询问'],
    });
    assert.throws(
        () => formatInteractionOptions({ nextOptions: ['相同', '相同', '第三', '第四'] }),
        /4 个不同/,
    );
    assert.throws(() => formatInteractionOptions({ nextOptions: ['一', '二', '三'] }), /4 个选项/);

    const hiddenMemory = `<!--STORY_MEMORY_UPDATE\n${JSON.stringify({
        characterStates: [{ name: '林澈', favorability: '35（朋友）' }],
        event: { event: '完成调查', outlineAndDetails: '两人取得新线索。' },
    })}\nSTORY_MEMORY_UPDATE-->`;
    const embedded = parseEmbeddedMemoryUpdate(`可见正文\n\n${hiddenMemory}`);
    assert.equal(embedded.body, '可见正文');
    assert.equal(embedded.update.event.event, '完成调查');
    assert.equal(embedded.error, '');
    assert.equal(stripInteractionOptions(`可见正文\n\n${hiddenMemory}`), '可见正文');
    const withoutEndMarker = parseEmbeddedMemoryUpdate(`<!--STORY_MEMORY_UPDATE\n${JSON.stringify({
        characterStates: [],
        event: { event: '完成调查', outlineAndDetails: '取得新线索。' },
    })}\n可见正文`);
    assert.equal(withoutEndMarker.body, '可见正文');
    assert.equal(withoutEndMarker.update.event.event, '完成调查');
    assert.equal(withoutEndMarker.error, '');
    const malformedMemory = parseEmbeddedMemoryUpdate(`<!--STORY_MEMORY_UPDATE
{"characterStates":[]}},"event":{}}
STORY_MEMORY_UPDATE-->

可见正文`);
    assert.equal(malformedMemory.body, '可见正文');
    assert.equal(malformedMemory.update, null);
    assert.equal(malformedMemory.error, '隐藏记忆不是合法 JSON');
    assert.deepEqual(parseEmbeddedMemoryUpdate('可见正文\n<!--STORY_MEMORY_UPDATE\n{bad'), {
        body: '可见正文',
        update: null,
        found: true,
        error: '隐藏记忆尚未完整',
        range: [5, 33],
    });

    const staged = stageMemoryEvent(createDefaultPreset(), '第一段正文。\n\n第二段正文。', 3);
    assert.equal(staged.memory.history.events.length, 1);
    assert.equal(staged.memory.history.events[0].sourceMessageId, 3);
    assert.match(staged.memory.history.events[0].event.value, /^正在整理：/);
    assert.equal(staged.memory.lastProcessedMessageId, -1);
    assert.equal(stageMemoryEvent(staged, '重复正文', 3).memory.history.events.length, 1);

    assert.equal(getHistoryOutlineTarget('甲'.repeat(200)), 10);
    assert.deepEqual(clearProtagonistFavorability([
        { name: '陈莫', favorability: '100（自恋）' },
        { name: '莉绪', favorability: '35（朋友）' },
    ], '陈莫'), [
        { name: '陈莫', favorability: '' },
        { name: '莉绪', favorability: '35（朋友）' },
    ]);
});

test('上下文只保留当前用户输入，并完整保护最后一万 token 的续写原文', async () => {
    const preset = createDefaultPreset();
    preset.memory.history.events = [0, 2, 4].map(id => createMemoryEvent({
        event: `事件 ${id}`,
        outlineAndDetails: `大纲 ${id}`,
    }, id));
    const chat = [
        { index: 0, is_user: false, is_system: false, mes: '甲'.repeat(6000) },
        { index: 1, is_user: true, is_system: false, mes: '旧用户一' },
        { index: 2, is_user: false, is_system: false, mes: '乙'.repeat(6000) },
        { index: 3, is_user: true, is_system: false, mes: '旧用户二' },
        { index: 4, is_user: false, is_system: false, mes: '丙'.repeat(6000) },
        { index: 5, is_user: true, is_system: false, mes: '当前用户' },
    ];

    const plan = await compactStoryContext(chat, preset, Infinity, text => text.length);
    assert.deepEqual(plan.messages.filter(message => message.is_user).map(message => message.mes), ['当前用户']);
    assert.equal(plan.removedUserMessages, 2);
    assert.deepEqual(plan.protectedMessageIds, [4, 2]);
    assert.equal(plan.protectedTokens, 12000);
    assert.equal(plan.messages.find(message => message.index === 2).mes, chat[2].mes);
    assert.equal(plan.messages.find(message => message.index === 4).mes, chat[4].mes);
});

test('v11 事件按聊天顺序补齐来源消息，并恢复旧合并摘要覆盖边界', () => {
    const preset = createDefaultPreset();
    preset.memory.lastProcessedMessageId = 6;
    preset.memory.history.events = [
        createMemoryEvent({ event: '较新的事件一' }),
        createMemoryEvent({ event: '较新的事件二' }),
    ];
    preset.memory.history.condensedSummary = { enabled: true, value: '已有旧摘要' };
    const chat = [
        { is_user: false, is_system: false, mes: '开场' },
        { is_user: true, is_system: false, mes: '用户一' },
        { is_user: false, is_system: false, mes: '回复一' },
        { is_user: true, is_system: false, mes: '用户二' },
        { is_user: false, is_system: false, mes: '回复二' },
        { is_user: true, is_system: false, mes: '用户三' },
        { is_user: false, is_system: false, mes: '回复三' },
    ];

    assert.equal(alignMemoryEventSources(preset, chat), true);
    assert.deepEqual(preset.memory.history.events.map(event => event.sourceMessageId), [4, 6]);
    assert.equal(preset.memory.history.condensedThroughMessageId, 2);
});

test('上下文按原文、事件详情、反向剧情大纲、合并大纲四级退化', async () => {
    const preset = createDefaultPreset();
    const assistantIds = [0, 2, 4, 6];
    preset.memory.history.events = assistantIds.map(id => createMemoryEvent({
        timeLocationWeather: `第 ${id} 天`,
        mainCharacters: '甲、乙',
        event: `事件 ${id} 的关键因果`,
        motivationAndMood: '为了调查真相，心情谨慎',
        resultState: '获得一条线索',
        outlineAndDetails: `大纲 ${id}`,
    }, id));
    const chat = assistantIds.flatMap((id, index) => [
        { index: id, is_user: false, is_system: false, mes: `原文${id}`.repeat(80) },
        ...(index < assistantIds.length - 1
            ? [{ index: id + 1, is_user: true, is_system: false, mes: `旧用户${id}` }]
            : []),
    ]);
    chat.push({ index: 7, is_user: true, is_system: false, mes: '当前用户' });
    const count = text => text.length;
    const messageCost = (role, text) => `${role}\n${text}\n`.length;
    const basePrompt = '基础设置';
    const protectedRaw = chat.find(message => message.index === 6).mes;
    const rawTotal = basePrompt.length
        + messageCost('assistant', protectedRaw)
        + messageCost('user', '当前用户')
        + [0, 2, 4].reduce((sum, id) => sum + messageCost(
            'assistant',
            chat.find(message => message.index === id).mes,
        ), 0);
    const firstDetailTotal = rawTotal
        - messageCost('assistant', chat.find(message => message.index === 0).mes)
        + messageCost(
            'assistant',
            formatMemoryEventDetail(preset.memory.history.events.find(event => event.sourceMessageId === 0)),
        );
    const detailTotal = basePrompt.length
        + messageCost('assistant', protectedRaw)
        + messageCost('user', '当前用户')
        + [0, 2, 4].reduce((sum, id) => sum + messageCost(
            'assistant',
            formatMemoryEventDetail(preset.memory.history.events.find(event => event.sourceMessageId === id)),
        ), 0);
    const outlineTotal = basePrompt.length
        + messageCost('assistant', protectedRaw)
        + messageCost('user', '当前用户')
        + [0, 2, 4].reduce((sum, id) => sum + messageCost(
            'assistant',
            formatMemoryEventOutline(preset.memory.history.events.find(event => event.sourceMessageId === id)),
        ), 0);

    const firstDetailPlan = await compactStoryContext(chat, preset, firstDetailTotal, count, {
        basePrompt,
        preserveRawTokens: 10,
    });
    assert.equal(firstDetailPlan.stage, 'details');
    assert.ok(firstDetailPlan.messages.find(message => message.index === 0).mes.startsWith('[历史事件详情]'));
    assert.equal(firstDetailPlan.messages.find(message => message.index === 2).mes, chat.find(message => message.index === 2).mes);

    const detailPlan = await compactStoryContext(chat, preset, detailTotal, count, {
        basePrompt,
        preserveRawTokens: 10,
    });
    assert.equal(detailPlan.stage, 'details');
    assert.ok(detailPlan.messages.filter(message => [0, 2, 4].includes(message.index))
        .every(message => message.mes.startsWith('[历史事件详情]')));
    assert.equal(detailPlan.messages.find(message => message.index === 6).mes, protectedRaw);

    const outlinePlan = await compactStoryContext(chat, preset, detailTotal - 1, count, {
        basePrompt,
        preserveRawTokens: 10,
    });
    assert.equal(outlinePlan.stage, 'outlines');
    assert.ok(outlinePlan.messages.find(message => message.index === 4).mes.startsWith('[剧情大纲]'));
    assert.ok(outlinePlan.messages.find(message => message.index === 0).mes.startsWith('[历史事件详情]'));

    const mergePlan = await compactStoryContext(chat, preset, outlineTotal - 1, count, {
        basePrompt,
        preserveRawTokens: 10,
    });
    assert.equal(mergePlan.stage, 'merge');
    assert.equal(mergePlan.overBudget, true);
    assert.deepEqual(mergePlan.mergeSourceMessageIds, [0, 2]);
    assert.equal(mergePlan.messages.find(message => message.index === 6).mes, protectedRaw);

    const merged = applyMemoryOutlineMerge(preset, mergePlan.mergeSourceMessageIds, '新的合并剧情大纲');
    assert.deepEqual(merged.memory.history.events.map(event => event.sourceMessageId), [4, 6]);
    assert.equal(merged.memory.history.condensedThroughMessageId, 2);
    assert.equal(merged.memory.history.condensedSummary.value, '新的合并剧情大纲');
    assert.throws(() => applyMemoryOutlineMerge(preset, [0, 2], ''), /已保留原记忆/);
    assert.equal(preset.memory.history.events.length, 4);
});
