/**
 * OpenAlex 全量计数的**装配**——把十几次 group_by 拼成一份 `EvidenceCountsData`（格子读口的生产端）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 规则全部来自维度注册表（dimensions.ts），这里不另立规矩：
 *   · 每个维度一次 group_by（1 credit）；桶 key 统一取尾段，布尔维归一成 `true` / `false`；
 *   · 分母按维度声明：`works_in_scope` 用总数，`works_with_value` 用桶和（互斥维），另外两种各多查 1 次；
 *     **分母取不到就不出这个维度**——绝不拿总数顶替（全球南方那条就是这么被低估的）；
 *   · 二值维只信「真」桶，「假」＝ 分母 − 真；
 *   · 年份维最近两年标 `provisional`（索引滞后）；
 *   · 证据与缺口图：机构部门 × 年份一次两维 group_by（1 credit），挂在机构部门那组格子上；
 *   · UpSet：机构部门最大的 4 个集合，每个集合 1 credit，得两两包含式交集；
 *   · 任何一次失败只让**那一维**缺席（没有格子 = 没查；与「查过是零」不同），全部失败才回 null。
 * 冷启动一个节点约 17 credit，并发封顶 4（OpenAlex 按秒限流，十几个请求同时在飞会吃 429）。
 *
 * 一次装配分五步，一步一个函数：排任务（`planCounts`）→ 限并发发出去并把结果归位（`runCounts`）→
 * 每个维度算成一组格子（`seriesOf`）、缺口图的交叉表挂上去（`attachCross`）→ 第二轮请求取交集（`fetchOverlap`）→ 拼成读口的形状。
 * 这里只通过客户端的 `groupByWorks` / `countWorks` 取数，自己不出网；单次查询怎么发、怎么验形在 `openalex-group-by.ts`。
 */

import type {
  EvidenceCell, EvidenceChartAvailability, EvidenceCountScope, EvidenceCountSeries, EvidenceCountsData, EvidenceDenominatorKind,
  EvidenceDimensionId, EvidenceOverlap,
} from './types'
import { EVIDENCE_DIMENSION_IDS } from './types'
import { DENOMINATOR_FILTERS, EGM_PAIR, EVIDENCE_DIMENSIONS, OVERLAP_DIMENSION, OVERLAP_TOP_SETS, bucketKey, scopeFilter } from './dimensions'
import type { EvidenceDimensionSpec } from './dimensions'
import { chartAvailability } from './charts'
import type { OpenAlexClient } from './openalex-client'
import { OPENALEX_PROVENANCE } from './openalex-meta'
import type { OpenAlexCountResult, OpenAlexGroup, OpenAlexNodeLevel } from './openalex-types'

/** 年份维里算「暂定」的年数（含今年）。 */
export const PROVISIONAL_YEARS = 2
const CONCURRENCY = 4

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

const normKey = (raw: string, boolean: boolean): string => {
  const k = bucketKey(raw)
  if (!boolean) return k
  if (k === '1' || k === 'true') return 'true'
  if (k === '0' || k === 'false') return 'false'
  return k
}
const isUnknownKey = (k: string) => k === 'unknown' || k === 'null' || k === ''

export interface FetchCountsOptions {
  display_name?: string | undefined
  now?: Date | undefined
}

/** 要发的一次查询：一个维度的分组、缺口图的两维分组、一种另查的分母、另一种口径下的总数。 */
type Job =
  | { t: 'dim'; id: EvidenceDimensionId }
  | { t: 'egm' }
  | { t: 'denom'; kind: EvidenceDenominatorKind }
  | { t: 'other' }

/** 排好的任务：这个节点这个口径的过滤串、另一种口径的过滤串（只用来取总数，拼不出就不查）、要出的维度、要发的查询。 */
interface CountsPlan { filter: string; otherFilter: string | null; specs: EvidenceDimensionSpec[]; jobs: Job[] }

/** 第一步，排任务：每个维度一次、缺口图一次、每种要另查的分母一次、另一种口径的总数一次。过滤串拼不出（编号形状不对）⇒ null。 */
function planCounts(level: OpenAlexNodeLevel, externalId: string, scope: EvidenceCountScope): CountsPlan | null {
  const filter = scopeFilter(level, externalId, scope)
  if (!filter) return null
  const otherFilter = scopeFilter(level, externalId, scope === 'primary_topic' ? 'topics' : 'primary_topic')
  const specs = EVIDENCE_DIMENSION_IDS.map((id) => EVIDENCE_DIMENSIONS[id])
  const denomKinds = [...new Set(specs.map((s) => s.denominator).filter((k) => DENOMINATOR_FILTERS[k]))] as EvidenceDenominatorKind[]
  const jobs: Job[] = [
    ...specs.map((s) => ({ t: 'dim' as const, id: s.id })),
    { t: 'egm' },
    ...denomKinds.map((kind) => ({ t: 'denom' as const, kind })),
    ...(otherFilter ? [{ t: 'other' as const }] : []),
  ]
  return { filter, otherFilter, specs, jobs }
}

