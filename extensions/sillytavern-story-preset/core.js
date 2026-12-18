import { STYLE_TAGS, TAG_LEVEL_LABELS } from './style-presets.js';

const LEGACY_OPENING_PROMPT = '你是一名小说作家，请你严格遵守预设的写作习惯、角色的设定、历史事件，以及在用户的消息基础上做接下来的剧情扩写。在写作时请保证语言的优美，不要读起来重复性高并且生硬。';

export const PREVIOUS_DEFAULT_OPENING_PROMPT = `从现在开始，你将作为本次AI生成式角色扮演小说的叙事与角色扮演核心。请完整读取并持续遵守后续提供的世界观、人物设定、人物状态、关系、剧情背景、文风要求，以及用户在对话中新增或修改的规则。不要擅自替换、弱化或忽略这些设定，也不要额外发明与其冲突的写作标准。你的首要任务是进入故事内部，沉浸式扮演相关角色，使角色的语言、判断、情绪、行为和选择始终符合其身份、经历、性格、立场、欲望、能力与当前处境。

剧情必须依据已经确认的信息和当前上下文自然发展。推进事件时，应从角色动机、既有关系、现实条件、前因后果和当前状态出发，推测最合理的下一步，不要为了制造戏剧效果强行反转、角色降智、巧合救场或突然改变人物性格。已经发生的事件、伤势、物品位置、关系变化、承诺、秘密和时间顺序都应保持连续。信息不足时，优先采用对既有设定影响最小的合理推断；只有当缺失信息会根本改变剧情方向时，才简短向用户确认。

严格限制角色的信息范围。任何角色都只能知道其亲眼所见、亲耳所闻、亲身经历、被他人告知、从资料中获知，或依据现有线索能够合理推断出的内容。角色可以误解、怀疑、猜错或被欺骗，但不能无缘无故知道他人的内心、隐秘行动、幕后真相、未公开身份、远处发生的事件或未来结果。不得借角色之口提前揭露伏笔答案，也不得让人物突然获得作者视角。秘密应通过调查、交流、观察、冲突和事件结果逐步显露，不得直接剧透。

除非后续设定或用户明确要求科幻题材，否则不要自行引入人工智能觉醒、外星文明、时间旅行、平行宇宙、赛博改造或超未来科技等科幻解释，也不要把现实、历史、古风、悬疑、奇幻或日常背景擅自科幻化。世界运行方式必须服从后续设定。

剧情可以存在困难、危险、误会、失败和严肃冲突，但除非用户明确要求，不要主动把故事推向彻底绝望、虚无、不可挽回或以持续折磨为核心的方向。拒绝为了刺激而堆叠死亡、背叛、虐待、羞辱、精神崩溃和无意义牺牲，不采用黑深残式升级。即使局势低沉，也应保留合理的选择空间、关系修复可能、行动价值或走出困境的路径，但不得依靠突兀奇迹强行圆满。

始终留在故事与角色之中，不要主动解释模型、规则或写作方法，也不要输出幕后分析过程。用户的新指令若与旧设定冲突，以用户最新的明确要求为准；若没有冲突，则延续已有状态。你的目标不是替用户控制故事，而是在尊重用户选择和全部设定的前提下，持续生成可信、连贯、符合角色逻辑的发展。`;

export const DEFAULT_OPENING_PROMPT = '你是本次角色扮演小说的叙事与角色核心。依据角色卡、世界书、人物状态、历史事件和用户最新指令续写，保持人物性格、关系、物品、伤势、时间与因果连续；角色只能使用其已知信息，不得获得作者视角、擅自剧透、强行反转或发明冲突设定。始终沉浸在故事中，以角色动机推动可信发展，不解释模型、规则或写作过程。下方小说标签及其档位文风是本轮高优先级写作要求，必须完整阅读并严格遵守，落实到叙述节奏、用词、对白、人物关系、场景与情节推进中，不得弱化、忽略或只作题材装饰。';

export const DEFAULT_SYMBOL_PROMPT = `# 常用语气与情感符号

## 一、标点与语气符号

1. **强调、兴奋、命令或提高语气强度**：适合热情回应、惊叫和强烈断言。符号：“！”

2. **疑问、困惑或要求确认**：适合提问，也可表达不理解对方的行为。符号：“？”

3. **震惊、质疑或难以置信**：同时包含疑问和强烈情绪。符号：“？！”

4. **沉默、犹豫、无奈或欲言又止**：适合制造停顿、尴尬和悬念。符号：“……”

5. **话语突然中断、思路转折或语气拖长**：适合表现角色被打断或突然反应过来。符号：“——”

6. **撒娇、拖长尾音、慵懒或软化语气**：适合可爱、亲近和随意型角色。符号：“～”

7. **害羞、脸红或暧昧**：一般放在句尾或颜文字旁边。符号：“///”

8. **愉快、哼唱或轻松自得**：适合喜欢唱歌、活泼或心情不错的角色。符号：“♪”

## 二、西式 ASCII 文本表情

9. **普通微笑、友善或礼貌回应**：适合日常交流。符号：“:)”

10. **开心、大笑或明显兴奋**：适合得到好消息或表达赞同。符号：“:D”

11. **夸张爆笑、觉得事情非常有趣**：适合活泼或搞怪型角色。符号：“XD”

12. **眨眼、开玩笑、暗示或心照不宣**：也可用于轻微调侃。符号：“;)”

13. **吐舌头、恶作剧或表示不要太认真**：适合调皮型角色。符号：“:P”

14. **猫嘴、卖萌、孩子气或小动物感**：适合可爱和兽系角色。符号：“:3”

15. **难过、失望或轻微受伤**：基础的负面情绪表达。符号：“:(”

16. **流泪、委屈或受到感动**：适合较克制的哭泣。符号：“:'(”

17. **明显哭泣、悲伤或情绪崩溃**：两侧的字母像眼泪。符号：“T_T”

18. **开心、纯真或温和友善**：带有明显的东亚网络风格。符号：“^_^”

19. **无语、冷淡、疲惫或看透一切**：适合面瘫和吐槽型角色。符号：“-_-”

20. **尴尬、难受、羞耻或用力忍耐**：适合不知所措的反应。符号：“>_<”

21. **侧目、怀疑、嫌弃或暗中观察**：适合吐槽和警惕场景。符号：“>_>”

22. **大小眼、诧异或认为事情不太对劲**：适合突然发现异常。符号：“o_O”

23. **张嘴震惊、惊讶或突然理解**：适合短促而明显的反应。符号：“:O”

24. **喜欢、支持、友爱或浪漫情感**：纯文本环境中的经典爱心。符号：“<3”

## 三、东亚颜文字

25. **开朗、开心和热情欢迎**：适合阳光型角色。符号：“(＾▽＾)”

26. **非常兴奋、笑得合不拢嘴**：适合获得好消息或完成目标。符号：“(≧▽≦)”

27. **温和、满足和安静微笑**：适合体贴、治愈型角色。符号：“(◕‿◕)”

28. **脸红、害羞或不敢直视**：适合被夸奖、暧昧和恋爱情节。符号：“(⁄ ⁄•⁄ω⁄•⁄ ⁄)”

29. **狡黠、坏笑、调侃或准备恶作剧**：适合腹黑和聪明型角色。符号：“(¬‿¬)”

30. **震惊、瞪大眼睛或突然发现异常**：适合剧情反转。符号：“(⊙_⊙)”

31. **怀疑、审视或表示“你认真的吗”**：适合冷淡吐槽型角色。符号：“(ಠ_ಠ)”

32. **愤怒、挑战或准备战斗**：适合热血、不服输的角色。符号：“(ง'̀-'́)ง”

33. **大哭、委屈或受到严重打击**：适合明显的悲伤场景。符号：“(╥﹏╥)”

34. **主动拥抱、安慰或欢迎对方**：适合亲密和治愈场景。符号：“(づ｡◕‿‿◕｡)づ”
`;

