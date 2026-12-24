/**
 * 站内文章的输入形状（只有类型与几个缺省值，没有逻辑）：宿主把自己的文章行映射成 `OnsiteArticle`，
 * 入库的选项与结果的形状、来源名与许可的缺省值也在这里。
 * 不管怎么验（onsite-intake.ts），也不管怎么数（onsite-counts.ts）；对外经 onsite.ts 转出。
 */
import type { EvidenceCitationPurpose, EvidenceIntakeIssue, EvidenceRecord } from './types'

/**
 * 作者申报的效应量（数字可以是字符串：很多数据库驱动把 numeric 列读成字符串）。
 * `value` 可以不填：只有精确 p 与样本量（加上文章的 `direction`）也收，能画到信天翁图那一级；`metric` 照样要写。
 */
export interface OnsiteArticleEffect {
  metric?: unknown
  value?: unknown
  ci_low?: unknown
  ci_high?: unknown
  n?: unknown
  p_value?: unknown
  higher_is_better?: unknown
}

/**
 * 宿主的一篇学术类文章（各家文章表的最小公约数）。除 `id` / `title` 外全部可选——有什么给什么，
 * 给得越全，阶梯能诚实画到的级别越高。**只传公开文章**；`is_public: false` 的会被丢掉（防御）。
 */
export interface OnsiteArticle {
  id: string | number
  title: string
  /** 作者打的标签，原文 */
  tags?: readonly string[] | null
  year?: number | null
  /** 发表时间（ISO 串或 Date）；没给 year 时从这里取年份 */
  published_at?: string | Date | null
  /** 公开署名（宿主决定显示什么；别放邮箱等联系方式） */
  authors?: readonly string[] | null
  /** 文章的公开地址（只接受 http / https） */
  url?: string | null
  doi?: string | null
  /** 研究设计，取值见 `EVIDENCE_STUDY_DESIGNS` */
  study_design?: string | null
  /** 出版物形态（article / review / commentary…），自由文本，不是研究设计 */
  publication_type?: string | null
  /** 作者自报结果类型：significant / non_significant / mixed / not_applicable */
  claim?: string | null
  /** 作者申报的效应方向：favours / against / unclear / not_applicable */
  direction?: string | null
  effect?: OnsiteArticleEffect | null
  /**
   * 参考文献（DOI 字符串或 `{ doi }`）；用来按引用关系给标签推荐主题（见 service 的 suggestBindings），
   * 并连出「引用」边。对象形式可以带这条引用**为什么引**（0.5.0）：`functions` 取 `EVIDENCE_CITATION_FUNCTIONS`
   * 或对应的 CiTO 名称（如 `cito:usesMethodIn`），`declared_by` 取 author（缺省）/ editor / machine。
   */
  references?: ReadonlyArray<string | OnsiteReference> | null
  /**
   * 偏倚风险（0.3.0）：`{ tool: 'rob2' | 'robins_i' | 'other', overall, source }`，由编辑或外部综述评，**不由作者自评**；
   * `source` 写清楚是谁评的（必填）。见 appraisal.ts。
   */
  risk_of_bias?: { tool?: unknown; overall?: unknown; source?: unknown } | null
  /**
   * 审阅时间（0.4.0；ISO 串或 Date）：接入方认定「审阅过」的时刻，比如第一条合格的专家评论——谁算专家由接入方定。
   * 开了审阅门槛时，没有它的文章照常发表，但暂不计入标签与研究图谱（见 `applyReviewGate`）。
   */
  reviewed_at?: string | Date | null
  is_public?: boolean | null
  is_retracted?: boolean | null
}

/** 一条参考文献的对象形式（0.5.0 起可以带引用用途）。 */
export interface OnsiteReference {
  doi?: string | null
  /** 为什么引：一个或几个用途（字符串或字符串数组）；认不出的忽略并标 `unknown_citation_function` */
  functions?: unknown
  /** 谁标的：author（缺省）/ editor / machine；写了但认不出 ⇒ 这一条的用途整个忽略（不知道是谁说的就不转述） */
  declared_by?: unknown
}

export interface OnsiteIntakeOptions {
  /** 脚注里的来源名（宿主的站名 / 栏目名） */
  source_label?: string
  /** 站内文章的许可（如 `CC BY 4.0`） */
  license?: string
  /** ISO 时间串；缺省取当前时间 */
  retrieved_at?: string
  /** 每篇最多保留几个标签 */
  maxTags?: number
  /** 年份上限（缺省＝今年 + 1） */
  maxYear?: number
  /** 开了审阅门槛（0.4.0）：没有有效审阅时间的文章加一条 `awaiting_review`（只做标记，记录照出；计不计入看 `applyReviewGate`） */
  requireReview?: boolean
  /**
   * 记录自报的来源（0.6.0）：缺省 `onsite`（宿主自己的文章）；`community` ＝ 公开社区标注平台导出的作品——
   * 同一套验形，只是 id 前缀与 `source` 不同，图上分开说、脚注分开印。审阅门槛只管 onsite。
   */
  source?: 'onsite' | 'community'
}

export interface IntakeResult {
  record: EvidenceRecord | null
  issues: EvidenceIntakeIssue[]
  /** 归一化后的参考文献 DOI（小写、不带前缀），去重 */
  references: string[]
  /** 申报过用途的参考文献：归一化 DOI → 用途（0.5.0；没有申报的不在里面） */
  purposes?: Map<string, EvidenceCitationPurpose>
}

export const ONSITE_DEFAULT_LABEL = 'On-site articles'
export const ONSITE_DEFAULT_LICENSE = 'unspecified'
export const ONSITE_MAX_TAGS = 30
