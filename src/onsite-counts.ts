/**
 * 站内记录怎么数、标签与记录之间怎么连（纯函数、零 IO）：维度注册表、一维格子、证据与缺口图、标签共现图、记录之间的边、整层组装。
 * 只收已经验过形的 `EvidenceRecord`，不管文章怎么进来（onsite-intake.ts）。对外经 onsite.ts 转出。
 *
 *   每组格子自带分母口径、是否互斥、图注限定（`onsite_self_selected`：站内文章是作者自选的，不代表领域全貌）。
 *
 * 共现图的量：支持度（原始共现数）、Jaccard（Jaccard 1912）、lift（观察 / 独立期望，Brin et al. 1997）；
 * 布局建议用关联强度而不是 Jaccard / 余弦（van Eck & Waltman 2009, *JASIST* 60(8):1635–1651）。
 */
import type {
  EvidenceCaveat, EvidenceChartAvailability, EvidenceCitationPurpose, EvidenceCountProvenance, EvidenceCountSeries, EvidenceDenominatorKind,
  EvidenceEdge, EvidenceOnsiteCounts, EvidenceRecord, EvidenceSampleGate, EvidenceTagEdge, EvidenceTagGraph, EvidenceTagNode, OnsiteDimensionId,
} from './types'
import { EVIDENCE_STUDY_DESIGNS, ONSITE_DIMENSION_IDS } from './types'
import { groupTags, normalizeTag, recordTagKeys } from './tags'
import { chartAvailabilityFor, chartShapeOf, type ChartShape } from './charts'
import { normalizeDoi } from './doi'
import { smallCorpusCaveat } from './small-corpus'
import { ONSITE_DEFAULT_LABEL, ONSITE_DEFAULT_LICENSE, ONSITE_MAX_TAGS } from './onsite-article'

// ── 站内维度注册表 ─────────────────────────────────────────────────────────────

export interface OnsiteDimensionSpec {
  id: OnsiteDimensionId
  partition: boolean
  denominator: EvidenceDenominatorKind
  caveats: readonly EvidenceCaveat[]
  /** 桶名怎么来：`dict` 前端按 key 查词典 · `tag` 标签别名组的显示名 · `source` 原值 */
  labels: 'dict' | 'tag' | 'source'
  /** 从一条记录取桶键；互斥维回 [键] 或 null（没有值），多标签维回数组 */
  keys: (r: EvidenceRecord) => string[] | null
}

export const ONSITE_DIMENSIONS: Record<OnsiteDimensionId, OnsiteDimensionSpec> = {
  publication_year: {
    id: 'publication_year', partition: true, denominator: 'works_with_value', caveats: ['onsite_self_selected'], labels: 'source',
    keys: (r) => (r.year != null ? [String(r.year)] : null),
  },
  publication_type: {
    id: 'publication_type', partition: true, denominator: 'works_with_value', caveats: ['onsite_self_selected', 'not_study_design'], labels: 'dict',
    keys: (r) => (r.publication_type ? [r.publication_type] : null),
  },
  study_type: {
    id: 'study_type', partition: true, denominator: 'works_with_value', caveats: ['onsite_self_selected', 'self_reported'], labels: 'dict',
    keys: (r) => (r.study_type ? [r.study_type] : null),
  },
  tag: {
    id: 'tag', partition: false, denominator: 'works_in_scope', caveats: ['onsite_self_selected', 'multi_label', 'cooccurrence_not_citation'], labels: 'tag',
    keys: (r) => recordTagKeys(r),
  },
  self_reported_claim: {
    id: 'self_reported_claim', partition: true, denominator: 'works_with_value',
    caveats: ['onsite_self_selected', 'self_reported', 'positive_rate_not_efficacy'], labels: 'dict',
    keys: (r) => (r.self_reported_claim ? [r.self_reported_claim] : null),
  },
}

