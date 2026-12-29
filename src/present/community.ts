/**
 * 社区标注：作品名片、一条裁决的人话、「这篇现在被说成什么」、合成格子与「加上这篇之后」的变化。
 */
import type { EvidenceCommunityDecision, EvidenceCommunityWork, EvidenceFrame, EvidenceFrameChange, EvidenceWorkCard } from '../types'
import { pointEstimate } from '../effects'
import { effectDecimals } from '../effect-traits'
import { formatMessage } from '../messages'
import type { PresentOptions, Ctx } from './context'
import { context, joinList, labelOf, poolingText } from './context'
import { safeHttpUrl } from '../url'
import { viewShortName } from './view'
import type { WorkTagRowView } from './ledger'
import { quorumText, presentWorkTags } from './ledger'

export interface WorkCardView {
  title: string
  /** 「2019 · A One, B Two」 */
  meta: string
  venue: string | null
  /** 「文献类型：论文」 + 一句「这不是研究设计」 */
  type_text: string | null
  type_hint: string
  cited_text: string | null
  topics_text: string | null
  keywords_text: string | null
  mesh_text: string | null
  retracted_text: string | null
  open_access: boolean | null
  oa_url: string | null
  abstract: string | null
}

/** 一篇作品的名片：给标注者看的书目与外部源的分类（分类只是建议的来源，不是标签）。 */
export function presentWorkCard(card: EvidenceWorkCard, opts: PresentOptions = {}): WorkCardView {
  const c = context(opts)
  const authors = card.authors.length > 3 ? formatMessage(c.m.text.authors_more, { list: joinList(card.authors.slice(0, 3), c) }) : joinList(card.authors, c)
  const typeLabel = card.publication_type ? (c.m.bucket.publication_type?.[card.publication_type] ?? card.publication_type) : null
  return {
    title: card.title,
    meta: formatMessage(c.m.text.card_meta, { year: card.year === null ? '—' : String(card.year), authors: authors || '—' }),
    venue: card.venue ? (card.venue.type ? formatMessage(c.m.text.venue_with_type, { name: card.venue.name, type: c.m.venueType[card.venue.type] ?? card.venue.type }) : card.venue.name) : null,
    type_text: typeLabel ? formatMessage(c.m.text.card_type, { type: typeLabel }) : null,
    type_hint: c.m.text.card_type_hint,
    cited_text: card.cited_by_count === null ? null : formatMessage(c.m.text.card_cited, { n: c.int(card.cited_by_count) }),
    topics_text: card.topics.length > 0 ? formatMessage(c.m.text.card_topics, { list: joinList(card.topics.map((t) => t.display_name), c) }) : null,
    keywords_text: card.keywords.length > 0 ? formatMessage(c.m.text.card_keywords, { list: joinList(card.keywords, c) }) : null,
    mesh_text: card.mesh.length > 0 ? formatMessage(c.m.text.card_mesh, { list: joinList(card.mesh, c) }) : null,
    retracted_text: card.is_retracted ? c.m.text.card_retracted : null,
    open_access: card.is_open_access,
    oa_url: safeHttpUrl(card.oa_url),
    abstract: card.abstract,
  }
}

export interface CommunityDecisionView {
  subject: string
  kind: string
  kind_text: string
  state: EvidenceCommunityDecision['state']
  state_text: string
  /** 进统计的只有 accepted / confirmed */
  counted: boolean
  /** 「有（社区认可），由贡献者定」 */
  text: string
  quorum_text: string | null
  verification_text: string | null
  re_extractions_text: string | null
  issues_text: string[]
  reasons_text: string | null
  value: string | null
  alternatives_text: string | null
}

/** 一条社区裁决的人话（页面上的 chip 与详情）。 */
export function presentCommunityDecision(d: EvidenceCommunityDecision, opts: PresentOptions = {}): CommunityDecisionView {
  const c = context(opts)
  return {
    subject: d.subject,
    kind: d.kind,
    kind_text: labelOf(c.m.annotationKind, d.kind),
    state: d.state,
    state_text: c.m.communityState[d.state],
    counted: d.state === 'accepted' || d.state === 'confirmed',
    text: formatMessage(c.m.text.community_decided, { state: c.m.communityState[d.state], tier: c.m.trustTier[d.decided_by] }),
    quorum_text: d.quorum ? quorumText(d.quorum, c) : null,
    verification_text: d.verification ? formatMessage(c.m.text.community_verification, { verification: labelOf(c.m.verification, d.verification) }) : null,
    re_extractions_text: d.kind === 'row' ? formatMessage(c.m.text.community_re_extractions, { n: c.int(d.re_extractions) }) : null,
    issues_text: d.issues.map((i) => labelOf(c.m.communityIssue, i)),
    reasons_text: d.reasons.length > 0 ? formatMessage(c.m.text.community_reasons, { list: joinList(d.reasons, c) }) : null,
    value: d.value,
    alternatives_text: d.alternatives && d.alternatives.length > 1 ? joinList(d.alternatives.map((a) => `${a.value} ×${c.int(a.votes)}`), c) : null,
  }
}

export interface CommunityWorkView {
  work_id: string
  card: WorkCardView | null
  /** 已有结论的标签（账本形状），外加待定的 */
  tags: WorkTagRowView[]
  pending: CommunityDecisionView[]
  facets: Array<{ facet: string; text: string; decision: CommunityDecisionView; locators: string[] }>
  rows: Array<{ row_id: string; text: string; decision: CommunityDecisionView }>
  pending_hint: string
  unsure: number
}

