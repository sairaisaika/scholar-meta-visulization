/**
 * OpenAlex 适配器：
 *   ① 429 退避：按 Retry-After 等一下再试；连续 429 超过上限仍如实失败（null，不当成「零」）；其他非 2xx 不重试；
 *   ② 标签解析三态：网络错误 / 非 2xx / 形状不对都是 `error`，**不是**「查无」；空结果才是 `no_match`；
 *      配上了带 `confidence`：最多 10 条候选里有同名的取同名的（`exact`），没有才取第一条（`first_hit`）；
 *   ③ key 只走 `Authorization: Bearer` 头：不进 URL、不进日志；没配不带；可以传函数现取；
 *   ④ 注入的 fetch / baseUrl 生效；
 *   ⑤ 四级节点 bundle：实体先、同级列表后；祖先从近到远带 parent_id；兄弟去掉自己、带 works_count、不读实体自带的 siblings[]；
 *      id 形状不对不出网；列表失败回残缺 bundle 不回 null；同父超过 100 个翻页（实测 subfield 3312 有 224 个 topic），不足一页不翻。
 */
import { createOpenAlexClient, createOpenAlexSource } from '../src/openalex'

const res = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  ({ ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body })
const tooMany = () => res(429, {}, { 'retry-after': '0.01' })
const grouped = { meta: { count: 10 }, group_by: [{ key: 'article', key_display_name: 'article', count: 10 }] }
const asFetch = (f: jest.Mock) => f as unknown as typeof fetch