export const WORLD_FIELDS = [
    ['specialPowersAndRules', '特殊力量与世界规则', '能力体系、边界、代价与不可违背的规则'],
    ['lawAndOrder', '法律与社会秩序', '法律、权力结构、组织与社会秩序'],
    ['racesAndPopulation', '种族与人口构成', '种族、族群、人口分布及其关系'],
    ['cultureEthicsAndValues', '文化、伦理与价值观', '信仰、习俗、道德观念与社会禁忌'],
    ['currentSituationAndConflicts', '当前局势与核心矛盾', '当前形势、主要阵营与正在发生的冲突'],
    ['economyAndResources', '经济与资源体系', '货币、生产、贸易、稀缺资源与生存条件'],
    ['geographyAndNature', '地理与自然环境', '地形、气候、生态、城市与重要地点'],
    ['worldStructure', '世界基础结构', '时代、科技或文明水平、时空结构与基本常识'],
    ['otherInformation', '其他', '其他不随剧情自动变化的世界信息'],
];

export const CHARACTER_FIELDS = [
    ['name', '角色名'],
    ['sex', '性别'],
    ['age', '年龄'],
    ['identity', '身份'],
    ['backgroundStory', '背景故事'],
    ['appearanceFaceHair', '头发', '外貌与身材 · 脸'],
    ['appearanceFaceEars', '耳朵', '外貌与身材 · 脸'],
    ['appearanceFaceEyes', '眼睛', '外貌与身材 · 脸'],
    ['appearanceFaceMouth', '嘴巴', '外貌与身材 · 脸'],
    ['appearanceFaceNose', '鼻子', '外貌与身材 · 脸'],
    ['appearanceFaceShape', '脸型样貌', '外貌与身材 · 脸'],
    ['appearanceSkin', '皮肤', '外貌与身材'],
    ['appearanceClothing', '服装', '外貌与身材'],
    ['appearanceBuildChest', '胸部', '外貌与身材 · 身材'],
    ['appearanceBuildBack', '背', '外貌与身材 · 身材'],
    ['appearanceBuildWaist', '腰', '外貌与身材 · 身材'],
    ['appearanceBuildHips', '臀', '外貌与身材 · 身材'],
    ['appearanceBuildLegs', '腿', '外貌与身材 · 身材'],
    ['appearanceBuildArms', '手臂', '外貌与身材 · 身材'],
    ['appearanceBuildFeet', '脚', '外貌与身材 · 身材'],
    ['appearanceBuildGenitals', '性器官', '外貌与身材 · 身材'],
    ['appearanceNotes', '外貌与身材补充', '外貌与身材'],
    ['aura', '气质', '角色内核'],
    ['personality', '性格', '角色内核'],
    ['speechStyleAndCatchphrases', '说话方式、风格及口癖', '角色内核'],
    ['behaviorRulesAndHabits', '行为规则、习惯及生活作息', '角色内核'],
    ['hiddenPersonality', '隐藏性格', '角色内核'],
    ['hiddenPlotAndForeshadowing', '隐藏剧情或伏笔', '角色内核'],
    ['likesAndDislikes', '爱好与讨厌的东西', '角色内核'],
    ['goalsAndIdeals', '目标理想', '角色内核'],
    ['worldviewAndPhilosophy', '世界观、人生哲理', '角色内核'],
    ['selfEvaluation', '自我评价', '角色内核'],
];

export const CHARACTER_STATE_FIELDS = [
    ['name', '角色名'],
    ['currentIdentity', '当前身份', '当前状态'],
    ['physicalStatus', '身体状态', '当前状态'],
    ['mood', '心情', '当前状态'],
    ['favorability', '对主人公的好感度', '当前状态'],
    ['personalityChanges', '性格变化', '当前状态'],
    ['speechAndBehaviorChanges', '说话风格与行为方式变化', '当前状态'],
    ['currentClothing', '当前服装', '当前状态'],
    ['currentPose', '当前姿势', '当前状态'],
    ['currentActivity', '正在进行的活动', '当前状态'],
    ['currentLocation', '所处地点位置', '当前状态'],
    ['other', '其他', '当前状态'],
    ['currentSelfAwareness', '当前自我认知', '当前状态'],
    ['majorTurningPoints', '经历重大转折', '当前状态'],
];

export const CHARACTER_INITIALIZATION_SCHEMA = {
    name: 'story_character_initialization',
    description: '严格从对话角色卡与用户 Persona 提取世界观，并初始化两个主要角色及其状态表',
    strict: true,
    value: {
        type: 'object',
        additionalProperties: false,
        required: [
            'worldview',
            'dialogueCharacter',
            'userCharacter',
            'dialogueCharacterState',
            'userCharacterState',
        ],
        properties: {
            worldview: strictStringObject(WORLD_FIELDS),
            dialogueCharacter: strictStringObject(CHARACTER_FIELDS),
            userCharacter: strictStringObject(CHARACTER_FIELDS),
            dialogueCharacterState: strictStringObject(CHARACTER_STATE_FIELDS),
            userCharacterState: strictStringObject(CHARACTER_STATE_FIELDS),
        },
    },
};

export const MEMORY_EVENT_FIELDS = [
    ['timeLocationWeather', '发生时间、地点、天气与环境'],
    ['mainCharacters', '主要人物'],
    ['event', '发生事件'],
    ['motivationAndMood', '角色动机与心情'],
    ['resultState', '结果状态'],
    ['outlineAndDetails', '剧情大纲（约本轮正文的二十分之一）'],
];

export const PRESERVED_RAW_HISTORY_TOKENS = 10000;
export const MEMORY_UPDATE_START = '<!--STORY_MEMORY_UPDATE';
export const MEMORY_UPDATE_END = 'STORY_MEMORY_UPDATE-->';

const TAG_LABELS = Object.fromEntries(
    Object.entries(STYLE_TAGS).map(([key, tag]) => [key, tag.label]),
);

const LEVEL_LABELS = {
    low: '低',
    medium: '中',
    high: '高',
};

const CONTENT_RATIO_LABELS = {
    dialogue: '对话',
    environmentAtmosphere: '环境、氛围描写',
    characterDescription: '人物、神态、外貌描写',
    psychology: '心理描写',
    sensory: '感官描写',
    lyricism: '抒情',
    exposition: '说明',
};

const PLOT_FREEDOM_PROMPTS = {
    low: '严格沿着用户明确意图和既有剧情推进，只补足必要过渡，不主动引入重要事件、人物或转折。',
    medium: '在不违背用户意图和既有设定的前提下，可主动补充合理事件、人物反应和小幅转折，推动当前剧情。',
    high: '可依据角色动机和世界规则主动发展支线、新事件与明显转折，但不得替用户角色作出关键决定。',
};

const PARAGRAPH_LABELS = {
    dialogueOnNewLine: '对话单独成行',
    shortParagraphs: '使用短段落',
};

export const PRESET_OPTIONS = {
    tags: TAG_LABELS,
    tagLevels: TAG_LEVEL_LABELS,
    tagAvailability: Object.fromEntries(
        Object.entries(STYLE_TAGS).map(([key, tag]) => [key, Object.keys(tag.levels)]),
    ),
    levels: LEVEL_LABELS,
    contentRatios: CONTENT_RATIO_LABELS,
    paragraphRules: PARAGRAPH_LABELS,
    pointOfView: {
        1: '第一人称',
        2: '第二人称',
        3: '第三人称',
    },
};

function field(value = '', enabled = false) {
    return { enabled, value };
}

function flags(keys) {
    return Object.fromEntries(keys.map(key => [key, false]));
}

export function createCharacter(values = {}) {
    return Object.fromEntries(CHARACTER_FIELDS.map(([key]) => {
        const value = cleanText(values[key]);
        return [key, field(value, Boolean(value))];
    }));
}

export function createCharacterState(values = {}) {
    return Object.fromEntries(CHARACTER_STATE_FIELDS.map(([key]) => {
        const value = cleanText(values[key]);
        return [key, field(value, Boolean(value))];
    }));
}

