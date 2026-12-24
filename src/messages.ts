/**
 * 消费端词典——引擎下发的每一个**键**（图注限定、画不了的原因、降级原因、绑定状态、入库问题……）在这里都有一句人话。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【完整性是编译期保证的】每一节都是 `Record<某个契约联合类型, string>`：契约里加一个键而词典没跟上，`tsc` 直接红。
 * 这就是「每个生产出来的键都有消费端」的最底层一环（功能级的见 features.ts）。
 * 【宿主要更多语言】照 `EvidenceMessageCatalog` 写一份（类型会逼你写全），传给 present.ts 的任何函数（`{ messages }`）；
 * 或者 `mergeMessages(EVIDENCE_MESSAGES.zh, { caveat: { … } })` 只改几句。
 * 【占位符】`{name}` 形式；中英两份模板的占位符集合必须相同（测试钉着）。
 */
import type {
  EvidenceCaveat, EvidenceChartBlocker, EvidenceChartKind, EvidenceDenominatorKind, EvidenceDimensionId, EvidenceDirection,
  EvidenceDowngradeReason, EvidenceEffectMetric, EvidenceExternalMatch, EvidenceIntakeIssueCode, EvidencePoolingReason,
  EvidenceScaleLevel, EvidenceSelfReportedClaim, EvidenceSettingDef, EvidenceSettingGroup, EvidenceSettingIssueCode, EvidenceSettingKey,
  EvidenceStudyDesign, EvidenceViewKind, OnsiteDimensionId,
  EvidenceChangeRequestStatus, EvidenceContributionIssueCode, EvidenceLedgerRefusal, EvidencePluginSecretKey, EvidenceTrustTier,
  EvidenceWorkTagState, EvidenceRobTool, EvidenceRobJudgement, EvidenceCertaintyLevel, EvidenceCertaintyDowngrade, EvidenceCertaintyUpgrade,
  EvidenceCitationDeclarer, EvidenceCitationFunction,
  EvidenceCommunityState, EvidenceVerification, EvidenceFacetId, EvidenceAnnotationKind, EvidenceCommunityIssue, EvidenceCommunityExportIssueCode,
} from './types'
import type { EvidenceFrameCaveat, EvidenceFrameMatch, EvidenceFrameRing, EvidenceFrameSlot } from './types'
import type { ShareReliability } from './stats'
import type { EvidenceRobBand } from './appraisal'

/** 绑定徽章：人绑的 / 机器按同名绑的 / 机器第一条候选 / 编辑否决 / 没有绑定。 */
export type BindingBadge = 'curated' | 'machine_exact' | 'machine_first_hit' | 'rejected' | 'none'
export const BINDING_BADGES = ['curated', 'machine_exact', 'machine_first_hit', 'rejected', 'none'] as const satisfies readonly BindingBadge[]

/** 模板句子（带占位符）。 */
export interface EvidenceMessageTemplates {
  footnote: string
  query: string
  unknown: string
  usable: string
  multi_label_sum: string
  graph_threshold: string
  graph_collapsed: string
  pooled: string
  sample: string
  onsite_only: string
  onsite_count: string
  /** 并进图谱的社区记录的计数（可选：自带整份词典、还没补这一句时回落到引擎自带的同语言文案；下面两句同） */
  community_count?: string
  /** 外部层没接上、但图上有社区记录时，代替 `onsite_only` 的那一句 */
  onsite_only_community?: string
  /** 外部层这次没问成、但图上有社区记录时，代替 `external.unavailable` 的那一句 */
  external_unavailable_community?: string
  /** 外部文献库里没有对应的主题、但图上有社区记录时，代替 `external.no_match` 的那一句 */
  external_no_match_community?: string
  scope_primary: string
  scope_topics: string
  scope_other: string
  cited_evidence: string
  autocomplete_rank: string
  name_exact: string
  name_contains: string
  name_none: string
  provisional: string
  undeclared_design: string
  queue_articles: string
  queue_candidate: string
  suggestion_confidence: string
  work_tag_decided: string
  work_tag_reviewed: string
  request_changes: string
  /** 偏倚风险与证据确定性（0.3.0） */
  rob_record: string
  rob_not_assessed: string
  rob_source: string
  rob_summary: string
  rob_missing: string
  sensitivity: string
  pooled_short: string
  certainty: string
  certainty_down: string
  certainty_up: string
  certainty_unavailable: string
  list_sep: string
  parts_sep: string
  clause_sep: string
  /** 下钻：往里一层、作品清单、这批作品还挂着什么（0.4.0） */
  children_title: string
  children_partial: string
  children_unavailable: string
  children_none: string
  children_no_tags: string
  node_works: string
  authors_more: string
  work_read_onsite: string
  work_free: string
  work_not_free: string
  work_access_unknown: string
  venue_with_type: string
  venue_oa: string
  work_cites: string
  work_cited_by: string
  work_citations: string
  facet_count: string
  facet_sample: string
  facet_onsite: string
  facet_more: string
  /** 审阅门槛：还有几篇在等（0.4.0） */
  onsite_pending: string
  /** 引用为什么引、一篇文章在这批里的位置（0.5.0） */
  link_declared: string
  link_undeclared: string
  links_undeclared: string
  links_machine: string
  legend_count: string
  ctx_design: string
  ctx_type: string
  ctx_topics: string
  ctx_rank: string
  ctx_cites_title: string
  ctx_cited_by_title: string
  ctx_advances: string
  ctx_advances_part: string
  ctx_overlap: string
  ctx_none: string
  ctx_scope_note: string
  ctx_citations_note: string
  /** 社区标注（0.6.0）：名片、比例裁决、复录、阶梯差距、frame 变化 */
  card_meta: string
  card_type: string
  card_type_hint: string
  card_retracted: string
  card_cited: string
  card_topics: string
  card_keywords: string
  card_mesh: string
  community_decided: string
  community_quorum: string
  community_quorum_none: string
  community_challenged: string
  community_pending_hint: string
  community_verification: string
  community_re_extractions: string
  community_reasons: string
  facet_value: string
  row_summary: string
  row_no_effect: string
  ladder_current: string
  frame_source_model?: string
  frame_source_community?: string
  frame_counts?: string
  frame_truncated?: string
  frame_slot_line?: string
  frame_via?: string
  frame_primary_yes?: string
  frame_primary_no?: string
  frame_primary_unknown?: string
  frame_queue?: string
  frame_queue_none?: string
  frame_map_empty?: string
  frame_map_title?: string
  frame_not_pooled?: string
  ladder_with_draft: string
  ladder_next: string
  ladder_missing: string
  ladder_top: string
  ladder_pooling_need: string
  ladder_pooling_blocked: string
  ladder_pooling_ok: string
  frame_title: string
  frame_count: string
  frame_blockers: string
  frame_none: string
  frame_new: string
  frame_changed: string
  frame_unchanged: string
  quality_none: string
  quality_summary: string
  quality_coverage: string
  quality_macro: string
  quality_tag: string
  quality_agreement: string
  quality_kappa: string
}

export interface EvidenceMessageCatalog {
  view: Record<EvidenceViewKind, string>
  downgrade: Record<EvidenceDowngradeReason, string>
  pooling: Record<EvidencePoolingReason, string>
  chart: Record<EvidenceChartKind, string>
  blocker: Record<EvidenceChartBlocker, string>
  caveat: Record<EvidenceCaveat, string>
  external: Record<EvidenceExternalMatch, string>
  binding: Record<BindingBadge, string>
  dimension: Record<EvidenceDimensionId | OnsiteDimensionId, string>
  denominator: Record<EvidenceDenominatorKind, string>
  reliability: Record<ShareReliability, string>
  intake: Record<EvidenceIntakeIssueCode, string>
  studyDesign: Record<EvidenceStudyDesign, string>
  claim: Record<EvidenceSelfReportedClaim, string>
  direction: Record<EvidenceDirection, string>
  metric: Record<EvidenceEffectMetric, string>
  scale: Record<EvidenceScaleLevel, string>
  /** 封闭小词表维度的桶名（按维度分节；词典里没有的新值回落到数据源给的原文） */
  bucket: Partial<Record<EvidenceDimensionId | OnsiteDimensionId, Record<string, string>>>
  /** 插件设置页：每个设置项的标题、说明、可选值的名字 */
  setting: Record<EvidenceSettingKey, { label: string; help: string; options?: Record<string, string> }>
  settingGroup: Record<EvidenceSettingGroup, string>
  settingIssue: Record<EvidenceSettingIssueCode, string>
  settingApply: Record<EvidenceSettingDef['apply'], string>
  settingUnit: Record<NonNullable<EvidenceSettingDef['unit']>, string>
  /** 标签账本 */
  trustTier: Record<EvidenceTrustTier, string>
  workTagState: Record<EvidenceWorkTagState, string>
  requestStatus: Record<EvidenceChangeRequestStatus, string>
  ledgerRefusal: Record<EvidenceLedgerRefusal, string>
  /** 打标签交换包的问题 */
  contributionIssue: Record<EvidenceContributionIssueCode, string>
  /** 插件密钥（后台只显示配没配） */
  pluginSecret: Record<EvidencePluginSecretKey, { label: string; help: string }>
  /** 偏倚风险：工具名、各工具的判断、跨工具的风险档（0.3.0） */
  rob: { tool: Record<EvidenceRobTool, string>; judgement: Record<EvidenceRobJudgement, string>; band: Record<EvidenceRobBand, string> }
  /** 证据确定性（GRADE）：四档名称、四档的标准含义、降级的五个方面、升级的三个理由（0.3.0） */
  certainty: {
    level: Record<EvidenceCertaintyLevel, string>
    meaning: Record<EvidenceCertaintyLevel, string>
    down: Record<EvidenceCertaintyDowngrade, string>
    up: Record<EvidenceCertaintyUpgrade, string>
  }
  /** 作品发表来源的类型（外部源的原文是开放词表：这里没有的回落到原文；0.4.0） */
  venueType: Record<string, string>
  /**
   * 引用的用途（0.5.0）：`label` 短名；`phrase` 用在整句「A 引用 B：…」里（主语是施引的那篇，「它」指被引的那篇）；
   * `meaning` 给普通读者的一句白话——这条引用推进了什么；`declarer` 是谁标的。
   */
  citation: {
    label: Record<EvidenceCitationFunction, string>
    phrase: Record<EvidenceCitationFunction, string>
    meaning: Record<EvidenceCitationFunction, string>
    declarer: Record<EvidenceCitationDeclarer, string>
  }
  /** 研究设计的白话：它能回答什么、不能回答什么（0.5.0） */
  studyDesignMeaning: Record<EvidenceStudyDesign, string>
  /** 出版物形态的白话（外部源的原文是开放词表：这里没有的不给说明；0.5.0） */
  publicationTypeMeaning: Record<string, string>
  /** 社区标注（0.6.0）：裁决状态、复录档、分面、断言种类、裁决问题、导出读取问题、阶梯差的字段、来源名 */
  communityState: Record<EvidenceCommunityState, string>
  verification: Record<EvidenceVerification, string>
  facet: Record<EvidenceFacetId, string>
  annotationKind: Record<EvidenceAnnotationKind, string>
  communityIssue: Record<EvidenceCommunityIssue, string>
  exportIssue: Record<EvidenceCommunityExportIssueCode, string>
  ladderField: Record<'direction' | 'n' | 'p_value' | 'value' | 'ci', string>
  /**
   * 研究框架（0.6.4）：槽名、三圈（名字 + 一句说明）、一个槽对得怎么样、设计槽对得怎么样、提示。
   * 可选：自己实现整份词典的宿主不必补，缺了回落到引擎自带的同语言文案。
   */
  frameSlot?: Record<EvidenceFrameSlot, string>
  frameRing?: Record<EvidenceFrameRing, { label: string; help: string }>
  frameMatch?: Record<EvidenceFrameMatch, string>
  frameDesignMatch?: Record<EvidenceFrameMatch, string>
  frameCaveat?: Record<EvidenceFrameCaveat, string>
  text: EvidenceMessageTemplates
}

