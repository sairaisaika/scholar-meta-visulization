/**
 * 标签共现图：节点大小、弹簧强度与线宽各用哪个量。
 */
import type { EvidenceTagGraph } from '../types'
import { formatMessage } from '../messages'
import type { PresentOptions, CaveatView } from './context'
import { context, isoDate, caveatViews } from './context'

export interface TagGraphView {
  focus: string | null
  /** size ∈ (0, 1]：按面积与计数成比例（√），前端乘自己的最大半径 */
  nodes: Array<{ key: string; label: string; count: number; size: number; topic_id: string | null }>
  /**
   * strength ∈ (0, 1]：关联强度（lift）相对最大值，给力导向布局当弹簧强度（van Eck & Waltman 2009）；
   * width ∈ (0, 1]：原始共现数相对最大值，给线宽。两个量不要互换。
   */
  edges: Array<{ a: string; b: string; count: number; lift: number; jaccard: number; strength: number; width: number }>
  caption: string[]
  caveats: CaveatView[]
  footnote: string
}

export function presentTagGraph(graph: EvidenceTagGraph, opts: PresentOptions = {}): TagGraphView {
  const c = context(opts)
  const maxCount = Math.max(1, ...graph.nodes.map((n) => n.count))
  const maxLift = Math.max(Number.EPSILON, ...graph.edges.map((e) => e.lift))
  const maxEdge = Math.max(1, ...graph.edges.map((e) => e.count))
  const caption = [formatMessage(c.m.text.graph_threshold, { min: graph.min_support, records: c.int(graph.records) })]
  if (graph.collapsed.tags > 0 || graph.collapsed.edges > 0) {
    caption.push(formatMessage(c.m.text.graph_collapsed, { tags: c.int(graph.collapsed.tags), edges: c.int(graph.collapsed.edges) }))
  }
  if (graph.pending) caption.push(formatMessage(c.m.text.onsite_pending, { n: c.int(graph.pending) }))
  return {
    focus: graph.focus,
    nodes: graph.nodes.map((n) => ({ ...n, size: Math.sqrt(n.count / maxCount) })),
    edges: graph.edges.map((e) => ({ ...e, strength: e.lift / maxLift, width: e.count / maxEdge })),
    caption,
    caveats: caveatViews(graph.caveats, c),
    footnote: formatMessage(c.m.text.footnote, {
      source: graph.provenance.source_label, license: graph.provenance.license, date: isoDate(graph.provenance.retrieved_at),
    }),
  }
}