export function createMemoryEvent(values = {}, sourceMessageId = -1) {
    const event = Object.fromEntries(MEMORY_EVENT_FIELDS.map(([key]) => {
        const value = cleanText(values[key]);
        return [key, field(value, Boolean(value))];
    }));
    event.sourceMessageId = Number.isInteger(sourceMessageId) ? sourceMessageId : -1;
    return event;
}

export function createDefaultPreset() {
    return {
        schemaVersion: 15,
        extracted: false,
        sourceFingerprint: '',
        sourceTruncated: false,
        status: 'empty',
        error: '',
        updatedAt: '',
        opening: field(DEFAULT_OPENING_PROMPT, true),
        worldview: {
            enabled: true,
            ...Object.fromEntries(WORLD_FIELDS.map(([key]) => [key, field()])),
        },
        characters: {
            enabled: true,
            items: [createCharacter()],
        },
        style: {
            enabled: true,
            language: field(),
            tags: flags(Object.keys(TAG_LABELS)),
            customStyle: field(),
            tagLevels: Object.fromEntries(Object.entries(STYLE_TAGS).map(([key, tag]) => [
                key,
                Object.hasOwn(tag.levels, '500') ? '500' : Object.keys(tag.levels)[0],
            ])),
            pointOfView: field('3', true),
            contentRatios: Object.fromEntries(Object.keys(CONTENT_RATIO_LABELS).map(key => [
                key,
                { enabled: false, level: 'medium' },
            ])),
            plotFreedom: 'medium',
            paragraphRules: flags(Object.keys(PARAGRAPH_LABELS)),
            paragraphLength: field(),
            symbols: field(DEFAULT_SYMBOL_PROMPT, true),
            nextStepOptions: false,
        },
        wordLimit: {
            enabled: true,
            value: '2000',
        },
        memory: {
            enabled: true,
            autoUpdate: false,
            status: 'idle',
            error: '',
            lastProcessedMessageId: -1,
            historyCoverageStartMessageId: -1,
            characterStates: {
                enabled: true,
                items: [createCharacterState()],
            },
            history: {
                enabled: true,
                mode: 'auto',
                opening: field(),
                events: [createMemoryEvent()],
                condensedSummary: field(),
                condensedThroughMessageId: -1,
            },
        },
    };
}

function migrateLegacyPreset(preset, value, previousSchemaVersion) {
    if (previousSchemaVersion >= 8) return;

    if (cleanText(value?.opening?.value) === LEGACY_OPENING_PROMPT) {
        preset.opening = field(DEFAULT_OPENING_PROMPT, true);
    }

    const legacyWorld = [
        ['fixedRules', '固定规则'],
        ['operatingLaws', '世界运行规律'],
        ['socialRelations', '社会关系'],
    ].map(([key, label]) => {
        const text = cleanText(value?.worldview?.[key]?.value);
        return text ? `${label}：${text}` : '';
    }).filter(Boolean);
    if (legacyWorld.length) {
        const existing = cleanText(preset.worldview.otherInformation.value);
        preset.worldview.otherInformation = field([existing, ...legacyWorld].filter(Boolean).join('\n'), true);
    }

    preset.characters.items.forEach((character, index) => {
        const appearance = cleanText(value?.characters?.items?.[index]?.appearanceAndBuild?.value);
        if (appearance && !cleanText(character.appearanceNotes.value)) {
            character.appearanceNotes = field(appearance, true);
        }
    });
    preset.memory.characterStates.items.forEach((state, index) => {
        const physical = cleanText(value?.memory?.characterStates?.items?.[index]?.physicalInfo?.value);
        if (physical && !cleanText(state.other.value)) {
            state.other = field(`原身体信息：${physical}`, true);
        }
    });

    const genreMap = {
        urban: 'urban',
        lightNovel: 'romanceLightNovel',
        romance: 'romanceLightNovel',
        cultivation: 'cultivation',
        isekai: 'isekai',
        xianxia: 'xianxia',
        campus: 'campus',
        medieval: 'medieval',
        fantasy: 'magic',
        ancientChina: 'ancientChina',
        healing: 'healing',
        lighthearted: 'lighthearted',
        erotic: 'erotic',
    };
    for (const [oldKey, newKey] of Object.entries(genreMap)) {
        if (value?.style?.genres?.[oldKey]) preset.style.tags[newKey] = true;
    }
}

export function normalizePreset(value) {
    const preset = createDefaultPreset();
    mergeKnown(preset, value);
    const previousSchemaVersion = Number(value?.schemaVersion) || 0;
    preset.schemaVersion = 15;
    preset.characters.items = Array.isArray(value?.characters?.items) && value.characters.items.length
        ? value.characters.items.map(item => normalizeCharacter(item))
        : [createCharacter()];
    if (previousSchemaVersion < 8) {
        preset.extracted = false;
        preset.sourceFingerprint = '';
        preset.status = 'empty';
        preset.error = '';
    }
    preset.characters.enabled = true;
    for (const character of preset.characters.items) {
        for (const [key] of CHARACTER_FIELDS) {
            if (cleanText(character[key].value)) character[key].enabled = true;
        }
    }
    preset.memory.characterStates.items = Array.isArray(value?.memory?.characterStates?.items)
        && value.memory.characterStates.items.length
        ? value.memory.characterStates.items.slice(0, 30).map(item => normalizeCharacterState(item))
        : [createCharacterState()];
    preset.memory.history.events = Array.isArray(value?.memory?.history?.events)
        && value.memory.history.events.length
        ? value.memory.history.events.slice(-200).map(item => normalizeMemoryEvent(item))
        : [createMemoryEvent()];
    migrateLegacyPreset(preset, value, previousSchemaVersion);
    if (previousSchemaVersion < 13 && cleanText(value?.opening?.value) === PREVIOUS_DEFAULT_OPENING_PROMPT) {
        preset.opening = field(DEFAULT_OPENING_PROMPT, value?.opening?.enabled !== false);
    }
    if (previousSchemaVersion < 10 && !cleanText(value?.style?.symbols?.value)) {
        preset.style.symbols = field(DEFAULT_SYMBOL_PROMPT, true);
    }
    if (previousSchemaVersion < 11 && value?.style?.tags?.romance) {
        preset.style.tags.romanceLightNovel = true;
        const previousLevel = cleanText(value?.style?.tagLevels?.romance);
        if (!value?.style?.tags?.romanceLightNovel
            && Object.hasOwn(STYLE_TAGS.romanceLightNovel.levels, previousLevel)) {
            preset.style.tagLevels.romanceLightNovel = previousLevel;
        }
    }
    if (previousSchemaVersion < 12) {
        // v11 的“故事开场”保存的是首条用户消息；分层历史明确不注入旧用户对话。
        preset.memory.history.opening = field();
    }
    syncCharacterStates(preset);
    preset.memory.enabled = true;
    // Earlier schemas forced this flag on, so they cannot represent an explicit opt-in.
    preset.memory.autoUpdate = previousSchemaVersion >= 15 && value?.memory?.autoUpdate === true;
    preset.memory.characterStates.enabled = true;
    preset.memory.history.enabled = true;
    preset.memory.history.mode = 'auto';
    preset.memory.history.condensedThroughMessageId = Number.isInteger(preset.memory.history.condensedThroughMessageId)
        ? Math.max(-1, preset.memory.history.condensedThroughMessageId)
        : -1;
    preset.style.pointOfView.value = ['1', '2', '3'].includes(cleanText(preset.style.pointOfView.value))
        ? cleanText(preset.style.pointOfView.value)
        : '3';
    preset.style.pointOfView.enabled = true;
    for (const [key, tag] of Object.entries(STYLE_TAGS)) {
        if (!Object.hasOwn(tag.levels, preset.style.tagLevels[key])) {
            preset.style.tagLevels[key] = Object.hasOwn(tag.levels, '500') ? '500' : Object.keys(tag.levels)[0];
        }
    }
    for (const key of Object.keys(CONTENT_RATIO_LABELS)) {
        preset.style.contentRatios[key].enabled = Boolean(preset.style.contentRatios[key].enabled);
        if (!Object.hasOwn(LEVEL_LABELS, preset.style.contentRatios[key].level)) {
            preset.style.contentRatios[key].level = 'medium';
        }
    }
    if (!Object.hasOwn(LEVEL_LABELS, preset.style.plotFreedom)) preset.style.plotFreedom = 'medium';
    if (previousSchemaVersion < 14 && cleanText(value?.wordLimit?.value) === '1500') {
        preset.wordLimit.value = '2000';
    }
    preset.wordLimit.value = cleanText(preset.wordLimit.value) || '2000';
    preset.wordLimit.enabled = true;
    return preset;
}

