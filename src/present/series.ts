/**
 * 格子与计数读口：一组格子变成可以直接画的行，外部与站内两层计数各自装成一页。
 * 百分比只用格子声明的分母算；分母太小时只给计数。
 */
import type {
  EvidenceSampleGate, EvidenceCaveat, EvidenceCountSeries, EvidenceCountsData, EvidenceDimensionId, EvidenceOnsiteCounts,
  OnsiteDimensionId,
} from '../types'
import { EVIDENCE_DIMENSIONS } from '../dimensions'
import { ONSITE_DIMENSIONS } from '../onsite'
import type { Interval, ShareReliability } from '../stats'
import { shareReliability, wilsonInterval } from '../stats'
import { formatMessage } from '../messages'
import type { PresentOptions, Ctx, CaveatView } from './context'
import { context, isoDate, displayName, caveatViews } from './context'
import type { ChartMenuItem } from './view'
import { presentChartMenu } from './view'
import type { TagGraphView } from './tag-graph'
import { presentTagGraph } from './tag-graph'

export interface SeriesRowView {
  key: string
  label: string
  count: number
  count_text: string
  /** 占分母的比例；分母 < 30 或分母为 0 时为 null（只印计数） */
  share: number | null
  share_text: string | null
  /** Wilson 95% 区间（与 share 同时有无） */
  ci: Interval | null
  reliability: ShareReliability
  /** 暂定值（最近 1–2 年）：画虚线 / 空心 */
  provisional: boolean
}

export interface SeriesView {
  dimension: string
  /** 第二维（缺口图的列） */
  by: string | null
  layer: 'external' | 'onsite'
  title: string
  partition: boolean
  /** 多标签维：桶和会超过分母 ⇒ 前端**禁止**饼图与 100% 堆叠 */
  sum_exceeds_denominator: boolean
  rows: SeriesRowView[]
  /** 两维交叉（行与 rows 同序），标签已解析；只有计数 */
  cross: Array<Array<{ key: string; label: string; count: number }>> | null
  /** 每一行里没落进任何列的（站内缺口图＝没申报研究设计的） */
  cross_unassigned: number[] | null
  denominator: { kind: string; value: number; text: string }
  unknown_text: string | null
  multi_label_text: string | null
  caveats: CaveatView[]
  footnote: string
  query_text: string
  /** 接入方样本门（站内层给了 `sampleGates` 的维度才有；原样转交，文案由接入方按自己的门写） */
  sample_gate: EvidenceSampleGate | null
}

function bucketLabel(dim: string, key: string, fallback: string, layer: 'external' | 'onsite', c: Ctx): string {
  const m = c.m
  if (dim === 'study_type') return (m.studyDesign as Record<string, string>)[key] ?? fallback
  if (dim === 'self_reported_claim') return (m.claim as Record<string, string>)[key] ?? fallback
  if (layer === 'onsite') {
    if (dim === 'publication_type') return m.bucket.publication_type?.[key] ?? fallback
    return fallback
  }
  const spec = EVIDENCE_DIMENSIONS[dim as EvidenceDimensionId]
  if (!spec) return fallback
  if (spec.labels === 'dict') return m.bucket[spec.id]?.[key] ?? fallback
  if (spec.labels === 'intl-region') return /^[A-Za-z]{2}$/.test(key) ? displayName(c.locale, 'region', key.toUpperCase()) ?? fallback : fallback
  if (spec.labels === 'intl-language') return /^[A-Za-z]{2,3}$/.test(key) ? displayName(c.locale, 'language', key.toLowerCase()) ?? fallback : fallback
  return fallback
}

