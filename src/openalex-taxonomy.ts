/**
 * OpenAlex 的主题树（大类 → 领域 → 子领域 → 主题）：一个节点的整条缩放阶梯、同父兄弟、往里一层。
 * 只管树上的节点；标签怎么配到主题在 `openalex-candidates.ts`，节点下面的作品在 `openalex-works.ts`。
 * 这里的函数都把传输当参数收，自己不出网。
 */
import type { EvidenceScaleLevel, EvidenceTopic } from './types'
import { named, routeOf } from './openalex-meta'
import type { OpenAlexNodeBundle, OpenAlexNodeLevel, OpenAlexNodeLookup, OpenAlexTopicBundle, OpenAlexTransport } from './openalex-types'

const topicNode = (
  level: EvidenceScaleLevel, id: string, name: string,
  extra: { description?: string | null; parent_id?: string | null; works_count?: number | null } = {},
): EvidenceTopic => ({
  id: `openalex:${id}`,
  source: 'openalex',
  external_id: id,
  level,
  display_name: name,
  description: extra.description ?? null,
  parent_id: extra.parent_id ?? null,
  works_count: extra.works_count ?? null,
})

/**
 * 四级各自的 REST 路径、id 形状（主题 `T…`，上级三级纯数字——与 dimensions.ts 的 scopeFilter 同口径）、父级。
 * 祖先链就是沿 parent 一路往上走；实体响应把祖先按级名内联（topic 有 subfield/field/domain，subfield 有 field/domain，field 有 domain）。
 */
const NODE_LEVELS: Record<OpenAlexNodeLevel, { path: string; idShape: RegExp; parent: OpenAlexNodeLevel | null }> = {
  topic: { path: 'topics', idShape: /^T\d+$/, parent: 'subfield' },
  subfield: { path: 'subfields', idShape: /^\d+$/, parent: 'field' },
  field: { path: 'fields', idShape: /^\d+$/, parent: 'domain' },
  domain: { path: 'domains', idShape: /^\d+$/, parent: null },
}
/**
 * 兄弟列表只取画球要用的三列；100 是普通列表支持的 per_page 上限，**放不下就翻页**（每页 1 credit）。
 * 2026-09-28 `group_by` 核对：同父 subfield 最多 42（Medicine）、同父 topic 最多 **224**（subfield 3312 Sociology and Political Science，
 * 其余 ≤137）——「几十个都放得下」对 topic 级不成立，一页会悄悄少 24 个兄弟。
 */
const SIBLING_SELECT = 'select=id,display_name,works_count&per_page=100'
const SIBLING_PER_PAGE = 100
/** 翻页护栏：真实数据两页足够；到这还没完就当形状异常止步并记日志，不无限打下去。 */
const SIBLING_MAX_PAGES = 3

export async function fetchNodeBundle(ctx: OpenAlexTransport, level: OpenAlexNodeLevel, id: string): Promise<OpenAlexNodeBundle | null> {
  const r = await lookupNode(ctx, level, id)
  return r?.kind === 'found' ? r.bundle : null
}

export async function lookupNode(ctx: OpenAlexTransport, level: OpenAlexNodeLevel, id: string): Promise<OpenAlexNodeLookup> {
  const bundle = await nodeBundleOr404(ctx, level, id)
  return bundle === 404 ? { kind: 'not_found' } : bundle ? { kind: 'found', bundle } : null
}

async function nodeBundleOr404(ctx: OpenAlexTransport, level: OpenAlexNodeLevel, id: string): Promise<OpenAlexNodeBundle | 404 | null> {
  const { getJson } = ctx
  const spec = NODE_LEVELS[level]
  if (!spec.idShape.test(id)) return null
  const out = await getJson(`/${spec.path}/${id}`, 0, true)
  if (!out) return null
  if (out.status === 404) return 404
  const d = out.json as Record<string, unknown>
  const self = named(d)
  if (!self) return null

  // 祖先：沿 parent 链取实体里内联的对象；每个祖先的 parent_id 指向再上一级（缺了就 null）
  const chain: OpenAlexNodeLevel[] = []
  for (let p = spec.parent; p; p = NODE_LEVELS[p].parent) chain.push(p)
  const found = chain.map((lv) => ({ lv, v: named(d[lv]) }))
  const idAt = (i: number): string | null => (found[i]?.v ? `openalex:${found[i].v!.id}` : null)
  const ancestors: EvidenceTopic[] = []
  found.forEach(({ lv, v }, i) => { if (v) ancestors.push(topicNode(lv, v.id, v.name, { parent_id: idAt(i + 1) })) })
  const parent = found[0]?.v ?? null

  const node = topicNode(level, self.id, self.name, {
    description: typeof d.description === 'string' ? d.description : null,
    parent_id: parent ? `openalex:${parent.id}` : null,
    works_count: typeof d.works_count === 'number' ? d.works_count : null,
  })

  // 兄弟：同级列表按父过滤（domain 级无父 ⇒ 全部 domain）。⚠️ 不读实体自带的 siblings[]（上级级别那不是同父兄弟，实测见 docs/integration.md「外部源的实测成本」）
  // 实体拿到了、列表没拿到：回残缺 bundle（兄弟为空或不全）比整体 null 强——调用方仍能画焦点与祖先
  const listPath = spec.parent === null
    ? `/${spec.path}?${SIBLING_SELECT}`
    : parent ? `/${spec.path}?filter=${spec.parent}.id:${parent.id}&${SIBLING_SELECT}` : null
  const { nodes: siblings, partial } = listPath
    ? await listNodes(ctx, level, listPath, { exclude: self.id, parentId: node.parent_id, what: 'siblings' })
    : { nodes: [], partial: false }
  return partial ? { node, ancestors, siblings, partial } : { node, ancestors, siblings }
}