describe('OpenAlex · 429 退避', () => {
  const log = jest.fn()
  // @spec SMV-SOURCE-005
  it('429 一次后成功 ⇒ 拿到结果，共打两次', async () => {
    const f = jest.fn().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(res(200, grouped, { 'x-ratelimit-credits-used': '1' }))
    const r = await createOpenAlexClient({ fetch: asFetch(f), log }).groupByWorks('primary_topic.id:T1', 'type')
    expect(r?.total).toBe(10)
    expect(r?.credits).toBe(1)
    expect(f).toHaveBeenCalledTimes(2)
  })
  // @spec SMV-SOURCE-005
  it('连续 429 超过重试上限 ⇒ null，共打三次', async () => {
    const f = jest.fn().mockResolvedValue(tooMany())
    expect(await createOpenAlexClient({ fetch: asFetch(f), log }).groupByWorks('primary_topic.id:T1', 'type')).toBeNull()
    expect(f).toHaveBeenCalledTimes(3)
  })
  // 用例名用写死的标签，不把响应头印进去：HTTP 日期那一例的头里有当次运行的时刻，印进名字的话每次跑名字都不同
  it.each<[string, () => Record<string, string>]>([
    ['{"retry-after":"60"}', () => ({ 'retry-after': '60' })],
    ['{"retry-after":"<一分钟后的 HTTP 日期>"}', () => ({ 'retry-after': new Date(Date.now() + 60_000).toUTCString() })],
    ['{"retry-after":"0","x-ratelimit-remaining":"0"}', () => ({ 'retry-after': '0', 'x-ratelimit-remaining': '0' })],
  ])('长等待或额度耗尽交还宿主，不提前重试：%s', async (_label, headers) => {
    const f = jest.fn().mockResolvedValue(res(429, {}, headers()))
    expect(await createOpenAlexClient({ fetch: asFetch(f), log }).groupByWorks('x', 'type')).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('失败响应记账，重试前重新检查实例预算', async () => {
    const f = jest.fn().mockResolvedValue(res(429, {}, { 'retry-after': '0', 'x-ratelimit-credits-used': '1' }))
    const onCredits = jest.fn()
    const c = createOpenAlexClient({ fetch: asFetch(f), log, dailyCreditBudget: 1, onCredits })
    expect(await c.groupByWorks('x', 'type')).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
    expect(c.creditsSpentToday()).toBe(1)
    expect(onCredits).toHaveBeenCalledWith(1)
  })
  it('坏正文仍记录响应计费，后续付费请求被预算拦截', async () => {
    const f = jest.fn().mockResolvedValue(res(200, null, { 'x-ratelimit-credits-used': '2' }))
    const c = createOpenAlexClient({ fetch: asFetch(f), log, dailyCreditBudget: 2 })
    expect(await c.groupByWorks('x', 'type')).toBeNull()
    expect(await c.groupByWorks('x', 'type')).toBeNull()
    expect(c.creditsSpentToday()).toBe(2)
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('其他非 2xx（如 400）不重试', async () => {
    const f = jest.fn().mockResolvedValue(res(400, {}))
    expect(await createOpenAlexClient({ fetch: asFetch(f), log }).groupByWorks('primary_topic.id:T1', 'type')).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('OpenAlex · 标签解析三态', () => {
  const log = jest.fn()
  const client = (f: jest.Mock) => createOpenAlexClient({ fetch: asFetch(f), log })
  // @spec SMV-SOURCE-001
  it('出错 ≠ 查无', async () => {
    expect(await client(jest.fn().mockRejectedValue(new Error('ECONNRESET'))).resolveTopicForTag('adhd')).toEqual({ kind: 'error' })
    expect(await client(jest.fn().mockResolvedValue(res(503, {}))).resolveTopicForTag('adhd')).toEqual({ kind: 'error' })
    expect(await client(jest.fn().mockResolvedValue(res(200, { results: 'nope' }))).resolveTopicForTag('adhd')).toEqual({ kind: 'error' })
    expect(await client(jest.fn().mockResolvedValue(res(200, { results: [] }))).resolveTopicForTag('焦虑')).toEqual({ kind: 'no_match' })
    expect(await client(jest.fn().mockResolvedValue(res(200, { results: [{ id: 'https://openalex.org/T10537', display_name: 'ADHD', works_count: 9 }] })))
      .resolveTopicForTag('adhd')).toEqual({ kind: 'matched', external_id: 'T10537', display_name: 'ADHD', works_count: 9, confidence: 'exact' })
  })
  it('配上了要说多有把握：候选里有同名的取同名的（哪怕不排第一），没有才取第一条并标 first_hit', async () => {
    const results = [
      { id: 'https://openalex.org/T1', display_name: 'Anxiety and Depression in Adolescents', works_count: 50 },
      { id: 'https://openalex.org/T2', display_name: 'Anxiety', works_count: 7 },
    ]
    expect(await client(jest.fn().mockResolvedValue(res(200, { results }))).resolveTopicForTag('#ANXIETY'))
      .toEqual({ kind: 'matched', external_id: 'T2', display_name: 'Anxiety', works_count: 7, confidence: 'exact' })
    // 短词的第一条常常只是字面上沾边：照样给出候选，但如实标 first_hit，不冒充确定的对应
    const plasma = [{ id: 'https://openalex.org/T3', display_name: 'Plasma Diagnostics and Applications', works_count: 900 }]
    expect(await client(jest.fn().mockResolvedValue(res(200, { results: plasma }))).resolveTopicForTag('app'))
      .toEqual({ kind: 'matched', external_id: 'T3', display_name: 'Plasma Diagnostics and Applications', works_count: 900, confidence: 'first_hit' })
  })
  it('一次最多看 10 条候选；第 11 条以后的同名主题不算', async () => {
    const results = Array.from({ length: 12 }, (_, i) => ({ id: `https://openalex.org/T${i + 1}`, display_name: i === 10 ? 'Sleep' : `Sleep topic ${i + 1}`, works_count: 1 }))
    const r = await client(jest.fn().mockResolvedValue(res(200, { results }))).resolveTopicForTag('sleep')
    expect(r).toMatchObject({ kind: 'matched', external_id: 'T1', confidence: 'first_hit' })
  })
  it('空白标签不出网', async () => {
    const f = jest.fn()
    expect(await client(f).resolveTopicForTag('   ')).toEqual({ kind: 'no_match' })
    expect(f).not.toHaveBeenCalled()
  })
  it('标签原样去问（不翻译、不改写），只做 URL 编码', async () => {
    const f = jest.fn().mockResolvedValue(res(200, { results: [] }))
    await client(f).resolveTopicForTag('焦虑')
    expect(f.mock.calls[0][0]).toBe(`https://api.openalex.org/autocomplete/topics?q=${encodeURIComponent('焦虑')}`)
  })
})

describe('OpenAlex · API key', () => {
  it('没配不带 Authorization', async () => {
    const f = jest.fn().mockResolvedValue(res(200, { results: [] }))
    await createOpenAlexClient({ fetch: asFetch(f) }).resolveTopicForTag('adhd')
    expect((f.mock.calls[0][1] as { headers: Record<string, string> }).headers.authorization).toBeUndefined()
  })
  // @spec SMV-SOURCE-007
  it('配了只进请求头：不进 URL、不进日志（含失败日志）；函数形式每次现取', async () => {
    const log = jest.fn()
    let key = 'sk-test-123'
    const f = jest.fn().mockResolvedValueOnce(res(200, { results: [] })).mockResolvedValueOnce(res(500, {})).mockResolvedValueOnce(res(200, { results: [] }))
    const c = createOpenAlexClient({ fetch: asFetch(f), log, apiKey: () => key })
    await c.resolveTopicForTag('adhd')
    await c.groupByWorks('primary_topic.id:T1', 'type')
    key = 'sk-rotated'
    await c.resolveTopicForTag('adhd')
    const calls = f.mock.calls as Array<[string, { headers: Record<string, string> }]>
    expect(calls[0][1].headers.authorization).toBe('Bearer sk-test-123')
    expect(calls[2][1].headers.authorization).toBe('Bearer sk-rotated')
    for (const [url] of calls) { expect(url).not.toContain('sk-'); expect(url).not.toMatch(/api_key=/) }
    expect(log).toHaveBeenCalled()
    expect(JSON.stringify(log.mock.calls)).not.toContain('sk-')
  })
  it('baseUrl 可换（去掉结尾斜杠）', async () => {
    const f = jest.fn().mockResolvedValue(res(200, { results: [] }))
    await createOpenAlexClient({ fetch: asFetch(f), baseUrl: 'https://mirror.example.org/' }).resolveTopicForTag('adhd')
    expect(f.mock.calls[0][0]).toMatch(/^https:\/\/mirror\.example\.org\/autocomplete\/topics\?q=adhd$/)
  })
})

describe('OpenAlex · fetchNodeBundle（四级节点：实体 + 同父兄弟列表）', () => {
  const SEL = 'select=id,display_name,works_count&per_page=100'
  const field27 = { id: 'https://openalex.org/fields/27', display_name: 'Medicine' }
  const domain4 = { id: 'https://openalex.org/domains/4', display_name: 'Health Sciences' }
  const urls = (f: jest.Mock) => f.mock.calls.map((c) => c[0] as string)
  const brief = (t: { level: string; id: string; parent_id: string | null }) => [t.level, t.id, t.parent_id]

  it('subfield：祖先 [field, domain]；兄弟走 /subfields?filter=field.id 列表，去掉自己、带 works_count、parent_id 指向 field', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, {
        id: 'https://openalex.org/subfields/2738', display_name: 'Psychiatry and Mental health', description: 'desc', works_count: 4321,
        field: field27, domain: domain4,
        // 实体自带的 siblings[] 在 subfield 级是「全部 252 个 subfield」而非同父兄弟——必须不读
        siblings: [{ id: 'https://openalex.org/subfields/1101', display_name: 'Decoy from another field' }],
      }))
      .mockResolvedValueOnce(res(200, { results: [
        { id: 'https://openalex.org/subfields/2738', display_name: 'Psychiatry and Mental health', works_count: 4321 },
        { id: 'https://openalex.org/subfields/2739', display_name: 'Neurology', works_count: 123 },
      ] }))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('subfield', '2738')
    expect(urls(f)).toEqual(['https://api.openalex.org/subfields/2738', `https://api.openalex.org/subfields?filter=field.id:27&${SEL}`])
    expect(b?.node).toEqual({
      id: 'openalex:2738', source: 'openalex', external_id: '2738', level: 'subfield',
      display_name: 'Psychiatry and Mental health', description: 'desc', parent_id: 'openalex:27', works_count: 4321,
    })
    expect(b?.ancestors.map(brief)).toEqual([['field', 'openalex:27', 'openalex:4'], ['domain', 'openalex:4', null]])
    expect(b?.siblings).toEqual([expect.objectContaining({
      id: 'openalex:2739', level: 'subfield', display_name: 'Neurology', works_count: 123, parent_id: 'openalex:27',
    })])
    expect(b?.siblings.map((s) => s.id)).not.toContain('openalex:1101')
  })

  it('field：祖先只有 domain；兄弟走 /fields?filter=domain.id', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/fields/27', display_name: 'Medicine', works_count: 99, domain: domain4 }))
      .mockResolvedValueOnce(res(200, { results: [
        { id: 'https://openalex.org/fields/27', display_name: 'Medicine', works_count: 99 },
        { id: 'https://openalex.org/fields/32', display_name: 'Psychology', works_count: 42 },
      ] }))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('field', '27')
    expect(urls(f)).toEqual(['https://api.openalex.org/fields/27', `https://api.openalex.org/fields?filter=domain.id:4&${SEL}`])
    expect(brief(b!.node)).toEqual(['field', 'openalex:27', 'openalex:4'])
    expect(b?.ancestors.map(brief)).toEqual([['domain', 'openalex:4', null]])
    expect(b?.siblings.map((s) => [s.id, s.works_count, s.parent_id])).toEqual([['openalex:32', 42, 'openalex:4']])
  })

  it('domain：没有祖先、parent_id 为 null；兄弟 = /domains 全部（去掉自己）', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/domains/4', display_name: 'Health Sciences', works_count: 7 }))
      .mockResolvedValueOnce(res(200, { results: [
        { id: 'https://openalex.org/domains/1', display_name: 'Life Sciences', works_count: 1 },
        { id: 'https://openalex.org/domains/4', display_name: 'Health Sciences', works_count: 7 },
        { id: 'https://openalex.org/domains/2', display_name: 'Social Sciences', works_count: 2 },
      ] }))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('domain', '4')
    expect(urls(f)).toEqual(['https://api.openalex.org/domains/4', `https://api.openalex.org/domains?${SEL}`])
    expect(brief(b!.node)).toEqual(['domain', 'openalex:4', null])
    expect(b?.ancestors).toEqual([])
    // 约定：兄弟按 works_count 从多到少，不管外部源列表的缺省顺序
    expect(b?.siblings.map((s) => [s.id, s.works_count, s.parent_id])).toEqual([['openalex:2', 2, null], ['openalex:1', 1, null]])
  })
  it('约定：兄弟按 works_count 从多到少；没有篇数的排最后；同数按 id', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/domains/4', display_name: 'Health Sciences', works_count: 7 }))
      .mockResolvedValueOnce(res(200, { results: [
        { id: 'https://openalex.org/domains/3', display_name: 'C', works_count: null },
        { id: 'https://openalex.org/domains/2', display_name: 'B', works_count: 5 },
        { id: 'https://openalex.org/domains/1', display_name: 'A', works_count: 5 },
        { id: 'https://openalex.org/domains/5', display_name: 'E', works_count: 9 },
      ] }))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('domain', '4')
    expect(b?.siblings.map((s) => s.id)).toEqual(['openalex:5', 'openalex:1', 'openalex:2', 'openalex:3'])
  })

  it('topic：三级祖先；兄弟走 /topics?filter=subfield.id 而不是实体自带的 siblings[]；fetchTopicBundle 是同一条路的薄包装', async () => {
    const topicEntity = {
      id: 'https://openalex.org/T10537', display_name: 'ADHD', works_count: 110442,
      subfield: { id: 'https://openalex.org/subfields/2738', display_name: 'Psychiatry and Mental health' }, field: field27, domain: domain4,
      siblings: [{ id: 'https://openalex.org/T99999', display_name: 'Inline decoy' }],
    }
    const topicList = { results: [
      { id: 'https://openalex.org/T10537', display_name: 'ADHD', works_count: 110442 },
      { id: 'https://openalex.org/T10001', display_name: 'Autism', works_count: 88 },
    ] }
    const f = jest.fn().mockResolvedValueOnce(res(200, topicEntity)).mockResolvedValueOnce(res(200, topicList))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('topic', 'T10537')
    expect(urls(f)).toEqual(['https://api.openalex.org/topics/T10537', `https://api.openalex.org/topics?filter=subfield.id:2738&${SEL}`])
    expect(brief(b!.node)).toEqual(['topic', 'openalex:T10537', 'openalex:2738'])
    expect(b?.ancestors.map(brief)).toEqual([
      ['subfield', 'openalex:2738', 'openalex:27'], ['field', 'openalex:27', 'openalex:4'], ['domain', 'openalex:4', null],
    ])
    expect(b?.siblings.map((s) => [s.id, s.works_count, s.parent_id])).toEqual([['openalex:T10001', 88, 'openalex:2738']])

    const g = jest.fn().mockResolvedValueOnce(res(200, topicEntity)).mockResolvedValueOnce(res(200, topicList))
    const t = await createOpenAlexClient({ fetch: asFetch(g), log: jest.fn() }).fetchTopicBundle('T10537')
    expect(g).toHaveBeenCalledTimes(2)
    expect(t?.topic).toEqual(b?.node)
    expect(t?.ancestors).toEqual(b?.ancestors)
    // 兄弟来自列表（带 works_count），不是实体内联的那一份
    expect(t?.siblings.map((s) => [s.id, s.works_count])).toEqual([['openalex:T10001', 88]])
  })

  it('id 形状不对 ⇒ null，且不出网（主题 T…，上级三级纯数字）', async () => {
    const f = jest.fn()
    const c = createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() })
    expect(await c.fetchNodeBundle('topic', '2738')).toBeNull()
    expect(await c.fetchNodeBundle('subfield', 'T10537')).toBeNull()
    expect(await c.fetchNodeBundle('field', 'abc')).toBeNull()
    expect(await c.fetchNodeBundle('domain', '')).toBeNull()
    expect(await c.fetchNodeBundle('subfield', '27/../works')).toBeNull()
    expect(await c.fetchTopicBundle('2738')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })

  it('实体拿到、列表 500 ⇒ 残缺 bundle（siblings []）而不是 null，并记一条日志', async () => {
    const log = jest.fn()
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/subfields/2738', display_name: 'Psychiatry and Mental health', field: field27, domain: domain4 }))
      .mockResolvedValueOnce(res(500, {}))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log }).fetchNodeBundle('subfield', '2738')
    expect(b).not.toBeNull()
    expect(b?.node.id).toBe('openalex:2738')
    expect(b?.ancestors).toHaveLength(2)
    expect(b?.siblings).toEqual([])
    expect(log.mock.calls.some(([m]) => String(m).includes('partial bundle'))).toBe(true)
  })

  it('实体 404 / 形状不对 ⇒ null，不再去打列表', async () => {
    const f = jest.fn().mockResolvedValueOnce(res(404, {}))
    expect(await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('field', '27')).toBeNull()
    expect(f).toHaveBeenCalledTimes(1)
    const g = jest.fn().mockResolvedValueOnce(res(200, { display_name: 'no id' }))
    expect(await createOpenAlexClient({ fetch: asFetch(g), log: jest.fn() }).fetchNodeBundle('field', '27')).toBeNull()
    expect(g).toHaveBeenCalledTimes(1)
  })

  // 2026-09-28 `/topics?group_by=subfield.id` 核对：subfield 3312 有 224 个 topic，超过 per_page 上限 200——只打一页会悄悄少 24 个兄弟
  const sub3312 = { id: 'https://openalex.org/subfields/3312', display_name: 'Sociology and Political Science' }
  const topicPage = (from: number, to: number) => ({
    meta: { count: 224 },
    results: Array.from({ length: to - from + 1 }, (_, i) => ({ id: `https://openalex.org/T${from + i}`, display_name: `t${from + i}`, works_count: 1 })),
  })

  it('同父超过 100 个 ⇒ 三页显式 &page=2/3，兄弟拼齐（224 − 自己 = 223）', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/T1', display_name: 't1', subfield: sub3312, field: field27, domain: domain4 }))
      .mockResolvedValueOnce(res(200, topicPage(1, 100)))
      .mockResolvedValueOnce(res(200, topicPage(101, 200)))
      .mockResolvedValueOnce(res(200, topicPage(201, 224)))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('topic', 'T1')
    expect(urls(f)).toEqual([
      'https://api.openalex.org/topics/T1',
      `https://api.openalex.org/topics?filter=subfield.id:3312&${SEL}`,
      `https://api.openalex.org/topics?filter=subfield.id:3312&${SEL}&page=2`,
      `https://api.openalex.org/topics?filter=subfield.id:3312&${SEL}&page=3`,
    ])
    expect(b?.siblings).toHaveLength(223)
    expect(b?.siblings.map((s) => s.id)).not.toContain('openalex:T1')
    expect(b?.siblings.find((s) => s.id === 'openalex:T224')).toEqual(expect.objectContaining({ parent_id: 'openalex:3312', works_count: 1 }))
  })

  // @spec SMV-SOURCE-023
  it.each([['缺失', undefined], ['负数', -1], ['小数', 100.5], ['字符串', '224']])('一页恰好放满而总数%s ⇒ 标 partial、停下不翻页；没放满就是全部', async (_name, count) => {
    const entity = { id: 'https://openalex.org/T1', display_name: 't1', subfield: sub3312, field: field27, domain: domain4 }
    const results = topicPage(1, 100).results
    const f = jest.fn().mockResolvedValueOnce(res(200, entity)).mockResolvedValue(res(200, { meta: { count }, results }))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeBundle('topic', 'T1')
    expect([f.mock.calls.length, b?.siblings.length, b?.partial]).toEqual([2, 99, true])
    const kids = await createOpenAlexClient({ fetch: asFetch(jest.fn().mockResolvedValue(res(200, { results }))), log: jest.fn() }).fetchNodeChildren('subfield', '3312')
    expect([kids?.children.length, kids?.partial]).toEqual([100, true])
    const short = jest.fn().mockResolvedValueOnce(res(200, entity)).mockResolvedValue(res(200, { meta: { count }, results: results.slice(0, 99) }))
    expect((await createOpenAlexClient({ fetch: asFetch(short), log: jest.fn() }).fetchNodeBundle('topic', 'T1'))?.partial).toBeUndefined()
  })

  // @spec SMV-SOURCE-023
  it('总数说还有、列表却提前断了（后一页是空的，或头一页就不够）⇒ 标 partial；总数对得上不标', async () => {
    const page = (count: number, n: number) => res(200, { meta: { count }, results: topicPage(1, 100).results.slice(0, n) })
    const kids = async (...pages: Array<ReturnType<typeof res>>) => {
      const f = jest.fn(); for (const p of pages) f.mockResolvedValueOnce(p)
      const r = await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).fetchNodeChildren('subfield', '3312')
      return [f.mock.calls.length, r?.children.length, r?.partial]
    }
    expect(await kids(page(120, 100), page(120, 0))).toEqual([2, 100, true])
    expect(await kids(page(2, 0))).toEqual([1, undefined, undefined]) // 一个都没拿到 ⇒ null（这次没取到），不是「没有往里的一层」
    const bare = res(200, { results: [] })
    expect(await kids(page(120, 100), bare)).toEqual([2, 100, true]) // 后一页没写总数：前一页写过的还算数
    expect(await kids(page(40, 40))).toEqual([1, 40, undefined])
    expect(await kids(page(0, 0))).toEqual([1, 0, undefined])
  })

  it('第二页没拿到 ⇒ 第一页的兄弟照留（残缺 bundle）并记日志；不足一页时不翻页', async () => {
    const log = jest.fn()
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/T1', display_name: 't1', subfield: sub3312, field: field27, domain: domain4 }))
      .mockResolvedValueOnce(res(200, topicPage(1, 100)))
      .mockResolvedValueOnce(res(500, {}))
    const b = await createOpenAlexClient({ fetch: asFetch(f), log }).fetchNodeBundle('topic', 'T1')
    expect(f).toHaveBeenCalledTimes(3)
    expect(b?.siblings).toHaveLength(99)
    expect(log.mock.calls.some(([m, d]) => String(m).includes('partial bundle') && (d as { page?: number }).page === 2)).toBe(true)

    // meta.count 说只有 16 个 ⇒ 一页收工，不打第二页
    const g = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/T10537', display_name: 'ADHD', subfield: { id: 'https://openalex.org/subfields/2738', display_name: 'Psychiatry and Mental health' }, field: field27, domain: domain4 }))
      .mockResolvedValueOnce(res(200, { meta: { count: 16 }, results: topicPage(1, 16).results }))
    const t = await createOpenAlexClient({ fetch: asFetch(g), log: jest.fn() }).fetchNodeBundle('topic', 'T10537')
    expect(g).toHaveBeenCalledTimes(2)
    expect(t?.siblings).toHaveLength(16)
  })
})