export type EvidenceLocale = 'zh' | 'en'

const PUBLICATION_TYPES_ZH: Record<string, string> = {
  article: '论文', review: '综述', preprint: '预印本', 'book-chapter': '书章', book: '专著', dissertation: '学位论文',
  dataset: '数据集', editorial: '社论', letter: '通信', erratum: '勘误', paratext: '附文', report: '报告', other: '其他',
  'peer-review': '同行评议意见', standard: '标准', 'reference-entry': '参考条目', 'supplementary-materials': '补充材料',
  commentary: '评论',
}
const PUBLICATION_TYPES_EN: Record<string, string> = {
  article: 'Article', review: 'Review', preprint: 'Preprint', 'book-chapter': 'Book chapter', book: 'Book', dissertation: 'Dissertation',
  dataset: 'Dataset', editorial: 'Editorial', letter: 'Letter', erratum: 'Erratum', paratext: 'Paratext', report: 'Report', other: 'Other',
  'peer-review': 'Peer review', standard: 'Standard', 'reference-entry': 'Reference entry', 'supplementary-materials': 'Supplementary materials',
  commentary: 'Commentary',
}

// 出版物形态的白话：只写常见的几种，外部源的新形态没有说明（不猜）
const PUBLICATION_TYPE_MEANINGS_ZH: Record<string, string> = {
  article: '正式发表的文章。文献库不记录它用的是什么研究设计（试验、调查还是访谈），要看原文的方法部分。',
  review: '综述：把已有研究汇总起来看，不是新做的研究；适合先了解全貌。',
  preprint: '预印本：还没有经过同行评审，正式发表前结论可能改动。',
  'book-chapter': '书中的一章：篇幅长、讨论面广，评审方式因出版社而异。',
  book: '专著：篇幅长、讨论面广，评审方式因出版社而异。',
  dissertation: '学位论文：博士或硕士研究的完整报告，通常没有经过期刊的同行评审。',
  dataset: '数据集：研究数据本身，别的研究可以拿去再用。',
  editorial: '社论：期刊编辑的观点文章，不是研究。',
  letter: '通信：简短的评论或短报告，常常是回应别的文章。',
  erratum: '勘误：更正已发表文章里的错误。',
  report: '报告：机构或项目发布的文件，通常不经过期刊的同行评审。',
  'peer-review': '同行评议意见：审稿人对一篇稿件的评审意见。',
  commentary: '评论：对别的研究或话题的看法，不是新的研究。',
}
const PUBLICATION_TYPE_MEANINGS_EN: Record<string, string> = {
  article: 'A formally published article. The index does not record its study design (trial, survey, interviews…); see its methods section.',
  review: 'A review: it pulls together existing research rather than reporting a new study, so it is a good way to see the overall picture.',
  preprint: 'A preprint: not yet peer reviewed, and its findings may change before formal publication.',
  'book-chapter': 'A book chapter: longer and broader; how it was reviewed depends on the publisher.',
  book: 'A book: longer and broader; how it was reviewed depends on the publisher.',
  dissertation: 'A dissertation: the full report of a doctoral or master’s project, usually not peer reviewed by a journal.',
  dataset: 'A dataset: the research data itself, which other studies can reuse.',
  editorial: 'An editorial: an opinion piece by the journal’s editors, not a study.',
  letter: 'A letter: a short comment or brief report, often responding to another article.',
  erratum: 'An erratum: a correction to a published article.',
  report: 'A report issued by an organisation or project, usually not peer reviewed by a journal.',
  'peer-review': 'A peer-review report: a reviewer’s comments on a manuscript.',
  commentary: 'A commentary: a view on other research or a topic, not a new study.',
}