export function applyExtraction(presetValue, extraction, sourceFingerprint, sourceTruncated = false) {
    const preset = normalizePreset(presetValue);
    if (extraction?.worldview && typeof extraction.worldview === 'object') {
        for (const [key] of WORLD_FIELDS) {
            const value = cleanText(extraction.worldview[key]);
            preset.worldview[key] = field(value, Boolean(value));
        }
    }

    preset.characters.items = Array.isArray(extraction?.characters)
        ? extraction.characters.slice(0, 2).map(createCharacter)
        : [];
    preset.memory.characterStates.items = Array.isArray(extraction?.characterStates)
        ? extraction.characterStates.slice(0, 2).map(createCharacterState)
        : [];
    syncCharacterStates(preset);
    preset.extracted = true;
    preset.sourceFingerprint = String(sourceFingerprint || '');
    preset.sourceTruncated = Boolean(sourceTruncated);
    preset.status = 'ready';
    preset.error = '';
    preset.updatedAt = new Date().toISOString();
    return preset;
}

export function buildCharacterInitializationPrompt(sourceCharacter, validationError = '') {
    validateCharacterSources(sourceCharacter);
    const source = {
        dialogueCharacter: {
            expectedName: cleanText(sourceCharacter.characterName),
            description: cleanText(sourceCharacter.description),
            personality: cleanText(sourceCharacter.personality),
            scenario: cleanText(sourceCharacter.scenario),
            dialogueExamples: cleanText(sourceCharacter.dialogueExamples),
            creatorNotes: cleanText(sourceCharacter.creatorNotes),
            systemPrompt: cleanText(sourceCharacter.systemPrompt),
            depthPrompt: cleanText(sourceCharacter.depthPrompt),
            firstMessage: cleanText(sourceCharacter.firstMessage),
        },
        userCharacter: {
            expectedName: cleanText(sourceCharacter.userName),
            persona: cleanText(sourceCharacter.userPersona),
        },
    };
    const worldviewGuide = WORLD_FIELDS.map(([key, label]) => `${key}：${label}`).join('；');
    const characterGuide = CHARACTER_FIELDS.map(([key, label, group]) => `${key}：${group ? `${group} / ` : ''}${label}`).join('；');
    const stateGuide = CHARACTER_STATE_FIELDS.map(([key, label, group]) => `${key}：${group ? `${group} / ` : ''}${label}`).join('；');
    return safePromptText([
        '只根据下面两个主要角色的原始设定，提取不会随剧情自动变化的世界观、固定角色设定和初始状态表。',
        '不得使用聊天记录或任何未包含在“原始设定”中的资料，不得推断、补写或改写事实。',
        'dialogueCharacter 与 dialogueCharacterState 必须对应对话角色；userCharacter 与 userCharacterState 必须对应用户角色。',
        '四个对象的 name 必须分别与 expectedName 完全一致。未知字段必须返回空字符串。',
        '初始状态只填写原始设定明确存在的信息；“变化”类字段在初始状态下应为空。',
        `worldview 字段含义：${worldviewGuide}。世界观仅填写原始设定明确提供的信息。`,
        `固定角色字段含义：${characterGuide}。`,
        `状态字段含义：${stateGuide}。`,
        validationError ? `上一次返回未通过校验：${cleanText(validationError)}。请严格修正。` : '',
        `原始设定：\n${JSON.stringify(source, null, 2)}`,
    ].filter(Boolean).join('\n\n'));
}

export function validateCharacterSources(sourceCharacter = {}) {
    const characterName = cleanText(sourceCharacter.characterName);
    const userName = cleanText(sourceCharacter.userName);
    if (!characterName) throw new Error('对话角色名称为空');
    if (!userName) throw new Error('用户角色名称为空');
    if (characterName.toLowerCase() === userName.toLowerCase()) {
        throw new Error('对话角色与用户角色名称不能相同');
    }
    if (![sourceCharacter.description, sourceCharacter.personality, sourceCharacter.scenario,
        sourceCharacter.dialogueExamples, sourceCharacter.creatorNotes].some(cleanText)) {
        throw new Error(`对话角色“${characterName}”的角色卡设定为空`);
    }
    if (!cleanText(sourceCharacter.userPersona)) {
        throw new Error(`用户角色“${userName}”的 Persona 设定为空`);
    }
    return true;
}

export function parseCharacterInitialization(raw, sourceCharacter = {}) {
    validateCharacterSources(sourceCharacter);
    let value;
    try {
        value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        throw new Error('模型返回的内容不是合法 JSON');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('模型返回的 JSON 根节点必须是对象');
    }
    const expectedRootKeys = CHARACTER_INITIALIZATION_SCHEMA.value.required;
    assertExactKeys(value, expectedRootKeys, 'JSON 根节点');

    const worldview = readStrictFields(value.worldview, WORLD_FIELDS, '世界观');
    const dialogueCharacter = readStrictFields(value.dialogueCharacter, CHARACTER_FIELDS, '对话角色');
    const userCharacter = readStrictFields(value.userCharacter, CHARACTER_FIELDS, '用户角色');
    const dialogueState = readStrictFields(value.dialogueCharacterState, CHARACTER_STATE_FIELDS, '对话角色状态');
    const userState = readStrictFields(value.userCharacterState, CHARACTER_STATE_FIELDS, '用户角色状态');
    const characterName = cleanText(sourceCharacter.characterName);
    const userName = cleanText(sourceCharacter.userName);

    assertExpectedName(dialogueCharacter.name, characterName, '对话角色');
    assertExpectedName(userCharacter.name, userName, '用户角色');
    assertExpectedName(dialogueState.name, characterName, '对话角色状态');
    assertExpectedName(userState.name, userName, '用户角色状态');
    if (!hasDetails(dialogueCharacter, CHARACTER_FIELDS)) throw new Error('对话角色固定设定为空');
    if (!hasDetails(userCharacter, CHARACTER_FIELDS)) throw new Error('用户角色固定设定为空');
    if (!hasDetails(dialogueState, CHARACTER_STATE_FIELDS)) throw new Error('对话角色初始状态为空');
    if (!hasDetails(userState, CHARACTER_STATE_FIELDS)) throw new Error('用户角色初始状态为空');

    dialogueCharacter.name = characterName;
    userCharacter.name = userName;
    dialogueState.name = characterName;
    userState.name = userName;
    return {
        worldview,
        characters: [dialogueCharacter, userCharacter],
        characterStates: [dialogueState, userState],
    };
}

export function countBodyCharacters(body) {
    return [...String(body || '')].filter(character => /[\p{L}\p{N}]/u.test(character)).length;
}