/** 一组格子 → 可以直接画的行（百分比只用声明的分母）。 */
export function presentSeries(series: EvidenceCountSeries<string>, opts: PresentOptions & { layer?: 'external' | 'onsite' } = {}): SeriesView {
  const c = context(opts)
  const layer = opts.layer ?? (series.provenance.query.startsWith('onsite:') ? 'onsite' : 'external')
  const denom = series.denominator.value
  const rows: SeriesRowView[] = series.cells.map((cell) => {
    const reliability: ShareReliability = denom > 0 && cell.count <= denom ? shareReliability(cell.count, denom) : 'insufficient_n'
    const ci = reliability !== 'insufficient_n' ? wilsonInterval(cell.count, denom) : null
    const share = ci ? cell.count / denom : null
    return {
      key: cell.key,
      label: bucketLabel(series.dimension, cell.key, cell.label, layer, c),
      count: cell.count,
      count_text: c.int(cell.count),
      share,
      share_text: share === null ? null : c.pct(share),
      ci,
      reliability,
      provisional: !!cell.provisional,
    }
  })
  const registry = layer === 'onsite'
    ? ONSITE_DIMENSIONS[series.dimension as OnsiteDimensionId]?.caveats
    : EVIDENCE_DIMENSIONS[series.dimension as EvidenceDimensionId]?.caveats
  const keys: EvidenceCaveat[] = [...(series.caveats ?? registry ?? [])]
  if (series.cells.some((x) => x.provisional)) keys.push('recent_years_lag')
  if (!series.partition) keys.push('multi_label')
  const by = series.by ?? null
  const cross = series.cross && by
    ? series.cross.map((row) => row.map((x) => ({ key: x.key, label: bucketLabel(by, x.key, x.label, layer, c), count: x.count })))
    : null
  return {
    dimension: series.dimension,
    by,
    layer,
    title: (c.m.dimension as Record<string, string>)[series.dimension] ?? series.dimension,
    partition: series.partition,
    sum_exceeds_denominator: !series.partition,
    rows,
    cross,
    cross_unassigned: cross ? cross.map((row, i) => Math.max(0, series.cells[i].count - row.reduce((a, x) => a + x.count, 0))) : null,
    denominator: { kind: series.denominator.kind, value: denom, text: formatMessage(c.m.denominator[series.denominator.kind], { n: c.int(denom) }) },
    unknown_text: series.unknown ? formatMessage(c.m.text.unknown, { n: c.int(series.unknown) }) : null,
    multi_label_text: series.partition ? null : formatMessage(c.m.text.multi_label_sum, { n: c.int(denom) }),
    caveats: caveatViews(keys, c),
    footnote: formatMessage(c.m.text.footnote, {
      source: series.provenance.source_label, license: series.provenance.license, date: isoDate(series.provenance.retrieved_at),
    }),
    query_text: formatMessage(c.m.text.query, { query: series.provenance.query }),
    sample_gate: series.sample_gate ?? null,
  }
}

// ── 计数读口 ─────────────────────────────────────────────────────────────────

export interface OnsiteCountsView {
  title: string
  total_text: string
  /** 「另有 3 篇站内文章在等审阅」：开了审阅门槛且有在等的才有，否则 null（0.4.0） */
  pending_text: string | null
  series: SeriesView[]
  charts: Record<string, ChartMenuItem[]>
  graph: TagGraphView | null
}

export function presentOnsiteCounts(layer: EvidenceOnsiteCounts, opts: PresentOptions = {}): OnsiteCountsView {
  const c = context(opts)
  return {
    title: layer.scope.display_name,
    total_text: formatMessage(c.m.text.onsite_count, { n: c.int(layer.total) }),
    pending_text: layer.pending ? formatMessage(c.m.text.onsite_pending, { n: c.int(layer.pending) }) : null,
    series: layer.series.map((s) => presentSeries(s, { ...opts, layer: 'onsite' })),
    // 只给下发了格子的维度出菜单（站内层可以只要部分维度；availability 本身覆盖全部维度）
    charts: Object.fromEntries(Object.entries(layer.availability)
      .filter(([dim]) => layer.series.some((s) => s.dimension === dim))
      .map(([dim, a]) => [dim, presentChartMenu(a, opts)])),
    graph: layer.tag_graph ? presentTagGraph(layer.tag_graph, opts) : null,
  }
}

export interface CountsView {
  title: string
  scope_text: string
  other_scope_text: string | null
  series: SeriesView[]
  charts: Record<string, ChartMenuItem[]>
  onsite: OnsiteCountsView | null
}

export function presentCounts(counts: EvidenceCountsData, opts: PresentOptions = {}): CountsView {
  const c = context(opts)
  return {
    title: counts.node.display_name,
    scope_text: formatMessage(counts.scope === 'primary_topic' ? c.m.text.scope_primary : c.m.text.scope_topics, { total: c.int(counts.total) }),
    other_scope_text: counts.other_scope_total === null ? null : formatMessage(c.m.text.scope_other, { n: c.int(counts.other_scope_total) }),
    series: counts.series.map((s) => presentSeries(s, { ...opts, layer: 'external' })),
    charts: Object.fromEntries(Object.entries(counts.availability).map(([dim, a]) => [dim, presentChartMenu(a, opts)])),
    onsite: counts.onsite ? presentOnsiteCounts(counts.onsite, opts) : null,
  }
}