/** 站内的证据与缺口图：行＝标签，列＝研究设计（「哪些话题有哪些设计的研究，哪里是空白」，Snilstveit et al. 2016）。 */
export const ONSITE_EGM_PAIR = { rows: 'tag', cols: 'study_type' } as const satisfies { rows: OnsiteDimensionId; cols: OnsiteDimensionId }

export interface OnsiteCountOptions {
  /** 不计入的标签键（焦点标签自己：否则它恒等于总数，是筛选的产物不是发现） */
  excludeKeys?: readonly string[] | undefined
  source_label?: string | undefined
  license?: string | undefined
  retrieved_at?: string | undefined
}

const onsiteProvenance = (query: string, o: OnsiteCountOptions): EvidenceCountProvenance => ({
  source_label: o.source_label ?? ONSITE_DEFAULT_LABEL,
  license: o.license ?? ONSITE_DEFAULT_LICENSE,
  query,
  retrieved_at: o.retrieved_at ?? new Date().toISOString(),
  credits: 0,
})

/** 按一个站内维度数格子。`count = 0` 的桶不出现（站内维度没有「查过是零」的固定桶）。 */
export function countOnsite(
  records: readonly EvidenceRecord[], dimension: OnsiteDimensionId, opts: OnsiteCountOptions = {},
): EvidenceCountSeries<OnsiteDimensionId> {
  const spec = ONSITE_DIMENSIONS[dimension]
  const exclude = new Set(opts.excludeKeys ?? [])
  const counts = new Map<string, number>()
  let unknown = 0
  for (const r of records) {
    const keys = spec.keys(r)
    if (keys === null) { unknown++; continue }
    for (const k of new Set(keys)) if (!exclude.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const labels = spec.labels === 'tag' ? new Map(groupTags(records).map((g) => [g.key, g.label])) : null
  const cells = [...counts.entries()].map(([key, count]) => ({ key, label: labels?.get(key) ?? key, count }))
  if (dimension === 'publication_year') cells.sort((a, b) => Number(a.key) - Number(b.key))
  else cells.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
  const withValue = records.length - unknown
  return {
    dimension,
    cells,
    denominator: spec.partition ? { kind: spec.denominator, value: withValue } : { kind: spec.denominator, value: records.length },
    partition: spec.partition,
    unknown: spec.partition ? unknown : null,
    provenance: onsiteProvenance(`onsite:group_by=${dimension}`, opts),
    caveats: [...spec.caveats, ...smallCorpusCaveat(records.length)],
  }
}

/**
 * 站内证据与缺口图：标签（行，取前 `topRows` 个）× 研究设计（列）。
 * 行的 `count` 是带这个标签的全部记录；`cross` 只数申报了设计的——两者之差就是「没申报设计」的，前端照实画出来。
 */
export function crossOnsite(records: readonly EvidenceRecord[], opts: OnsiteCountOptions & { topRows?: number } = {}): EvidenceCountSeries<OnsiteDimensionId> {
  const rows = countOnsite(records, 'tag', opts)
  const top = rows.cells.slice(0, opts.topRows ?? 12)
  // 每条记录的标签键只算一次（行 × 记录的循环里反复归一会很贵）
  const designed = records.filter((r) => r.study_type).map((r) => ({ design: r.study_type!, keys: new Set(recordTagKeys(r)) }))
  const cross = top.map((row) => {
    const byDesign = new Map<string, number>()
    for (const r of designed) {
      if (!r.keys.has(row.key)) continue
      byDesign.set(r.design, (byDesign.get(r.design) ?? 0) + 1)
    }
    return EVIDENCE_STUDY_DESIGNS.filter((d) => byDesign.has(d)).map((d) => ({ key: d, label: d, count: byDesign.get(d)! }))
  })
  return {
    ...rows,
    by: 'study_type',
    cells: top,
    cross,
    provenance: onsiteProvenance('onsite:group_by=tag,study_type', opts),
    caveats: ['onsite_self_selected', 'self_reported', 'multi_label', ...smallCorpusCaveat(records.length)],
  }
}

// ── 标签共现图 ─────────────────────────────────────────────────────────────────

export interface TagGraphOptions extends OnsiteCountOptions {
  /** 支持度门槛（标签与边都要 ≥ 它）；缺省 2——只出现过一次的共现是噪声 */
  minSupport?: number
  /** 最多画几个标签 */
  maxNodes?: number
  /** 以这个标签键为中心画邻域图（只看带它的记录）；缺省画全站 */
  focus?: string | null
  /** 每条记录最多取几个标签参与配对（防止一条记录几百个标签把图撑爆） */
  maxTagsPerRecord?: number
}

export const TAG_GRAPH_DEFAULTS = { minSupport: 2, maxNodes: 60, maxTagsPerRecord: ONSITE_MAX_TAGS } as const

/** 站内标签共现图：节点＝标签（别名组），边＝两个标签同时出现在几篇文章上。折叠了多少如实回报。 */
export function buildTagGraph(records: readonly EvidenceRecord[], opts: TagGraphOptions = {}): EvidenceTagGraph {
  const minSupport = Math.max(1, Math.floor(opts.minSupport ?? TAG_GRAPH_DEFAULTS.minSupport))
  const maxNodes = Math.max(1, Math.floor(opts.maxNodes ?? TAG_GRAPH_DEFAULTS.maxNodes))
  const perRecord = Math.max(2, Math.floor(opts.maxTagsPerRecord ?? TAG_GRAPH_DEFAULTS.maxTagsPerRecord))
  const focus = opts.focus ? normalizeTag(opts.focus) : null
  const pool = focus ? records.filter((r) => recordTagKeys(r).includes(focus)) : records
  const n = pool.length

  const count = new Map<string, number>()
  const pair = new Map<string, number>()
  for (const r of pool) {
    const keys = recordTagKeys(r).slice(0, perRecord)
    if (focus && !keys.includes(focus)) keys[keys.length - 1] = focus
    for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1)
    const sorted = [...keys].sort()
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        const id = `${sorted[i]}\u0000${sorted[j]}`
        pair.set(id, (pair.get(id) ?? 0) + 1)
      }
    }
  }
  const labels = new Map(groupTags(pool).map((g) => [g.key, g.label]))
  const eligible = [...count.entries()]
    .filter(([k, c]) => c >= minSupport || k === focus)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
  let kept = eligible.slice(0, maxNodes)
  if (focus && !kept.some(([k]) => k === focus) && count.has(focus)) kept = [[focus, count.get(focus)!], ...kept.slice(0, maxNodes - 1)]
  const keptSet = new Set(kept.map(([k]) => k))
  const nodes: EvidenceTagNode[] = kept.map(([key, c]) => ({ key, label: labels.get(key) ?? key, count: c, topic_id: null }))

  const edges: EvidenceTagEdge[] = []
  for (const [id, c] of pair) {
    if (c < minSupport) continue
    const [a, b] = id.split('\u0000')
    if (!keptSet.has(a) || !keptSet.has(b)) continue
    const ca = count.get(a)!
    const cb = count.get(b)!
    edges.push({ a, b, count: c, jaccard: c / (ca + cb - c), lift: (c * n) / (ca * cb) })
  }
  edges.sort((x, y) => y.count - x.count || y.lift - x.lift || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.b < y.b ? -1 : 1))

  return {
    focus,
    nodes,
    edges,
    min_support: minSupport,
    collapsed: { tags: count.size - nodes.length, edges: pair.size - edges.length },
    records: n,
    caveats: ['onsite_self_selected', 'cooccurrence_not_citation', ...smallCorpusCaveat(n)],
    provenance: onsiteProvenance(`onsite:tag_cooccurrence?min_support=${minSupport}${focus ? '&focus=' + encodeURIComponent(focus) : ''}`, opts),
  }
}

