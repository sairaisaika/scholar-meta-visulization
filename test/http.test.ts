/**
 * 读口与客户端（端到端：客户端的 fetch 直接接到 handler 上，不起服务器）：
 *   ① 四个读口的状态码与响应头：成功可缓存，失败 no-store；503 带 Retry-After；
 *   ② 参数验形：越界 / 形状不对 ⇒ 400，且不回显输入；非 GET/HEAD ⇒ 405；未知路由 ⇒ 404；
 *   ③ 客户端：类型化结果；非 2xx / 形状不对 / 网络错 ⇒ null（绝不当成空数据）。
 */
import { createEvidenceHandler, EVIDENCE_ROUTES } from '../src/http'
import { createEvidenceClient, EVIDENCE_CLIENT_ROUTES } from '../src/client'
import { createEvidenceService, createMemoryBindingStore, createMemoryOnsiteSource } from '../src/service'
import type { EvidenceService, ExternalEvidenceSource } from '../src/service'
import { createCuratedBinding } from '../src/tags'

const articles = [
  { id: 1, title: 'A', tags: ['ADHD', 'sleep'], year: 2024 },
  { id: 2, title: 'B', tags: ['adhd', 'Sleep'], year: 2023 },
]
const external: ExternalEvidenceSource = {
  id: 'openalex',
  suggestTopics: async () => [{ topic_id: 'openalex:T10537', display_name: 'ADHD', works_count: 1 }],
  nodeBundle: async (level, id) => ({
    node: { id: `openalex:${id}`, source: 'openalex', external_id: id, level, display_name: 'ADHD', description: null, parent_id: null, works_count: 1 },
    ancestors: [], siblings: [],
  }),
  sampleWorks: async () => [],
}
const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external, bindings: createMemoryBindingStore(), log: () => {} })
const handler = createEvidenceHandler(service, { basePath: '/api/evidence', log: () => {} })
const call = (path: string, init?: RequestInit) => handler(new Request(`https://site.example${path}`, init))

describe('读口', () => {
  it('① 标签图谱：200 + JSON + 可缓存', async () => {
    const res = await call('/api/evidence/map?tag=ADHD')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('public, max-age=300, stale-while-revalidate=86400')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    const body = await res.json()
    expect(body.focus.display_name).toBe('ADHD')
    expect(body.external_match).toBe('matched')
  })
  it('① 节点图谱、站内层、共现图', async () => {
    expect((await call('/api/evidence/map?level=topic&id=T10537')).status).toBe(200)
    const tc = await (await call('/api/evidence/tags/counts?tag=adhd')).json()
    expect(tc.total).toBe(2)
    const g = await (await call('/api/evidence/tags/graph?min_support=2')).json()
    expect(g.edges).toEqual([expect.objectContaining({ a: 'adhd', b: 'sleep', count: 2 })])
  })
  // @spec SMV-API-004
  it('① 没配计数源 ⇒ 501；服务不可用 ⇒ 503 + Retry-After + no-store', async () => {
    const res = await call('/api/evidence/counts?level=topic&id=T10537')
    expect([res.status, await res.json()]).toEqual([501, { error: 'not_configured' }])
    const down: EvidenceService = { ...service, getTagMap: async () => ({ ok: false, error: 'unavailable' }) }
    const r = await createEvidenceHandler(down)(new Request('https://x/api/evidence/map?tag=a'))
    expect(r.status).toBe(503)
    expect(r.headers.get('retry-after')).toBe('60')
    expect(r.headers.get('cache-control')).toBe('no-store')
  })
  it.each([
    '/api/evidence/map', '/api/evidence/map?tag=', `/api/evidence/map?tag=${'x'.repeat(201)}`, '/api/evidence/map?level=topic&id=T1;drop',
    '/api/evidence/map?level=galaxy&id=1', '/api/evidence/counts?level=topic&id=T1&scope=everything', '/api/evidence/tags/graph?min_support=0',
    '/api/evidence/tags/graph?max_nodes=9999', '/api/evidence/tags/graph?min_support=abc', '/api/evidence/tags/counts',
  ])('② %s ⇒ 400，不回显输入', async (path) => {
    const res = await call(path)
    expect(res.status).toBe(400)
    expect(await res.text()).toBe('{"error":"invalid_input"}')
  })
  it('② 方法与路由', async () => {
    const post = await call('/api/evidence/map?tag=a', { method: 'POST', body: 'x' })
    expect([post.status, post.headers.get('allow')]).toEqual([405, 'GET, HEAD'])
    expect((await call('/api/evidence/nope')).status).toBe(404)
    expect((await call('/elsewhere/map?tag=a')).status).toBe(404)
    const head = await call('/api/evidence/map?tag=ADHD', { method: 'HEAD' })
    expect([head.status, await head.text()]).toEqual([200, ''])
  })
  // @spec SMV-API-005
  it('服务抛错 ⇒ 500，不带细节', async () => {
    const boom: EvidenceService = { ...service, getTagGraph: async () => { throw new Error('secret detail') } }
    const log = jest.fn()
    const r = await createEvidenceHandler(boom, { log })(new Request('https://x/api/evidence/tags/graph'))
    expect([r.status, await r.text()]).toEqual([500, '{"error":"internal"}'])
    expect(log).toHaveBeenCalledWith('[evidence.http] handler failed', { route: '/tags/graph', error: 'secret detail' })
  })
})

