/**
 * OpenAlex 的两种计数查询：按一维或两维分组计数（`group_by`）、一个过滤条件下的作品数。
 * 只管「发一次计数查询并验形」；十几次查询怎么拼成一份全量计数在 `openalex-counts.ts`。
 * 函数都把传输当参数收，自己不出网。
 */
import { routeOf } from './openalex-meta'
import type { OpenAlexCountResult, OpenAlexGroup, OpenAlexTransport } from './openalex-types'

// ── 全量计数 ────────────────────────────────────────────────────────────────
// 一次 group_by 与「被引最高 25 篇」同样 1 credit，给的却是全量分布——系统的主粒度从此是**格子**。
// 实测要点（2026-09-23 本机真打）：
//   · **group_by 必须带 `per_page=200`**：桶也受 per_page 截断——per_page=1 时只回 1 个桶（全球南方那条恰好只有 2 桶，
//     会让人误以为「没截断」）。200 是上限；年份 172 桶、国家 172 桶、学科 174 桶都放得下。
//   · 两维 `group_by=A,B` 1 credit 回完整交叉表（每行一个 `groups` 子数组），**不截断**；
//     `topics.field.id` / `is_retracted` 进多维是**显式 400、0 credit**（维度注册表的 multiDimOk 据此声明）。
//   · `/topics/{id}` 实体 0 credit（上级三级实体各 1）；列表 / 计数 / group_by 各 1 credit。

const parseGroups = (raw: unknown): OpenAlexGroup[] | null => {
  if (!Array.isArray(raw)) return null
  const out: OpenAlexGroup[] = []
  for (const g of raw) {
    if (!g || typeof g !== 'object') return null
    const r = g as { key?: unknown; key_display_name?: unknown; count?: unknown; groups?: unknown }
    if ((typeof r.key !== 'string' && typeof r.key !== 'boolean' && typeof r.key !== 'number') || (typeof r.key === 'number' && !Number.isFinite(r.key))
      || typeof r.count !== 'number' || !Number.isSafeInteger(r.count) || r.count < 0) return null
    const sub = r.groups === undefined ? undefined : parseGroups(r.groups)
    if (sub === null) return null
    const key = /^-111(?:\.0+)?$/.test(String(r.key)) ? 'unknown' : String(r.key)
    out.push({ key, label: typeof r.key_display_name === 'string' ? r.key_display_name : key, count: r.count, ...(sub ? { sub } : {}) })
  }
  return out
}

/** `filter` 下按 `groupBy`（一维或 `a,b` 两维）分组计数。形状不对 ⇒ null（调用方降级，绝不当成「零」）。 */
export async function groupByWorks({ getJson, log }: OpenAlexTransport, filter: string, groupBy: string): Promise<OpenAlexCountResult | null> {
  const query = `/works?filter=${filter}&group_by=${groupBy}&per_page=200`
  let cursor: string | null = null
  let total: number | null = null
  let credits = 0
  const groups: OpenAlexGroup[] = []
  const seenCursors = new Set<string>()
  const seenKeys = new Set<string>()
  for (let page = 0; page < 20; page++) {
    const out = await getJson(cursor === null ? query : `${query}&cursor=${encodeURIComponent(cursor)}`)
    if (!out) return null
    const j = out.json as { meta?: { count?: unknown; next_cursor?: unknown }; group_by?: unknown }
    const count = j.meta?.count
    const parsed = parseGroups(j.group_by)
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || parsed === null || (total !== null && total !== count)) {
      log('[evidence.openalex] malformed group_by', { route: routeOf(query) })
      return null
    }
    total = count
    credits += out.credits
    for (const group of parsed) {
      if (seenKeys.has(group.key)) return null
      seenKeys.add(group.key)
      groups.push(group)
    }
    const next = j.meta?.next_cursor
    if (next === null || next === undefined) {
      // 满页且没有结束游标时不能证明已完整；拒绝伪造全量分布。
      if (next === undefined && parsed.length >= 200) return null
      return { total, groups, query, credits, retrieved_at: new Date().toISOString() }
    }
    if (typeof next !== 'string' || next.length === 0 || seenCursors.has(next)) return null
    seenCursors.add(next)
    cursor = next
  }
  return null // 有界翻页失败不返回局部分布。

}

/** `filter` 下的作品数（分母另查用；1 credit）。 */
export async function countWorks({ getJson, log }: OpenAlexTransport, filter: string): Promise<Omit<OpenAlexCountResult, 'groups'> | null> {
  const query = `/works?filter=${filter}&per_page=1&select=id`
  const out = await getJson(query)
  if (!out) return null
  const total = (out.json as { meta?: { count?: unknown } }).meta?.count
  // 负数、小数、无穷大当分母会算出没有意义的百分比：当作这次没问成
  if (!Number.isSafeInteger(total) || (total as number) < 0) {
    log('[evidence.openalex] malformed count', { route: routeOf(query) })
    return null
  }
  return { total: total as number, query, credits: out.credits, retrieved_at: new Date().toISOString() }
}
