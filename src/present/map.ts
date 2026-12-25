/**
 * 研究图谱的总览与往里一层：外部层的状态、三种来源各几篇、必须告诉读者的几句话、子节点清单。
 */
import type { EvidenceCaveat, EvidenceExternalMatch, EvidenceMapData, EvidenceScaleLevel } from '../types'
import { smallCorpusCaveat } from '../small-corpus'
import { formatMessage, getMessages } from '../messages'
import type { PresentOptions, CaveatView } from './context'
import { context, caveatViews, formatProvenance } from './context'
import type { ViewSummary } from './view'
import { presentView } from './view'
import type { RiskOfBiasSummaryView, CertaintyView } from './appraisal'
import { presentRiskOfBiasSummary, presentCertainty } from './appraisal'
import type { BindingView } from './binding'
import { presentBinding } from './binding'

export interface EvidenceMapView {
  title: string
  level_text: string
  binding: BindingView | null
  /** 必须显眼地告诉读者的几句话（外部层状态、只有站内） */
  notices: string[]
  onsite_count: number
  /** 外部文献库的示例几篇（不含社区记录） */
  external_count: number
  /** 并进图谱的社区记录几篇（`source: 'community'`）；与外部示例分开数、分开说 */
  community_count: number
  counts_text: string[]
  /** 记录之间的边各几条（没接边时为 null：UI 只画点不画线） */
  edges: { cites: number; shares_tag: number } | null
  view: ViewSummary
  /** 这批记录的偏倚风险概况（0.3.0） */
  risk_of_bias: RiskOfBiasSummaryView
  /** 证据确定性评级（0.3.0；没接或没有为空数组，没取到时 notices 里有一句） */
  certainty: CertaintyView[]
  /** 往里一层（0.4.0；服务端没下发时为 null） */
  children: NodeChildrenView | null
  caveats: CaveatView[]
  footnotes: string[]
}

export function presentEvidenceMap(map: EvidenceMapData, opts: PresentOptions = {}): EvidenceMapView {
  const c = context(opts)
  const onsite = map.records.filter((r) => r.source === 'onsite').length
  // 社区记录不是外部文献库的示例：不按被引取、被引数为空，单独数、单独说
  const community = map.records.filter((r) => r.source === 'community').length
  const external = map.records.length - onsite - community
  const own = getMessages(c.locale).text
  // 外部层状态的那一句：图上有社区记录时，「下面只有站内文章」的两句（没问成、没有对应主题）各换成带社区记录的说法
  const statusText = (match: EvidenceExternalMatch): string => {
    if (community > 0 && match === 'unavailable') return c.m.text.external_unavailable_community ?? own.external_unavailable_community ?? c.m.external.unavailable
    if (community > 0 && match === 'no_match') return c.m.text.external_no_match_community ?? own.external_no_match_community ?? c.m.external.no_match
    return c.m.external[match]
  }
  const plainBinding = map.level === 'tag' ? presentBinding(map.binding ?? null, map.external_match, opts) : null
  // 绑定卡上的状态句与提示里的是同一句，不能一处说「只有站内文章」、一处说还有社区记录
  const binding = plainBinding && map.external_match ? { ...plainBinding, status_text: statusText(map.external_match) } : plainBinding
  const notices: string[] = []
  if (map.external_match && map.external_match !== 'matched') notices.push(statusText(map.external_match))
  // 「只有站内文章」在图上有社区记录时不成立：换一句，照样说明这不是全部研究
  if (map.onsite_only) notices.push(community > 0 ? c.m.text.onsite_only_community ?? own.onsite_only_community ?? c.m.text.onsite_only : c.m.text.onsite_only)
  if (map.certainty === null) notices.push(c.m.text.certainty_unavailable)
  if (map.onsite_pending) notices.push(formatMessage(c.m.text.onsite_pending, { n: c.int(map.onsite_pending) }))
  const keys: EvidenceCaveat[] = []
  if (binding?.caveat) keys.push('machine_binding')
  if (external > 0) keys.push('sample_not_population')
  if (onsite > 0) keys.push('onsite_self_selected', 'self_reported')
  if (community > 0) keys.push('community_annotated')
  if (map.records.length > 0) keys.push(...smallCorpusCaveat(map.records.length))
  const edges = map.edges
    ? { cites: map.edges.filter((e) => e.kind === 'cites').length, shares_tag: map.edges.filter((e) => e.kind === 'shares_tag').length }
    : null
  if (edges && edges.shares_tag > 0) keys.push('cooccurrence_not_citation')
  const counts_text = [formatMessage(c.m.text.onsite_count, { n: c.int(onsite) })]
  if (community > 0) counts_text.push(formatMessage(c.m.text.community_count ?? own.community_count ?? '', { n: c.int(community) }))
  if (external > 0) counts_text.push(formatMessage(c.m.text.sample, { n: c.int(external) }))
  return {
    title: map.focus?.display_name ?? '',
    level_text: c.m.scale[map.level],
    binding,
    notices,
    onsite_count: onsite,
    external_count: external,
    community_count: community,
    counts_text,
    edges,
    view: presentView(map.view, map.pooling, opts),
    risk_of_bias: presentRiskOfBiasSummary(map.records, opts),
    certainty: (map.certainty ?? []).map((x) => presentCertainty(x, opts)),
    children: presentNodeChildren(map, opts),
    caveats: caveatViews(keys, c),
    footnotes: map.sources.map((p) => formatProvenance(p, opts)),
  }
}