// ── 记录之间的边（EvidenceEdge 的生产端）──────────────────────────────────────────────

export interface RecordEdgeOptions {
  /** 不算进「同标签」的标签键（焦点标签：人人都有，连出来是一张没有信息的完全图） */
  focusKeys?: readonly string[]
  /** 两篇站内文章至少共有几个（焦点以外的）标签才连同标签边；缺省 1 */
  minSharedTags?: number
  /** 同标签边最多几条（按共有标签数从多到少取）；引用边不设上限。缺省 200 */
  maxSharedTagEdges?: number
  /** 申报过的引用用途：记录 id → 归一化 DOI → 用途（`intakeArticles` 的 `purposes`；0.5.0）。连上的引用边带上它 */
  purposes?: ReadonlyMap<string, ReadonlyMap<string, EvidenceCitationPurpose>>
}

/**
 * 这批记录之间的边：
 *   · `cites`：站内文章在参考文献里申报的 DOI，对上了这批记录里另一条记录的 DOI（站内文章或外部示例都算）；
 *     外部记录自带的 `cites`（0.4.0 起，外部源的引用列表）指向这批里的记录时也连；
 *   · `shares_tag`：两篇站内文章除焦点标签外还共有标签——是**共现**，不是引用、不是合作（图注 `cooccurrence_not_citation`）。
 * `references` 是 intake 给出的「记录 id → 归一化 DOI 列表」。边按确定的次序输出，同一对只出一条。
 * 引用边的 `purpose` 只来自申报（`opts.purposes`）：外部源给的引用列表不带用途，引擎也不从文字里猜。
 */