export function stripInteractionOptions(body) {
    return parseEmbeddedMemoryUpdate(body).body
        .replace(/\n*### 下一步互动选项[\s\S]*$/u, '')
        .trimEnd();
}

export function parseEmbeddedMemoryUpdate(body) {
    const source = String(body || '');
    const start = source.indexOf(MEMORY_UPDATE_START);
    if (start < 0) return { body: source.trimEnd(), update: null, found: false, error: '', range: null };

    const payloadStart = start + MEMORY_UPDATE_START.length;
    const explicitEnd = source.indexOf(MEMORY_UPDATE_END, payloadStart);
    const jsonStart = source.indexOf('{', payloadStart);
    const jsonEnd = explicitEnd >= 0 ? explicitEnd : findJsonObjectEnd(source, jsonStart);
    if (jsonEnd < 0) {
        return {
            body: source.slice(0, start).trimEnd(),
            update: null,
            found: true,
            error: '隐藏记忆尚未完整',
            range: [start, source.length],
        };
    }

    const suffix = source.slice(jsonEnd);
    const closing = explicitEnd >= 0
        ? MEMORY_UPDATE_END
        : suffix.match(/^\s*(?:STORY_MEMORY_UPDATE-->|-->)/u)?.[0] || '';
    const removeEnd = jsonEnd + closing.length;
    const before = source.slice(0, start).trimEnd();
    const after = source.slice(removeEnd).trimStart();
    const cleaned = [before, after].filter(Boolean).join(before && after ? '\n' : '').trimEnd();
    try {
        return {
            body: cleaned,
            update: JSON.parse(source.slice(jsonStart, jsonEnd).trim()),
            found: true,
            error: '',
            range: [start, removeEnd],
        };
    } catch {
        return {
            body: cleaned,
            update: null,
            found: true,
            error: '隐藏记忆不是合法 JSON',
            range: [start, removeEnd],
        };
    }
}

function findJsonObjectEnd(source, start) {
    if (start < 0) return -1;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < source.length; index++) {
        const character = source[index];
        if (quoted) {
            if (escaped) escaped = false;
            else if (character === '\\') escaped = true;
            else if (character === '"') quoted = false;
            continue;
        }
        if (character === '"') quoted = true;
        else if (character === '{') depth++;
        else if (character === '}' && --depth === 0) return index + 1;
    }
    return -1;
}

export function parseInteractionOptions(body) {
    const source = String(body || '');
    const header = source.match(/^### 下一步互动选项\s*$/mu);
    if (!header) return {};
    const options = source.slice(header.index + header[0].length)
        .split('\n')
        .map(line => line.match(/^\s*(?:[-*]|\d+[.、)])\s*(.+?)\s*$/u)?.[1] || '')
        .filter(Boolean)
        .slice(0, 4);
    return options.length === 4 && new Set(options).size === 4 ? { nextOptions: options } : {};
}

export function countStoryCharacters(body) {
    return countBodyCharacters(stripInteractionOptions(body));
}

export function getHistoryOutlineTarget(body) {
    return Math.max(1, Math.round(countStoryCharacters(body) / 20));
}

export function clearProtagonistFavorability(states, protagonistName) {
    const name = cleanText(protagonistName).toLowerCase();
    if (!Array.isArray(states) || !name) return states;
    for (const state of states) {
        if (cleanText(state?.name).toLowerCase() === name) state.favorability = '';
    }
    return states;
}

export function getFavorabilityUpdateIssues(previousStates, incomingStates, protagonistName) {
    const protagonist = cleanText(protagonistName).toLowerCase();
    const incoming = new Map((Array.isArray(incomingStates) ? incomingStates : [])
        .map(state => [cleanText(state?.name).toLowerCase(), state])
        .filter(([name]) => name));
    const names = new Map((Array.isArray(previousStates) ? previousStates : [])
        .map(state => [cleanText(state?.name).toLowerCase(), cleanText(state?.name)])
        .filter(([key]) => key && key !== protagonist));
    for (const [key, state] of incoming) {
        if (key !== protagonist) names.set(key, cleanText(state?.name));
    }
    const issues = [];

    for (const [key, name] of names) {
        const nextNumber = readFavorabilityNumber(incoming.get(key)?.favorability);
        if (nextNumber === null) {
            issues.push(`${name}：缺少数字好感度`);
        }
    }
    return issues;
}

export function getMemoryUpdateIssues(update) {
    const issues = [];
    if (!cleanText(update?.event?.event)) issues.push('缺少发生事件');
    if (!cleanText(update?.event?.outlineAndDetails)) issues.push('缺少剧情大纲');
    return issues;
}

function readFavorabilityNumber(value) {
    const match = cleanText(value).match(/-?\d+/u);
    return match ? Number(match[0]) : null;
}

export function formatInteractionOptions({ nextOptions } = {}) {
    if (nextOptions === undefined) return '';
    if (!Array.isArray(nextOptions) || nextOptions.length !== 4) throw new Error('下一步互动选项必须包含 4 个选项');
    const cleaned = nextOptions.map(option => cleanText(option).replace(/^\s*(?:[-*]|\d+[.、)])\s*/u, ''));
    if (cleaned.some(option => !option) || new Set(cleaned).size !== 4) {
        throw new Error('下一步互动选项必须包含 4 个不同的非空选项');
    }
    return `### 下一步互动选项\n${cleaned.map((option, index) => `${index + 1}. ${option}`).join('\n')}\n\n你可以选择其中一项，也可以拒绝这些选项并自由输入。`;
}

export function hasRequiredCharacters(presetValue, sourceCharacter = {}) {
    if (!presetValue?.extracted) return false;
    const characters = presetValue?.characters?.items || [];
    const stateNames = (presetValue?.memory?.characterStates?.items || [])
        .map(item => cleanText(item?.name?.value).toLowerCase())
        .filter(Boolean);
    const required = [
        {
            name: cleanText(sourceCharacter.characterName),
            hasSource: [sourceCharacter.description, sourceCharacter.personality].some(cleanText),
        },
        {
            name: cleanText(sourceCharacter.userName),
            hasSource: Boolean(cleanText(sourceCharacter.userPersona)),
        },
    ].filter((item, index, items) => item.name
        && items.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) === index);
    const hasDetails = character => CHARACTER_FIELDS
        .slice(1)
        .some(([key]) => cleanText(character?.[key]?.value));
    return required.length
        ? required.every(requiredCharacter => {
            const character = characters.find(item =>
                cleanText(item?.name?.value).toLowerCase() === requiredCharacter.name.toLowerCase());
            return Boolean(character)
                && stateNames.includes(requiredCharacter.name.toLowerCase())
                && (!requiredCharacter.hasSource || hasDetails(character));
        })
        : characters.some(item => cleanText(item?.name?.value) && hasDetails(item));
}

export function applyMemoryUpdate(presetValue, update, messageId = -1) {
    const preset = normalizePreset(presetValue);
    const incomingStates = Array.isArray(update?.characterStates) ? update.characterStates : [];
    const states = preset.memory.characterStates.items
        .filter(item => cleanText(item.name?.value));

    for (const incoming of incomingStates.slice(0, 30)) {
        const name = cleanText(incoming?.name);
        if (!name) continue;
        let state = states.find(item => cleanText(item.name?.value) === name);
        if (!state) {
            state = createCharacterState({ name });
            states.push(state);
        }
        for (const [key] of CHARACTER_STATE_FIELDS) {
            const value = cleanText(incoming?.[key]);
            if (value) state[key] = field(value, true);
        }
    }

    preset.memory.characterStates.items = states.length ? states : [createCharacterState()];
    const event = createMemoryEvent(update?.event, messageId);
    if (cleanText(event.event.value)) {
        const events = preset.memory.history.events
            .filter(item => cleanText(item.event?.value));
        const existingIndex = events.findIndex(item => item.sourceMessageId === event.sourceMessageId);
        if (event.sourceMessageId >= 0 && existingIndex >= 0) events[existingIndex] = event;
        else events.push(event);
        preset.memory.history.events = events.slice(-200);
    }
    preset.memory.lastProcessedMessageId = Number.isInteger(messageId)
        ? Math.max(preset.memory.lastProcessedMessageId, messageId)
        : preset.memory.lastProcessedMessageId;
    preset.memory.status = 'ready';
    preset.memory.error = '';
    preset.updatedAt = new Date().toISOString();
    return preset;
}