describe('OpenAlex · 下钻（0.4.0）：往里一层与作品细节', () => {
  const SEL = 'select=id,display_name,works_count&per_page=100'
  const urls = (f: jest.Mock) => f.mock.calls.map((c) => c[0] as string)
  const client = (f: jest.Mock, log = jest.fn()) => createOpenAlexClient({ fetch: asFetch(f), log })

  it('往里一层：大类 → 领域 → 子领域 → 主题，各走按父过滤的列表；parent_id 指回本节点；按篇数从多到少', async () => {
    const page = (path: string, ids: Array<[string, number | null]>) => ({ meta: { count: ids.length }, results: ids.map(([id, n]) => ({ id: `https://openalex.org/${path}${id}`, display_name: `n${id}`, ...(n === null ? {} : { works_count: n }) })) })
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, page('fields/', [['27', 10], ['32', 30]])))
      .mockResolvedValueOnce(res(200, page('subfields/', [['2738', 5]])))
      .mockResolvedValueOnce(res(200, page('', [['T1', null], ['T2', 7]])))
    const c = client(f)
    const d = await c.fetchNodeChildren('domain', '4')
    const fl = await c.fetchNodeChildren('field', '27')
    const s = await c.fetchNodeChildren('subfield', '2738')
    expect(urls(f)).toEqual([
      `https://api.openalex.org/fields?filter=domain.id:4&${SEL}`,
      `https://api.openalex.org/subfields?filter=field.id:27&${SEL}`,
      `https://api.openalex.org/topics?filter=subfield.id:2738&${SEL}`,
    ])
    expect(d?.children.map((x) => [x.level, x.external_id, x.works_count, x.parent_id])).toEqual([['field', '32', 30, 'openalex:4'], ['field', '27', 10, 'openalex:4']])
    expect(fl?.children.map((x) => x.id)).toEqual(['openalex:2738'])
    expect(s?.children.map((x) => [x.level, x.external_id, x.works_count])).toEqual([['topic', 'T2', 7], ['topic', 'T1', null]])
    expect(d && 'partial' in d).toBe(false)
  })
  it('主题级（外部树往里没有了）与 id 形状不对 ⇒ null，且不出网', async () => {
    const f = jest.fn()
    expect(await client(f).fetchNodeChildren('topic', 'T10537')).toBeNull()
    expect(await client(f).fetchNodeChildren('field', 'T27')).toBeNull()
    expect(await client(f).fetchNodeChildren('subfield', '27&select=x')).toBeNull()
    expect(f).not.toHaveBeenCalled()
  })
  it('第一页没拿到 ⇒ null（这次没问成，不是「往里没有」）；后面的页没拿到 ⇒ 已拿到的照留并标 partial', async () => {
    expect(await client(jest.fn().mockResolvedValue(res(500, {}))).fetchNodeChildren('field', '27')).toBeNull()
    const log = jest.fn()
    const big = { meta: { count: 224 }, results: Array.from({ length: 200 }, (_, i) => ({ id: `https://openalex.org/T${i + 1}`, display_name: `t${i + 1}`, works_count: 1 })) }
    const f = jest.fn().mockResolvedValueOnce(res(200, big)).mockResolvedValueOnce(res(500, {}))
    const r = await client(f, log).fetchNodeChildren('subfield', '3312')
    expect(urls(f)[1]).toBe(`https://api.openalex.org/topics?filter=subfield.id:3312&${SEL}&page=2`)
    expect(r?.children).toHaveLength(200)
    expect(r?.partial).toBe(true)
    expect(log.mock.calls.some(([m]) => String(m).includes('children unavailable'))).toBe(true)
  })
  it('外部源接口：children 走同一条路', async () => {
    const f = jest.fn().mockResolvedValue(res(200, { meta: { count: 1 }, results: [{ id: 'https://openalex.org/fields/27', display_name: 'Medicine', works_count: 9 }] }))
    const src = createOpenAlexSource({ fetch: asFetch(f), log: jest.fn() })
    expect((await src.children!('domain', '4'))?.children.map((x) => x.display_name)).toEqual(['Medicine'])
  })

  it('作品：多取发表来源、开放获取地址、自己挂的主题与引用；引用只留同一批里的（去重、不连自己）', async () => {
    const W = (n: number) => `https://openalex.org/W${n}`
    const f = jest.fn().mockResolvedValue(res(200, { results: [
      {
        id: W(1), title: 'One', publication_year: 2020, type: 'article', doi: 'https://doi.org/10.1/one',
        open_access: { is_oa: true, oa_status: 'green', oa_url: 'https://repo.example.org/one.pdf' },
        primary_location: { source: { id: 'https://openalex.org/S1', display_name: 'Journal One', type: 'journal', is_oa: false, issn_l: '1234-5678', host_organization_name: 'Publisher P' } },
        topics: Array.from({ length: 7 }, (_, i) => ({ id: `https://openalex.org/T${i + 1}`, display_name: `Topic ${i + 1}`, score: 0.9 })),
        referenced_works: [W(2), W(2), W(1), W(99), 'not-a-url'],
      },
      {
        id: W(2), title: 'Two', publication_year: 2019, type: 'preprint',
        open_access: { is_oa: false, oa_url: null },
        primary_location: { source: null, landing_page_url: 'https://x.example' },
        topics: [{ id: 'https://openalex.org/T5', display_name: 'Topic 5' }],
        referenced_works: [W(1)],
      },
      { id: W(3), title: 'Three', open_access: { is_oa: true, oa_url: 'javascript:alert(1)' }, primary_location: { source: { id: 'https://openalex.org/S3', display_name: 'Repo' } } },
    ] }))
    const recs = (await client(f).fetchWorksForNode('topic', 'T1', 3))!
    expect(urls(f)[0]).toContain('select=id,doi,title,publication_year,type,cited_by_count,open_access,authorships,primary_location,topics,referenced_works')
    const [one, two, three] = recs
    expect(one.venue).toEqual({ id: 'openalex:S1', name: 'Journal One', type: 'journal', is_oa: false, issn_l: '1234-5678', publisher: 'Publisher P' })
    expect(one.oa_url).toBe('https://repo.example.org/one.pdf')
    expect(one.topics?.map((t) => t.id)).toEqual(['openalex:T1', 'openalex:T2', 'openalex:T3', 'openalex:T4', 'openalex:T5'])
    expect(one.topics?.[0]).toEqual({ id: 'openalex:T1', display_name: 'Topic 1' })
    expect(one.cites).toEqual(['openalex:W2'])
    expect(two.venue).toBeNull()
    expect(two.oa_url).toBeNull()
    expect(two.cites).toEqual(['openalex:W1'])
    // 只放 http(s) 链接；不完整的来源字段回 null
    expect(three.oa_url).toBeNull()
    expect(three.venue).toEqual({ id: 'openalex:S3', name: 'Repo', type: null, is_oa: null, issn_l: null, publisher: null })
    expect(three.topics).toEqual([])
    expect('cites' in three).toBe(false)
  })
})