/** 「这篇现在被说成什么」：名片 + 标签 + 分面 + 结果行，各带裁决的人话。 */
export function presentCommunityWork(work: EvidenceCommunityWork, opts: PresentOptions = {}): CommunityWorkView {
  const c = context(opts)
  const rowText = (r: EvidenceCommunityWork['rows'][number]): string => {
    const ctx = r.input.context
    const e = r.input.effect
    const base = { outcome: ctx.outcome, comparison: ctx.comparison, timepoint: ctx.timepoint, locator: ctx.locator }
    const v = e ? pointEstimate(e as never) : null
    if (!e || v === null) return formatMessage(c.m.text.row_no_effect, { ...base, direction: r.input.direction ? labelOf(c.m.direction, r.input.direction) : '—' })
    const decimals = e.ci_low !== null && e.ci_high !== null ? effectDecimals(e.metric, e.ci_low, e.ci_high) : 2
    const interval = e.ci_low !== null && e.ci_high !== null ? ` [${c.fixed(e.ci_low, decimals)}, ${c.fixed(e.ci_high, decimals)}]` : ''
    return formatMessage(c.m.text.row_summary, { ...base, metric: labelOf(c.m.metric, e.metric), value: c.fixed(v, decimals), interval, n: e.n !== null ? `${c.m.text.parts_sep}n = ${c.int(e.n)}` : '' })
  }
  return {
    work_id: work.work_id,
    card: work.card ? presentWorkCard(work.card, opts) : null,
    tags: presentWorkTags(work.tags, opts),
    pending: work.pending.map((p) => presentCommunityDecision(p.decision, opts)),
    facets: Object.entries(work.facets).sort(([a], [b]) => (a < b ? -1 : 1)).map(([facet, f]) => ({
      facet,
      text: formatMessage(c.m.text.facet_value, { facet, value: facet === 'design' ? labelOf(c.m.studyDesign, f.value) : f.value }),
      decision: presentCommunityDecision(f.decision, opts),
      locators: f.locators,
    })),
    rows: [...work.rows].sort((a, b) => (a.row_id < b.row_id ? -1 : 1)).map((r) => ({ row_id: r.row_id, text: rowText(r), decision: presentCommunityDecision(r.decision, opts) })),
    pending_hint: c.m.text.community_pending_hint,
    unsure: work.unsure,
  }
}

export interface FrameView {
  key: string
  title: string
  count_text: string
  view_text: string
  blockers_text: string | null
  can_pool: boolean
}

/** frame 列表的人话：标题（干预 · 结局 · 比较 · 时点）、几篇几项几条、能画到哪一级、为什么不能汇总。 */
export function presentFrames(frames: readonly EvidenceFrame[], opts: PresentOptions = {}): FrameView[] {
  const c = context(opts)
  return frames.map((f) => ({
    key: f.key,
    title: frameTitle(f, c),
    count_text: formatMessage(c.m.text.frame_count, { works: c.int(f.works), studies: c.int(f.studies), records: c.int(f.record_ids.length) }),
    view_text: viewShortName(c, f.view.kind),
    blockers_text: f.blockers.length > 0 ? formatMessage(c.m.text.frame_blockers, { list: joinList(f.blockers, c) }) : null,
    can_pool: !!f.pooling?.allowed,
  }))
}

/** 解析到干预的写在最前面：只差干预的两格，标题要分得开 */
const interventionOf = (f: EvidenceFrame) => (f.facets.intervention ? `${f.concept_labels?.intervention ?? f.facets.intervention} · ` : '')
const frameTitle = (f: EvidenceFrame, c: Ctx) => interventionOf(f) + formatMessage(c.m.text.frame_title, {
  outcome: f.concept_labels?.outcome ?? f.facets.outcome ?? '—', comparison: f.concept_labels?.comparison ?? f.facets.comparison ?? '—',
  timepoint: f.concept_labels?.timepoint ?? f.facets.timepoint ?? '—',
  design: f.study_type ? labelOf(c.m.studyDesign, f.study_type) : '—', metric: f.metric ? labelOf(c.m.metric, f.metric) : '—',
})

/** 「加上这篇之后」：每个 frame 一句——新 frame、级别变了、不变。 */
export function presentFrameChange(changes: readonly EvidenceFrameChange[], opts: PresentOptions = {}): Array<{ key: string; text: string; changed: EvidenceFrameChange['changed'] }> {
  const c = context(opts)
  return changes.map((ch) => {
    const title = frameTitle(ch.after, c)
    if (!ch.before) return { key: ch.key, text: formatMessage(c.m.text.frame_new, { title, view: viewShortName(c, ch.after.view.kind) }), changed: ch.changed }
    if (ch.changed.length === 0) return { key: ch.key, text: formatMessage(c.m.text.frame_unchanged, { title, view: viewShortName(c, ch.after.view.kind) }), changed: ch.changed }
    const what = joinList(ch.changed.map((w) => (w === 'view' ? viewShortName(c, ch.after.view.kind) : w === 'pooling' ? (ch.after.pooling?.allowed ? c.m.pooling.ok : poolingText(c, ch.after.pooling?.reason ?? 'not_applicable')) : w === 'count' ? formatMessage(c.m.text.frame_count, { works: c.int(ch.after.works), studies: c.int(ch.after.studies), records: c.int(ch.after.record_ids.length) }) : (ch.after.blockers.length > 0 ? formatMessage(c.m.text.frame_blockers, { list: joinList(ch.after.blockers, c) }) : '—'))), c)
    return { key: ch.key, text: formatMessage(c.m.text.frame_changed, { title, before: viewShortName(c, ch.before.view.kind), after: viewShortName(c, ch.after.view.kind), what }), changed: ch.changed }
  })
}