describe('客户端', () => {
  const viaHandler = (async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new Request(typeof input === 'string' ? `https://site.example${input}` : input, init))) as typeof fetch
  const client = createEvidenceClient({ baseUrl: '/api/evidence', fetch: viaHandler })

  it('③ 与服务端同一份路由', () => {
    expect(EVIDENCE_CLIENT_ROUTES).toEqual(EVIDENCE_ROUTES)
  })
  it('③ 端到端：类型化结果', async () => {
    const map = await client.getTagMap('ADHD')
    expect(map?.focus?.external_id).toBe('adhd')
    expect((await client.getNodeMap('topic', 'T10537'))?.level).toBe('topic')
    expect((await client.getTagCounts('sleep'))?.total).toBe(2)
    expect((await client.getTagGraph({ minSupport: 1, focus: 'adhd' }))?.focus).toBe('adhd')
  })
  // @spec SMV-API-006
  it('③ 失败一律 null：非 2xx、形状不对、网络错', async () => {
    expect(await client.getCounts('topic', 'T10537')).toBeNull() // 501
    const html = createEvidenceClient({ fetch: (async () => new Response('<html>', { status: 200 })) as typeof fetch })
    expect(await html.getTagMap('a')).toBeNull()
    const wrong = createEvidenceClient({ fetch: (async () => new Response(JSON.stringify({ level: 'tag' }), { status: 200 })) as typeof fetch })
    expect(await wrong.getTagMap('a')).toBeNull()
    const offline = createEvidenceClient({ fetch: (async () => { throw new TypeError('offline') }) as typeof fetch })
    expect(await offline.getTagGraph()).toBeNull()
  })
  it('查询串编码；空参数不带', async () => {
    const seen: string[] = []
    const spy = createEvidenceClient({ baseUrl: '/x/', fetch: (async (u: string) => { seen.push(u); return new Response('{}', { status: 404 }) }) as unknown as typeof fetch })
    await spy.getTagMap('焦虑 & 睡眠')
    await spy.getTagGraph({ focus: null, minSupport: 3 })
    expect(seen).toEqual([`/x/map?tag=${encodeURIComponent('焦虑 & 睡眠')}`, '/x/tags/graph?min_support=3'])
  })
})