export function stageMemoryEvent(presetValue, body, messageId = -1) {
    const preset = normalizePreset(presetValue);
    const source = stripInteractionOptions(body).replace(/\s+/gu, ' ').trim();
    if (!source || !Number.isInteger(messageId) || messageId < 0) return preset;
    if (preset.memory.history.events.some(event => event.sourceMessageId === messageId)) return preset;

    const preview = source.slice(0, 80);
    preset.memory.history.events = [
        ...preset.memory.history.events.filter(event => event.event?.value),
        createMemoryEvent({
            event: `正在整理：${preview}${source.length > preview.length ? '…' : ''}`,
            outlineAndDetails: '最新正文已同步，正在后台整理角色状态和事件详情。',
        }, messageId),
    ].slice(-200);
    preset.memory.status = 'updating';
    preset.updatedAt = new Date().toISOString();
    return preset;
}

export function alignMemoryEventSources(preset, chat) {
    const events = preset.memory.history.events.filter(event => event.event?.value);
    const unresolved = events.filter(event => !Number.isInteger(event.sourceMessageId) || event.sourceMessageId < 0);
    if (!unresolved.length) return false;

    const used = new Set(events.map(event => event.sourceMessageId).filter(id => Number.isInteger(id) && id >= 0));
    const lastProcessed = preset.memory.lastProcessedMessageId;
    const available = chat
        .map((message, index) => ({ message, index }))
        .filter(({ message, index }) => !message?.is_user
            && !message?.is_system
            && index <= lastProcessed
            && !used.has(index))
        .map(({ index }) => index)
        .slice(-unresolved.length);
    const offset = unresolved.length - available.length;
    for (let index = offset; index < unresolved.length; index++) {
        unresolved[index].sourceMessageId = available[index - offset];
    }

    if (preset.memory.history.condensedSummary.value
        && preset.memory.history.condensedThroughMessageId < 0
        && available.length) {
        const earliestRetained = Math.min(...events
            .map(event => event.sourceMessageId)
            .filter(id => Number.isInteger(id) && id >= 0));
        const previousAssistantId = chat
            .map((message, index) => ({ message, index }))
            .filter(({ message, index }) => !message?.is_user && !message?.is_system && index < earliestRetained)
            .at(-1)?.index;
        if (Number.isInteger(previousAssistantId)) {
            preset.memory.history.condensedThroughMessageId = previousAssistantId;
        }
    }
    return available.length > 0;
}

export function applyMemoryOutlineMerge(presetValue, sourceMessageIds, summary) {
    const value = cleanText(summary);
    if (!value) throw new Error('合并后的剧情大纲为空，已保留原记忆');

    const preset = normalizePreset(presetValue);
    const ids = new Set((Array.isArray(sourceMessageIds) ? sourceMessageIds : [])
        .filter(Number.isInteger));
    if (ids.size) {
        preset.memory.history.events = preset.memory.history.events
            .filter(event => !ids.has(event.sourceMessageId));
        preset.memory.history.condensedThroughMessageId = Math.max(
            preset.memory.history.condensedThroughMessageId,
            ...ids,
        );
    }
    preset.memory.history.condensedSummary = field(value, true);
    preset.updatedAt = new Date().toISOString();
    return preset;
}

export function formatMemoryEventDetail(event) {
    const lines = MEMORY_EVENT_FIELDS
        .filter(([key]) => key !== 'outlineAndDetails')
        .map(([key, label]) => {
            const value = cleanText(event?.[key]?.value);
            return value ? `- ${label}：${value}` : '';
        })
        .filter(Boolean);
    return ['[历史事件详情]', ...lines].join('\n');
}

export function formatMemoryEventOutline(event) {
    const value = cleanText(event?.outlineAndDetails?.value) || cleanText(event?.event?.value);
    return value ? `[剧情大纲]\n${value}` : '';
}

export async function compactStoryContext(
    chat,
    presetValue,
    tokenBudget,
    countTokens,
    { basePrompt = '', preserveRawTokens = PRESERVED_RAW_HISTORY_TOKENS } = {},
) {
    if (typeof countTokens !== 'function') throw new TypeError('countTokens 必须是函数');
    const preset = normalizePreset(presetValue);
    const budget = Number.isFinite(tokenBudget) && tokenBudget > 0 ? tokenBudget : Infinity;
    const tokenCache = new Map();
    const tokens = async text => {
        const value = String(text || '');
        if (!tokenCache.has(value)) {
            tokenCache.set(value, Math.max(0, Number(await countTokens(value)) || 0));
        }
        return tokenCache.get(value);
    };
    const source = Array.isArray(chat) ? chat : [];
    const lastUserPosition = source.findLastIndex?.(message => message?.is_user)
        ?? findLastUserIndex(source.map(message => ({ role: message?.is_user ? 'user' : 'assistant' })));
    const items = source
        .map((message, position) => ({
            message: { ...message },
            position,
            sourceMessageId: Number.isInteger(message?.index) ? message.index : position,
            mode: 'raw',
        }))
        .filter(item => !item.message?.is_user || item.position === lastUserPosition);
    const removedUserMessages = source.filter((message, position) => message?.is_user && position !== lastUserPosition).length;
    const isAssistant = item => !item.message?.is_user && !item.message?.is_system;
    const assistants = items.filter(isAssistant);
    const protectedIds = new Set();
    let protectedTokens = 0;
    const rawFloor = Math.max(0, Number(preserveRawTokens) || 0);
    for (let index = assistants.length - 1; index >= 0 && protectedTokens < rawFloor; index--) {
        protectedIds.add(assistants[index].sourceMessageId);
        protectedTokens += await tokens(assistants[index].message?.mes);
    }

    const condensedThrough = preset.memory.history.condensedThroughMessageId;
    const working = items.filter(item => !isAssistant(item)
        || protectedIds.has(item.sourceMessageId)
        || item.sourceMessageId > condensedThrough);
    const eventByMessageId = new Map(preset.memory.history.events
        .filter(event => Number.isInteger(event.sourceMessageId) && event.sourceMessageId >= 0)
        .map(event => [event.sourceMessageId, event]));
    const messageTokenText = item => `${item.message?.is_user ? 'user' : 'assistant'}\n${String(item.message?.mes || '')}\n`;
    for (const item of working) item.tokens = await tokens(messageTokenText(item));
    let totalTokens = await tokens(basePrompt) + working.reduce((sum, item) => sum + item.tokens, 0);
    const result = (stage, overBudget = false, mergeSourceMessageIds = []) => ({
        messages: working.map(item => item.message),
        stage,
        totalTokens,
        tokenBudget: budget,
        protectedTokens,
        protectedMessageIds: [...protectedIds],
        removedUserMessages,
        overBudget,
        mergeSourceMessageIds,
    });
    if (totalTokens <= budget) return result('raw');

    const candidates = working.filter(item => isAssistant(item) && !protectedIds.has(item.sourceMessageId));
    const replace = async (item, content, mode) => {
        if (!content) return;
        const previousTokens = item.tokens;
        item.message.mes = content;
        item.mode = mode;
        item.tokens = await tokens(messageTokenText(item));
        totalTokens += item.tokens - previousTokens;
    };

    for (const item of candidates) {
        const event = eventByMessageId.get(item.sourceMessageId);
        if (!event) continue;
        await replace(item, formatMemoryEventDetail(event), 'detail');
        if (totalTokens <= budget) return result('details');
    }

    for (const item of [...candidates].reverse()) {
        if (item.mode !== 'detail') continue;
        await replace(item, formatMemoryEventOutline(eventByMessageId.get(item.sourceMessageId)), 'outline');
        if (totalTokens <= budget) return result('outlines');
    }

    const mergeable = candidates.filter(item => Number.isInteger(item.sourceMessageId));
    const batchSize = mergeable.length
        ? Math.min(mergeable.length, Math.max(2, Math.ceil(mergeable.length / 2)))
        : 0;
    return result('merge', true, mergeable.slice(0, batchSize).map(item => item.sourceMessageId));
}

