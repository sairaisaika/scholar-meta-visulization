/**
 * 打标签与标签账本（后台与贡献者界面）：模型建议、生效标签、修改申请、交换包的问题，以及比例裁决那一句（`quorumText`，社区标注共用）。
 */
import type { EvidenceContributionIssue, EvidenceTagChangeRequest, EvidenceWorkTag, EvidenceWorkTagState, EvidenceQuorum } from '../types'
import { formatMessage } from '../messages'
import type { TagSuggestionView } from '../tagging'
import type { PresentOptions, Ctx } from './context'
import { context, isoDate, joinList } from './context'

export const quorumText = (q: EvidenceQuorum, c: Ctx): string => {
  if (q.n === 0) return c.m.text.community_quorum_none
  const base = formatMessage(c.m.text.community_quorum, {
    add: c.int(q.add), remove: c.int(q.remove), n: c.int(q.n), share: q.share === null ? '—' : c.pct(q.share),
    confidence: c.pct(q.confidence), low: q.ci_low === null ? '—' : c.pct(q.ci_low), high: q.ci_high === null ? '—' : c.pct(q.ci_high), threshold: c.pct(q.threshold),
  })
  return q.challenged ? `${base}${c.m.text.clause_sep}${formatMessage(c.m.text.community_challenged, { n: c.int(q.challengers) })}` : base
}

/** 模型给的建议（写进账本之前给人看）。 */
export function presentTagSuggestions(suggestions: readonly TagSuggestionView[], opts: PresentOptions = {}) {
  const c = context(opts)
  return suggestions.map((s) => ({
    tag_key: s.tag_key,
    label: s.label,
    confidence_text: s.confidence === null ? null : formatMessage(c.m.text.suggestion_confidence, { value: c.pct(s.confidence) }),
    rationale: s.rationale,
  }))
}

export interface WorkTagRowView {
  tag_key: string
  label: string
  state: EvidenceWorkTagState
  /** 只有 present 进统计 */
  counted: boolean
  /** 这个结论是修改申请审核通过后定的（同级不能直接推翻） */
  reviewed: boolean
  text: string
  /** 各级立场，比如「编辑 +2 / −0 · 模型 +1 / −1」 */
  support_text: string
  /** 0.6.0：这一级按比例裁决时的票与区间（读者能复算）；按层级一致 / 分歧裁决的为 null */
  quorum_text: string | null
}

/** 一篇论文的生效标签（有争议的排前面，方便审核）。 */
export function presentWorkTags(tags: readonly EvidenceWorkTag[], opts: PresentOptions = {}): WorkTagRowView[] {
  const c = context(opts)
  const order: Record<EvidenceWorkTagState, number> = { disputed: 0, present: 1, absent: 2 }
  return [...tags].sort((a, b) => order[a.state] - order[b.state] || (a.tag_key < b.tag_key ? -1 : 1)).map((t) => ({
    tag_key: t.tag_key,
    label: t.label,
    state: t.state,
    counted: t.state === 'present',
    reviewed: !!t.request_id,
    text: formatMessage(t.request_id ? c.m.text.work_tag_reviewed : c.m.text.work_tag_decided, { state: c.m.workTagState[t.state], tier: c.m.trustTier[t.decided_by] }),
    support_text: Object.entries(t.support)
      .map(([tier, s]) => `${c.m.trustTier[tier as keyof typeof c.m.trustTier]} +${s!.add} / −${s!.remove}`)
      .join(' · '),
    // 0.6.0：这一级按比例裁决时，把票与区间也说一句（读者能复算）
    quorum_text: t.quorum ? quorumText(t.quorum, c) : null,
  }))
}

/** 修改申请列表（审核界面）。人只给 id 与层级，显示名由接入方按 id 查。 */
export function presentChangeRequests(requests: readonly EvidenceTagChangeRequest[], opts: PresentOptions = {}) {
  const c = context(opts)
  return requests.map((r) => ({
    id: r.id,
    work_id: r.work_id,
    status: r.status,
    status_text: c.m.requestStatus[r.status],
    requester_id: r.by.id,
    requester_tier_text: c.m.trustTier[r.by.tier],
    changes_text: formatMessage(c.m.text.request_changes, {
      add: joinList(r.changes.filter((x) => x.op === 'add').map((x) => x.tag_label), c) || '—',
      remove: joinList(r.changes.filter((x) => x.op === 'remove').map((x) => x.tag_label), c) || '—',
    }),
    reason: r.reason,
    created_at: isoDate(r.created_at),
    reviewer_id: r.decided_by?.id ?? null,
    decided_at: r.decided_at ? isoDate(r.decided_at) : null,
    decision_note: r.decision_note,
  }))
}

/** 交换包的问题（回给贡献者看）。 */
export function presentContributionIssues(issues: readonly EvidenceContributionIssue[], opts: PresentOptions = {}) {
  const c = context(opts)
  return issues.map((i) => ({ ...i, text: c.m.contributionIssue[i.code] }))
}
