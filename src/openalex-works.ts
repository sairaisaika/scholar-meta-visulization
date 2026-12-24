/**
 * OpenAlex 的作品：一个节点下被引最多的那批示例、单篇作品的名片、按标题找作品。
 * 只管「一篇篇的作品」；「这个节点一共多少篇、怎么分布」是计数，在 `openalex-group-by.ts` 与 `openalex-counts.ts`。
 * 函数都把传输当参数收，自己不出网。
 */
import type { EvidenceRecord, EvidenceVenue, EvidenceWorkCard, EvidenceWorkRef } from './types'
import { scopeFilter } from './dimensions'
import { normalizeDoi } from './doi'
import { OPENALEX_PROVENANCE, named, shortId } from './openalex-meta'
import type { OpenAlexNodeLevel, OpenAlexTransport, OpenAlexWorkHit, WorkCardResolution } from './openalex-types'
import { safeHttpUrl } from './url'

/** 一次取多少篇外部文献。取太多图会糊，取太少代表性不足。 */
export const OPENALEX_WORKS_LIMIT = 25

/**
 * 下钻层：某主题下**被引最多的 25 篇**（**1 credit**）。⚠️ 这是**示例，不是全体**——ADHD 主题全量 110,442 篇，
 * 这里只有 25 篇；「这个领域长什么样」一律走全量计数（`openalex-group-by.ts` 的 `groupByWorks`，同样 1 credit），UI 上这一层标明「示例」。
 *
 * 已撤稿的在查询里就排掉（`is_retracted:false`）——
 * 撤稿论文出现在「相关研究」里是实打实的误导。`select` 压体积，只取画图与署名要用的列。
 */
export async function fetchWorksForTopic(ctx: OpenAlexTransport, externalId: string, limit = OPENALEX_WORKS_LIMIT): Promise<EvidenceRecord[] | null> {
  return fetchWorksForNode(ctx, 'topic', externalId, limit)
}

/** 同上，任意一级节点（topic / subfield / field / domain）；以它为**主**主题的作品。 */
export async function fetchWorksForNode(
  { getJson }: OpenAlexTransport, level: OpenAlexNodeLevel, externalId: string, limit = OPENALEX_WORKS_LIMIT,
): Promise<EvidenceRecord[] | null> {
  const filter = scopeFilter(level, externalId, 'primary_topic')
  if (!filter) return null
  // 0.4.0 多取三列：primary_location（发在哪）、topics（自己挂的主题）、referenced_works（只用来连同一批里的引用边，不下发）
  const select = 'id,doi,title,publication_year,type,cited_by_count,open_access,authorships,primary_location,topics,referenced_works'
  const out = await getJson(
    `/works?filter=${filter},is_retracted:false&sort=cited_by_count:desc&per_page=${Math.min(Math.max(limit, 1), 50)}&select=${select}`,
  )
  if (!out) return null
  const results = (out.json as { results?: unknown }).results
  if (!Array.isArray(results)) return null
  const retrieved = new Date().toISOString()
  const records: EvidenceRecord[] = []
  const refs = new Map<string, string[]>()
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = shortId(typeof r.id === 'string' ? r.id : null)
    const title = typeof r.title === 'string' ? r.title : null
    if (!id || !title) continue
    const authorships = Array.isArray(r.authorships) ? r.authorships : []
    const authors = authorships
      .map((a) => (a && typeof a === 'object' ? (a as { author?: { display_name?: unknown } }).author?.display_name : null))
      .filter((n): n is string => typeof n === 'string')
      .slice(0, 8)
    const doi = typeof r.doi === 'string' ? r.doi : null
    records.push({
      id: `openalex:${id}`,
      source: 'openalex',
      external_id: id,
      title,
      year: typeof r.publication_year === 'number' ? r.publication_year : null,
      authors,
      doi,
      url: doi ?? `https://openalex.org/${id}`,
      topic_ids: [`openalex:${externalId}`],
      // OpenAlex 的 `type` 是**出版物形态**（article / dissertation / preprint…），不是研究设计——
      // RCT 与横断面在它那里都叫 article。研究设计从外部源恒为 null；出版物形态单独一列。
      study_type: null,
      publication_type: typeof r.type === 'string' ? r.type : null,
      // 外部源不带效应量/方向/自报结论——**这三个字段恒为 null 是有意的**（不拿被引数冒充效应量）
      self_reported_claim: null,
      direction: null,
      effect: null,
      cited_by_count: typeof r.cited_by_count === 'number' ? r.cited_by_count : null,
      is_retracted: false,
      is_open_access: typeof (r.open_access as { is_oa?: unknown } | undefined)?.is_oa === 'boolean'
        ? ((r.open_access as { is_oa: boolean }).is_oa)
        : null,
      provenance: { ...OPENALEX_PROVENANCE, retrieved_at: retrieved },
      venue: venueOf(r.primary_location),
      oa_url: safeHttpUrl((r.open_access as { oa_url?: unknown } | undefined)?.oa_url),
      topics: (Array.isArray(r.topics) ? r.topics : []).map(named).filter((t): t is { id: string; name: string } => t !== null)
        .slice(0, 5).map((t) => ({ id: `openalex:${t.id}`, display_name: t.name })),
    })
    if (Array.isArray(r.referenced_works)) {
      refs.set(`openalex:${id}`, r.referenced_works.map((u) => shortId(typeof u === 'string' ? u : null))
        .filter((x): x is string => x !== null).map((x) => `openalex:${x}`))
    }
  }
  // 引用边只连同一批里的：别的引用不下发（一篇综述能引几百篇，整串带给浏览器没有意义）
  const inBatch = new Set(records.map((x) => x.id))
  for (const rec of records) {
    const cites = [...new Set((refs.get(rec.id) ?? []).filter((x) => x !== rec.id && inBatch.has(x)))]
    if (cites.length > 0) rec.cites = cites
  }
  return records
}

