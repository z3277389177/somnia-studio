import type { SkillMarketplaceItemDto } from '../../api/server'

export const BUILTIN_SOP_CATEGORY = '内置 SOP'

export type BuiltinSopSkillCase = Readonly<{
  id: string
  title: string
  summary: string
  mediaKind: 'image' | 'video'
  mediaUrl: string
  posterUrl?: string
  craftNotes: readonly string[]
  prompt: string
}>

export type BuiltinSopSkillSeed = Readonly<{
  key: string
  name: string
  description: string
  contentSummary: string
  useCases: readonly string[]
  logoUrl: string
  cases: readonly BuiltinSopSkillCase[]
}>

// 从 agents-cli/skills 精选的系统内置方法论技能包，置顶展示；key 与 agents-cli 技能键一致。
export const BUILTIN_SOP_SKILL_SEEDS: readonly BuiltinSopSkillSeed[] = [
  {
    key: 'tapcanvas-video-prompt-writer',
    name: '视频提示词诊断与优化',
    description: '诊断镜头提示词的空泛、失控与信息缺口，按「主体—动作—镜头—光影—声音」重写为可执行的声画提示词。',
    contentSummary: '先定位提示词里缺什么、冲突什么，再把剧情事实、表演、运镜与声音写成模型能稳定执行的一段声画描述，避免堆砌形容词。',
    useCases: ['提示词生成效果不稳定', '镜头运动与表演描述不清', '多镜头风格漂移'],
    logoUrl: '/skill-cases/covers/05-8c204e239981cd71.jpg',
    cases: [
      {
        id: 'prompt-diagnose',
        title: '雨夜巷口回头镜头',
        summary: '把一句模糊的画面描述补成带运镜、表演与声音约束的完整镜头提示词。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/05-8c204e239981cd71.jpg',
        craftNotes: ['先写主体与动作，再补镜头焦段和运动', '光影与天气写具体来源，不写“高级感”', '声音层单独一句，避免与画面混写'],
        prompt: '请用「视频提示词诊断与优化」方法，诊断并重写这段镜头提示词，先指出缺口再给出优化后的版本：雨夜赛博朋克巷口，女侦探回头，电影感。',
      },
      {
        id: 'prompt-structure',
        title: '角色反应特写',
        summary: '用结构化约束把反应镜头的表演、视线与节奏写清楚。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/12-dd0bcb75c4aabfac.jpg',
        craftNotes: ['明确起幅与落幅的表演变化', '视线方向与轴线保持一致', '用时长与景别约束节奏'],
        prompt: '请用「视频提示词诊断与优化」方法，把「角色听到消息后很震惊」优化成可直接生成的 5 秒特写镜头提示词，并说明每处修改的原因。',
      },
    ],
  },
  {
    key: 'tapcanvas-character-card',
    name: '角色定妆 / 视觉 DNA 锁定',
    description: '把故事事实编译为可复用的角色身份锚：骨相、体型、发型剪影、服装结构与身份物件，并派生状态版本。',
    contentSummary: '角色卡不是换装头像：先锁定不会随场景变化的视觉 DNA，再按伤势、换装、年龄等状态做差量派生，供后续镜头继承。',
    useCases: ['多镜头角色脸型漂移', '角色资产缺少统一身份锚', '状态变化需要重新定妆'],
    logoUrl: '/theme-assets/skill-character.webp',
    cases: [
      {
        id: 'character-dna',
        title: '主角身份锚定妆',
        summary: '从人物经历与压力反应反推可见的骨相、发型轮廓与身份物件。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/27-032d75820c8bbd69.jpg',
        craftNotes: ['身份锚写可画的骨相与结构，不写抽象气质词', '服装结构服务于人物处境与动作', '同批角色刻意拉开剪影与体型差异'],
        prompt: '请用「角色定妆 / 视觉 DNA 锁定」方法，为一位常年值夜班的女刑警设计角色身份锚，输出骨相、发型剪影、服装结构与身份物件，并给出定妆提示词。',
      },
      {
        id: 'character-state',
        title: '状态版本派生',
        summary: '在基态身份锚上做差量派生，不重新发明一张脸。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/18-c7a6f290038ea5c1.jpg',
        craftNotes: ['只改状态差量：伤势、污损、换装', '保留脸型、发型与体型等身份锚', '状态卡与基态卡通过 ID 关联'],
        prompt: '请用「角色定妆 / 视觉 DNA 锁定」方法，基于上一轮角色身份锚派生「雨夜追逐后受伤且外套破损」的状态版本，并说明哪些特征必须保持不变。',
      },
    ],
  },
  {
    key: 'tvc-ad-director',
    name: '反转带货短剧',
    description: '围绕产品卖点组织钩子、冲突、反转与转化尾屏，产出可直接拍的带货短剧结构与分镜。',
    contentSummary: '带货短剧先定转化目标与卖点，再用强钩子和反转把产品自然放进剧情，结尾落到清晰的行动指引。',
    useCases: ['产品卖点不知道怎么演出来', '前 3 秒留不住人', '需要反转剧情带动转化'],
    logoUrl: '/theme-assets/skill-screenplay.webp',
    cases: [
      {
        id: 'ad-twist',
        title: '反转剧情带货',
        summary: '用一次身份或处境反转把产品功能变成剧情解药。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/15-ad51167ba76fed80.jpg',
        craftNotes: ['前 3 秒抛出冲突与悬念', '卖点只在反转兑现时出现', '尾屏给单一明确的转化动作'],
        prompt: '请用「反转带货短剧」方法，为便携咖啡机设计一条 30 秒反转带货短剧：先给钩子与反转结构，再拆成分镜与关键台词。',
      },
      {
        id: 'ad-scene',
        title: '办公场景转化',
        summary: '把产品放进高频生活场景，让使用过程本身承担说服。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/05-8c204e239981cd71.jpg',
        craftNotes: ['场景痛点必须真实可感', '产品出现时机服务于剧情转折', '台词短、动作明确、避免说明书口播'],
        prompt: '请用「反转带货短剧」方法，为桌面收纳产品设计一条 20 秒办公场景短剧，包含剧情梗概、3 个镜头和转化尾屏文案。',
      },
    ],
  },
  {
    key: 'tapcanvas-replicate',
    name: '爆款视频复刻',
    description: '基于多张参考图复刻爆款视频的角色、构图与镜头连续性，保持版式与主体替换可控。',
    contentSummary: '复刻不是照抄：先提取参考片的版式、运镜与节奏锚点，再明确哪些保留、哪些替换、哪些冲突需要取舍。',
    useCases: ['想复刻爆款结构但怕侵权雷同', '替换角色后画面风格断裂', '多资产参考图难以统一'],
    logoUrl: '/skill-cases/covers/08-2b35624d1538bc9c.jpg',
    cases: [
      {
        id: 'replicate-shot',
        title: '镜头结构复刻',
        summary: '保留参考镜头的构图与节奏，替换主体并重写身份描述。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/08-2b35624d1538bc9c.jpg',
        craftNotes: ['先列保留项与替换项，再写提示词', '构图、焦段与运动是复刻核心', '主体特征全部来自输入参考，不自行编造'],
        prompt: '请用「爆款视频复刻」方法，帮我复刻一张爆款短视频封面：保留构图与光影，把主体换成我的产品，先列出保留项和替换项。',
      },
      {
        id: 'replicate-multi',
        title: '多参考图替换',
        summary: '在多张参考图之间建立一致性锚点，保持版式与主体连续。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/23-0291dbcfb2068d85.jpg',
        craftNotes: ['区分目标图与参考约束图', '提取形状比例、材质与配色锚点', '冲突无法解决时明确报出缺口'],
        prompt: '请用「爆款视频复刻」方法，说明如何用两张参考图把一段九宫格分镜中的主角替换成我的角色，并保持分格顺序与镜头连续。',
      },
    ],
  },
  {
    key: 'tapcanvas-storyboard-expert',
    name: '分镜导演',
    description: '把小说或剧本拆成可执行的镜头脚本：场景调度、景别、机位、动作与镜头时长一次到位。',
    contentSummary: '分镜导演负责把剧情文字转成镜头语言：先定场景空间与人物站位，再安排景别、运动与剪辑点，保证每个镜头都有明确叙事任务。',
    useCases: ['小说章节不知道怎么出镜头', '分镜节奏拖沓或缺反应镜', '需要统一格式的分镜表'],
    logoUrl: '/theme-assets/skill-storyboard.webp',
    cases: [
      {
        id: 'storyboard-scene',
        title: '章节开场分镜',
        summary: '用 6 个镜头建立空间、人物关系与悬念。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/23-0291dbcfb2068d85.jpg',
        craftNotes: ['开场先交代空间与人物位置', '每个镜头只承担一个叙事任务', '用反应镜和空镜控制节奏'],
        prompt: '请用「分镜导演」方法，把这段章节开场拆成 6 个镜头：包含景别、机位、人物动作、镜头时长与画面重点。',
      },
      {
        id: 'storyboard-dialogue',
        title: '对白场调度',
        summary: '围绕信息差与关系变化设计正反打与走位。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/27-032d75820c8bbd69.jpg',
        craftNotes: ['轴线清晰，视线匹配', '用走位改变权力关系', '剪辑点落在情绪或信息变化处'],
        prompt: '请用「分镜导演」方法，为一场两人摊牌的对白戏设计分镜：说明轴线、站位、正反打切换与关键反应镜。',
      },
    ],
  },
  {
    key: 'tapcanvas-continuity',
    name: '连续性审查',
    description: '检查分镜续写、尾帧承接与章节边界，列出冲突点、缺失证据与可执行的修复建议。',
    contentSummary: '连续性审查以实时状态为准：核对人物、场景、道具、光线与时间线，缺尾帧或边界证据时直接指出，不靠猜测补全。',
    useCases: ['续写分镜接不上上一镜', '角色服装或道具突然变化', '章节边界与尾帧对不上'],
    logoUrl: '/skill-cases/covers/18-c7a6f290038ea5c1.jpg',
    cases: [
      {
        id: 'continuity-check',
        title: '跨镜一致性检查',
        summary: '逐项核对人物、服装、道具与光线方向，输出冲突清单。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/18-c7a6f290038ea5c1.jpg',
        craftNotes: ['区分硬冲突与可解释变化', '每条冲突都标出证据来源', '缺失尾帧或边界时明确列出'],
        prompt: '请用「连续性审查」方法，检查我这段续写分镜与上一镜的连续性：列出人物、服装、道具、光线与时间线上的冲突点和修复建议。',
      },
      {
        id: 'continuity-tail',
        title: '尾帧承接检查',
        summary: '核对续写起幅与上一镜尾帧的动作、构图和光线承接。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/12-dd0bcb75c4aabfac.jpg',
        craftNotes: ['起幅动作接住尾帧惯性', '构图与光线方向连续', '必要时给出可替换的承接镜头'],
        prompt: '请用「连续性审查」方法，说明续写下一组分镜前需要核对哪些尾帧与 checkpoint 证据，并给出检查清单。',
      },
    ],
  },
  {
    key: 'tapcanvas-video-workflow',
    name: '一键成片编排',
    description: '从小说章节或创作简报出发，编排首视频验证、分段生产、合成与验收的完整成片流程。',
    contentSummary: '一键成片先确认总时长与交付合同，再按可用模型单段时长规划分段、资产准备与合成，最后逐项验收真实媒体。',
    useCases: ['小说章节想一键出成片', '长视频需要拆段接力', '成片前想先验证第一条视频'],
    logoUrl: '/skill-cases/covers/15-ad51167ba76fed80.jpg',
    cases: [
      {
        id: 'workflow-first-video',
        title: '首视频验证',
        summary: '先用单段镜头验证画风、角色与节奏，再铺开整片生产。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/15-ad51167ba76fed80.jpg',
        craftNotes: ['先锁定角色与风格锚点', '首段验证通过再批量生产', '分段时长与总时长合同对齐'],
        prompt: '请用「一键成片编排」方法，帮我把这段故事梗概规划成一键成片流程：先给出首视频验证方案，再说明后续分段与合成计划。',
      },
      {
        id: 'workflow-segments',
        title: '长片分段接力',
        summary: '按单段能力拆段，并明确每段的承接与验收条件。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/05-8c204e239981cd71.jpg',
        craftNotes: ['按模型单段时长上限拆段', '每段写明尾帧承接与验收点', '总时长以合成后真实媒体为准'],
        prompt: '请用「一键成片编排」方法，规划一条 90 秒短片的拆段方案：列出每段时长、承接方式和验收条件。',
      },
    ],
  },
  {
    key: 'tapcanvas-visual-focus',
    name: '视觉焦点分析',
    description: '从参考图中提取视觉重点、注意力分配与关键要素，输出可执行的画面要点与提示词骨架。',
    contentSummary: '先看图里观众第一眼落在哪里，再把主体、层级、色彩与构图关系转成可复用的画面要点，供生图或分镜继续使用。',
    useCases: ['参考图说不清好在哪里', '画面主体不突出', '需要把视觉分析转成提示词'],
    logoUrl: '/skill-cases/covers/30-573b3c32c80d5b92.jpg',
    cases: [
      {
        id: 'focus-layout',
        title: '主体层级拆解',
        summary: '拆出第一视觉落点、次重点与留白关系。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/30-573b3c32c80d5b92.jpg',
        craftNotes: ['先定第一视觉落点', '用明暗与冷暖控制注意力顺序', '留白也是构图信息'],
        prompt: '请用「视觉焦点分析」方法，分析一张参考图的视觉重点与注意力分配，并输出可执行的画面要点和生图提示词骨架。',
      },
      {
        id: 'focus-prompt',
        title: '视觉要点转提示词',
        summary: '把视觉分析结论压缩成可执行的提示词结构。',
        mediaKind: 'image',
        mediaUrl: '/skill-cases/covers/08-2b35624d1538bc9c.jpg',
        craftNotes: ['主体、构图、光影、色彩分层写', '每条要点都对应画面可见结果', '避免堆砌与画面无关的修饰词'],
        prompt: '请用「视觉焦点分析」方法，帮我把「主体突出、暖色前景、冷色背景」的设计目标转成一段可直接生图的提示词。',
      },
    ],
  },
]

