/**
 * 标签与文献怎么对到 OpenAlex 的主题：给编辑看的候选主题、机器挑的那一个、一批 DOI 各自的主主题。
 * 只管「对到哪个主题」；主题在树上的位置在 `openalex-taxonomy.ts`。函数都把传输当参数收，自己不出网。
 */
import { isFilterSafeDoi, normalizeDoi } from './doi'
import { named } from './openalex-meta'
import type { OpenAlexTopicCandidate, OpenAlexTransport, TagTopicResolution } from './openalex-types'
import { MACHINE_CANDIDATE_LIMIT, normalizeTag, pickMachineCandidate } from './tags'

/**
 * 站内 tag → OpenAlex 主题。**0 credits**（autocomplete，不是 search）。标签原样去问（不翻译、不按语言分支）。
 * 一次看最多 10 条候选：有同名的就取同名的（`exact`），没有才取第一条（`first_hit`），与服务层的机器绑定同一个挑法（`pickMachineCandidate`）。
 */
export async function resolveTopicForTag(ctx: OpenAlexTransport, tag: string): Promise<TagTopicResolution> {
  const cands = await suggestTopicsForTag(ctx, tag, MACHINE_CANDIDATE_LIMIT)
  if (cands === null) return { kind: 'error' }
  const pick = pickMachineCandidate(normalizeTag(tag), cands)
  if (!pick) return { kind: 'no_match' }
  return { kind: 'matched', ...pick.candidate, confidence: pick.confidence }
}

/** 给编辑看的候选主题：自动补全的前几条（**0 credits**）。null = 这次没问成；[] = 问到了，没有。 */
export async function suggestTopicsForTag({ getJson }: OpenAlexTransport, tag: string, limit = 5): Promise<OpenAlexTopicCandidate[] | null> {
  const q = tag.trim()
  if (q.length === 0 || q.length > 100) return []
  const out = await getJson(`/autocomplete/topics?q=${encodeURIComponent(q)}`)
  if (!out) return null
  const results = (out.json as { results?: unknown }).results
  if (!Array.isArray(results)) return null
  const cands: OpenAlexTopicCandidate[] = []
  for (const r of results.slice(0, Math.max(1, Math.min(limit, 10)))) {
    const n = named(r)
    if (!n) return null
    const wc = (r as { works_count?: unknown }).works_count
    cands.push({ external_id: n.id, display_name: n.name, works_count: typeof wc === 'number' ? wc : null })
  }
  return cands
}

/**
 * 一批 DOI 各自的主主题（每 50 个 DOI 1 credit）。用于「按引用关系」给标签推荐主题：带这个标签的站内文章
 * 引用的文献主要落在哪个主题。任何一批失败 ⇒ 整体 null（半截数据算出来的比例会误导）。查不到的 DOI 不出现在结果里。
 */
export const OPENALEX_DOI_BATCH = 50

export async function fetchPrimaryTopicsForDois(
  { getJson }: OpenAlexTransport, dois: readonly string[],
): Promise<Array<{ doi: string; topic: OpenAlexTopicCandidate | null }> | null> {
  // 与站内参考文献同一套归一；含 `,` / `|` 的放不进 OR 过滤，只能不查（结果里不出现，调用方按「没查」算）
  const clean = [...new Set(dois.map(normalizeDoi).filter((d): d is string => d !== null && isFilterSafeDoi(d)))]
  const out: Array<{ doi: string; topic: OpenAlexTopicCandidate | null }> = []
  for (let i = 0; i < clean.length; i += OPENALEX_DOI_BATCH) {
    const batch = clean.slice(i, i + OPENALEX_DOI_BATCH)
    const filter = encodeURIComponent(`doi:${batch.map((d) => `https://doi.org/${d}`).join('|')}`)
    const res = await getJson(`/works?filter=${filter}&select=id,doi,primary_topic&per_page=${OPENALEX_DOI_BATCH}`)
    if (!res) return null
    const results = (res.json as { results?: unknown }).results
    if (!Array.isArray(results)) return null
    for (const r of results) {
      if (!r || typeof r !== 'object') continue
      const doiRaw = (r as { doi?: unknown }).doi
      if (typeof doiRaw !== 'string') continue
      // 与发出去的同一套归一，调用方才对得上；归一不了的照旧交回，不丢
      const doi = normalizeDoi(doiRaw) ?? doiRaw.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
      const pt = named((r as { primary_topic?: unknown }).primary_topic)
      out.push({ doi, topic: pt ? { external_id: pt.id, display_name: pt.name, works_count: null } : null })
    }
  }
  return out
}