/** 作品的主要发表位置 → 发在哪（期刊 / 来源）；没有来源（比如只有落地页）⇒ null。 */
function venueOf(location: unknown): EvidenceVenue | null {
  if (!location || typeof location !== 'object') return null
  const src = (location as { source?: unknown }).source
  const n = named(src)
  if (!n) return null
  const v = src as Record<string, unknown>
  return {
    id: `openalex:${n.id}`, name: n.name,
    type: typeof v.type === 'string' ? v.type : null,
    is_oa: typeof v.is_oa === 'boolean' ? v.is_oa : null,
    issn_l: typeof v.issn_l === 'string' ? v.issn_l : null,
    publisher: typeof v.host_organization_name === 'string' ? v.host_organization_name : null,
  }
}

// ── 单篇作品与标题搜索（0.6.0，社区打标签的入口）────────────────────────────────────────
// 用户贴一个 DOI / W 编号 / PMID，取这一篇的「名片」（`/works/doi:…`、`/works/W…`、`/works/pmid:…`，单实体 0 credit）；
// 只有标题或认不出编号的链接时，用 `/autocomplete/works?q=…`（**0 credit**，不走 10 credits 的 search）列候选让用户挑。

/** 名片要的列（单实体也支持 `select`）。`abstract_inverted_index` 还原成摘要给标注者读，不从里面抽数。 */
const WORK_CARD_SELECT = 'id,doi,ids,title,publication_year,type,authorships,primary_location,open_access,topics,keywords,mesh,'
  + 'cited_by_count,language,abstract_inverted_index,is_retracted'
const ABSTRACT_MAX = 1500

/** OpenAlex 的倒排索引 → 摘要原文（按位置排序拼回），超长截断；形状不对 ⇒ null。 */
function abstractOf(inverted: unknown): string | null {
  if (!inverted || typeof inverted !== 'object') return null
  const slots: string[] = []
  for (const [word, positions] of Object.entries(inverted as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue
    for (const p of positions) if (typeof p === 'number' && p >= 0 && p < 5000) slots[p] = word
  }
  const text = slots.filter((w) => typeof w === 'string').join(' ').trim()
  if (!text) return null
  return text.length > ABSTRACT_MAX ? `${text.slice(0, ABSTRACT_MAX - 1)}…` : text
}

const stringList = (v: unknown, pick: (x: Record<string, unknown>) => unknown, max: number): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === 'object' ? pick(x as Record<string, unknown>) : null))
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim())
    .slice(0, max)