const zh: EvidenceMessageCatalog = {
  view: {
    forest: '森林图：每项研究一行，画出它的结果和大概的范围',
    estimates: '点估计图：只有每项研究的结果，没有范围，所以不合起来算',
    albatross: '信天翁图：从 p 值和人数大致看出效果有多大',
    direction: '效应方向图：每项研究偏向哪一边',
    gap_map: '证据与缺口图：有没有研究、有多少、是什么类型',
  },
  downgrade: {
    no_effect_sizes: '没有一条记录给出「效果有多大」的数字。',
    no_variance: '有效果的数字，但没有给范围（置信区间）。',
    no_p_or_n: '知道偏向哪边，但缺准确的 p 值或人数。',
    no_direction: '连偏向哪边都不知道：只有作者说的「显著 / 不显著」，光数这个会误导人，不能算作把研究合起来看。',
    too_few: '记录太少，画出来会误导人。',
  },
  pooling: {
    ok: '可以合起来算。',
    mixed_metrics: '各研究量效果用的尺子不一样（或不知道用的什么尺子），不能合起来算。',
    too_few_studies: '能用的研究不到 5 项，不画合起来的菱形。',
    no_variance: '有研究没给范围（置信区间），不能合起来算。',
    not_applicable: '没有效果的数字，谈不上合起来算。',
    orientation_unclear: '「数字大是好事还是坏事」没写全或者写得互相矛盾，不能合起来算。',
    mixed_designs: '研究类型不一样（比如随机分组的和不随机的混在一起），不能合起来算。',
  },
  chart: {
    nodes: '主题关系', list: '被引最多的文献', bar: '条形图', timeseries: '时间序列', waffle: '华夫图', treemap: '树图',
    upset: '重叠（UpSet）', lorenz: '洛伦兹曲线', egm: '证据与缺口图', pie: '饼图', positive_rate: '阳性率',
    harvest: '收获图', albatross: '信天翁图', forest: '森林图',
  },
  blocker: {
    needs_partition: '这里一篇可以同时算进好几类，按面积或百分比堆起来会重复计算。',
    needs_year: '只有按年份分的才能画成随时间变化的线。',
    needs_cross: '要把两种分法交叉起来数才能画。',
    needs_overlap: '要知道一篇同时带了哪几个标签才能画。',
    too_few_buckets: '分出来的类太少，看不出形状。',
    too_many_buckets: '类太多，饼图看不清，请用条形图。',
    needs_onsite_significance: '要至少 30 篇写了结果类型的文章。',
    needs_more_onsite: '站内文章还不到 30 篇，百分比不可信；先看条形图上的篇数。',
    needs_direction: '缺「偏向哪边」这一项。',
    needs_exact_p: '缺准确的 p 值和人数。',
    needs_effect_size: '缺「效果有多大」的数字和它的范围。',
  },
  caveat: {
    recent_years_lag: '最近 1–2 年的数字必然偏低：新论文要过一段时间才会被索引（图上用虚线或空心表示）。',
    producer_not_population: '这是「哪里的机构在发表」，不是「哪里的人被研究了」。',
    multi_label: '一篇可以同时算进好几类，各类加起来会超过总数；所以不能画成饼图或堆满 100% 的图。',
    unknown_excluded: '分不出类的作品不算进总数，也不算进任何一类。',
    oa_nominal: '标称开放获取不等于点开就能读到全文。',
    not_study_design: '这是出版物形态（论文、综述、预印本…），不是研究设计：随机对照试验和横断面调查在这里都叫「论文」。',
    retraction_lower_bound: '撤稿数是数据源标注到的下限，实际可能更多。',
    cooccurrence_not_citation: '两个标签相连只表示它们被打在同一篇文章上：不是引用、不是合作，也不代表意思相近。',
    focus_diagonal: '你选中的那个标签自己那一格总是等于总数：这是筛选出来的，不是什么发现。',
    onsite_self_selected: '站内文章是作者自己选题写的，不是按检索式系统收集的样本，不代表这个领域的文献全貌。',
    self_reported: '研究类型、结果、效果的数字都是作者自己填的，没有别人核对过。',
    small_corpus: '记录不到 30 条：百分比和「谁跟谁有关」都很不稳，只能当线索看。',
    sample_not_population: '列表只是示例（被引最多的几篇），不代表全体；被引多说明受关注，不说明结论可靠。',
    machine_binding: '这个标签对应的主题是按名字自动匹配的，还没有经过人工确认，可能配错。',
    positive_rate_not_efficacy: '阳性率只说明「多少文章说结果显著」，不说明「这个办法有没有用」；光数显著不显著是公认不可靠的做法（Cochrane Handbook 12.2.2.1）。',
    model_decided_tags: '有些标签是模型打的、还没有人确认过；人工审核之后数字可能会变。',
    disputed_tags_excluded: '审核意见不一致的标签暂不计入，定下来之后再算。',
    primary_location_only: '期刊按主要发表位置算：同一篇的预印本、机构库版本不另算；能免费读的版本可能在别处。',
    community_annotated: '这些内容来自公开的社区标注（很多人投票，看支持的比例够不够稳才定），本站编辑没有核对过。',
    single_extraction: '这个数字只有一个人抄过，还没有第二个人自己再抄一遍核对。',
    community_pending_excluded: '有些社区标注的支持还不够，暂不计入。',
  },
  external: {
    matched: '已对应到外部文献库的主题。',
    no_match: '外部文献库里没有与这个标签对应的主题，下面只有站内文章。',
    unavailable: '这次没能连上外部文献库，下面只有站内文章；稍后再试。',
    not_queried: '没有查询外部文献库（只对公开文章里出现过的标签查询，或者站点没有接外部源）。',
    needs_review: '外部文献库里有候选主题，但还没经编辑确认，暂不显示外部文献。',
  },
  binding: {
    curated: '编辑确认：对应主题「{topic}」',
    machine_exact: '自动匹配（名称相同）：「{topic}」',
    machine_first_hit: '自动匹配（未经人工确认）：「{topic}」',
    rejected: '编辑确认：这个标签没有对应的外部主题',
    none: '没有对应的外部主题',
  },
  dimension: {
    publication_year: '发表年份', institution_type: '机构部门', global_south: '全球南方', country: '国家 / 地区', language: '语言',
    oa_status: '开放获取状态', publication_type: '出版物形态', retracted: '撤稿', subfield: '学科（子领域）',
    study_type: '研究设计', tag: '标签', self_reported_claim: '作者自报结果类型',
  },
  denominator: {
    works_in_scope: '百分比按范围内全部 {n} 篇算',
    works_with_value: '百分比按这一项有值的 {n} 篇算',
    works_with_identified_institution: '百分比按至少认得出一个机构的 {n} 篇算',
    works_with_country: '百分比按至少知道一个机构国家的 {n} 篇算',
  },
  reliability: {
    ok: '篇数够了。',
    insufficient_n: '不到 30 篇，只给篇数，不给百分比。',
    wide_interval: '篇数偏少，这个百分比不太准（95% 区间从低到高跨了 30 个百分点以上）。',
  },
  intake: {
    missing_id: '缺文章 id，整篇没有收录。',
    missing_title: '缺标题，整篇没有收录。',
    not_public: '文章未公开，没有收录。',
    retracted: '文章已撤回，没有收录。',
    invalid_year: '年份不合法，已忽略。',
    invalid_url: '链接不是 http / https 地址，已忽略。',
    invalid_doi: 'DOI 格式不对（应形如 10.1234/abcd），已忽略。',
    tag_invalid: '有空标签或过长的标签，已忽略。',
    too_many_tags: '标签太多，只保留了前面的一部分。',
    unknown_study_design: '研究设计不在可选范围内，已忽略。',
    unknown_claim: '结果类型不在可选范围内，已忽略。',
    unknown_direction: '效应方向不在可选范围内，已忽略。',
    unknown_metric: '效应量的度量类型无法识别，效应量已忽略。',
    effect_not_finite: '点估计不是有效数字，已忽略（p 值与样本量照常保留）。',
    ratio_not_positive: '比值类效应量（OR / RR / HR）及其区间必须大于 0，已忽略。',
    value_out_of_range: '效应量超出这种度量的合法范围（相关系数在 −1 到 1，患病率在 0 到 1），已忽略。',
    ci_incomplete: '置信区间只填了一端，区间已忽略。',
    ci_without_estimate: '只有置信区间、没有点估计，区间已忽略（核对不了点估计是否落在区间内）。',
    ci_inverted: '置信区间下限必须小于上限，区间已忽略。',
    ci_excludes_estimate: '点估计不在置信区间内，区间已忽略。',
    n_invalid: '样本量必须是正整数，已忽略。',
    p_invalid: 'p 值必须大于 0、不超过 1（只知道「p < 0.05」时请留空），已忽略。',
    direction_conflicts_effect: '申报的效应方向与点估计相反：方向改为「不明确」，请重新确认「数值大是好还是坏」。',
    claim_conflicts_ci: '自报的显著性与 95% 置信区间不一致，请核对。',
    p_conflicts_ci: 'p 值与 95% 置信区间不一致，请核对。',
    unknown_rob_tool: '偏倚风险的工具认不出（只收 RoB 2、ROBINS-I 或 other），偏倚风险已忽略。',
    rob_judgement_invalid: '偏倚风险的总体判断不是这种工具的档位，已忽略。',
    rob_source_missing: '偏倚风险没写是谁评的，已忽略（读者要能看到这个判断从哪来）。',
    awaiting_review: '这篇文章还没有通过审阅，审阅之后才计入标签与研究图谱。',
    unknown_citation_function: '有的参考文献标的引用用途认不出（用途只收 background、uses_method、uses_data、extends、replicates、confirms、disputes、reviews 或对应的 CiTO 名称；标注人只收 author、editor、machine），这几个用途已忽略，参考文献照收。',
  },
  studyDesign: {
    rct: '随机对照试验', non_randomised_controlled: '非随机对照研究', cohort: '队列研究', case_control: '病例对照研究',
    cross_sectional: '横断面研究', case_series: '病例系列', qualitative: '质性研究', mixed_methods: '混合方法研究',
    systematic_review: '系统综述', meta_analysis: '元分析', narrative_review: '叙述性综述', other: '其他设计',
  },
  claim: { significant: '报告显著', non_significant: '报告不显著', mixed: '结果混合', not_applicable: '不适用' },
  direction: { favours: '偏向干预', against: '不利于干预', unclear: '不明确', not_applicable: '不适用' },
  metric: {
    smd: '标准化均数差（SMD）', md: '均数差（MD）', hedges_g: "Hedges' g", cohens_d: "Cohen's d", or: '比值比（OR）',
    rr: '相对危险度（RR）', hr: '风险比（HR）', r: '相关系数（r）', prevalence: '患病率', other: '其他度量',
  },
  scale: { tag: '标签', topic: '主题', subfield: '子领域', field: '领域', domain: '大类' },
  bucket: {
    institution_type: {
      education: '教育机构', healthcare: '医疗机构', company: '企业', archive: '档案机构', nonprofit: '非营利组织',
      government: '政府机构', facility: '研究设施', funder: '资助机构', other: '其他',
    },
    oa_status: { gold: '金色 OA', diamond: '钻石 OA', green: '绿色 OA', hybrid: '混合 OA', bronze: '铜色 OA', closed: '非开放获取' },
    publication_type: PUBLICATION_TYPES_ZH,
    global_south: { true: '全球南方', false: '非全球南方' },
    retracted: { true: '已撤稿', false: '未撤稿' },
  },
  setting: {
    'binding.machinePolicy': {
      label: '机器绑定策略', help: '编辑还没确认的标签，要不要按外部库的自动补全结果自动对应主题。',
      options: { first_hit: '第一条候选就用（图上标「未经确认」）', exact_only: '名称完全相同才用，其余等编辑', off: '只用编辑确认的' },
    },
    'external.gate': {
      label: '外部查询范围', help: '哪些标签会拿去问外部文献库。只问公开文章里出现过的标签，读者随手输入的字符串就不会变成对第三方的查询。',
      options: { onsite_tags_only: '只问公开文章里出现过的标签（推荐）', any: '任何标签都问' },
    },
    'external.dailyCreditBudget': { label: '外部库每日额度', help: '每个 UTC 日最多花多少 OpenAlex credit；花完后收费请求暂停到第二天，免费请求照常。0 表示只用免费请求。' },
    'external.sampleSize': { label: '外部示例篇数', help: '标签页与主题页上列出的外部文献篇数（被引最多的若干篇，是示例，不代表全体）。' },
    'external.maxReferenceDois': { label: '引用证据最多查几篇', help: '给编辑推荐绑定时，最多查多少篇参考文献的主题（每 50 篇 1 credit）。' },
    'cache.resolveDays': { label: '标签匹配结果缓存', help: '标签 → 主题的自动匹配结果保存几天。' },
    'cache.bundleDays': { label: '主题树缓存', help: '主题的上级与兄弟保存几天（兄弟没取全的不写缓存）。' },
    'cache.sampleDays': { label: '外部示例缓存', help: '外部示例文献保存几天。' },
    'cache.countsDays': { label: '全量计数缓存', help: '主题的全量格子保存几天（冷启动一次约 17 credit）。' },
    'onsite.label': { label: '站内来源名称', help: '脚注里站内文章的来源名，比如站名或栏目名。' },
    'onsite.license': { label: '站内文章许可', help: '站内文章的许可（比如 CC BY 4.0），脚注逐条印出。' },
    'onsite.reviewGate': {
      label: '审阅门槛',
      help: '打开后，只有站点标记为「已审阅」的文章（比如有资质的人评论或审核过）才进标签与研究图谱；还没审阅的照常发表，只是暂不计入，图上会写明还有几篇在等。',
      options: { off: '不设门槛', reviewed_only: '只计入已审阅的文章' },
    },
    'graph.minSupport': { label: '共现图门槛', help: '标签与共现至少出现几次才画进共现图（读者请求没指定时的缺省值）。' },
    'graph.maxNodes': { label: '共现图最多标签数', help: '共现图最多画几个标签（读者请求没指定时的缺省值）。' },
    'http.cacheMaxAge': { label: '读口缓存时长', help: '公开读口成功响应的 Cache-Control max-age。' },
    'http.route.map': { label: '开放「研究图谱」读口', help: 'GET /map：标签与主题的研究图谱。' },
    'http.route.counts': { label: '开放「全量计数」读口', help: 'GET /counts：最花外部额度的读口。' },
    'http.route.tagCounts': { label: '开放「标签站内层」读口', help: 'GET /tags/counts：一个标签下站内文章的分布。' },
    'http.route.tagGraph': { label: '开放「标签共现图」读口', help: 'GET /tags/graph：站内标签的共现图。' },
    'ledger.modelMinConfidence': { label: '模型断言的置信门槛', help: '模型给论文打的标签，置信度低于这个百分比的不参与裁决（没给置信度的照算）。' },
    'ledger.reviewTier': {
      label: '审核修改申请的最低层级', help: '谁可以批准或驳回「修改论文标签」的申请；还要不低于所涉标签现行结论的层级，且不能审自己的申请。',
      options: { maintainer: '维护者', editor: '编辑', contributor: '贡献者' },
    },
    'ledger.apply': {
      label: '账本结论怎么用到统计上', help: '只有「有」计入统计；有争议的一律先不计入。服务接了账本才起作用。',
      options: { merge: '合并：作者的标签按账本增删', ledger_only: '只用账本的结论', off: '不用（只看作者的标签）' },
    },
    'community.apply': {
      label: '社区标注导出怎么用', help: '接了社区标注导出才起作用。只有「有」（accepted / confirmed）的标签与核验过的数字会进统计；pending 的一律先不计入。',
      options: { off: '不用', tags_only: '只把社区标签并进账本', tags_and_records: '社区记录也进标签级与主题级图谱' },
    },
    'community.minVerification': {
      label: '社区数字至少要哪一档核验', help: '抄错一位比没有更糟：缺省要第二个人盲复录一致（double）。编辑层提出或认可的算 editor。平台要求盲复录时（缺省如此），一个人抄的数字还是「待定」，选哪一档都不会进来；「一人抄录即可」只在平台关掉了这项要求时才多放行数字。',
      options: { single: '一人抄录即可', double: '另一人盲复录一致', editor: '编辑层核验' },
    },
    'community.tagStates': {
      label: '社区的「没有」「有争议」要不要一起用', help: '缺省只下发「有」：账本合并时任何非「有」的结论都会去掉作者自己打的标签，一张社区反对票不该有这种效力。',
      options: { present_only: '只用「有」', with_negative: '连「没有」「有争议」一起用' },
    },
  },
  settingGroup: { binding: '标签绑定', external: '外部文献库', cache: '缓存', onsite: '站内文章', graph: '共现图', http: '公开读口', ledger: '标签账本', community: '社区标注' },
  settingIssue: {
    not_an_object: '设置不是一个对象，全部用缺省值。',
    unknown_key: '当前版本不认识这个设置（可能来自更新的版本），已忽略；升级后会自动生效。',
    wrong_type: '类型不对，用缺省值。',
    out_of_range: '超出允许范围，用缺省值。',
    not_an_option: '不是可选值之一，用缺省值。',
    too_long: '太长，用缺省值。',
  },
  settingApply: { live: '改了立即生效', restart: '重启服务后生效' },
  settingUnit: { credits: 'credit', days: '天', seconds: '秒', items: '个', percent: '%' },
  trustTier: { maintainer: '维护者', editor: '编辑', contributor: '贡献者', model: '模型' },
  workTagState: { present: '有', absent: '没有', disputed: '有争议（不计入统计，等审核）' },
  requestStatus: { open: '待审核', accepted: '已通过', rejected: '已驳回', withdrawn: '已撤回' },
  ledgerRefusal: {
    invalid_tag: '标签不合法。',
    invalid_work: '认不出这篇论文的 id（要 openalex:W…、doi:10.…/… 或 来源:编号）。',
    needs_change_request: '这会推翻更高一级的结论，请提交修改申请。',
    not_open: '这个申请已经处理过了。',
    self_review: '不能审核自己的申请。',
    insufficient_tier: '你的层级不够审核这个申请。',
    not_a_person: '只有人能提交或审核申请。',
    empty_request: '申请至少要有一处改动和一段理由。',
    not_requester: '只有申请人能撤回。',
    not_found: '找不到这个申请。',
  },
  contributionIssue: {
    not_an_object: '交换包的格式不对，整包没有收。',
    bad_tagger: '交换包没有写明是哪个模型、哪个版本，整包没有收。',
    too_many_items: '一次交的论文太多，超出的部分没有收。',
    bad_work_id: '认不出这篇论文的 id，这一条没有收。',
    duplicate_work: '同一篇论文在包里出现了两次，后一条没有收。',
    no_valid_tags: '这一条没有可收的标签（都不合法、在词表外或置信度太低）。',
  },
  pluginSecret: {
    'external.apiKey': {
      label: 'OpenAlex API key',
      help: '可选。配了走你自己的额度，不配走公共额度。只放在服务器的环境变量里；引擎只把它放进请求头，永不进网址、日志与出处。',
    },
  },
  rob: {
    tool: { rob2: 'RoB 2', robins_i: 'ROBINS-I', other: '其他工具' },
    judgement: {
      low: '低风险', some_concerns: '有一些担忧', high: '高风险', moderate: '中等风险', serious: '严重风险', critical: '极严重风险',
      no_information: '信息不足', unclear: '不清楚',
    },
    band: { low: '低风险', concerns: '有担忧', high: '高风险', critical: '极严重', unknown: '信息不足' },
  },
  certainty: {
    level: { high: '高', moderate: '中', low: '低', very_low: '极低' },
    // 各档含义按 Balshem et al. 2011（J Clin Epidemiol 64(4):401–406）表 2 意译
    meaning: {
      high: '很有把握：真实的效果和算出来的差不多。',
      moderate: '比较有把握：真实的效果很可能和算出来的差不多，但也可能差得不少。',
      low: '把握不大：真实的效果可能和算出来的差得不少。',
      very_low: '几乎没有把握：真实的效果很可能和算出来的差得不少。',
    },
    down: { risk_of_bias: '研究做法上可能有毛病', inconsistency: '各研究结果对不上', indirectness: '研究的人或做法和问题不太对得上', imprecision: '数字范围太宽', publication_bias: '结果不好看的研究可能没发表' },
    up: { large_effect: '效果很大', dose_response: '用得越多效果越大', plausible_confounding: '别的因素只会让效果看起来更小' },
  },
  venueType: {
    journal: '期刊', repository: '知识库 / 预印本库', conference: '会议', 'ebook platform': '电子书平台', 'book series': '丛书',
    metadata: '元数据库', other: '其他',
  },
  citation: {
    label: {
      background: '背景', uses_method: '用了方法', uses_data: '用了数据', extends: '往前推进',
      replicates: '重复验证', confirms: '结果一致', disputes: '结果不一致', reviews: '综述',
    },
    phrase: {
      background: '把它当作背景', uses_method: '用了它的方法或工具', uses_data: '用了它的数据', extends: '在它的基础上往前推进',
      replicates: '重复了它的研究', confirms: '结果与它一致', disputes: '结果与它不一致或对它提出质疑', reviews: '把它纳入综述',
    },
    meaning: {
      background: '交代背景：说明这个问题以前有人研究过。这是最常见的引用，本身不推进结论，也不说明两篇的结论一致不一致。',
      uses_method: '推进的是方法：它提出或检验过的方法、量表或工具，被后来的研究拿去实际使用了。',
      uses_data: '推进的是数据的再利用：同一批数据被拿去回答新的问题。',
      extends: '推进的是结论本身：在它的发现上再往前走一步——换一群人、加一个条件，或者回答它留下的问题。',
      replicates: '推进的是可靠性：用相同或相近的方法再做一遍，看结果能不能再现（再现了没有，看是否同时标了「结果一致 / 不一致」）。',
      confirms: '推进的是可信度：又一项研究得到了一致的结果，结论多了一份独立的支持（各自做得好不好仍要另看）。',
      disputes: '推进的是讨论：得到了不一致的结果或提出了质疑。这是科学的正常部分，不等于它错了，但说明这个问题还没有定论。',
      reviews: '推进的是整理：把它和同类研究放在一起汇总评价，读综述能看到它在整片研究里的位置。',
    },
    declarer: { author: '作者标注', editor: '编辑标注', machine: '机器判读，未经人工核对' },
  },
  studyDesignMeaning: {
    rct: '把参与者随机分到干预组和对照组再比较。这是检验「某个干预有没有效果」最直接的办法；样本小、时间短的试验结论仍可能不稳。',
    non_randomised_controlled: '有对照组，但不是随机分组。能比较做与不做的差别，可两组本来就可能不一样，因果结论要打折扣。',
    cohort: '跟踪一群人一段时间，看谁后来出现了什么结果。适合研究风险因素和长期结果；看到的是关联，不一定是因果。',
    case_control: '拿有某种结果的人和没有的人，回头比较他们过去的经历。适合研究少见的情况；容易受回忆偏差影响，只能看关联。',
    cross_sectional: '在同一个时间点调查一群人。能描述现状、发现哪些因素一起出现；分不清谁先谁后，回答不了因果。',
    case_series: '描述几位到几十位病人的情况。能提出新问题、记录少见现象；没有对照组，说明不了效果。',
    qualitative: '通过访谈、观察等了解人的经历和看法。回答「为什么」「是什么感受」；不用来估计效果有多大。',
    mixed_methods: '同时用数字和访谈等方法，既看结果也看经历；结论强不强，看各部分各自做得怎样。',
    systematic_review: '按事先定好的规则检索、筛选并评价一个问题的全部相关研究。比任何单项研究更能看清全貌；质量取决于纳入的研究。',
    meta_analysis: '把多项研究的数字合起来算一个总体效果，比单项研究更精确；研究之间差别很大时，合起来的数字要谨慎看。',
    narrative_review: '作者对一个领域的概述，适合入门；没有固定的检索与筛选规则，可能只挑了一部分研究。',
    other: '其他设计：它能回答什么，要看原文的方法部分。',
  },
  publicationTypeMeaning: PUBLICATION_TYPE_MEANINGS_ZH,
  communityState: {
    confirmed: '有（编辑确认）', removed: '没有（编辑确认）', accepted: '有（社区认可）', rejected: '没有（社区否决）',
    disputed: '有争议（不计入，等审核）', pending: '待定（支持还不够，不计入）',
  },
  verification: { single: '一人抄录', double: '两人独立一致', editor: '编辑核验' },
  facet: { outcome: '结局', population: '人群', intervention: '干预', comparison: '比较', timepoint: '时点' },
  annotationKind: { tag: '标签', facet: '分面', row: '结果行', review: '评议', binding: '主题绑定', independence: '独立性', appraisal: '偏倚评估' },
  communityIssue: {
    missing_locator: '没写原文出处，先不计入', competing_value: '同一处有两个不同的数值，先都不计入', extraction_conflict: '复录的数值与原抄录不一致',
    needs_re_extraction: '还差一次独立复录', insufficient_tier: '层级不够，不能做这种断言',
  },
  exportIssue: {
    not_an_object: '不是对象', contract_mismatch: '契约版本对不上（只接受同一主次版本）', bad_manifest: '清单形状不对', bad_work: '作品条目形状不对',
    bad_state: '裁决状态认不出', abstract_not_allowed: '导出里不许带摘要', duplicate_work: '同一作品出现两次', too_many_works: '作品太多', bad_binding: '绑定形状不对', bad_concept: '概念形状不对',
  },
  ladderField: { direction: '方向', n: '人数', p_value: '准确的 p 值', value: '效果的数字', ci: '范围（95% 区间）' },
  frameSlot: { subject: '研究对象', intervention: '干预 / 暴露', comparison: '对照', outcome: '结局', design: '研究设计' },
  frameRing: {
    core: { label: '核心', help: '研究的干预或暴露、量的结局都完全一样，其他知道的也都一样：在做同一件事的研究' },
    near: { label: '相近', help: '知道的几样都至少是同一大类（比如同一类药、同一类结局）' },
    related: { label: '相关', help: '只是主题或标签有重合：可以顺便看看，不画进图' },
  },
  frameMatch: { exact: '一样', broader: '同一个上位', none: '不一样', unknown: '有一边不知道', common: '只共享人人都有的，不算' },
  frameDesignMatch: { exact: '同一种设计', broader: '同为原始研究，或同为综述', none: '一边是原始研究、一边是综述', unknown: '有一边不知道', common: '有一边不知道' },
  frameCaveat: {
    model_only: '这篇的分组标签全是模型建议（不计票），还没有人核对过',
    seed_is_secondary: '这篇是综述或 meta 分析：它不能当森林图的一行，同组里的原始研究才能',
    few_slots: '这篇只解析出不到两组标签，能对齐的很少',
    no_concepts: '没有概念词表：标签都分不了组',
  },
  text: {
    footnote: '来源：{source}（{license}），取数于 {date}',
    query: '查询：{query}',
    unknown: '另有 {n} 篇这一项没有值，不算进总数',
    usable: '{total} 条记录里有 {usable} 条够画这种图',
    multi_label_sum: '一篇可以同时算进好几类，各类加起来会超过 {n}',
    graph_threshold: '只画出现至少 {min} 次的标签与共现（共 {records} 篇文章）',
    graph_collapsed: '另有 {tags} 个标签、{edges} 组共现低于门槛，没有画',
    pooled: '{k} 项研究合起来（随机效应模型），用{metric}算：平均效果 {estimate}（95% 置信区间 {ci_low} 到 {ci_high}，说明这个平均数估得有多准）；换一项新研究，真实效果大概在 {pi_low} 到 {pi_high} 之间（95% 预测区间）；各研究结果的差别里，不是碰巧造成的约占 I² = {i2}',
    sample: '外部文献只列了被引最多的 {n} 篇：示例，不代表全体',
    onsite_only: '只有站内文章，不是这个话题的全部研究。',
    onsite_count: '站内文章 {n} 篇',
    community_count: '社区标注的记录 {n} 篇',
    onsite_only_community: '只有站内文章和社区标注的记录，没有外部文献库的示例，不是这个话题的全部研究。',
    external_unavailable_community: '这次没能连上外部文献库，下面只有站内文章和社区标注的记录；稍后再试。',
    external_no_match_community: '外部文献库里没有与这个标签对应的主题，下面只有站内文章和社区标注的记录。',
    scope_primary: '口径：以它为主主题的作品，共 {total} 篇',
    scope_topics: '口径：沾到这个主题的作品，共 {total} 篇',
    scope_other: '换一个口径是 {n} 篇（百分比随口径变）',
    cited_evidence: '引用证据：带这个标签的文章引用的 {works} 篇文献里，{in_topic} 篇的主主题是它（{share}，95% 区间 {ci_low}–{ci_high}）',
    autocomplete_rank: '名称搜索第 {rank} 位',
    name_exact: '名称相同',
    name_contains: '名称部分相同',
    name_none: '名称不同',
    provisional: '暂定',
    undeclared_design: '{n} 篇没有申报研究设计',
    queue_articles: '{n} 篇文章',
    queue_candidate: '候选主题：{topic}',
    suggestion_confidence: '置信度 {value}',
    work_tag_decided: '{state}（由{tier}决定）',
    work_tag_reviewed: '{state}（经{tier}审核）',
    request_changes: '加：{add}；去：{remove}',
    rob_record: '{tool}：{judgement}',
    rob_not_assessed: '未评估偏倚风险',
    rob_source: '评定：{source}',
    rob_summary: '偏倚风险（{tools}）：{parts}',
    rob_missing: '{n} 项没有评估',
    sensitivity: '去掉 {excluded} 项偏倚风险高的研究（做法上很可能有毛病）再算一遍（剩 {k} 项）：{result}',
    pooled_short: '平均效果 {estimate}（95% 置信区间 {ci_low} 到 {ci_high}）',
    certainty: '这个结论有多可靠（GRADE 证据确定性）：{level}——说的是「{outcome}」；评定：{source}',
    certainty_down: '因为{list}，调低了',
    certainty_up: '因为{list}，调高了',
    certainty_unavailable: '这次没取到证据确定性评级，稍后再试。',
    list_sep: '、',
    parts_sep: ' · ',
    clause_sep: '；',
    children_title: '再细分一层：{level}（{n} 个）',
    children_partial: '只列出了其中 {n} 个，其余这次没取到。',
    children_unavailable: '再细分的那一层这次没取到，稍后再试。',
    children_none: '这一层往里没有更细的分类。',
    children_no_tags: '还没有站内标签由编辑绑到这个主题。',
    node_works: '{n} 篇',
    authors_more: '{list} 等',
    work_read_onsite: '在{source}阅读',
    work_free: '可免费阅读',
    work_not_free: '没有已知的免费版本',
    work_access_unknown: '不清楚有没有免费版本',
    venue_with_type: '{name}（{type}）',
    venue_oa: '全刊开放获取',
    work_cites: '引用了这里的 {n} 篇',
    work_cited_by: '被这里的 {n} 篇引用',
    work_citations: '被引 {n} 次',
    facet_count: '{count} / {total} 篇',
    facet_sample: '在被引最多的 {n} 篇外部作品里',
    facet_onsite: '在 {n} 篇站内文章里',
    facet_more: '另有 {n} 个',
    onsite_pending: '另有 {n} 篇站内文章在等审阅，审阅之后才计入。',
    link_declared: '《{from}》引用《{to}》：{purposes}（{declarer}）',
    link_undeclared: '《{from}》引用《{to}》，没有说明为什么引用。',
    links_undeclared: '{n} 条引用没有说明为什么引用（引擎不替作者猜）。',
    links_machine: '有 {n} 条引用的用途是机器判读的，未经人工核对。',
    legend_count: '{n} 条',
    ctx_design: '研究设计：{design}',
    ctx_type: '文献类型：{type}',
    ctx_topics: '它还涉及：{list}',
    ctx_rank: '被引 {n} 次，在这里列出的 {k} 篇外部作品里排第 {rank}',
    ctx_cites_title: '它引用的（它拿这些做了什么）',
    ctx_cited_by_title: '引用它的（它们拿它做了什么）',
    ctx_advances: '这里引用它的 {total} 篇里：{parts}。',
    ctx_overlap: '一篇可以兼有几种用途，所以各项加起来会多于篇数。',
    ctx_advances_part: '{n} 篇{phrase}',
    ctx_none: '这一批里没有和它有引用关系的作品。',
    ctx_scope_note: '只看这一批里的引用：不在这里的文章引用了它、或被它引用，都没有算进来。',
    ctx_citations_note: '被引次数衡量的是关注度，不是研究质量；它随时间累积，发表早的天然多。',
    card_meta: '{year} · {authors}',
    card_type: '文献类型：{type}',
    card_type_hint: '这是出版物形态，不是研究设计——是不是随机试验要读原文的方法部分。',
    card_retracted: '已撤稿：不进任何统计。',
    card_cited: '被引 {n} 次（衡量关注度，不是质量）',
    card_topics: '文献库分的主题：{list}',
    card_keywords: '文献库的关键词：{list}',
    card_mesh: 'MeSH 主题词：{list}',
    community_decided: '{state}，由{tier}定',
    community_quorum: '{add} 人说有、{remove} 人说没有（{n} 人计票）：支持 {share}，{confidence} 区间 {low}–{high}，门槛 {threshold}',
    community_quorum_none: '还没有人计票',
    community_challenged: '另有 {n} 人反对，人数未达计票门槛，已列入维护者队列',
    community_pending_hint: '你这条入库后先是「待定」：要再有人认可（数字要盲复录一致）或编辑确认，才计入统计。',
    community_verification: '核验：{verification}',
    community_re_extractions: '独立复录一致：{n} 人',
    community_reasons: '不认可的理由：{list}',
    facet_value: '{facet} ＝ {value}',
    row_summary: '{outcome} · {comparison} · {timepoint}：{metric} {value}{interval}{n}（{locator}）',
    row_no_effect: '{outcome} · {comparison} · {timepoint}：只有方向（{direction}），没有数值（{locator}）',
    ladder_current: '现在能画的最好的图：{view}（{total} 条里 {usable} 条能用）',
    frame_source_model: '模型建议 · 不计票',
    frame_source_community: '社区确认',
    frame_counts: '核心 {core} 篇 · 相近 {near} 篇 · 相关 {related} 篇',
    frame_truncated: '另有 {n} 篇没有列出',
    frame_slot_line: '{slot}：{match}',
    frame_via: '（{via}）',
    frame_primary_yes: '原始研究',
    frame_primary_no: '综述 / meta 分析',
    frame_primary_unknown: '设计未知',
    frame_queue: '核心组里有 {n} 篇原始研究还没抄出数字：想画森林图，下一步就是把它们的数字抄出来',
    frame_queue_none: '核心组里的原始研究都已经有数字了，或者还没有原始研究',
    frame_map_empty: '核心和相近组里，还没有哪篇原始研究同时标了「用了什么」和「量了什么」',
    frame_map_title: '用了什么 × 量了什么：每格是原始研究的篇数（只数篇数，不把数字合起来）',
    frame_not_pooled: '分组只告诉你哪些研究在做同一件事，不把数字合起来；森林图只用抄出来、核对过的数字',
    ladder_with_draft: '算上这篇以后：{view}',
    ladder_next: '再好一级的图是{view}。给缺得最少的几条记录补齐（几样要补在同一条记录上，现有的不够就新加）：',
    ladder_missing: '{field} {count} 条',
    ladder_top: '已经是最好的一种图了。',
    ladder_pooling_need: '要画合起来的菱形，用同一种尺子、带范围的研究还差 {need} 项（现在 {studies} 项）；之后还要确认它们量的是同一样东西、比的是同一个对象、彼此独立，并且审核过。',
    ladder_pooling_blocked: '现在不能合起来算：{reason}',
    ladder_pooling_ok: '数字这边够了（{studies} 项）；合起来之前还要确认它们量的是同一样东西、比的是同一个对象、彼此独立，并且审核过。',
    frame_title: '{outcome} · {comparison} · {timepoint}（{design} · {metric}）',
    frame_count: '{works} 篇作品 · {studies} 项研究 · {records} 条结果',
    frame_blockers: '不能合起来算：{list}',
    frame_none: '还没有能并框的结果行。',
    frame_new: '新 frame：{title}——{view}',
    frame_changed: '{title}：{before} → {after}（{what}）',
    frame_unchanged: '{title}：不变（{view}）',
    quality_none: '还没有标准答案，算不出质量。',
    quality_summary: '精确率 {precision} · 召回率 {recall} · F1 {f1}（命中 {tp}，多给 {fp}，漏掉 {fn}）',
    quality_coverage: '标准答案 {gold} 篇，其中 {covered} 篇有建议（{coverage}）',
    quality_macro: '按标签平均的 F1：{f1}',
    quality_tag: '{label}：精确率 {precision} · 召回率 {recall} · F1 {f1}（标准答案里 {support} 篇）',
    quality_agreement: '{n} 对里 {agreed} 对一致（{agreement}）',
    quality_kappa: '扣掉碰巧一致后的 κ：{kappa}',
  },
}