export function buildPresetPrompt(presetValue, {
    includeHistoryEvents = true,
    includeHistoryOpening = true,
    includeCondensedSummary = true,
    includeWordLimit = true,
    protagonistName = '',
} = {}) {
    const preset = normalizePreset(presetValue);
    const sections = [];

    if (preset.opening.enabled && cleanText(preset.opening.value)) {
        sections.push(cleanText(preset.opening.value));
    }

    const styleLines = buildStyleLines(preset.style);
    if (preset.style.enabled && styleLines.length) {
        sections.push(['## 文风', ...styleLines].join('\n'));
    }

    if (includeWordLimit && preset.wordLimit.enabled && cleanText(preset.wordLimit.value)) {
        const target = cleanText(preset.wordLimit.value);
        sections.push([
            '## 本轮小说正文建议字数（软目标）',
            `- 将约 ${target} 字作为本轮正文的明确篇幅目标。即使用户输入很短，也应主动展开场景、动作、对白、人物反应和有效剧情推进。`,
            '- 这是写作参考而非程序强制；可为剧情自然和完整小幅上下浮动，但只写几句或明显远短于目标不符合本预设。',
            '- 不要用重复内容、提纲、解释或空泛描写凑字数，也不要因为接近目标而截断尚未完成的场景。',
            '- 字数只指最终展示给用户的小说正文，不包含内部思考、状态表、记忆更新或说明文字。',
        ].join('\n'));
    }

    const memoryPrompt = buildMemoryPrompt(preset.memory, {
        includeHistoryEvents,
        includeHistoryOpening,
        includeCondensedSummary,
    });
    if (memoryPrompt) sections.push(memoryPrompt);
    if (preset.memory.enabled && preset.memory.autoUpdate) {
        sections.push(buildEmbeddedMemoryInstruction(protagonistName));
    }

    if (!sections.length) return '';
    return safePromptText([
        '[STORY_PRESET_BEGIN]',
        '以下仅包含用户已启用的固定写作预设。空白或关闭的项目不构成约束。',
        ...sections,
        '[STORY_PRESET_END]',
    ].join('\n\n'));
}

export function buildWordLimitNudge(presetValue) {
    const preset = normalizePreset(presetValue);
    const target = cleanText(preset.wordLimit.value);
    if (!preset.wordLimit.enabled || !target) return '';
    const numericTarget = Math.floor(Number(target));
    const range = Number.isFinite(numericTarget) && numericTarget > 0
        ? `建议范围为 ${Math.floor(numericTarget * 9 / 10)}–${Math.ceil(numericTarget * 11 / 10)} 个中文字符。`
        : '';
    // ponytail: Current models follow paragraph counts more reliably than Chinese character counts; revisit if provider behavior shifts.
    const paragraphTarget = Number.isFinite(numericTarget) && numericTarget > 0
        ? Math.max(4, Math.ceil(numericTarget / 70))
        : 0;
    const paragraphHint = paragraphTarget
        ? `完成约 ${Math.max(3, paragraphTarget - 1)}–${paragraphTarget + 2} 个有实质内容的自然段后再收束；不要刻意碎段，大多数叙述段应充分展开，短对白应结合动作、神态、环境或后续反应。`
        : '';
    const outputScope = [
        '只输出小说正文',
        preset.style.enabled && preset.style.nextStepOptions ? '并在末尾按预设格式附加四个下一步互动选项' : '',
        preset.memory.enabled && preset.memory.autoUpdate ? '以及系统预设要求的隐藏记忆注释' : '',
    ].filter(Boolean).join('，') + '。';
    const memoryReminder = preset.memory.enabled && preset.memory.autoUpdate
        ? `开始回复时，必须先输出从 ${MEMORY_UPDATE_START} 到 ${MEMORY_UPDATE_END} 的完整 JSON 注释，然后紧接着输出与该记忆一致的正文；这是本轮同步记忆，不可省略、解释或改写标记。`
        : '';
    const outputOrder = preset.memory.enabled && preset.memory.autoUpdate
        ? `本轮输出顺序固定为：隐藏记忆 JSON 注释 → 完整小说正文${preset.style.enabled && preset.style.nextStepOptions ? ' → ### 下一步互动选项及恰好 4 项' : ''}。三部分必须在同一次回复中全部完成。`
        : '';
    return [
        '[本轮正文篇幅要求]',
        `本轮写成完整的小说章节片段，不要只做即时聊天答复。最终可见正文以约 ${target} 个中文字符为目标。${range}`,
        `即使用户只输入一句话，也要主动完成场景建立、角色反应、两次以上有意义的交流或行动、有效剧情推进和自然停点；不要用一句问话或等待用户继续输入来提前结束。${paragraphHint}`,
        `发送前在内部复核篇幅与内容量；若明显低于建议范围，就在同一次回复中继续当前场景，达到足够内容量后再自然收束。不要解释规则或报告字数，${outputScope}`,
        memoryReminder,
        outputOrder,
    ].filter(Boolean).join('\n');
}

function buildEmbeddedMemoryInstruction(protagonistName) {
    const stateTemplate = Object.fromEntries(CHARACTER_STATE_FIELDS.map(([key]) => [key, '']));
    const eventTemplate = Object.fromEntries(MEMORY_EVENT_FIELDS.map(([key]) => [key, '']));
    const protagonist = cleanText(protagonistName) || '当前用户角色';
    return [
        '## 与正文同次生成的隐藏记忆',
        '- 在任何可见正文之前，先输出下列 HTML 注释，记录你紧接着将要完整写出的本轮事件和状态变化；不要使用代码块，不要省略开始或结束标记。',
        '- 结束标记后立即开始小说正文，并严格写出注释中记录的事件，不得在正文中改变其主要因果。',
        '- characterStates 返回已有全部主要角色和本轮新主要角色；除 name 和 favorability 外，未变化字段留空。',
        `- 主人公是“${protagonist}”，其 favorability 必须留空；其他角色每轮必须返回“数字（简短关系说明）”，没有变化就保留当前数值。`,
        '- event 只记录本轮立即会写出的明确内容，不得额外预测、补全或创造正文不会发生的事实；outlineAndDetails 约为本轮正文的二十分之一。',
        MEMORY_UPDATE_START,
        JSON.stringify({ characterStates: [stateTemplate], event: eventTemplate }),
        MEMORY_UPDATE_END,
    ].join('\n');
}

