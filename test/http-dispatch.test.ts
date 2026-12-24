/**
 * 读口分发的特征测试：钉住「哪条路径、带哪些参数，会用什么实参调服务的哪个方法」，以及各项检查的先后
 * （先方法、再地址、再读设置、再看开关、再验参数）。服务是一个只记调用的假服务，不取数。
 * 这些用例在把按路由的分支改成分发表之前就是绿的；改表之后一条断言都不用动。
 */
import { createEvidenceHandler } from '../src/http'
import type { EvidenceService } from '../src/service'
import { defaultSettings } from '../src/settings'
import type { EvidenceSettings } from '../src/types'

type Call = [method: string, ...args: unknown[]]
/** 假服务：每个读者方法回 `{ ok: true, data: { via: 方法名 } }`，并把调用记进 calls；settings 的次数记进 calls 里的 'settings' */
const spy = (settings: () => Promise<EvidenceSettings> = async () => defaultSettings()) => {
  const calls: Call[] = []
  const reply = (name: string) => async (...args: unknown[]) => { calls.push([name, ...args]); return { ok: true as const, data: { via: name } } }
  const service = {
    getTagMap: reply('getTagMap'), getNodeMap: reply('getNodeMap'), getCounts: reply('getCounts'),
    getTagCounts: reply('getTagCounts'), getTagGraph: reply('getTagGraph'),
    settings: async () => { calls.push(['settings']); return settings() },
  } as unknown as EvidenceService
  return { service, calls }
}
const get = (handler: (r: Request) => Promise<Response>, path: string, init?: RequestInit) => handler(new Request(`https://site.example${path}`, init))
const readerCalls = (calls: Call[]) => calls.filter(([name]) => name !== 'settings')

describe('读口分发：每条路径调服务的哪个方法、传什么', () => {
  it.each<[string, Call]>([
    ['/map?tag=ADHD', ['getTagMap', 'ADHD']],
    ['/map?tag=%E7%9D%A1%E7%9C%A0', ['getTagMap', '睡眠']],
    ['/map?level=topic&id=T10537', ['getNodeMap', 'topic', 'T10537']],
    ['/map?level=domain&id=4', ['getNodeMap', 'domain', '4']],
    ['/map?tag=a&level=topic&id=T1', ['getTagMap', 'a']],
    // 实参原样传：编号不改大小写，标签两头的空白不剪
    ['/map?level=topic&id=t1Ab', ['getNodeMap', 'topic', 't1Ab']],
    ['/map?tag=%20a%20', ['getTagMap', ' a ']],
    ['/counts?level=topic&id=t1Ab', ['getCounts', 'topic', 't1Ab', 'primary_topic']],
    ['/tags/counts?tag=%20a%20', ['getTagCounts', ' a ']],
    ['/tags/graph?focus=%20a%20', ['getTagGraph', { focus: ' a ', minSupport: undefined, maxNodes: undefined }]],
    ['/counts?level=field&id=17', ['getCounts', 'field', '17', 'primary_topic']],
    ['/counts?level=topic&id=T1&scope=topics', ['getCounts', 'topic', 'T1', 'topics']],
    ['/tags/counts?tag=adhd', ['getTagCounts', 'adhd']],
    ['/tags/graph', ['getTagGraph', { focus: null, minSupport: undefined, maxNodes: undefined }]],
    ['/tags/graph?focus=', ['getTagGraph', { focus: null, minSupport: undefined, maxNodes: undefined }]],
    ['/tags/graph?focus=ADHD&min_support=2&max_nodes=60', ['getTagGraph', { focus: 'ADHD', minSupport: 2, maxNodes: 60 }]],
    ['/tags/graph?min_support=&max_nodes=200', ['getTagGraph', { focus: null, minSupport: undefined, maxNodes: 200 }]],
    ['/tags/graph/?min_support=50', ['getTagGraph', { focus: null, minSupport: 50, maxNodes: undefined }]],
  ])('%s ⇒ 恰好调一次，实参逐个相同', async (path, expected) => {
    const { service, calls } = spy()
    const res = await get(createEvidenceHandler(service), `/api/evidence${path}`)
    expect([res.status, await res.json()]).toEqual([200, { via: expected[0] }])
    expect(readerCalls(calls)).toEqual([expected])
  })

  it.each([
    '/map?level=topic', '/map?id=T1', '/map?level=topic&id=', `/map?level=topic&id=${'1'.repeat(17)}`,
    '/counts', '/counts?level=topic', '/counts?level=tag&id=T1', '/counts?level=topic&id=T1&scope=', '/counts?level=topic&id=T1&scope=any',
    '/tags/counts?tag=', `/tags/counts?tag=${'x'.repeat(201)}`,
    `/tags/graph?focus=${'x'.repeat(201)}`, '/tags/graph?min_support=51', '/tags/graph?max_nodes=0', '/tags/graph?max_nodes=201',
    '/tags/graph?min_support=12345', '/tags/graph?max_nodes=-1', '/tags/graph?max_nodes=1.5',
    '/tags/graph?min_support=00001', '/tags/graph?max_nodes=00060',
  ])('%s ⇒ 400、no-store、不调服务的读者方法', async (path) => {
    const { service, calls } = spy()
    const res = await get(createEvidenceHandler(service), `/api/evidence${path}`)
    expect([res.status, await res.text(), res.headers.get('cache-control')]).toEqual([400, '{"error":"invalid_input"}', 'no-store'])
    expect(readerCalls(calls)).toEqual([])
  })

  it('同名参数给了两次：取第一个', async () => {
    const { service, calls } = spy()
    await get(createEvidenceHandler(service), '/api/evidence/map?tag=first&tag=second')
    expect(readerCalls(calls)).toEqual([['getTagMap', 'first']])
  })

  it('标签长度的上限是 200 个字符：200 过、201 不过；编号最长 16 位', async () => {
    const { service, calls } = spy()
    const handler = createEvidenceHandler(service)
    expect((await get(handler, `/api/evidence/map?tag=${'x'.repeat(200)}`)).status).toBe(200)
    expect((await get(handler, `/api/evidence/tags/graph?focus=${'x'.repeat(200)}`)).status).toBe(200)
    expect((await get(handler, `/api/evidence/map?level=topic&id=${'a'.repeat(16)}`)).status).toBe(200)
    expect(readerCalls(calls).map(([name]) => name)).toEqual(['getTagMap', 'getTagGraph', 'getNodeMap'])
  })
})