const en: EvidenceMessageCatalog = {
  view: {
    forest: 'Forest plot: one line per study, showing its result and its likely range',
    estimates: 'Point-estimate plot: each study\'s result but no range, so nothing is combined',
    albatross: 'Albatross plot: roughly how big the effect is, read from p-values and the number of people',
    direction: 'Effect-direction plot: which way each study points',
    gap_map: 'Evidence and gap map: whether there are studies, how many, and what kind',
  },
  downgrade: {
    no_effect_sizes: 'No record gives a number for how big the effect is.',
    no_variance: 'There are effect numbers, but no ranges (confidence intervals).',
    no_p_or_n: 'We know which way the studies point, but exact p-values or numbers of people are missing.',
    no_direction: 'We don\'t even know which way they point: only the authors\' "significant / not significant", and just counting those misleads, so it is not a way to combine studies.',
    too_few: 'Too few records; a chart would mislead.',
  },
  pooling: {
    ok: 'The studies can be combined.',
    mixed_metrics: 'The studies measure the effect with different yardsticks (or we don\'t know which), so they cannot be combined.',
    too_few_studies: 'Fewer than 5 usable studies, so no combined diamond is drawn.',
    no_variance: 'Some studies give no range (confidence interval), so they cannot be combined.',
    not_applicable: 'No effect numbers, so there is nothing to combine.',
    orientation_unclear: 'Whether a bigger number is good or bad is missing or contradictory, so the studies cannot be combined.',
    mixed_designs: 'The studies are of different kinds (for example randomised and non-randomised), so they cannot be combined.',
  },
  chart: {
    nodes: 'Topic map', list: 'Most-cited works', bar: 'Bar chart', timeseries: 'Time series', waffle: 'Waffle chart', treemap: 'Treemap',
    upset: 'Overlaps (UpSet)', lorenz: 'Lorenz curve', egm: 'Evidence and gap map', pie: 'Pie chart', positive_rate: 'Positive-result rate',
    harvest: 'Harvest plot', albatross: 'Albatross plot', forest: 'Forest plot',
  },
  blocker: {
    needs_partition: 'A work can count in several groups here, so stacking by area or 100% would count it twice.',
    needs_year: 'Only a split by year can be drawn as a line over time.',
    needs_cross: 'Needs the works counted by two groupings at once.',
    needs_overlap: 'Needs to know which tags appear together on the same work.',
    too_few_buckets: 'Too few groups to show a shape.',
    too_many_buckets: 'Too many slices to read as a pie; use a bar chart.',
    needs_onsite_significance: 'Needs at least 30 articles that say what kind of result they got.',
    needs_more_onsite: 'Fewer than 30 on-site articles, too few for percentages to mean much; look at the bar chart counts instead.',
    needs_direction: 'Needs to know which way each study points.',
    needs_exact_p: 'Needs exact p-values and numbers of people.',
    needs_effect_size: 'Needs effect numbers with their ranges.',
  },
  caveat: {
    recent_years_lag: 'The last 1–2 years are always undercounted because new papers take time to be indexed (drawn dashed or hollow).',
    producer_not_population: 'This shows where the publishing institutions are, not where the studied people are.',
    multi_label: 'A work can count in several groups, so the groups add up to more than the total; never draw this as a pie or a 100% stack.',
    unknown_excluded: 'Works that cannot be sorted are left out of the total and out of every group.',
    oa_nominal: 'Nominal open access does not guarantee you can read the full text.',
    not_study_design: 'This is the publication type (article, review, preprint…), not the study design: trials and surveys are both "articles" here.',
    retraction_lower_bound: 'Retractions are a lower bound: only those the source has flagged.',
    cooccurrence_not_citation: 'A link means two tags were put on the same article. It is not a citation, a collaboration, or a sign that the tags mean similar things.',
    focus_diagonal: 'The tag you picked always matches the total in its own cell; that comes from filtering, not a finding.',
    onsite_self_selected: 'On-site articles were chosen by their authors, not collected by a systematic search, so they do not represent the whole literature.',
    self_reported: 'Study type, results and effect numbers were filled in by the authors themselves; nobody else has checked them.',
    small_corpus: 'Fewer than 30 records: percentages and "what goes with what" are shaky; treat them as leads only.',
    sample_not_population: 'The list is a sample (the most-cited works), not the whole; being cited a lot means attention, not reliability.',
    machine_binding: 'This tag was matched to the topic automatically by name and has not been reviewed; the match may be wrong.',
    positive_rate_not_efficacy: 'The positive-result rate only says how many articles call their result significant, not whether the treatment works; just counting significant vs not is a known unreliable method (Cochrane Handbook 12.2.2.1).',
    model_decided_tags: 'Some tags were assigned by a model and not yet confirmed by a person; counts may change after review.',
    disputed_tags_excluded: 'Tags that reviewers disagree on are left out until the disagreement is settled.',
    primary_location_only: 'Journals are counted by primary location: preprints and repository copies of the same work are not counted separately, and the free version may be hosted elsewhere.',
    community_annotated: 'These come from public community tagging (many people vote; decided once the share who agree is clearly high enough); this site\'s editors have not checked them.',
    single_extraction: 'Only one person has copied this number so far; nobody has copied it again on their own to check.',
    community_pending_excluded: 'Some community annotations do not yet have enough support and are left out.',
  },
  external: {
    matched: 'Matched to a topic in the external literature database.',
    no_match: 'The external database has no topic for this tag; only on-site articles are shown.',
    unavailable: 'The external database could not be reached this time; only on-site articles are shown. Try again later.',
    not_queried: 'The external database was not queried (only tags that appear in public articles are queried, or no external source is configured).',
    needs_review: 'The external database has candidate topics, but an editor has not confirmed one yet, so no external works are shown.',
  },
  binding: {
    curated: 'Confirmed by an editor: topic "{topic}"',
    machine_exact: 'Matched automatically (same name): "{topic}"',
    machine_first_hit: 'Matched automatically (not reviewed): "{topic}"',
    rejected: 'Confirmed by an editor: this tag has no external topic',
    none: 'No external topic',
  },
  dimension: {
    publication_year: 'Publication year', institution_type: 'Institution type', global_south: 'Global South', country: 'Country / region',
    language: 'Language', oa_status: 'Open-access status', publication_type: 'Publication type', retracted: 'Retraction',
    subfield: 'Subfield', study_type: 'Study design', tag: 'Tag', self_reported_claim: 'Self-reported result type',
  },
  denominator: {
    works_in_scope: 'Percentages are out of all {n} works in scope',
    works_with_value: 'Percentages are out of the {n} works that have a value here',
    works_with_identified_institution: 'Percentages are out of the {n} works with at least one known institution',
    works_with_country: 'Percentages are out of the {n} works with at least one known institution country',
  },
  reliability: {
    ok: 'Enough works.',
    insufficient_n: 'Fewer than 30 works: counts only, no percentages.',
    wide_interval: 'Few works: this percentage could be well off (the range is 30 points or wider).',
  },
  intake: {
    missing_id: 'Missing article id; the article was not included.',
    missing_title: 'Missing title; the article was not included.',
    not_public: 'The article is not public; it was not included.',
    retracted: 'The article was withdrawn; it was not included.',
    invalid_year: 'The year is invalid and was ignored.',
    invalid_url: 'The link is not an http or https address and was ignored.',
    invalid_doi: 'The DOI is malformed (expected something like 10.1234/abcd) and was ignored.',
    tag_invalid: 'Empty or overly long tags were ignored.',
    too_many_tags: 'Too many tags; only the first ones were kept.',
    unknown_study_design: 'The study design is not one of the allowed values and was ignored.',
    unknown_claim: 'The result type is not one of the allowed values and was ignored.',
    unknown_direction: 'The effect direction is not one of the allowed values and was ignored.',
    unknown_metric: 'The effect measure is not recognised; the effect size was ignored.',
    effect_not_finite: 'The point estimate is not a valid number and was ignored (the p-value and sample size were kept).',
    ratio_not_positive: 'Ratio measures (OR / RR / HR) and their intervals must be greater than 0; the value was ignored.',
    value_out_of_range: 'The effect size is outside the valid range for its measure (r within −1 to 1, prevalence within 0 to 1) and was ignored.',
    ci_incomplete: 'Only one end of the confidence interval was given; the interval was ignored.',
    ci_without_estimate: 'A confidence interval was given without a point estimate; the interval was ignored (it cannot be checked against the estimate).',
    ci_inverted: 'The lower confidence limit must be below the upper one; the interval was ignored.',
    ci_excludes_estimate: 'The point estimate lies outside its confidence interval; the interval was ignored.',
    n_invalid: 'The sample size must be a positive whole number and was ignored.',
    p_invalid: 'The p-value must be above 0 and at most 1 (leave it empty if you only know "p < 0.05"); it was ignored.',
    direction_conflicts_effect: 'The declared direction contradicts the point estimate. The direction was set to "unclear"; please re-check whether higher values are better.',
    claim_conflicts_ci: 'The self-reported significance disagrees with the 95% confidence interval; please check.',
    p_conflicts_ci: 'The p-value disagrees with the 95% confidence interval; please check.',
    unknown_rob_tool: 'The risk-of-bias tool was not recognised (RoB 2, ROBINS-I or other); the risk-of-bias judgement was ignored.',
    rob_judgement_invalid: 'The overall risk-of-bias judgement is not one of this tool’s levels; it was ignored.',
    rob_source_missing: 'The risk-of-bias judgement does not say who made it, so it was ignored (readers need to see where it comes from).',
    awaiting_review: 'This article has not been reviewed yet; it will count towards tags and the evidence map once it has.',
    unknown_citation_function: 'Some citation purposes on the references were not recognised (purposes: background, uses_method, uses_data, extends, replicates, confirms, disputes, reviews or the matching CiTO names; marked by: author, editor, machine). Those purposes were ignored; the references were kept.',
  },
  studyDesign: {
    rct: 'Randomised controlled trial', non_randomised_controlled: 'Non-randomised controlled study', cohort: 'Cohort study',
    case_control: 'Case-control study', cross_sectional: 'Cross-sectional study', case_series: 'Case series',
    qualitative: 'Qualitative study', mixed_methods: 'Mixed-methods study', systematic_review: 'Systematic review',
    meta_analysis: 'Meta-analysis', narrative_review: 'Narrative review', other: 'Other design',
  },
  claim: { significant: 'Reported significant', non_significant: 'Reported not significant', mixed: 'Mixed results', not_applicable: 'Not applicable' },
  direction: { favours: 'Favours the intervention', against: 'Against the intervention', unclear: 'Unclear', not_applicable: 'Not applicable' },
  metric: {
    smd: 'Standardised mean difference (SMD)', md: 'Mean difference (MD)', hedges_g: "Hedges' g", cohens_d: "Cohen's d",
    or: 'Odds ratio (OR)', rr: 'Risk ratio (RR)', hr: 'Hazard ratio (HR)', r: 'Correlation (r)', prevalence: 'Prevalence', other: 'Other measure',
  },
  scale: { tag: 'Tag', topic: 'Topic', subfield: 'Subfield', field: 'Field', domain: 'Domain' },
  bucket: {
    institution_type: {
      education: 'Education', healthcare: 'Healthcare', company: 'Company', archive: 'Archive', nonprofit: 'Nonprofit',
      government: 'Government', facility: 'Facility', funder: 'Funder', other: 'Other',
    },
    oa_status: { gold: 'Gold OA', diamond: 'Diamond OA', green: 'Green OA', hybrid: 'Hybrid OA', bronze: 'Bronze OA', closed: 'Closed' },
    publication_type: PUBLICATION_TYPES_EN,
    global_south: { true: 'Global South', false: 'Not Global South' },
    retracted: { true: 'Retracted', false: 'Not retracted' },
  },
  setting: {
    'binding.machinePolicy': {
      label: 'Automatic binding policy', help: 'Whether tags without an editor decision are matched to a topic automatically from the external autocomplete.',
      options: { first_hit: 'Use the first candidate (marked as unreviewed)', exact_only: 'Exact name matches only; the rest wait for an editor', off: 'Editor-confirmed bindings only' },
    },
    'external.gate': {
      label: 'External query scope', help: 'Which tags are sent to the external index. Querying only tags used in public articles keeps arbitrary reader input from becoming third-party queries.',
      options: { onsite_tags_only: 'Only tags used in public articles (recommended)', any: 'Any tag' },
    },
    'external.dailyCreditBudget': { label: 'Daily external credit budget', help: 'OpenAlex credits allowed per UTC day. When used up, paid requests pause until the next day; free requests continue. 0 means free requests only.' },
    'external.sampleSize': { label: 'External sample size', help: 'How many external works are listed on tag and topic pages (the most cited ones: a sample, not the whole).' },
    'external.maxReferenceDois': { label: 'Reference DOIs to check', help: 'How many reference DOIs are looked up when suggesting bindings to editors (1 credit per 50).' },
    'cache.resolveDays': { label: 'Tag match cache', help: 'Days to keep automatic tag → topic matches.' },
    'cache.bundleDays': { label: 'Topic tree cache', help: 'Days to keep a topic\'s ancestors and siblings (incomplete sibling lists are not cached).' },
    'cache.sampleDays': { label: 'External sample cache', help: 'Days to keep external sample works.' },
    'cache.countsDays': { label: 'Full counts cache', help: 'Days to keep a topic\'s full counts (about 17 credits per cold start).' },
    'onsite.label': { label: 'On-site source name', help: 'Source name printed in footnotes for on-site articles, such as the site or section name.' },
    'onsite.license': { label: 'On-site licence', help: 'Licence of on-site articles (for example CC BY 4.0), printed in footnotes.' },
    'onsite.reviewGate': {
      label: 'Review gate',
      help: 'When on, only articles your site marks as reviewed (for example, commented on or checked by a qualified person) count towards tags and the evidence map. Unreviewed articles stay published but are not counted yet, and the map says how many are waiting.',
      options: { off: 'No gate', reviewed_only: 'Count reviewed articles only' },
    },
    'graph.minSupport': { label: 'Tag graph threshold', help: 'Minimum occurrences for a tag or co-occurrence to be drawn (default when a request does not say).' },
    'graph.maxNodes': { label: 'Tag graph size', help: 'Maximum number of tags in the tag graph (default when a request does not say).' },
    'http.cacheMaxAge': { label: 'API cache lifetime', help: 'Cache-Control max-age of successful public API responses.' },
    'http.route.map': { label: 'Enable the evidence-map route', help: 'GET /map: evidence maps for tags and topics.' },
    'http.route.counts': { label: 'Enable the counts route', help: 'GET /counts: the route that spends the most external credits.' },
    'http.route.tagCounts': { label: 'Enable the tag-counts route', help: 'GET /tags/counts: on-site distributions for a tag.' },
    'http.route.tagGraph': { label: 'Enable the tag-graph route', help: 'GET /tags/graph: co-occurrence graph of on-site tags.' },
    'ledger.modelMinConfidence': { label: 'Model confidence threshold', help: 'Model tag assertions below this confidence (in percent) are ignored when deciding; assertions without a confidence still count.' },
    'ledger.reviewTier': {
      label: 'Minimum reviewer tier', help: 'Who can accept or reject requests to change a paper\'s tags. Reviewers must also be at least at the tier that decided the affected tags, and cannot review their own requests.',
      options: { maintainer: 'Maintainer', editor: 'Editor', contributor: 'Contributor' },
    },
    'ledger.apply': {
      label: 'How ledger decisions reach the counts', help: 'Only present tags are counted; disputed tags are always left out. Takes effect only when the service has a ledger.',
      options: { merge: 'Merge: add and remove author tags per the ledger', ledger_only: 'Use ledger decisions only', off: 'Off (author tags only)' },
    },
    'community.apply': {
      label: 'How the community annotation export is used', help: 'Takes effect only when a community export is connected. Only present tags (accepted / confirmed) and verified numbers are counted; pending annotations are always left out.',
      options: { off: 'Off', tags_only: 'Merge community tags into the ledger only', tags_and_records: 'Community records also join tag- and topic-level maps' },
    },
    'community.minVerification': {
      label: 'Minimum verification for community numbers', help: 'A misread digit is worse than no number: by default a second person must blindly re-extract the same values (double). Rows proposed or endorsed by editors count as editor. While the platform requires blind re-extraction (its default), a number transcribed by one person stays pending and is left out at every level; “One transcription is enough” only lets more numbers through when the platform has turned that requirement off.',
      options: { single: 'One transcription is enough', double: 'A second blind re-extraction agrees', editor: 'Editor-tier verification' },
    },
    'community.tagStates': {
      label: 'Also use community “absent” and “disputed”', help: 'By default only “present” is passed on: when the ledger merges, any non-present decision removes the author’s own tag, and a single community objection should not have that power.',
      options: { present_only: 'Present only', with_negative: 'Include absent and disputed' },
    },
  },
  settingGroup: { binding: 'Tag binding', external: 'External index', cache: 'Cache', onsite: 'On-site articles', graph: 'Tag graph', http: 'Public API', ledger: 'Tag ledger', community: 'Community annotation' },
  settingIssue: {
    not_an_object: 'Settings are not an object; all defaults are used.',
    unknown_key: 'This version does not know this setting (it may come from a newer version); ignored until you upgrade.',
    wrong_type: 'Wrong type; the default is used.',
    out_of_range: 'Out of range; the default is used.',
    not_an_option: 'Not one of the allowed values; the default is used.',
    too_long: 'Too long; the default is used.',
  },
  settingApply: { live: 'Applies immediately', restart: 'Applies after a restart' },
  settingUnit: { credits: 'credits', days: 'days', seconds: 'seconds', items: 'items', percent: '%' },
  trustTier: { maintainer: 'maintainer', editor: 'editor', contributor: 'contributor', model: 'model' },
  workTagState: { present: 'Present', absent: 'Absent', disputed: 'Disputed (left out of counts until reviewed)' },
  requestStatus: { open: 'Open', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn' },
  ledgerRefusal: {
    invalid_tag: 'The tag is invalid.',
    invalid_work: 'Unrecognised paper id (use openalex:W…, doi:10.…/… or source:id).',
    needs_change_request: 'This would overturn a decision made at a higher tier; please file a change request.',
    not_open: 'This request has already been decided.',
    self_review: 'You cannot review your own request.',
    insufficient_tier: 'Your tier is not high enough to review this request.',
    not_a_person: 'Only people can file or review requests.',
    empty_request: 'A request needs at least one change and a reason.',
    not_requester: 'Only the requester can withdraw it.',
    not_found: 'Request not found.',
  },
  contributionIssue: {
    not_an_object: 'The package is malformed; nothing was accepted.',
    bad_tagger: 'The package does not name its model and version; nothing was accepted.',
    too_many_items: 'Too many papers in one package; the rest were not accepted.',
    bad_work_id: 'Unrecognised paper id; this item was not accepted.',
    duplicate_work: 'The same paper appears twice; the later item was not accepted.',
    no_valid_tags: 'No acceptable tags in this item (invalid, outside the vocabulary, or below the confidence threshold).',
  },
  pluginSecret: {
    'external.apiKey': {
      label: 'OpenAlex API key',
      help: 'Optional. With a key, requests use your own quota; without one, the shared quota. Keep it in a server environment variable only; the engine puts it in the request header and never in URLs, logs or provenance.',
    },
  },
  rob: {
    tool: { rob2: 'RoB 2', robins_i: 'ROBINS-I', other: 'Other tool' },
    judgement: {
      low: 'Low risk', some_concerns: 'Some concerns', high: 'High risk', moderate: 'Moderate risk', serious: 'Serious risk',
      critical: 'Critical risk', no_information: 'No information', unclear: 'Unclear',
    },
    band: { low: 'Low', concerns: 'Some concerns', high: 'High', critical: 'Critical', unknown: 'No information' },
  },
  certainty: {
    level: { high: 'High', moderate: 'Moderate', low: 'Low', very_low: 'Very low' },
    // Plain-language paraphrase of Balshem et al. 2011 (J Clin Epidemiol 64(4):401–406), table 2
    meaning: {
      high: 'Very sure: the real effect is close to the number we got.',
      moderate: 'Fairly sure: the real effect is probably close to the number we got, but it could be quite different.',
      low: 'Not very sure: the real effect may be quite different from the number we got.',
      very_low: 'Hardly sure at all: the real effect is probably quite different from the number we got.',
    },
    down: { risk_of_bias: 'possible flaws in how the studies were done', inconsistency: 'studies disagreeing', indirectness: 'studies not quite matching the question', imprecision: 'ranges that are too wide', publication_bias: 'studies with unwelcome results possibly left unpublished' },
    up: { large_effect: 'a large effect', dose_response: 'more of it giving a bigger effect', plausible_confounding: 'other factors that would only make the effect look smaller' },
  },
  venueType: {
    journal: 'journal', repository: 'repository', conference: 'conference', 'ebook platform': 'e-book platform', 'book series': 'book series',
    metadata: 'metadata', other: 'other',
  },
  citation: {
    label: {
      background: 'Background', uses_method: 'Uses method', uses_data: 'Uses data', extends: 'Builds on',
      replicates: 'Replicates', confirms: 'Agrees', disputes: 'Disagrees', reviews: 'Reviews',
    },
    phrase: {
      background: 'cites it as background', uses_method: 'uses its method or tool', uses_data: 'uses its data', extends: 'builds on it',
      replicates: 'repeats its study', confirms: 'finds results consistent with it', disputes: 'finds different results or questions it',
      reviews: 'includes it in a review',
    },
    meaning: {
      background: 'Sets the scene: shows the question has been studied before. The most common kind of citation; it does not move the findings forward and says nothing about whether the two agree.',
      uses_method: 'Advances the methods: a method, scale or tool it introduced or tested is being put to work in later research.',
      uses_data: 'Advances data reuse: the same data are used to answer a new question.',
      extends: 'Advances the findings themselves: takes them a step further, to a new group of people, an extra condition, or a question it left open.',
      replicates: 'Advances reliability: repeats it with the same or a similar method to see whether the result holds (whether it did is marked as agrees or disagrees).',
      confirms: 'Advances confidence: another study found consistent results, one more independent line of support (how well each was done still matters).',
      disputes: 'Advances the debate: found different results or questioned its conclusions. A normal part of science; it does not mean it was wrong, but the question is not settled.',
      reviews: 'Advances the overview: weighs it together with similar studies, so a review shows where it sits among the rest.',
    },
    declarer: { author: 'marked by the author', editor: 'marked by an editor', machine: 'machine-classified, not checked by a person' },
  },
  studyDesignMeaning: {
    rct: 'Participants are randomly split into a group that gets the intervention and one that does not. The most direct test of whether an intervention works; small or short trials can still mislead.',
    non_randomised_controlled: 'Has a comparison group, but people were not randomly assigned. It can compare outcomes, but the groups may have differed from the start, so cause and effect is less certain.',
    cohort: 'Follows a group of people over time to see who develops what. Good for risk factors and long-term outcomes; it shows associations, not necessarily cause and effect.',
    case_control: 'Compares people with an outcome to people without it, looking back at their past. Useful for rare conditions; prone to recall bias and shows associations only.',
    cross_sectional: 'A snapshot of a group at one point in time. It describes how common things are and what goes together; it cannot tell what came first, so not cause and effect.',
    case_series: 'Describes a handful of patients. Good for raising new questions and recording rare events; with no comparison group it cannot show that something works.',
    qualitative: 'Uses interviews or observation to understand people’s experiences and views. It answers “why” and “what is it like”; it is not designed to measure how big an effect is.',
    mixed_methods: 'Combines numbers with interviews or observation, looking at both outcomes and experiences; how strong it is depends on each part.',
    systematic_review: 'Searches for, selects and appraises all the studies on a question by rules set in advance. It shows the bigger picture better than any single study; it is only as good as the studies it includes.',
    meta_analysis: 'Combines the numbers from several studies into one overall estimate, more precise than any single study; when the studies differ a lot, the pooled number needs care.',
    narrative_review: 'An expert’s overview of a field, a good way in; without set search rules it may cover only some of the studies.',
    other: 'Another design: see its methods section for what it can answer.',
  },
  publicationTypeMeaning: PUBLICATION_TYPE_MEANINGS_EN,
  communityState: {
    confirmed: 'Present (editor confirmed)', removed: 'Absent (editor confirmed)', accepted: 'Present (community accepted)', rejected: 'Absent (community rejected)',
    disputed: 'Disputed (left out until reviewed)', pending: 'Pending (not enough support yet; left out)',
  },
  verification: { single: 'Single transcription', double: 'Two independent agree', editor: 'Editor verified' },
  facet: { outcome: 'Outcome', population: 'Population', intervention: 'Intervention', comparison: 'Comparison', timepoint: 'Timepoint' },
  annotationKind: { tag: 'Tag', facet: 'Facet', row: 'Result row', review: 'Review', binding: 'Topic binding', independence: 'Independence', appraisal: 'Risk of bias' },
  communityIssue: {
    missing_locator: 'No source location given; left out for now', competing_value: 'Two different values for the same slot; both left out', extraction_conflict: 'Re-extracted values differ from the original',
    needs_re_extraction: 'One independent re-extraction still needed', insufficient_tier: 'Tier too low for this kind of assertion',
  },
  exportIssue: {
    not_an_object: 'Not an object', contract_mismatch: 'Contract version mismatch (same major.minor required)', bad_manifest: 'Malformed manifest', bad_work: 'Malformed work entry',
    bad_state: 'Unknown decision state', abstract_not_allowed: 'Abstracts are not allowed in the export', duplicate_work: 'Work listed twice', too_many_works: 'Too many works', bad_binding: 'Malformed binding', bad_concept: 'Malformed concept',
  },
  ladderField: { direction: 'direction', n: 'number of people', p_value: 'exact p-value', value: 'effect number', ci: 'range (95% interval)' },
  frameSlot: { subject: 'Participants', intervention: 'Intervention / exposure', comparison: 'Comparison', outcome: 'Outcome', design: 'Study design' },
  frameRing: {
    core: { label: 'Core', help: 'Same intervention or exposure and same outcome, and everything else we know matches: studies doing the same thing' },
    near: { label: 'Near', help: 'Everything we know is at least in the same broad group (e.g. the same kind of drug or outcome)' },
    related: { label: 'Related', help: 'Only shares topics or tags: worth a look, not charted' },
  },
  frameMatch: { exact: 'same', broader: 'same broader concept', none: 'different', unknown: 'unknown on one side', common: 'only shares what every paper has (not counted)' },
  frameDesignMatch: { exact: 'same design', broader: 'both primary studies, or both reviews', none: 'one primary study, one review', unknown: 'unknown on one side', common: 'unknown on one side' },
  frameCaveat: {
    model_only: 'All grouped tags on this paper are model suggestions (not counted as votes); nobody has checked them yet',
    seed_is_secondary: 'This is a review or meta-analysis: it cannot be a row of a forest plot, the primary studies in its group can',
    few_slots: 'Fewer than two tag groups were resolved for this paper, so little can be aligned',
    no_concepts: 'No concept vocabulary: tags cannot be grouped',
  },
  text: {
    footnote: 'Source: {source} ({license}), retrieved {date}',
    query: 'Query: {query}',
    unknown: 'Works with no value here, not counted in the total: {n}',
    usable: '{usable} of {total} records have enough for this chart',
    multi_label_sum: 'A work can count in several groups, so the groups add up to more than {n}',
    graph_threshold: 'Only tags and co-occurrences seen at least {min} times are drawn (articles: {records})',
    graph_collapsed: 'Below the threshold and not drawn: tags {tags}, co-occurrences {edges}',
    pooled: '{k} studies combined with a random-effects model, measured as {metric}: average effect {estimate} (95% CI {ci_low} to {ci_high}: how precisely the average is estimated); for a new study, the real effect is probably between {pi_low} and {pi_high} (95% prediction interval); share of the differences between studies that is more than chance: I² = {i2}',
    sample: 'External works: only the most cited are shown ({n}), a sample, not the whole',
    onsite_only: 'On-site articles only; this is not all research on the topic.',
    onsite_count: 'On-site articles: {n}',
    community_count: 'Community-annotated records: {n}',
    onsite_only_community: 'On-site articles and community-annotated records only, with no sample from the external database; this is not all research on the topic.',
    external_unavailable_community: 'The external database could not be reached this time; only on-site articles and community-annotated records are shown. Try again later.',
    external_no_match_community: 'The external database has no topic for this tag; only on-site articles and community-annotated records are shown.',
    scope_primary: 'Scope: works with this as their primary topic, {total} in total',
    scope_topics: 'Scope: works tagged with this topic at all, {total} in total',
    scope_other: 'Works in the other scope: {n} (percentages depend on the scope)',
    cited_evidence: 'Citation evidence: of {works} works cited by articles with this tag, {in_topic} have this as their primary topic ({share}, 95% interval {ci_low}–{ci_high})',
    autocomplete_rank: 'Name search rank {rank}',
    name_exact: 'Same name',
    name_contains: 'Partly the same name',
    name_none: 'Different name',
    provisional: 'provisional',
    undeclared_design: 'Articles with no declared study design: {n}',
    queue_articles: 'Articles: {n}',
    queue_candidate: 'Candidate topic: {topic}',
    suggestion_confidence: 'Confidence {value}',
    work_tag_decided: '{state} (decided by {tier})',
    work_tag_reviewed: '{state} (reviewed by {tier})',
    request_changes: 'Add: {add}; remove: {remove}',
    rob_record: '{tool}: {judgement}',
    rob_not_assessed: 'Risk of bias not assessed',
    rob_source: 'Assessed by {source}',
    rob_summary: 'Risk of bias ({tools}): {parts}',
    rob_missing: '{n} not assessed',
    sensitivity: 'Leaving out studies at high risk of bias (likely flaws in how they were done; {excluded} removed, {k} left): {result}',
    pooled_short: 'average effect {estimate} (95% CI {ci_low} to {ci_high})',
    certainty: 'How sure we can be (GRADE certainty of evidence): {level} for “{outcome}”; assessed by {source}',
    certainty_down: 'lowered because of {list}',
    certainty_up: 'raised because of {list}',
    certainty_unavailable: 'The certainty-of-evidence ratings could not be loaded this time; please try again later.',
    list_sep: ', ',
    parts_sep: ' · ',
    clause_sep: '; ',
    children_title: 'One level more detailed: {level} ({n})',
    children_partial: 'The list is incomplete ({n} shown); the rest could not be retrieved this time.',
    children_unavailable: 'Could not retrieve the next level this time; try again later.',
    children_none: 'There is no finer level below this one.',
    children_no_tags: 'No on-site tags have been bound to this topic by an editor yet.',
    node_works: 'Works: {n}',
    authors_more: '{list} et al.',
    work_read_onsite: 'Read on {source}',
    work_free: 'Free to read',
    work_not_free: 'No known free version',
    work_access_unknown: 'Free access unknown',
    venue_with_type: '{name} ({type})',
    venue_oa: 'fully open access',
    work_cites: 'Cites {n} of the works listed here',
    work_cited_by: 'Cited by {n} of the works listed here',
    work_citations: 'Citations: {n}',
    facet_count: '{count} of {total}',
    facet_sample: 'Counted in the most-cited external works ({n})',
    facet_onsite: 'Counted in on-site articles ({n})',
    facet_more: '{n} more',
    onsite_pending: 'On-site articles waiting for review, not counted yet: {n}',
    link_declared: '“{from}” cites “{to}”: {purposes} ({declarer})',
    link_undeclared: '“{from}” cites “{to}”; no reason was given.',
    links_undeclared: 'Citations with no stated reason: {n} (the engine does not guess).',
    links_machine: 'Citations whose purpose was machine-classified, not checked by a person: {n}.',
    legend_count: '{n}',
    ctx_design: 'Study design: {design}',
    ctx_type: 'Type: {type}',
    ctx_topics: 'Also about: {list}',
    ctx_rank: 'Citations: {n}; rank {rank} of the {k} external works listed here',
    ctx_cites_title: 'What it cites, and how it uses them',
    ctx_cited_by_title: 'What cites it, and what they do with it',
    ctx_advances: 'Works here that cite it: {total}. What they do with it: {parts}.',
    ctx_overlap: 'One work can do several of these, so the counts can add up to more than the number of works.',
    ctx_advances_part: '{phrase} ({n})',
    ctx_none: 'No work in this batch cites it or is cited by it.',
    ctx_scope_note: 'Only citations within this batch are shown; links to works not listed here are not counted.',
    ctx_citations_note: 'Citation counts measure attention, not quality, and build up over time, so older works naturally have more.',
    card_meta: '{year} · {authors}',
    card_type: 'Publication type: {type}',
    card_type_hint: 'This is the publication type, not the study design — whether it is a randomised trial is in the methods section.',
    card_retracted: 'Retracted: excluded from all counts.',
    card_cited: 'Cited {n} times (a measure of attention, not quality)',
    card_topics: 'Index topics: {list}',
    card_keywords: 'Index keywords: {list}',
    card_mesh: 'MeSH headings: {list}',
    community_decided: '{state}, decided by {tier}',
    community_quorum: '{add} say present, {remove} say absent ({n} counted): support {share}, {confidence} interval {low}–{high}, threshold {threshold}',
    community_quorum_none: 'No votes counted yet',
    community_challenged: '{n} more objected but below the counting threshold; queued for maintainers',
    community_pending_hint: 'Your submission starts as “pending”: it is counted only after another person endorses it (numbers need a matching blind re-extraction) or an editor confirms it.',
    community_verification: 'Verification: {verification}',
    community_re_extractions: 'Independent re-extractions agreeing: {n}',
    community_reasons: 'Reasons for disputing: {list}',
    facet_value: '{facet} = {value}',
    row_summary: '{outcome} · {comparison} · {timepoint}: {metric} {value}{interval}{n} ({locator})',
    row_no_effect: '{outcome} · {comparison} · {timepoint}: direction only ({direction}), no numbers ({locator})',
    ladder_current: 'Best chart for now: {view} ({usable} of {total} usable)',
    frame_source_model: 'Model suggestion · not a vote',
    frame_source_community: 'Community-confirmed',
    frame_counts: 'Core {core} · Near {near} · Related {related}',
    frame_truncated: 'Not listed: {n}',
    frame_slot_line: '{slot}: {match}',
    frame_via: ' ({via})',
    frame_primary_yes: 'Primary study',
    frame_primary_no: 'Review / meta-analysis',
    frame_primary_unknown: 'Design unknown',
    frame_queue: 'Primary studies in the core group with no numbers copied out yet: {n}. Copying them out is the next step towards a forest plot',
    frame_queue_none: 'Every primary study in the core group has numbers, or there are no primary studies yet',
    frame_map_empty: 'No primary study in the core or near groups is tagged with both what was tried and what was measured yet',
    frame_map_title: 'What was tried × what was measured: each cell counts primary studies (counts only, no numbers are combined)',
    frame_not_pooled: 'Grouping only tells you which studies do the same thing; no numbers are combined. Forest plots only use numbers that were copied out and checked',
    ladder_with_draft: 'Once this paper counts: {view}',
    ladder_next: 'The next better chart is {view}. Complete the records that lack the fewest items (all items on the same record; add a new record if there are too few): ',
    ladder_missing: '{field} on {count}',
    ladder_top: 'Already the best kind of chart.',
    ladder_pooling_need: 'For a combined diamond, {need} more studies using the same yardstick and giving a range are needed ({studies} now); after that they must also measure the same thing, compare against the same thing, be independent of each other, and be reviewed.',
    ladder_pooling_blocked: 'The studies cannot be combined now: {reason}',
    ladder_pooling_ok: 'The numbers are there ({studies} studies); before combining, they must also measure the same thing, compare against the same thing, be independent of each other, and be reviewed.',
    frame_title: '{outcome} · {comparison} · {timepoint} ({design} · {metric})',
    frame_count: '{works} works · {studies} studies · {records} results',
    frame_blockers: 'Cannot combine: {list}',
    frame_none: 'No result rows share a frame yet.',
    frame_new: 'New frame: {title} — {view}',
    frame_changed: '{title}: {before} → {after} ({what})',
    frame_unchanged: '{title}: unchanged ({view})',
    quality_none: 'No reference labels yet, so quality cannot be computed.',
    quality_summary: 'Precision {precision} · recall {recall} · F1 {f1} ({tp} correct, {fp} extra, {fn} missed)',
    quality_coverage: '{gold} works have reference labels; {covered} of them have suggestions ({coverage})',
    quality_macro: 'F1 averaged over tags: {f1}',
    quality_tag: '{label}: precision {precision} · recall {recall} · F1 {f1} ({support} works in the reference)',
    quality_agreement: '{agreed} of {n} pairs agree ({agreement})',
    quality_kappa: 'κ after removing chance agreement: {kappa}',
  },
}

export const EVIDENCE_MESSAGES: Record<EvidenceLocale, EvidenceMessageCatalog> = { zh, en }

/** 按 BCP 47 标签挑内置词典：`zh*` → 中文，其余 → 英文。 */
export function getMessages(locale?: string): EvidenceMessageCatalog {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('zh') ? zh : en
}

type Sections = Omit<EvidenceMessageCatalog, 'bucket'>
/** 在一份词典上改几句（逐节浅合并；bucket 逐维度合并）。 */
export function mergeMessages(
  base: EvidenceMessageCatalog,
  override: { [K in keyof Sections]?: Partial<Sections[K]> } & { bucket?: EvidenceMessageCatalog['bucket'] },
): EvidenceMessageCatalog {
  const out = { ...base } as Record<string, unknown>
  for (const [section, patch] of Object.entries(override)) {
    if (!patch) continue
    if (section === 'bucket') {
      const merged: Record<string, Record<string, string>> = { ...(base.bucket as Record<string, Record<string, string>>) }
      for (const [dim, labels] of Object.entries(patch as Record<string, Record<string, string>>)) merged[dim] = { ...(merged[dim] ?? {}), ...labels }
      out.bucket = merged
    } else {
      out[section] = { ...(base as unknown as Record<string, object>)[section], ...(patch as object) }
    }
  }
  return out as unknown as EvidenceMessageCatalog
}

/** `{name}` 占位符替换；变量缺失时原样保留占位符（宁可露出来，也不静默吞掉）。 */
export function formatMessage(template: string, vars: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m))
}

/** 模板里出现的占位符名（测试用来比对中英两份是否一致）。 */
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort()
}