export function buildRecordEdges(
  records: readonly EvidenceRecord[], references: ReadonlyMap<string, readonly string[]>, opts: RecordEdgeOptions = {},
): EvidenceEdge[] {
  const byDoi = new Map<string, string[]>()
  for (const r of records) {
    const d = normalizeDoi(r.doi)
    if (!d) continue
    const list = byDoi.get(d) ?? []
    list.push(r.id)
    byDoi.set(d, list)
  }
  const edges: EvidenceEdge[] = []
  const seen = new Set<string>()
  const ids = new Set(records.map((r) => r.id))
  const cite = (from: string, to: string, purpose?: EvidenceCitationPurpose) => {
    const id = `${from}\u0000${to}\u0000cites`
    if (to === from || seen.has(id)) return
    seen.add(id)
    edges.push(purpose
      ? { from, to, kind: 'cites', purpose: { functions: [...purpose.functions], declared_by: purpose.declared_by } }
      : { from, to, kind: 'cites' })
  }
  for (const r of records) {
    const declared = opts.purposes?.get(r.id)
    for (const d of references.get(r.id) ?? []) for (const to of byDoi.get(d) ?? []) cite(r.id, to, declared?.get(d))
    for (const to of r.cites ?? []) if (ids.has(to)) cite(r.id, to)
  }
  const focus = new Set(opts.focusKeys ?? [])
  const minShared = Math.max(1, opts.minSharedTags ?? 1)
  const onsite = records
    .filter((r) => r.source === 'onsite')
    .map((r) => ({ id: r.id, keys: new Set(recordTagKeys(r).filter((k) => !focus.has(k))) }))
    .filter((r) => r.keys.size > 0)
  const shared: Array<{ a: string; b: string; n: number }> = []
  for (let i = 0; i < onsite.length; i++) {
    for (let j = i + 1; j < onsite.length; j++) {
      let n = 0
      for (const k of onsite[i].keys) if (onsite[j].keys.has(k)) n++
      if (n >= minShared) {
        const [a, b] = onsite[i].id < onsite[j].id ? [onsite[i].id, onsite[j].id] : [onsite[j].id, onsite[i].id]
        shared.push({ a, b, n })
      }
    }
  }
  shared.sort((x, y) => y.n - x.n || (x.a < y.a ? -1 : x.a > y.a ? 1 : x.b < y.b ? -1 : 1))
  for (const e of shared.slice(0, Math.max(0, opts.maxSharedTagEdges ?? 200))) edges.push({ from: e.a, to: e.b, kind: 'shares_tag' })
  return edges
}

