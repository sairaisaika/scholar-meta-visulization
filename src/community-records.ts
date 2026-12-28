/**
 * 社区记录的两条共用规则（内部模块，不从任何入口导出）：服务层 `tags_and_records` 与 `mergeCommunityRecords` 都走这里，
 * 所以「社区作品怎样变成记录」「同一篇怎样去重」只有一份。
 */
import type { EvidenceRecord } from './types'
import { intakeArticles } from './onsite'
import { recordTagKeys } from './tags'
import { normalizeDoi } from './doi'

/** 一个编号 → 去重用的键：`openalex:w…`（小写）或 `doi:<归一后的 DOI>`；别的写法（`pmid:…` 等，外部示例里没有对应的字段）不参与。 */
function sameWorkKey(id: unknown): string | null {
  if (typeof id !== 'string') return null
  const s = id.trim()
  if (/^openalex:w\d+$/i.test(s)) return s.toLowerCase()
  if (/^doi:/i.test(s)) { const d = normalizeDoi(s.slice(4)); return d ? `doi:${d}` : null }
  return null
}

/**
 * 社区作品行（站内文章端口同形）→ 记录。验形与站内文章同一套（`intakeArticles`），来源记为 community。
 * `tagKeys` 给了就只留带这些标签键的（服务层：端口可以是任何实现）；null ⇒ 不再过滤（调用方已按导出里的 tag_key 挑过）。
 * `aliases`：行里可以带一个 `aliases` 数组（同一篇的其他编号，如 `openalex:W…`、`doi:…`）；这里只收**变成了记录**的那些行的，
 * 交给 `dropExternalDuplicates` 认同一篇——没通过验形或被标签筛掉的行，不许让外部示例少一篇。
 */
export function communityRecordsFromRows(
  rows: readonly unknown[],
  source: { label: string; license: string; retrieved_at: string },
  tagKeys: readonly string[] | null,
): { records: EvidenceRecord[]; issues: number; aliases: string[] } {
  const out = intakeArticles(rows, { source: 'community', source_label: source.label, license: source.license, retrieved_at: source.retrieved_at })
  const want = tagKeys === null ? null : new Set(tagKeys)
  const records = want ? out.records.filter((r) => recordTagKeys(r).some((k) => want.has(k))) : out.records
  const kept = new Set(records.map((r) => r.id))
  const aliases = new Set<string>()
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { id, aliases: list } = row as { id?: unknown; aliases?: unknown }
    if (!Array.isArray(list) || !(typeof id === 'string' || typeof id === 'number') || !kept.has(`community:${id}`)) continue
    for (const a of list) { const k = sameWorkKey(a); if (k) aliases.add(k) }
  }
  return { records, issues: out.issues.length, aliases: [...aliases] }
}

/**
 * 外部示例里与社区记录同一篇的丢掉：同 DOI（两边都归一）或同 OpenAlex 编号——编号可以是社区记录的主键
 * （id 形如 `community:openalex:W…` 或 `community:doi:…`，后一种在 doi 一栏空着时用得上），也可以记在那篇作品的别名里。
 * `aliases` 必须是归一过的键（`openalex:w…` 小写、`doi:<归一后的 DOI>`）；`communityRecordsFromRows` 交回的就是，这里不再归一。
 * 同一篇只出现一次，留社区那条——它带着人抄的字段。
 */
export function dropExternalDuplicates(external: readonly EvidenceRecord[], community: readonly EvidenceRecord[], aliases: readonly string[] = []): EvidenceRecord[] {
  if (community.length === 0) return [...external]
  const keys = new Set<string>(aliases)
  for (const r of community) {
    const d = normalizeDoi(r.doi)
    if (d) keys.add(`doi:${d}`)
    const m = /^community:(openalex:w\d+|doi:.+)/i.exec(r.id)
    const own = m && sameWorkKey(m[1])
    if (own) keys.add(own)
  }
  return external.filter((r) => {
    const d = normalizeDoi(r.doi)
    return !(d && keys.has(`doi:${d}`)) && !keys.has(r.id.toLowerCase())
  })
}