describe('读口分发：路径怎么认', () => {
  it.each([
    ['/api/evidence', 404], ['/api/evidence/', 404], ['/api/evidence/map/extra?tag=a', 404], ['/api/evidence/MAP?tag=a', 404],
    ['/api/evidencemap?tag=a', 404], ['/api/evidenceconstructor', 404], ['/api/evidence/tags', 404], ['/api/evidence/tag_graph', 404],
    ['/api/evidence/tags//counts?tag=a', 404], ['/api/evidence//map?tag=a', 404], ['/api/evidence/tags//graph', 404],
    ['/api/evidence/__proto__', 404], ['/api/evidence/toString', 404], ['/other/map?tag=a', 404],
    ['/api/evidence/map/?tag=a', 200], ['/api/evidence/map///?tag=a', 200],
  ])('%s ⇒ %d', async (path, status) => {
    const { service, calls } = spy()
    const res = await get(createEvidenceHandler(service), path)
    expect(res.status).toBe(status)
    if (status === 404) {
      expect([await res.text(), res.headers.get('cache-control')]).toEqual(['{"error":"not_found"}', 'no-store'])
      expect(readerCalls(calls)).toEqual([])
    }
  })

  it('挂载前缀：缺省 /api/evidence；给的前缀末尾的斜杠不算；前缀是根时路径就是路由', async () => {
    const { service, calls } = spy()
    expect((await get(createEvidenceHandler(service, { basePath: '/v1/ev///' }), '/v1/ev/tags/counts?tag=a')).status).toBe(200)
    expect((await get(createEvidenceHandler(service, { basePath: '/' }), '/counts?level=topic&id=T1')).status).toBe(200)
    expect((await get(createEvidenceHandler(service, { basePath: '/v1/ev' }), '/api/evidence/map?tag=a')).status).toBe(404)
    expect(readerCalls(calls).map(([name]) => name)).toEqual(['getTagCounts', 'getCounts'])
  })
})