// ── 站内层（给一个标签或一个主题下的标签组装全部站内格子）─────────────────────────────

/** 这一维有值的记录数（多值维：除去不计入的键后至少还有一个值）。接入方样本门数的就是它。 */
export function onsiteValueCount(records: readonly EvidenceRecord[], dimension: OnsiteDimensionId, excludeKeys: readonly string[] = []): number {
  const spec = ONSITE_DIMENSIONS[dimension]
  const exclude = new Set(excludeKeys)
  let n = 0
  for (const r of records) {
    const keys = spec.keys(r)
    if (keys !== null && keys.some((k) => !exclude.has(k))) n++
  }
  return n
}

/**
 * 一个标签（或一个主题）的整层站内格子。
 * - `dimensions`：只下发这几维的格子（缺省＝全部站内维度）。`availability` 仍覆盖全部维度——判据照真实计数算，契约形状不变；
 * - `sampleGates`：接入方自己的产品样本门，某一维有值的篇数不到 N ⇒ 这一维按 `sampleOk: false` 判图，并在格子上回显 `sample_gate`。
 *   引擎的比例门槛（`MIN_ONSITE_FOR_SHARE_CHARTS`，方法学门槛）照常生效、与它叠加，不做成设置。
 */
export function countOnsiteLayer(records: readonly EvidenceRecord[], input: {
  scope: EvidenceOnsiteCounts['scope']
  graph?: TagGraphOptions | false
  dimensions?: readonly OnsiteDimensionId[] | undefined
  sampleGates?: Partial<Record<OnsiteDimensionId, number>> | undefined
} & OnsiteCountOptions): EvidenceOnsiteCounts {
  const base: OnsiteCountOptions = {
    source_label: input.source_label, license: input.license, retrieved_at: input.retrieved_at ?? new Date().toISOString(),
  }
  const exclude = input.excludeKeys ?? (input.scope.level === 'tag' ? input.scope.tag_keys : [])
  const all = ONSITE_DIMENSION_IDS.map((d) =>
    d === 'tag' ? crossOnsite(records, { ...base, excludeKeys: exclude }) : countOnsite(records, d, base))
  const gate = (d: OnsiteDimensionId): EvidenceSampleGate | null => {
    const min = input.sampleGates?.[d]
    if (typeof min !== 'number' || !Number.isFinite(min)) return null
    const n = onsiteValueCount(records, d, d === 'tag' ? exclude : [])
    return { min, n, ok: n >= min }
  }
  const gates = new Map(ONSITE_DIMENSION_IDS.map((d) => [d, gate(d)] as const))
  const availability = Object.fromEntries(all.map((s) => {
    const shape: ChartShape = {
      ...chartShapeOf({ dimension: s.dimension, series: s, overlap: null, hasCross: !!s.cross, egmPair: ONSITE_EGM_PAIR, records }),
      onsite_n: records.length,
    }
    const g = gates.get(s.dimension)
    if (g) shape.sampleOk = g.ok
    return [s.dimension, chartAvailabilityFor(shape)]
  })) as Record<OnsiteDimensionId, EvidenceChartAvailability[]>
  const wanted = new Set<OnsiteDimensionId>(input.dimensions ?? ONSITE_DIMENSION_IDS)
  const series = all.filter((s) => wanted.has(s.dimension)).map((s) => {
    const g = gates.get(s.dimension)
    return g ? { ...s, sample_gate: g } : s
  })
  const tag_graph = input.graph === false ? null : buildTagGraph(records, {
    ...base, ...(input.graph ?? {}), focus: input.scope.level === 'tag' ? input.scope.tag_keys[0] ?? null : null,
  })
  return { scope: input.scope, total: records.length, series, availability, tag_graph }
}

/** 注册表与契约值域同源。 */
export function onsiteDimensionsMatchContract(): boolean {
  return JSON.stringify(Object.keys(ONSITE_DIMENSIONS).sort()) === JSON.stringify([...ONSITE_DIMENSION_IDS].sort())
}
