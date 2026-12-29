/**
 * 词典的类型：一本词典有哪些节（`EvidenceMessageCatalog`）、有哪些模板句（`EvidenceMessageTemplates`）、内置哪两种语言。
 * 这里不放任何一句文案（文案在 sections/ 与 text/），也不管怎么拼成整本（见 builtin.ts）。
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
} from '../types'
import type { EvidenceFrameCaveat, EvidenceFrameMatch, EvidenceFrameRing, EvidenceFrameSlot } from '../types'
import type { ShareReliability } from '../stats'
import type { EvidenceRobBand } from '../appraisal'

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
  /** 标签绑定着一个主题、外部文献库里却查不到它时，代替 `external.no_match` 的那一句；下一句是图上有社区记录时的说法 */
  external_binding_gone?: string
  external_binding_gone_community?: string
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
  /** 同级没取全（0.6.18）。可选：自己实现整份词典的宿主没补时用引擎自带的 */
  siblings_partial?: string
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
  /** `community_numbers` 是 0.6.18 加的，可选：没写的用引擎自带的同语言说法 */
  pooling: Record<Exclude<EvidencePoolingReason, 'community_numbers'>, string> & { community_numbers?: string }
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

/** 词典的一片：某一节的中文与英文成对放在一起。契约里可选的节，内置词典也要写全。 */
export type LocalizedSection<K extends keyof EvidenceMessageCatalog> = Record<EvidenceLocale, NonNullable<EvidenceMessageCatalog[K]>>
/** 模板句的一片：点了名的那几句，两种语言都要写全（契约里可选的句子在内置词典里也必填）。 */
export type LocalizedText<K extends keyof EvidenceMessageTemplates> = Record<EvidenceLocale, Required<Pick<EvidenceMessageTemplates, K>>>