describe('读口 · 这次没取到的部分不进公共缓存', () => {
  const PUBLIC = 'public, max-age=300, stale-while-revalidate=86400'
  const node = (level: string, id: string) => ({ id: `openalex:${id}`, source: 'openalex' as const, external_id: id, level: level as 'topic', display_name: 'N', description: null, parent_id: null, works_count: 1 })
  const build = (over: Partial<ExternalEvidenceSource>, extra: Partial<Parameters<typeof createEvidenceService>[0]> = {}, hopts: Parameters<typeof createEvidenceHandler>[1] = {}) => {
    const svc = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: { ...external, ...over }, bindings: createMemoryBindingStore(), log: () => {}, ...extra })
    const h = createEvidenceHandler(svc, { log: () => {}, ...hopts })
    return async (path: string) => { const res = await h(new Request(`https://site.example${path}`)); return { status: res.status, cc: res.headers.get('cache-control'), body: await res.json() } }
  }
  // @spec SMV-SOURCE-009
  it('标签级：外部层没问成 ⇒ 200、标着 unavailable、no-store；下一次问成了才可缓存', async () => {
    let down = true
    let at = Date.parse('2026-09-29T00:00:00Z')
    let asked = 0
    const get = build({ suggestTopics: async () => { asked++; return down ? null : [{ topic_id: 'openalex:T10537', display_name: 'ADHD', works_count: 1 }] } }, { now: () => new Date(at) })
    const first = await get('/api/evidence/map?tag=sleep')
    expect([first.status, first.body.external_match, first.body.onsite_only, first.cc]).toEqual([200, 'unavailable', true, 'no-store'])
    // 公共缓存挡不住这种回应，所以引擎自己退避：紧跟着的请求不再出网（SMV-SOURCE-014）
    const soon = await get('/api/evidence/map?tag=sleep')
    expect([soon.body.external_match, soon.cc, asked]).toEqual(['unavailable', 'no-store', 1])
    down = false
    at += 31_000
    const second = await get('/api/evidence/map?tag=sleep')
    expect([second.status, second.body.external_match, second.cc]).toEqual([200, 'matched', PUBLIC])
  })
  // @spec SMV-SOURCE-009
  it('节点级：示例、往里一层、确定性评级任何一样没取到或没取全 ⇒ no-store；接入方自己给的缓存头也不用在这种回应上', async () => {
    const noSample = await build({ sampleWorks: async () => null })('/api/evidence/map?level=topic&id=T10537')
    expect([noSample.status, noSample.body.external_match, noSample.cc]).toEqual([200, 'unavailable', 'no-store'])
    const noKids = await build({ children: async () => null })('/api/evidence/map?level=subfield&id=2738')
    expect([noKids.status, noKids.body.children, noKids.cc]).toEqual([200, null, 'no-store'])
    const partKids = await build({ children: async () => ({ children: [node('topic', 'T1')], partial: true }) })('/api/evidence/map?level=subfield&id=2738')
    expect([partKids.status, partKids.body.children_partial, partKids.cc]).toEqual([200, true, 'no-store'])
    const noGrade = await build({}, { certainty: { forScope: async () => null } })('/api/evidence/map?level=topic&id=T10537')
    expect([noGrade.status, noGrade.body.certainty, noGrade.cc]).toEqual([200, null, 'no-store'])
    const own = await build({ sampleWorks: async () => null }, {}, { cacheControl: 'public, max-age=3600' })('/api/evidence/map?level=topic&id=T10537')
    expect(own.cc).toBe('no-store')
    // 对照：都取到了 ⇒ 公共缓存头；问到了、确实没有（空的往里一层、没有评级）也照常可缓存
    const fine = await build({ children: async () => ({ children: [] }) }, { certainty: { forScope: async () => [] } })('/api/evidence/map?level=subfield&id=2738')
    expect([fine.status, fine.body.children, fine.body.certainty, fine.cc]).toEqual([200, [], [], PUBLIC])
    // 防滥用闸挡下的标签是确定的结果（不是没取到），照常可缓存
    const gated = await build({})('/api/evidence/map?tag=never-used')
    expect([gated.body.external_match, gated.cc]).toEqual(['not_queried', PUBLIC])
  })
  // @spec SMV-SOURCE-022
  it('同级没取全 ⇒ 标 siblings_partial、no-store；取全了不带这个字段、照常可缓存', async () => {
    const bundle = (partial: boolean) => async (level: string, id: string) => ({ node: node(level, id), ancestors: [], siblings: [node(level, 'T2')], ...(partial ? { partial: true } : {}) })
    const some = await build({ nodeBundle: bundle(true) })('/api/evidence/map?level=topic&id=T10537')
    expect([some.status, some.body.siblings.length, some.body.siblings_partial, some.cc]).toEqual([200, 1, true, 'no-store'])
    const all = await build({ nodeBundle: bundle(false) })('/api/evidence/map?level=topic&id=T10537')
    expect([all.status, 'siblings_partial' in all.body, all.cc]).toEqual([200, false, PUBLIC])
  })
  // @spec SMV-SOURCE-022
  it('标签图谱：绑定表这次读失败，同级一个都没取回 ⇒ 同样标出来、no-store', async () => {
    const bindings = createMemoryBindingStore()
    await bindings.put(createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T5', display_name: 'X' }, by: 'ed', at: '2026-09-29T00:00:00Z' })!)
    const down = { ...bindings, listByTopic: async () => { throw new Error('db') } }
    const r = await build({}, { bindings: down })('/api/evidence/map?tag=ADHD')
    expect([r.status, r.body.siblings, r.body.siblings_partial, r.cc]).toEqual([200, [], true, 'no-store'])
    // 连这个标签自己绑到哪都没读出来：同级是照机器匹配拼的，同样不能留给下一位读者
    const lost = await build({}, { bindings: { ...bindings, get: async () => { throw new Error('db') } } })('/api/evidence/map?tag=ADHD')
    expect([lost.status, lost.body.siblings_partial, lost.cc]).toEqual([200, true, 'no-store'])
    const fine = await build({}, { bindings })('/api/evidence/map?tag=ADHD')
    expect(['siblings_partial' in fine.body, fine.cc]).toEqual([false, PUBLIC])
  })
  // @spec SMV-SOURCE-010
  it('外部源明说没有这个节点 ⇒ 404 not_found（不是 503），不带 Retry-After', async () => {
    const h = createEvidenceHandler(createEvidenceService({
      onsite: createMemoryOnsiteSource(articles), log: () => {},
      external: { ...external, nodeLookup: async () => ({ kind: 'not_found' as const }), counts: async () => null },
    }), { log: () => {} })
    for (const path of ['/api/evidence/map?level=topic&id=T99999', '/api/evidence/counts?level=topic&id=T99999']) {
      const res = await h(new Request(`https://site.example${path}`))
      expect([res.status, await res.json(), res.headers.get('retry-after'), res.headers.get('cache-control')]).toEqual([404, { error: 'not_found' }, null, 'no-store'])
    }
  })
  // @spec SMV-SOURCE-015
  it('标签绑定指着的主题已经不在了 ⇒ 200、no_match、照常可缓存（是确定的结果）', async () => {
    const bindings = createMemoryBindingStore()
    await bindings.put(createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T5', display_name: 'Gone' }, by: 'ed', at: '2026-09-29T00:00:00Z' })!)
    const get = build({ nodeLookup: async () => ({ kind: 'not_found' as const }) }, { bindings })
    const r = await get('/api/evidence/map?tag=ADHD')
    expect([r.status, r.body.external_match, r.body.binding?.kind, r.cc]).toEqual([200, 'no_match', 'curated', PUBLIC])
  })
})