/** 往里一层是哪一级：大类 → 领域 → 子领域 → 主题 → 站内标签 */
const CHILD_SCALE: Record<EvidenceScaleLevel, EvidenceScaleLevel | null> = { domain: 'field', field: 'subfield', subfield: 'topic', topic: 'tag', tag: null }

export interface NodeChildRowView {
  /** 节点 id：外部树上的拿去 `getNodeMap(level, external_id)`，站内标签拿去 `getTagMap` */
  id: string
  external_id: string
  level: EvidenceScaleLevel
  label: string
  /** 外部树：全库篇数；站内标签：带这个标签的站内文章数；不知道为 null */
  count: number | null
  count_text: string | null
  /** 相对这一层最大的那个，∈ [0, 1]：只给横条长度比大小——一篇可以同时在几个子节点下，**不是**占比；没有篇数为 null */
  size: number | null
}

export interface NodeChildrenView {
  /** 往里一层是什么（「子领域」「标签」…） */
  level_text: string
  /** 「再细分一层：子领域（12 个）」 */
  title: string
  rows: NodeChildRowView[]
  /** 只列出了一部分 / 这次没取到 / 往里没有（各一句）；正常为 null */
  notice: string | null
  caveats: CaveatView[]
}

/**
 * 往里一层 → 一行一个子节点（按篇数从多到少，与服务端同序）。服务端没下发（旧服务端、没接、标签级）⇒ null。
 * 一篇作品可以同时挂在几个子节点下：各项相加会超过本节点的篇数，所以只给相对长度、不给占比（图注 `multi_label`）。
 */
export function presentNodeChildren(map: EvidenceMapData, opts: PresentOptions = {}): NodeChildrenView | null {
  if (map.children === undefined) return null
  const c = context(opts)
  const childLevel = CHILD_SCALE[map.level] ?? 'tag'
  const list = map.children ?? []
  const max = Math.max(0, ...list.map((x) => x.works_count ?? 0))
  const rows: NodeChildRowView[] = list.map((x) => ({
    id: x.id,
    external_id: x.external_id,
    level: x.level,
    label: x.display_name,
    count: x.works_count,
    count_text: x.works_count === null ? null
      : formatMessage(x.level === 'tag' ? c.m.text.onsite_count : c.m.text.node_works, { n: c.int(x.works_count) }),
    size: x.works_count === null ? null : max > 0 ? x.works_count / max : 0,
  }))
  const notice = map.children === null ? c.m.text.children_unavailable
    : map.children_partial ? formatMessage(c.m.text.children_partial, { n: c.int(rows.length) })
      : rows.length === 0 ? (childLevel === 'tag' ? c.m.text.children_no_tags : c.m.text.children_none)
        : null
  return {
    level_text: c.m.scale[childLevel],
    title: formatMessage(c.m.text.children_title, { level: c.m.scale[childLevel], n: c.int(rows.length) }),
    rows,
    notice,
    caveats: rows.length > 1 ? caveatViews(['multi_label'], c) : [],
  }
}