describe('读口分发：检查的先后', () => {
  const off = (key: keyof EvidenceSettings) => async () => ({ ...defaultSettings(), [key]: false })

  it('方法不对 ⇒ 405，连设置都不读', async () => {
    const { service, calls } = spy()
    const res = await get(createEvidenceHandler(service), '/api/evidence/nope', { method: 'DELETE' })
    expect([res.status, await res.text(), res.headers.get('allow'), res.headers.get('cache-control')])
      .toEqual([405, '{"error":"method_not_allowed"}', 'GET, HEAD', 'no-store'])
    expect(calls).toEqual([])
  })

  it('没有这条路由 ⇒ 404，但设置已经读过一次', async () => {
    const { service, calls } = spy()
    expect((await get(createEvidenceHandler(service), '/api/evidence/nope')).status).toBe(404)
    expect(calls).toEqual([['settings']])
  })

  it.each<[keyof EvidenceSettings, string, string]>([
    ['http.route.map', '/map?tag=a', '/tags/counts?tag=a'],
    ['http.route.map', '/map?level=topic&id=T1', '/counts?level=topic&id=T1'],
    ['http.route.counts', '/counts?level=topic&id=T1', '/map?tag=a'],
    ['http.route.tagCounts', '/tags/counts?tag=a', '/tags/graph'],
    ['http.route.tagGraph', '/tags/graph', '/tags/counts?tag=a'],
  ])('后台关掉 %s：%s ⇒ 404、不调服务；别的读口（%s）照常', async (key, closed, open) => {
    const { service, calls } = spy(off(key))
    const handler = createEvidenceHandler(service)
    const res = await get(handler, `/api/evidence${closed}`)
    expect([res.status, await res.text(), res.headers.get('cache-control')]).toEqual([404, '{"error":"not_found"}', 'no-store'])
    expect(readerCalls(calls)).toEqual([])
    expect((await get(handler, `/api/evidence${open}`)).status).toBe(200)
    expect(readerCalls(calls)).toHaveLength(1)
  })

  it('关掉的读口先回 404，不看参数对不对；HEAD 一样是 404、没有正文', async () => {
    const { service } = spy(off('http.route.tagGraph'))
    const handler = createEvidenceHandler(service)
    expect((await get(handler, '/api/evidence/tags/graph?min_support=abc')).status).toBe(404)
    const head = await get(handler, '/api/evidence/tags/graph', { method: 'HEAD' })
    expect([head.status, await head.text()]).toEqual([404, ''])
  })

  it('设置每次请求现读；读设置失败按缺省值来（读口都开着、缓存 300 秒）', async () => {
    const { service, calls } = spy(async () => { throw new Error('settings down') })
    const handler = createEvidenceHandler(service)
    const res = await get(handler, '/api/evidence/map?tag=a')
    expect([res.status, res.headers.get('cache-control')]).toEqual([200, 'public, max-age=300, stale-while-revalidate=86400'])
    await get(handler, '/api/evidence/map?tag=a')
    expect(calls.filter(([name]) => name === 'settings')).toHaveLength(2)
  })

  it('缓存时长跟着设置走；接入方给了缓存头就用接入方的；HEAD 的 400 没有正文', async () => {
    const { service } = spy(async () => ({ ...defaultSettings(), 'http.cacheMaxAge': 42 }))
    expect((await get(createEvidenceHandler(service), '/api/evidence/tags/graph')).headers.get('cache-control'))
      .toBe('public, max-age=42, stale-while-revalidate=86400')
    expect((await get(createEvidenceHandler(service, { cacheControl: 'private' }), '/api/evidence/tags/graph')).headers.get('cache-control')).toBe('private')
    const head = await get(createEvidenceHandler(service), '/api/evidence/counts', { method: 'HEAD' })
    expect([head.status, await head.text()]).toEqual([400, ''])
  })

  it.each([
    ['/map?tag=a', 'getTagMap', '/map'], ['/map?level=topic&id=T1', 'getNodeMap', '/map'], ['/counts?level=topic&id=T1', 'getCounts', '/counts'],
    ['/tags/counts?tag=a', 'getTagCounts', '/tags/counts'], ['/tags/graph', 'getTagGraph', '/tags/graph'],
  ])('%s：服务的 %s 抛错 ⇒ 500，日志里记的是路径 %s', async (path, method, route) => {
    const { service } = spy()
    const log = jest.fn()
    const boom = { ...service, [method]: async () => { throw new Error('boom') } } as EvidenceService
    const res = await get(createEvidenceHandler(boom, { log }), `/api/evidence${path}`)
    expect([res.status, await res.text(), res.headers.get('cache-control')]).toEqual([500, '{"error":"internal"}', 'no-store'])
    expect(log.mock.calls).toEqual([['[evidence.http] handler failed', { route, error: 'boom' }]])
  })
})