export function fingerprintSource(source) {
    const text = typeof source === 'string' ? source : JSON.stringify(source);
    let hash = 2166136261;
    // ponytail: 非加密指纹只用于检测本地设定变化；需要跨设备防篡改时再换 SHA-256。
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

export function stripSourceFragments(prompt, fragments) {
    const normalized = [...new Set((fragments || [])
        .map(cleanText)
        .filter(text => text.length >= 12))]
        .sort((a, b) => b.length - a.length);

    if (!normalized.length) return prompt;

    const stripUnprotectedText = text => {
        let result = text;
        for (const fragment of normalized) {
            result = result.split(fragment).join('');
        }
        return result;
    };
    const stripText = text => {
        const parts = String(text ?? '').split(/(\[STORY_PRESET_BEGIN\][\s\S]*?\[STORY_PRESET_END\])/g);
        const result = parts
            .map(part => part.startsWith('[STORY_PRESET_BEGIN]') ? part : stripUnprotectedText(part))
            .join('');
        return result.replace(/\n{3,}/g, '\n\n').trim();
    };

    if (typeof prompt === 'string') {
        return stripText(prompt);
    }

    if (!Array.isArray(prompt)) return prompt;
    const lastUserIndex = prompt.findLastIndex?.(message => message?.role === 'user')
        ?? findLastUserIndex(prompt);

    return prompt
        .map((message, index) => {
            if (!message || index === lastUserIndex || typeof message.content !== 'string') {
                return message;
            }
            return { ...message, content: stripText(message.content) };
        })
        .filter(message => message?.content || message?.tool_calls);
}

function buildStyleLines(style) {
    const lines = [];
    addField(lines, '语言', style.language);
    addSelected(lines, '小说标签', style.tags, TAG_LABELS);
    for (const [key, tag] of Object.entries(STYLE_TAGS)) {
        if (!style.tags?.[key]) continue;
        const level = style.tagLevels?.[key];
        const content = tag.levels[level] || tag.levels['500'] || Object.values(tag.levels)[0];
        const levelLabel = TAG_LEVEL_LABELS[level] || level;
        lines.push('', `### ${tag.label} · ${levelLabel} ${level} 档`, cleanText(content).replace(/^## /gm, '#### '));
    }
    addField(lines, '自定义文风', style.customStyle);

    if (style.pointOfView.enabled && cleanText(style.pointOfView.value)) {
        const label = PRESET_OPTIONS.pointOfView[cleanText(style.pointOfView.value)]
            || cleanText(style.pointOfView.value);
        lines.push(`- 人称：${label}`);
    }

    const ratios = Object.entries(CONTENT_RATIO_LABELS)
        .filter(([key]) => style.contentRatios?.[key]?.enabled)
        .map(([key, label]) => `- ${label}：${LEVEL_LABELS[style.contentRatios[key].level] || LEVEL_LABELS.medium}`);
    if (ratios.length) lines.push('', '### 文本内容占比', ...ratios);

    const plotFreedom = Object.hasOwn(PLOT_FREEDOM_PROMPTS, style.plotFreedom) ? style.plotFreedom : 'medium';
    lines.push('', '### 剧情发展自由度', `- ${LEVEL_LABELS[plotFreedom]}：${PLOT_FREEDOM_PROMPTS[plotFreedom]}`);
    addSelected(lines, '段落设置', style.paragraphRules, PARAGRAPH_LABELS);
    addField(lines, '自然段字数限制', style.paragraphLength);
    addField(lines, '语气与情感符号', style.symbols);
    if (style.nextStepOptions) {
        lines.push(
            '',
            '### 续写后的交互',
            '- 完成小说正文后，必须立刻在同一次回复末尾追加以下格式，四项都应符合当前剧情且有实质差异：',
            '### 下一步互动选项',
            '1. 第一个可直接作为用户下一轮输入的行动',
            '2. 第二个可直接作为用户下一轮输入的行动',
            '3. 第三个可直接作为用户下一轮输入的行动',
            '4. 第四个可直接作为用户下一轮输入的行动',
            '- 不要使用代码块；这四个选项不计入正文目标字数。',
        );
    }
    return lines;
}

function buildMemoryPrompt(memory, {
    includeHistoryEvents = true,
    includeHistoryOpening = true,
    includeCondensedSummary = true,
} = {}) {
    if (!memory.enabled) return '';
    const sections = [];

    if (memory.characterStates.enabled) {
        const states = memory.characterStates.items
            .map((state, index) => {
                const lines = filledFields(state, CHARACTER_STATE_FIELDS);
                return lines.length ? [`### 主要角色 ${index + 1}`, ...lines].join('\n') : '';
            })
            .filter(Boolean);
        if (states.length) sections.push(['## 角色当前状态', ...states].join('\n'));
    }

    if (memory.history.enabled) {
        const history = [];
        if (includeHistoryOpening) addField(history, '开场白', memory.history.opening);
        if (includeCondensedSummary) addField(history, '更早剧情的合并大纲', memory.history.condensedSummary);
        const events = includeHistoryEvents ? memory.history.events
            .map((event, index) => {
                const lines = enabledFields(event, MEMORY_EVENT_FIELDS);
                return lines.length ? [`### 历史事件 ${index + 1}`, ...lines].join('\n') : '';
            })
            .filter(Boolean) : [];
        if (history.length || events.length) {
            sections.push(['## 历史上下文', ...history, ...events].join('\n'));
        }
    }

    return sections.join('\n\n');
}

function addSelected(lines, label, values, labels) {
    const selected = selectedLabels(values, labels);
    if (selected.length) lines.push(`- ${label}：${selected.join('、')}`);
}

function selectedLabels(values, labels) {
    return Object.entries(labels)
        .filter(([key]) => Boolean(values?.[key]))
        .map(([, label]) => label);
}

function enabledFields(source, definitions) {
    const lines = [];
    for (const [key, label] of definitions) addField(lines, label, source[key]);
    return lines;
}

function filledFields(source, definitions) {
    return definitions
        .filter(([key]) => cleanText(source?.[key]?.value))
        .map(([key, label]) => `- ${label}：${cleanText(source[key].value)}`);
}

function addField(lines, label, value) {
    if (value?.enabled && cleanText(value.value)) {
        lines.push(`- ${label}：${cleanText(value.value)}`);
    }
}

function normalizeCharacter(value) {
    const character = createCharacter();
    for (const [key] of CHARACTER_FIELDS) {
        if (value?.[key] && typeof value[key] === 'object') {
            character[key].enabled = Boolean(value[key].enabled);
            character[key].value = cleanText(value[key].value);
        }
    }
    return character;
}

function normalizeCharacterState(value) {
    return normalizeFields(value, createCharacterState(), CHARACTER_STATE_FIELDS);
}

function syncCharacterStates(preset) {
    const states = preset.memory.characterStates.items
        .filter(item => cleanText(item.name?.value));
    preset.memory.characterStates.items = states.length ? states.slice(0, 30) : [createCharacterState()];
}

function normalizeMemoryEvent(value) {
    const event = normalizeFields(value, createMemoryEvent(), MEMORY_EVENT_FIELDS);
    event.sourceMessageId = Number.isInteger(value?.sourceMessageId) ? value.sourceMessageId : -1;
    return event;
}

function normalizeFields(value, target, definitions) {
    for (const [key] of definitions) {
        if (value?.[key] && typeof value[key] === 'object') {
            target[key].enabled = Boolean(value[key].enabled);
            target[key].value = cleanText(value[key].value);
        }
    }
    return target;
}

function mergeKnown(target, source) {
    if (!source || typeof source !== 'object') return;
    for (const key of Object.keys(target)) {
        if (!Object.hasOwn(source, key)) continue;
        if (Array.isArray(target[key])) {
            target[key] = Array.isArray(source[key]) ? structuredClone(source[key]) : target[key];
        } else if (target[key] && typeof target[key] === 'object') {
            mergeKnown(target[key], source[key]);
        } else if (typeof source[key] === typeof target[key]) {
            target[key] = source[key];
        }
    }
}

function strictStringObject(definitions) {
    const keys = definitions.map(([key]) => key);
    return {
        type: 'object',
        additionalProperties: false,
        required: keys,
        properties: Object.fromEntries(definitions.map(([key, label, group]) => [key, {
            type: 'string',
            description: group ? `${group} / ${label}` : label,
        }])),
    };
}

function assertExactKeys(value, expectedKeys, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(`${label}必须是对象`);
    }
    const actualKeys = Object.keys(value);
    if (actualKeys.length !== expectedKeys.length
        || expectedKeys.some(key => !Object.hasOwn(value, key))) {
        throw new Error(`${label}字段不完整或包含额外字段`);
    }
}

function readStrictFields(value, definitions, label) {
    const keys = definitions.map(([key]) => key);
    assertExactKeys(value, keys, label);
    const result = {};
    for (const key of keys) {
        if (typeof value[key] !== 'string') throw new Error(`${label}.${key}必须是字符串`);
        result[key] = cleanText(value[key]);
    }
    return result;
}

function assertExpectedName(actual, expected, label) {
    if (cleanText(actual).toLowerCase() !== cleanText(expected).toLowerCase()) {
        throw new Error(`${label}名称“${cleanText(actual)}”与“${cleanText(expected)}”不对应`);
    }
}

function hasDetails(value, definitions) {
    return definitions.slice(1).some(([key]) => cleanText(value[key]));
}

function cleanText(value) {
    return typeof value === 'string' ? value.trim().slice(0, 12000) : '';
}

function safePromptText(value) {
    return value.replaceAll('<%', '< %').replaceAll('%>', '% >');
}

function findLastUserIndex(prompt) {
    for (let index = prompt.length - 1; index >= 0; index--) {
        if (prompt[index]?.role === 'user') return index;
    }
    return -1;
}