const CATALOG_DATE = '2026-07-26T00:00:00.000Z'

export const BUILTIN_SOP_SKILL_ITEMS: readonly SkillMarketplaceItemDto[] = BUILTIN_SOP_SKILL_SEEDS.map((seed, index) => ({
  skill: {
    id: `builtin-sop-${seed.key}`,
    key: seed.key,
    name: seed.name,
    description: seed.description,
    logoUrl: seed.logoUrl,
    category: BUILTIN_SOP_CATEGORY,
    enabled: true,
    visible: true,
    sortOrder: index,
    createdAt: CATALOG_DATE,
    updatedAt: CATALOG_DATE,
  },
  productId: null,
  priceCredits: null,
  purchasable: false,
  owned: true,
  sourceType: 'official',
  sellerUserId: null,
  sellerName: 'Somnia Studio 内置',
  sizeBytes: null,
  promptCharacterCount: 0,
  listedAt: null,
  realPurchaseCount: 0,
  algorithmScore: 0,
  manualBoost: 0,
  effectiveScore: 0,
  recommended: true,
  pinned: true,
  displayOrder: index,
  rank: index + 1,
}))

const BUILTIN_SOP_KEY_SET = new Set(BUILTIN_SOP_SKILL_SEEDS.map((seed) => seed.key))

export function isBuiltinSopSkillKey(key: string | null | undefined): boolean {
  return Boolean(key && BUILTIN_SOP_KEY_SET.has(key))
}

export function isBuiltinSopSkill(item: Pick<SkillMarketplaceItemDto, 'skill'>): boolean {
  return isBuiltinSopSkillKey(item.skill.key)
}

export function getBuiltinSopSkillSeed(key: string | null | undefined): BuiltinSopSkillSeed | null {
  return BUILTIN_SOP_SKILL_SEEDS.find((seed) => seed.key === key) ?? null
}

export function buildBuiltinSkillChatPrompt(
  skillName: string,
  caseItem?: BuiltinSopSkillCase | null,
): string {
  if (caseItem) return caseItem.prompt
  return `请用「${skillName}」方法开始本次创作，先说明你会如何开展，再按步骤给出可执行结果。`
}