describe('OpenAlex · 单篇名片与标题搜索（0.6.0）', () => {
  const urls = (f: jest.Mock) => f.mock.calls.map((c) => c[0] as string)
  const client = (f: jest.Mock, log = jest.fn()) => createOpenAlexClient({ fetch: asFetch(f), log })
  const work = {
    id: 'https://openalex.org/W2741809807', doi: 'https://doi.org/10.1136/BMJ.L4898', ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/31462531' },
    title: '  RoB 2: a revised tool ', publication_year: 2019, type: 'article', language: 'en', cited_by_count: 12345, is_retracted: false,
    authorships: [{ author: { display_name: 'A One' } }, { author: { display_name: 'B Two' } }, { author: {} }],
    primary_location: { source: { id: 'https://openalex.org/S1', display_name: 'BMJ', type: 'journal', is_oa: false, issn_l: '0959-8138', host_organization_name: 'BMJ' } },
    open_access: { is_oa: true, oa_url: 'https://www.bmj.com/content/366/bmj.l4898' },
    topics: [{ id: 'https://openalex.org/T1', display_name: 'Topic 1' }, { id: 'https://openalex.org/T2', display_name: 'Topic 2' }],
    keywords: [{ id: 'https://openalex.org/keywords/x', display_name: 'Risk of bias' }, { display_name: ' ' }],
    mesh: [{ descriptor_name: 'Bias' }, { descriptor_name: 'Bias' }, { descriptor_name: 'Randomized Controlled Trials as Topic' }],
    abstract_inverted_index: { Assessing: [0], risk: [1], of: [2], bias: [3], 'is': [4], essential: [5] },
  }

  it('DOI → 名片：编号归一、作者/主题/关键词/MeSH 去空去重、摘要从倒排索引拼回、单实体带 select', async () => {
    const f = jest.fn().mockResolvedValue(res(200, work, { 'x-ratelimit-credits-used': '0' }))
    const r = await client(f).fetchWorkCard({ kind: 'doi', value: '10.1136/bmj.l4898' })
    expect(urls(f)[0]).toMatch(/^https:\/\/api\.openalex\.org\/works\/doi:10\.1136%2Fbmj\.l4898\?select=id,doi,ids,title/)
    expect(r.kind).toBe('found')
    if (r.kind !== 'found') return
    expect(r.card).toEqual({
      id: 'openalex:W2741809807', doi: '10.1136/bmj.l4898', pmid: '31462531', title: 'RoB 2: a revised tool', year: 2019,
      authors: ['A One', 'B Two'],
      venue: { id: 'openalex:S1', name: 'BMJ', type: 'journal', is_oa: false, issn_l: '0959-8138', publisher: 'BMJ' },
      publication_type: 'article',
      topics: [{ id: 'openalex:T1', display_name: 'Topic 1' }, { id: 'openalex:T2', display_name: 'Topic 2' }],
      keywords: ['Risk of bias'], mesh: ['Bias', 'Randomized Controlled Trials as Topic'],
      abstract: 'Assessing risk of bias is essential', language: 'en', cited_by_count: 12345, is_open_access: true,
      oa_url: 'https://www.bmj.com/content/366/bmj.l4898', is_retracted: false,
    })
  })
  it('名片请求的 select 整串：十六列一列不少（少一列，名片上对应的字段就静悄悄变成空）', async () => {
    const f = jest.fn().mockResolvedValue(res(200, work))
    await client(f).fetchWorkCard({ kind: 'openalex', value: 'W2741809807' })
    expect(urls(f)[0]).toBe('https://api.openalex.org/works/W2741809807?select=id,doi,ids,title,publication_year,type,authorships,'
      + 'primary_location,open_access,topics,keywords,mesh,cited_by_count,language,abstract_inverted_index,is_retracted')
  })
  it('先 429 再 404 ⇒ 重试之后仍认得「明确没有」：名片回 not_found，不是 error', async () => {
    const f = jest.fn().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(res(404, { error: 'not found' }))
    expect(await client(f).fetchWorkCard({ kind: 'pmid', value: '31462531' })).toEqual({ kind: 'not_found' })
    expect(f).toHaveBeenCalledTimes(2)
  })
  it('W 编号与 PMID 各走自己的路径；404 是 not_found，其他失败与坏形状是 error（不是「没有」）', async () => {
    const f = jest.fn()
      .mockResolvedValueOnce(res(200, work))
      .mockResolvedValueOnce(res(404, { error: 'not found' }))
      .mockResolvedValueOnce(res(500, {}))
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/W1' }))
      .mockRejectedValueOnce(new Error('offline'))
    const c = client(f)
    expect((await c.fetchWorkCard({ kind: 'openalex', value: 'W2741809807' })).kind).toBe('found')
    expect(await c.fetchWorkCard({ kind: 'pmid', value: '31462531' })).toEqual({ kind: 'not_found' })
    expect(await c.fetchWorkCard({ kind: 'doi', value: '10.1/x' })).toEqual({ kind: 'error' })
    expect(await c.fetchWorkCard({ kind: 'doi', value: '10.1/y' })).toEqual({ kind: 'error' })
    expect(await c.fetchWorkCard({ kind: 'doi', value: '10.1/z' })).toEqual({ kind: 'error' })
    expect(urls(f)[0]).toContain('/works/W2741809807?select=')
    expect(urls(f)[1]).toContain('/works/pmid:31462531?select=')
  })
  it('链接与标题不是一篇确定的论文 ⇒ not_found、不出网；编号形状不对也不出网', async () => {
    const f = jest.fn()
    const c = client(f)
    expect(await c.fetchWorkCard({ kind: 'url', value: 'https://example.org/a' })).toEqual({ kind: 'not_found' })
    expect(await c.fetchWorkCard({ kind: 'title', value: 'Some title' })).toEqual({ kind: 'not_found' })
    expect(await c.fetchWorkCard({ kind: 'openalex', value: 'T123' })).toEqual({ kind: 'not_found' })
    expect(f).not.toHaveBeenCalled()
  })
  it('超长摘要截断到 1500 字符并加省略号；缺摘要为 null', async () => {
    const long = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`word${i}`, [i]]))
    const f = jest.fn().mockResolvedValueOnce(res(200, { ...work, abstract_inverted_index: long })).mockResolvedValueOnce(res(200, { ...work, abstract_inverted_index: undefined }))
    const c = client(f)
    const a = await c.fetchWorkCard({ kind: 'openalex', value: 'W1' })
    const b = await c.fetchWorkCard({ kind: 'openalex', value: 'W1' })
    expect(a.kind === 'found' && a.card.abstract!.length).toBe(1500)
    expect(a.kind === 'found' && a.card.abstract!.endsWith('…')).toBe(true)
    expect(b.kind === 'found' && b.card.abstract).toBeNull()
  })
  it('标题搜索走 autocomplete（免费路径，预算用完也放行）；候选映射；问到了没有 ⇒ []；坏形状 ⇒ null；空串不出网', async () => {
    const hits = { results: [
      { id: 'https://openalex.org/W1', display_name: 'One', hint: 'A One, B Two', external_id: 'https://doi.org/10.1136/ONE', cited_by_count: 3, publication_year: 2020 },
      { id: 'https://openalex.org/A9', display_name: 'An author, not a work' },
      { id: 'https://openalex.org/W2', display_name: 'Two', hint: '  ' },
    ] }
    const f = jest.fn().mockResolvedValueOnce(res(200, hits)).mockResolvedValueOnce(res(200, { results: [] })).mockResolvedValueOnce(res(200, { nope: 1 }))
    const c = createOpenAlexClient({ fetch: asFetch(f), log: jest.fn(), dailyCreditBudget: 0 })
    expect(await c.autocompleteWorks('  cognitive   behavioural ')).toEqual([
      { id: 'openalex:W1', title: 'One', hint: 'A One, B Two', doi: '10.1136/one', year: 2020, cited_by_count: 3 },
      { id: 'openalex:W2', title: 'Two', hint: null, doi: null, year: null, cited_by_count: null },
    ])
    expect(urls(f)[0]).toBe('https://api.openalex.org/autocomplete/works?q=cognitive%20behavioural')
    expect(await c.autocompleteWorks('x')).toEqual([])
    expect(await c.autocompleteWorks('x')).toBeNull()
    expect(await c.autocompleteWorks('   ')).toEqual([])
    expect(f).toHaveBeenCalledTimes(3)
  })
  it('名片查询也受预算约束之外：单实体路径不免费时按预算拦（预算 0 ⇒ 直接 error，不出网）', async () => {
    const f = jest.fn()
    const c = createOpenAlexClient({ fetch: asFetch(f), log: jest.fn(), dailyCreditBudget: 0 })
    expect(await c.fetchWorkCard({ kind: 'openalex', value: 'W1' })).toEqual({ kind: 'error' })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('OpenAlex · 节点不存在与没问成分开；日志不带读者在看的话题', () => {
  // @spec SMV-SOURCE-010
  it('实体回 404 ⇒ not_found；其他失败 ⇒ null；找到了 ⇒ found 带整包；fetchNodeBundle 照旧两种都回 null', async () => {
    const gone = jest.fn().mockResolvedValue(res(404, { error: 'not found' }))
    const c = createOpenAlexClient({ fetch: asFetch(gone), log: jest.fn() })
    expect(await c.lookupNode('topic', 'T99999')).toEqual({ kind: 'not_found' })
    expect(await c.fetchNodeBundle('topic', 'T99999')).toBeNull()
    expect(await createOpenAlexSource(c).nodeLookup!('topic', 'T99999')).toEqual({ kind: 'not_found' })
    const down = createOpenAlexClient({ fetch: asFetch(jest.fn().mockResolvedValue(res(500, {}))), log: jest.fn() })
    expect(await down.lookupNode('topic', 'T99999')).toBeNull()
    expect(await createOpenAlexSource(down).nodeLookup!('topic', 'T99999')).toBeNull()
    // 编号形状不对：不出网，也不说成「外部源里没有」
    const f = jest.fn()
    expect(await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).lookupNode('topic', '123')).toBeNull()
    expect(f).not.toHaveBeenCalled()
    const ok = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/domains/4', display_name: 'Health Sciences', works_count: 7 }))
      .mockResolvedValueOnce(res(200, { results: [{ id: 'https://openalex.org/domains/1', display_name: 'Life Sciences', works_count: 1 }] }))
    const found = await createOpenAlexClient({ fetch: asFetch(ok), log: jest.fn() }).lookupNode('domain', '4')
    expect(found).toMatchObject({ kind: 'found', bundle: { node: { id: 'openalex:4' }, siblings: [{ id: 'openalex:1' }] } })
  })

  it('先 429 再 404 ⇒ 重试之后节点仍是 not_found，不是「没问成」', async () => {
    const f = jest.fn().mockResolvedValueOnce(tooMany()).mockResolvedValueOnce(res(404, { error: 'not found' }))
    expect(await createOpenAlexClient({ fetch: asFetch(f), log: jest.fn() }).lookupNode('topic', 'T99999')).toEqual({ kind: 'not_found' })
    expect(f).toHaveBeenCalledTimes(2)
  })

  // @spec SMV-SOURCE-012
  it('请求失败的日志只有哪一类请求、错误信息与计数：没有查询串、标签、节点编号、文献编号', async () => {
    const log = jest.fn()
    const boom = createOpenAlexClient({ fetch: asFetch(jest.fn().mockRejectedValue(new Error('fetch failed'))), log })
    await boom.suggestTopicsForTag('SecretTagQ')
    await boom.fetchNodeBundle('topic', 'T10537')
    await boom.fetchWorkCard({ kind: 'doi', value: '10.1234/secret.paper' })
    await boom.fetchWorksForNode('subfield', '2738', 5)
    const bad = createOpenAlexClient({ fetch: asFetch(jest.fn().mockResolvedValue(res(500, {}))), log })
    await bad.suggestTopicsForTag('SecretTagQ')
    await bad.countWorks('primary_topic.id:T10537')
    const odd = createOpenAlexClient({ fetch: asFetch(jest.fn().mockResolvedValue(res(200, { meta: {} }))), log })
    await odd.countWorks('primary_topic.id:T10537')
    await odd.groupByWorks('primary_topic.id:T10537', 'type')
    // 兄弟列表没拿到（实体拿到了）
    const half = jest.fn()
      .mockResolvedValueOnce(res(200, { id: 'https://openalex.org/T10537', display_name: 'X', subfield: { id: 'https://openalex.org/subfields/2738', display_name: 'S' } }))
      .mockResolvedValue(res(500, {}))
    await createOpenAlexClient({ fetch: asFetch(half), log }).fetchNodeBundle('topic', 'T10537')
    expect(log.mock.calls.length).toBeGreaterThanOrEqual(9)
    const all = JSON.stringify(log.mock.calls)
    for (const leak of ['SecretTagQ', 'T10537', '2738', '10.1234', 'secret.paper', '?', 'filter=', 'q=']) expect(all).not.toContain(leak)
    expect(log.mock.calls.every(([, d]) => !('path' in d) && !('query' in d))).toBe(true)
    expect(log.mock.calls.find(([m]) => m === '[evidence.openalex] fetch failed')![1]).toEqual({ route: '/autocomplete/topics', error: 'fetch failed' })
    expect(new Set(log.mock.calls.map(([, d]) => d.route).filter(Boolean))).toEqual(new Set(['/autocomplete/topics', '/topics/:id', '/topics', '/works/:id', '/works']))
  })
})