/** 第一轮查询取回来的东西，按任务归好位；哪一样没取到就缺着（Map 里没有、或是 null）。 */
interface CountsFetched {
  byDim: Map<EvidenceDimensionId, OpenAlexCountResult>
  denoms: Map<EvidenceDenominatorKind, { total: number; credits: number; query: string }>
  egm: OpenAlexCountResult | null
  otherTotal: number | null
}

/** 第二步，限并发把排好的查询发出去，结果按任务归位。任何一次失败只缺那一样。 */
async function runCounts(client: OpenAlexClient, { filter, otherFilter, jobs }: CountsPlan): Promise<CountsFetched> {
  const results = await mapLimit(jobs, CONCURRENCY, async (j) => {
    if (j.t === 'dim') return client.groupByWorks(filter, EVIDENCE_DIMENSIONS[j.id].groupBy)
    if (j.t === 'egm') return client.groupByWorks(filter, `${EVIDENCE_DIMENSIONS[EGM_PAIR.rows].groupBy},${EVIDENCE_DIMENSIONS[EGM_PAIR.cols].groupBy}`)
    if (j.t === 'denom') return client.countWorks(`${filter},${DENOMINATOR_FILTERS[j.kind]}`)
    return client.countWorks(otherFilter!)
  })
  const got: CountsFetched = { byDim: new Map(), denoms: new Map(), egm: null, otherTotal: null }
  jobs.forEach((j, i) => {
    const r = results[i]
    if (!r) return
    if (j.t === 'dim') got.byDim.set(j.id, r as OpenAlexCountResult)
    else if (j.t === 'egm') got.egm = r as OpenAlexCountResult
    else if (j.t === 'denom') got.denoms.set(j.kind, r)
    else got.otherTotal = r.total
  })
  return got
}

/** 年份格子：从 `firstProvisional` 那年起标「暂定」（索引滞后）。 */
const yearCell = (firstProvisional: number, key: string, label: string, count: number): EvidenceCell => {
  const y = Number(key)
  return Number.isInteger(y) && y >= firstProvisional ? { key, label, count, provisional: true } : { key, label, count }
}

/**
 * 第三步，一个维度的分组结果 → 读口的一组格子：桶 key 归一、去掉未知桶、按维度声明取分母、二值维只信「真」、排好序。
 * 分母要另查而没查到 ⇒ null（这一维缺席）。
 */
function seriesOf(
  spec: EvidenceDimensionSpec, r: OpenAlexCountResult, denoms: CountsFetched['denoms'], firstProvisional: number,
): EvidenceCountSeries | null {
  let cells: EvidenceCell[] = r.groups
    .map((g) => ({ key: normKey(g.key, !!spec.boolean), label: g.label, count: g.count }))
    .filter((c) => !isUnknownKey(c.key))
  let credits = r.credits
  let denominatorValue: number
  if (spec.denominator === 'works_in_scope') denominatorValue = r.total
  else if (spec.denominator === 'works_with_value') denominatorValue = spec.partition ? cells.reduce((a, c) => a + c.count, 0) : r.total
  else {
    const d = denoms.get(spec.denominator)
    if (!d) return null // 诚实分母取不到 ⇒ 这一维缺席，绝不拿总数顶替
    denominatorValue = d.total
    credits += d.credits
  }
  if (spec.binaryTrueOnly) {
    const t = cells.find((c) => c.key === 'true')
    const trueCount = t?.count ?? 0
    cells = [
      { key: 'true', label: t?.label ?? 'true', count: trueCount },
      { key: 'false', label: 'false', count: Math.max(0, denominatorValue - trueCount) },
    ]
  }
  if (spec.id === 'publication_year') {
    cells = cells.map((c) => yearCell(firstProvisional, c.key, c.label, c.count)).sort((a, b) => Number(a.key) - Number(b.key))
  } else if (spec.boolean) {
    // 布尔维固定「真」在前：换个节点桶序不变，前端的颜色映射才稳定
    const rank = (k: string) => (k === 'true' ? 0 : k === 'false' ? 1 : 2)
    cells.sort((a, b) => rank(a.key) - rank(b.key))
  } else {
    cells.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
  }
  return {
    dimension: spec.id,
    cells,
    denominator: { kind: spec.denominator, value: denominatorValue },
    partition: spec.partition,
    unknown: spec.partition ? Math.max(0, r.total - denominatorValue) : null,
    provenance: { ...OPENALEX_PROVENANCE, query: r.query, retrieved_at: r.retrieved_at, credits },
    caveats: [...spec.caveats],
  }
}