/** 约定：一层节点按 works_count 从多到少（没有篇数的排最后，同数按 id），不依赖外部源列表的缺省顺序；残缺时只对拿到的排。 */
const byWorksCount = (a: EvidenceTopic, b: EvidenceTopic) =>
  (b.works_count ?? -1) - (a.works_count ?? -1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * 按父过滤的一层节点列表（兄弟与往里一层共用）。第一页 URL 不带页码，第二页起显式 `&page=N`；
 * 任何一页没拿到就止步并标 `partial`，已拿到的照留；到翻页上限还没完也标 `partial`。
 * 一页恰好放满、总数却缺失或不是非负安全整数：分不清后面还有没有，标 `partial` 并停下（不为它多花额度翻页）。没放满、总数却说还有的，同样标。
 */
async function listNodes(
  { getJson, log }: OpenAlexTransport, level: OpenAlexNodeLevel, listPath: string,
  opts: { exclude?: string; parentId: string | null; what: 'siblings' | 'children' },
): Promise<{ nodes: EvidenceTopic[]; partial: boolean }> {
  const nodes: EvidenceTopic[] = []
  let partial = false
  let seen = 0
  let total = 0 // 各页写过的总数里最大的：后一页没写，前一页的还算数
  for (let page = 1; page <= SIBLING_MAX_PAGES; page++) {
    const list = await getJson(page === 1 ? listPath : `${listPath}&page=${page}`)
    const j = list ? (list.json as { meta?: { count?: unknown }; results?: unknown }) : null
    if (!j || !Array.isArray(j.results)) {
      log(`[evidence.openalex] ${opts.what} unavailable, partial bundle`, { route: routeOf(listPath), page })
      partial = true
      break
    }
    for (const raw of j.results) {
      const s = named(raw)
      if (!s || s.id === opts.exclude) continue
      const wc = (raw as { works_count?: unknown }).works_count
      nodes.push(topicNode(level, s.id, s.name, { parent_id: opts.parentId, works_count: typeof wc === 'number' ? wc : null }))
    }
    const count = j.meta?.count
    seen += j.results.length
    if (typeof count === 'number' && Number.isSafeInteger(count)) total = Math.max(total, count)
    if (j.results.length < SIBLING_PER_PAGE) {
      if (total > seen) {
        log(`[evidence.openalex] ${opts.what} ended before the stated total, partial bundle`, { route: routeOf(listPath), page, count: total })
        partial = true
      }
      break
    }
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      log(`[evidence.openalex] ${opts.what} full page without a usable total, partial bundle`, { route: routeOf(listPath), page })
      partial = true
      break
    }
    if (page * SIBLING_PER_PAGE >= count) break
    if (page === SIBLING_MAX_PAGES) {
      log(`[evidence.openalex] ${opts.what} truncated at page cap, partial bundle`, { route: routeOf(listPath), count })
      partial = true
    }
  }
  nodes.sort(byWorksCount)
  return { nodes, partial }
}

/** 往里一层是哪一级；主题往里没有外部的一层（站内标签由服务层按编辑绑定补上）。 */
const CHILD_LEVEL: Record<OpenAlexNodeLevel, OpenAlexNodeLevel | null> = { domain: 'field', field: 'subfield', subfield: 'topic', topic: null }

/**
 * 一个节点往里一层：大类 → 领域 → 子领域 → 主题（**1 credit**；同父超过 100 个时每多一页再 1）。
 * 主题级、id 形状不对 ⇒ null（不出网）；第一页就没拿到 ⇒ null（这次没问成，**不是**「没有往里的一层」）；
 * 后面的页没拿到 ⇒ 带 `partial: true` 回已拿到的。按 works_count 从多到少。
 */
export async function fetchNodeChildren(
  ctx: OpenAlexTransport, level: OpenAlexNodeLevel, id: string,
): Promise<{ children: EvidenceTopic[]; partial?: boolean } | null> {
  const child = CHILD_LEVEL[level]
  if (!child || !NODE_LEVELS[level].idShape.test(id)) return null
  const path = `/${NODE_LEVELS[child].path}?filter=${level}.id:${id}&${SIBLING_SELECT}`
  const { nodes, partial } = await listNodes(ctx, child, path, { parentId: `openalex:${id}`, what: 'children' })
  if (partial && nodes.length === 0) return null
  return partial ? { children: nodes, partial } : { children: nodes }
}

export async function fetchTopicBundle(ctx: OpenAlexTransport, externalId: string): Promise<OpenAlexTopicBundle | null> {
  const b = await fetchNodeBundle(ctx, 'topic', externalId)
  return b ? { topic: b.node, ancestors: b.ancestors, siblings: b.siblings, ...(b.partial ? { partial: true } : {}) } : null
}