/** 一个作品响应（OpenAlex 的 work 对象）→ 名片；缺 id 或标题 ⇒ null（当形状不对）。顶层导出：标注平台的 Action 与浏览器页都用它。 */
export function workCardOf(raw: unknown): EvidenceWorkCard | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const id = shortId(typeof r.id === 'string' ? r.id : null)
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim() : null
  if (!id || !title) return null
  const ids = (r.ids && typeof r.ids === 'object' ? r.ids : {}) as Record<string, unknown>
  const pmidRaw = typeof ids.pmid === 'string' ? ids.pmid : null
  const pmid = pmidRaw ? (/(\d{1,9})\/?$/.exec(pmidRaw)?.[1] ?? null) : null
  const oa = (r.open_access && typeof r.open_access === 'object' ? r.open_access : {}) as Record<string, unknown>
  return {
    id: `openalex:${id}`,
    doi: normalizeDoi(typeof r.doi === 'string' ? r.doi : null),
    pmid,
    title,
    year: typeof r.publication_year === 'number' ? r.publication_year : null,
    authors: stringList(r.authorships, (a) => (a.author as { display_name?: unknown } | undefined)?.display_name, 8),
    venue: venueOf(r.primary_location),
    publication_type: typeof r.type === 'string' ? r.type : null,
    topics: (Array.isArray(r.topics) ? r.topics : []).map(named).filter((t): t is { id: string; name: string } => t !== null)
      .slice(0, 5).map((t) => ({ id: `openalex:${t.id}`, display_name: t.name })),
    keywords: stringList(r.keywords, (k) => k.display_name, 10),
    mesh: [...new Set(stringList(r.mesh, (m) => m.descriptor_name, 30))],
    abstract: abstractOf(r.abstract_inverted_index),
    language: typeof r.language === 'string' ? r.language : null,
    cited_by_count: typeof r.cited_by_count === 'number' ? r.cited_by_count : null,
    is_open_access: typeof oa.is_oa === 'boolean' ? oa.is_oa : null,
    oa_url: safeHttpUrl(oa.oa_url),
    is_retracted: r.is_retracted === true,
  }
}

/** 单篇作品的名片。只认 DOI / OpenAlex / PMID 三种引用；链接与标题不是一篇确定的论文，直接 `not_found`（先用 `autocompleteWorks` 挑）。 */
export async function fetchWorkCard({ getJson }: OpenAlexTransport, ref: EvidenceWorkRef): Promise<WorkCardResolution> {
  const path = ref.kind === 'doi' ? `/works/doi:${encodeURIComponent(ref.value)}`
    : ref.kind === 'openalex' && /^W\d+$/.test(ref.value) ? `/works/${ref.value}`
    : ref.kind === 'pmid' && /^\d{1,9}$/.test(ref.value) ? `/works/pmid:${ref.value}`
    : null
  if (!path) return { kind: 'not_found' }
  const out = await getJson(`${path}?select=${WORK_CARD_SELECT}`, 0, true)
  if (!out) return { kind: 'error' }
  if (out.status === 404) return { kind: 'not_found' }
  const card = workCardOf(out.json)
  return card ? { kind: 'found', card } : { kind: 'error' }
}

/** 按标题（或任何文字）找作品：`/autocomplete/works`，0 credit；最多 10 条。问不成 ⇒ null；问到了没有 ⇒ `[]`。 */
export async function autocompleteWorks({ getJson }: OpenAlexTransport, q: string, limit = 10): Promise<OpenAlexWorkHit[] | null> {
  const text = q.trim().replace(/\s+/g, ' ').slice(0, 300)
  if (!text) return []
  const out = await getJson(`/autocomplete/works?q=${encodeURIComponent(text)}`)
  if (!out) return null
  const results = (out.json as { results?: unknown }).results
  if (!Array.isArray(results)) return null
  const hits: OpenAlexWorkHit[] = []
  for (const raw of results) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const id = shortId(typeof r.id === 'string' ? r.id : null)
    if (!id || !/^W\d+$/.test(id) || typeof r.display_name !== 'string') continue
    hits.push({
      id: `openalex:${id}`,
      title: r.display_name,
      hint: typeof r.hint === 'string' && r.hint.trim() ? r.hint.trim() : null,
      doi: normalizeDoi(typeof r.external_id === 'string' ? r.external_id : null),
      year: typeof r.publication_year === 'number' ? r.publication_year : null,
      cited_by_count: typeof r.cited_by_count === 'number' ? r.cited_by_count : null,
    })
    if (hits.length >= Math.min(Math.max(limit, 1), 10)) break
  }
  return hits
}