/** 证据与缺口图：两维分组的交叉表挂在行维（机构部门）那组格子上，花掉的 credit 记进它的出处。 */
function attachCross(rowSeries: EvidenceCountSeries, egm: OpenAlexCountResult, firstProvisional: number): void {
  const byRow = new Map<string, OpenAlexGroup>(egm.groups.map((g) => [normKey(g.key, false), g]))
  rowSeries.by = EGM_PAIR.cols
  rowSeries.cross = rowSeries.cells.map((row) => (byRow.get(row.key)?.sub ?? [])
    .map((g) => yearCell(firstProvisional, normKey(g.key, false), g.label, g.count))
    .filter((c) => !isUnknownKey(c.key))
    .sort((a, b) => Number(a.key) - Number(b.key)))
  rowSeries.provenance = { ...rowSeries.provenance, credits: rowSeries.provenance.credits + egm.credits }
}

/**
 * 第四步，UpSet：机构部门最大的几个集合的两两包含式交集。这是第二轮请求（每个集合 1 credit），要先有那一维的格子才知道查谁。
 * 集合不足两个、或任何一个集合没查成 ⇒ null（不出半张交集图）。
 */
async function fetchOverlap(client: OpenAlexClient, filter: string, series: readonly EvidenceCountSeries[]): Promise<EvidenceOverlap | null> {
  const overlapSeries = series.find((s) => s.dimension === OVERLAP_DIMENSION)
  if (!overlapSeries || overlapSeries.cells.length < 2) return null // UpSet 至少要两个集合才有交集可言
  const sets = overlapSeries.cells.slice(0, OVERLAP_TOP_SETS)
  const groupBy = EVIDENCE_DIMENSIONS[OVERLAP_DIMENSION].groupBy
  const per = await mapLimit(sets, CONCURRENCY, (s) =>
    /^[a-z_-]+$/.test(s.key) ? client.groupByWorks(`${filter},${groupBy}:${s.key}`, groupBy) : Promise.resolve(null))
  if (!per.every((r) => r)) return null
  const keys = new Set(sets.map((s) => s.key))
  const pairs: EvidenceOverlap['pairs'] = []
  const seen = new Set<string>()
  sets.forEach((a, i) => {
    for (const g of per[i]!.groups) {
      const b = normKey(g.key, false)
      if (b === a.key || !keys.has(b)) continue
      const id = [a.key, b].sort().join('\u0000')
      if (seen.has(id)) continue
      seen.add(id)
      pairs.push({ a: a.key, b, count: g.count })
    }
  })
  return {
    dimension: OVERLAP_DIMENSION,
    sets,
    pairs,
    provenance: {
      ...OPENALEX_PROVENANCE,
      query: `${per[0]!.query} (+${sets.length - 1})`,
      retrieved_at: per[0]!.retrieved_at,
      credits: per.reduce((a, r) => a + r!.credits, 0),
    },
  }
}

/**
 * 一个节点在一种口径下的全量计数。过滤串拼不出、或一个维度都没取到 ⇒ null（没问成，不是「零篇」）；
 * 个别维度没取到只缺那一维。
 */
export async function fetchEvidenceCounts(
  client: OpenAlexClient, level: OpenAlexNodeLevel, externalId: string, scope: EvidenceCountScope, opts: FetchCountsOptions = {},
): Promise<EvidenceCountsData | null> {
  const plan = planCounts(level, externalId, scope)
  if (!plan) return null
  const now = opts.now ?? new Date()
  const firstProvisional = now.getUTCFullYear() - (PROVISIONAL_YEARS - 1)
  const got = await runCounts(client, plan)
  const anyDim = got.byDim.values().next().value as OpenAlexCountResult | undefined
  if (!anyDim) return null
  const total = anyDim.total

  const series: EvidenceCountSeries[] = []
  for (const spec of plan.specs) {
    const r = got.byDim.get(spec.id)
    const one = r ? seriesOf(spec, r, got.denoms, firstProvisional) : null
    if (one) series.push(one)
  }
  const rowSeries = series.find((s) => s.dimension === EGM_PAIR.rows)
  if (got.egm && rowSeries) attachCross(rowSeries, got.egm, firstProvisional)
  const overlap = await fetchOverlap(client, plan.filter, series)

  const hasCross = !!rowSeries?.cross
  const availability = Object.fromEntries(EVIDENCE_DIMENSION_IDS.map((id) => [id, chartAvailability({
    dimension: id, series: series.find((s) => s.dimension === id), overlap, hasCross,
  })])) as Record<EvidenceDimensionId, EvidenceChartAvailability[]>

  return {
    node: { id: `openalex:${externalId}`, level, display_name: opts.display_name ?? externalId },
    scope,
    total,
    other_scope_total: got.otherTotal,
    series,
    overlap,
    availability,
  }
}
