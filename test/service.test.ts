/**
 * 宿主门面（createEvidenceService）——替宿主守住的规则：
 *   ① 防滥用闸：没出现在公开文章里的标签不去问外部源（not_queried），也不花额度；
 *   ② 「没问成」不缓存（下次还会去问），「查无」照实缓存；同一个键的并发请求只打一次外部源；
 *   ③ 编辑绑定压过机器命中；否决 ⇒ no_match 且不再去问；exact_only 策略进 needs_review；
 *   ④ 主题级只汇总编辑绑定的标签；
 *   ⑤ 计数读口：外部格子被缓存，站内层每次现算；没配外部源 ⇒ not_configured；
 *   ⑥ 绑定候选：按名字 + 按引用两路证据；编辑确认前先向外部源核实主题存在；
 *   ⑦ 宿主的数据源 / 缓存抛错不让读图崩：回 unavailable 或照常取数；
 *   ⑧ 下钻（0.4.0）：往里一层（外部树 / 主题下的站内标签）、外部示例自带的同批引用；
 *   ⑨ 审阅门槛（0.4.0）：开了之后没审阅的站内文章不进任何读口与编辑待办，各处数出在等的篇数；没开时一切照旧。
 */
import { createEvidenceService, createMemoryBindingStore, createMemoryCache, createMemoryOnsiteSource } from '../src/service'
import type { EvidenceCache, ExternalEvidenceSource, ExternalLevel } from '../src/service'
import type { EvidenceCountsData, EvidenceRecord, EvidenceTopic } from '../src/types'
import { createCuratedBinding } from '../src/tags'
import { record } from './fixtures'

const NOW = new Date('2026-09-29T00:00:00Z')
const topic = (level: ExternalLevel, id: string, name: string, parent: string | null = null): EvidenceTopic => ({
  id: `openalex:${id}`, source: 'openalex', external_id: id, level, display_name: name, description: null, parent_id: parent, works_count: 1000,
})
const work = (id: string): EvidenceRecord => record({
  id: `openalex:${id}`, external_id: id, title: id, publication_type: 'article', cited_by_count: 10, is_open_access: true,
  provenance: { source_label: 'OpenAlex', license: 'CC0 1.0', retrieved_at: '2026-09-20T00:00:00Z' },
})

/** `exactAdhd: false` ⇒ 「adhd」的候选里没有同名主题（只有第一条的长名字），用来测 first_hit / needs_review 这条路 */
function fakeExternal(over: Partial<ExternalEvidenceSource> = {}, opts: { exactAdhd?: boolean } = {}) {
  const calls: string[] = []
  const src: ExternalEvidenceSource = {
    id: 'openalex',
    async suggestTopics(tag, limit) {
      calls.push(`suggest:${tag}:${limit}`)
      if (tag.toLowerCase() === 'adhd') return [
        { topic_id: 'openalex:T10537', display_name: 'Attention Deficit Hyperactivity Disorder', works_count: 110442 },
        ...(opts.exactAdhd === false ? [] : [{ topic_id: 'openalex:T999', display_name: 'ADHD', works_count: 10 }]),
      ].slice(0, limit)
      if (tag === 'Sleep') return [{ topic_id: 'openalex:T200', display_name: 'Sleep', works_count: 500 }]
      return []
    },
    async nodeBundle(level, id) {
      calls.push(`bundle:${level}:${id}`)
      if (level === 'topic' && id.startsWith('T')) {
        return { node: topic('topic', id, id === 'T10537' ? 'Attention Deficit Hyperactivity Disorder' : `Topic ${id}`, 'openalex:2738'),
          ancestors: [topic('subfield', '2738', 'Psychiatry and Mental health', 'openalex:27')], siblings: [topic('topic', 'T1', 'Sibling')] }
      }
      if (level === 'subfield') return { node: topic('subfield', id, 'Psychiatry and Mental health', 'openalex:27'), ancestors: [topic('field', '27', 'Medicine')], siblings: [] }
      return null
    },
    async sampleWorks(level, id, limit) { calls.push(`sample:${level}:${id}:${limit}`); return [work('W1'), work('W2')] },
    async counts(level, id, scope, name) {
      calls.push(`counts:${level}:${id}:${scope}:${name}`)
      return { node: { id: `openalex:${id}`, level, display_name: name ?? id }, scope, total: 10, other_scope_total: 20, series: [], overlap: null, availability: {} } as unknown as EvidenceCountsData
    },
    async topicsForDois(dois) {
      calls.push(`dois:${dois.length}`)
      return dois.map((doi, i) => ({ doi, topic: i < 3 ? { topic_id: 'openalex:T777', display_name: 'Cited topic', works_count: null } : { topic_id: 'openalex:T10537', display_name: 'Attention Deficit Hyperactivity Disorder', works_count: null } }))
    },
    ...over,
  }
  return { src, calls }
}

const articles = [
  { id: 1, title: 'A', tags: ['ADHD', 'sleep'], year: 2024, study_design: 'rct', references: ['10.1000/a', '10.1000/b', '10.1000/c', '10.1000/d'] },
  { id: 2, title: 'B', tags: ['adhd'], year: 2023, study_design: 'cohort', claim: 'significant' },
  { id: 3, title: 'C', tags: ['Sleep'], year: 2023 },
  { id: 4, title: 'Hidden', tags: ['ADHD'], is_public: false },
]

const make = (over: Parameters<typeof createEvidenceService>[0] extends infer O ? Partial<O> : never = {}, fake: { exactAdhd?: boolean } = {}) => {
  const ext = fakeExternal({}, fake)
  const bindings = createMemoryBindingStore()
  const cache = createMemoryCache()
  const log = jest.fn()
  const service = createEvidenceService({
    onsite: createMemoryOnsiteSource(articles), external: ext.src, bindings, cache, now: () => NOW, log,
    onsiteLabel: 'Site', onsiteLicense: 'CC BY 4.0', ...over,
  })
  return { service, ext, bindings, cache, log }
}

describe('标签级研究图谱', () => {
  it('机器命中（first_hit）：站内 + 外部示例，绑定带出处，公开文章以外的不进', async () => {
    const { service, ext } = make({}, { exactAdhd: false })
    const r = await service.getTagMap('ＡＤＨＤ')
    if (!r.ok) throw new Error(r.error)
    const m = r.data
    expect(m.level).toBe('tag')
    expect(m.focus).toMatchObject({ id: 'onsite:adhd', display_name: 'ADHD', parent_id: 'openalex:T10537', works_count: 2 })
    expect(m.records.map((x) => x.id)).toEqual(['onsite:1', 'onsite:2', 'openalex:W1', 'openalex:W2'])
    expect(m.binding).toMatchObject({ kind: 'machine', confidence: 'first_hit', topic_id: 'openalex:T10537' })
    expect(m.external_match).toBe('matched')
    expect(m.onsite_only).toBe(false)
    expect(m.parent?.display_name).toBe('Attention Deficit Hyperactivity Disorder')
    expect(m.view.kind).toBe('gap_map')
    expect(m.sources.map((s) => s.source_label)).toEqual(['Site', 'OpenAlex'])
    // 标签原样去问：发的是最常见的原文写法 'ADHD'，不是归一后的键
    // 一次要最多 10 条候选（自动补全 0 credit），好在同名主题不排第一时也挑得到
    expect(ext.calls[0]).toBe('suggest:ADHD:10')
  })
  it('候选里有同名的取同名的：同名主题排第二也绑它，并标 exact', async () => {
    const { service } = make()
    const r = await service.getTagMap('adhd')
    if (!r.ok) throw new Error(r.error)
    expect(r.data.binding).toMatchObject({ kind: 'machine', confidence: 'exact', topic_id: 'openalex:T999', topic_name: 'ADHD' })
    expect(r.data.focus?.parent_id).toBe('openalex:T999')
    // exact_only 下同名命中照样自动绑
    const strict = make({ machineBinding: 'exact_only' })
    const s2 = await strict.service.getTagMap('adhd')
    expect(s2.ok && [s2.data.external_match, s2.data.binding?.topic_id]).toEqual(['matched', 'openalex:T999'])
  })
  // @spec SMV-SOURCE-006
  it('① 防滥用闸：没出现在公开文章里的标签不出网', async () => {
    const { service, ext } = make()
    const r = await service.getTagMap('some random thing')
    expect(r.ok && r.data.external_match).toBe('not_queried')
    expect(r.ok && r.data.onsite_only).toBe(true)
    expect(ext.calls).toEqual([])
    const open = make({ externalGate: 'any' })
    await open.service.getTagMap('some random thing')
    expect(open.ext.calls).toEqual(['suggest:some random thing:10'])
  })
  // @spec SMV-SOURCE-002
  it('② 「没问成」不缓存、下次再问；「查无」缓存；并发合并', async () => {
    let fail = true
    const ext = fakeExternal({ async suggestTopics() { ext.calls.push('suggest'); return fail ? null : [] } })
    let at = NOW.getTime()
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, now: () => new Date(at), log: jest.fn() })
    const first = await service.getTagMap('sleep')
    expect(first.ok && first.data.external_match).toBe('unavailable')
    fail = false
    at += 31_000 // 过了退避（SMV-SOURCE-014）再问
    const second = await service.getTagMap('sleep')
    expect(second.ok && second.data.external_match).toBe('no_match')
    await service.getTagMap('sleep')
    expect(ext.calls.filter((c) => c === 'suggest')).toHaveLength(2) // 第三次命中「查无」缓存
    const c = make()
    await Promise.all([c.service.getTagMap('adhd'), c.service.getTagMap('ADHD'), c.service.getTagMap('#adhd')])
    expect(c.ext.calls.filter((x) => x.startsWith('suggest'))).toHaveLength(1)
    expect(c.ext.calls.filter((x) => x.startsWith('sample'))).toHaveLength(1)
  })
  it('③ 编辑绑定压过机器；否决 ⇒ no_match 且不出网；同主题的其他编辑标签作兄弟', async () => {
    const { service, ext, bindings } = make()
    await bindings.put(createCuratedBinding({ tag: 'ADHD', topic: { id: 'openalex:T999', display_name: 'ADHD' }, by: 'ed', at: NOW.toISOString() })!)
    await bindings.put(createCuratedBinding({ tag: '注意力缺陷', topic: { id: 'openalex:T999', display_name: 'ADHD' }, by: 'ed', at: NOW.toISOString() })!)
    const r = await service.getTagMap('adhd')
    if (!r.ok) throw new Error(r.error)
    expect(r.data.binding?.kind).toBe('curated')
    expect(r.data.parent?.external_id).toBe('T999')
    expect(r.data.siblings.map((s) => s.external_id)).toEqual(['注意力缺陷'])
    expect(ext.calls.some((c) => c.startsWith('suggest'))).toBe(false)
    await bindings.put(createCuratedBinding({ tag: 'sleep', topic: null, by: 'ed', at: NOW.toISOString() })!)
    const rej = await service.getTagMap('sleep')
    expect(rej.ok && rej.data.external_match).toBe('no_match')
    expect(rej.ok && rej.data.binding?.kind).toBe('rejected')
    expect(ext.calls.some((c) => c.startsWith('suggest:Sleep'))).toBe(false)
  })
  it('③ exact_only：非同名命中进 needs_review，不显示外部文献；off：只认编辑绑定', async () => {
    const strict = make({ machineBinding: 'exact_only' }, { exactAdhd: false })
    const r = await strict.service.getTagMap('adhd')
    expect(r.ok && [r.data.external_match, r.data.binding, r.data.records.length]).toEqual(['needs_review', null, 2])
    const exact = await strict.service.getTagMap('sleep')
    expect(exact.ok && exact.data.binding?.confidence).toBe('exact')
    const off = make({ machineBinding: 'off' })
    const o = await off.service.getTagMap('adhd')
    expect(o.ok && o.data.external_match).toBe('not_queried')
    expect(off.ext.calls).toEqual([])
  })
  it('没配外部源：只有站内，not_queried', async () => {
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), now: () => NOW })
    const r = await service.getTagMap('adhd')
    expect(r.ok && [r.data.external_match, r.data.onsite_only, r.data.records.length]).toEqual(['not_queried', true, 2])
  })
  it('非法标签 ⇒ invalid_input', async () => {
    const { service } = make()
    expect(await service.getTagMap('   ')).toEqual({ ok: false, error: 'invalid_input' })
  })
})

describe('节点级与计数', () => {
  it('④ 主题级只汇总编辑绑定的标签（机器匹配的不汇总）', async () => {
    const { service, bindings } = make()
    await service.getTagMap('adhd') // 机器命中 T10537，但不入绑定表
    const before = await service.getNodeMap('topic', 'T10537')
    expect(before.ok && before.data.records.filter((r) => r.source === 'onsite')).toEqual([])
    await bindings.put(createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T10537', display_name: 'x' }, by: 'ed', at: NOW.toISOString() })!)
    const after = await service.getNodeMap('topic', 'T10537')
    if (!after.ok) throw new Error(after.error)
    expect(after.data.records.filter((r) => r.source === 'onsite').map((r) => r.id)).toEqual(['onsite:1', 'onsite:2'])
    expect(after.data.parent?.level).toBe('subfield')
    expect(after.data.siblings.map((s) => s.external_id)).toEqual(['T1'])
  })
  it('节点 id 验形；没配外部源 ⇒ not_configured；外部源取不到 ⇒ unavailable；allowNode 拦截', async () => {
    const { service } = make()
    expect(await service.getNodeMap('topic', '10537')).toEqual({ ok: false, error: 'invalid_input' })
    expect(await service.getNodeMap('field', '27')).toEqual({ ok: false, error: 'unavailable' })
    const none = createEvidenceService({ onsite: createMemoryOnsiteSource([]) })
    expect(await none.getNodeMap('topic', 'T1')).toEqual({ ok: false, error: 'not_configured' })
    const gated = make({ allowNode: (level) => level !== 'subfield' })
    expect(await gated.service.getNodeMap('subfield', '2738')).toEqual({ ok: false, error: 'not_found' })
  })
  it('⑤ 计数：外部格子缓存，站内层现算', async () => {
    const { service, ext, bindings } = make()
    await bindings.put(createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T10537', display_name: 'x' }, by: 'ed', at: NOW.toISOString() })!)
    const a = await service.getCounts('topic', 'T10537')
    const b = await service.getCounts('topic', 'T10537')
    if (!a.ok || !b.ok) throw new Error('counts')
    expect(ext.calls.filter((c) => c.startsWith('counts'))).toEqual(['counts:topic:T10537:primary_topic:Attention Deficit Hyperactivity Disorder'])
    expect(a.data.onsite?.total).toBe(2)
    expect(a.data.onsite?.scope).toEqual({ level: 'topic', id: 'openalex:T10537', display_name: 'Attention Deficit Hyperactivity Disorder', tag_keys: ['adhd'] })
    expect(await service.getCounts('topic', 'T10537', 'nope' as never)).toEqual({ ok: false, error: 'invalid_input' })
  })
  it('标签的站内层与全站共现图（节点只标人工绑定的主题）', async () => {
    const { service, bindings } = make()
    const tc = await service.getTagCounts('adhd')
    if (!tc.ok) throw new Error(tc.error)
    expect(tc.data.total).toBe(2)
    expect(tc.data.scope).toEqual({ level: 'tag', id: 'onsite:adhd', display_name: 'ADHD', tag_keys: ['adhd'] })
    await bindings.put(createCuratedBinding({ tag: 'sleep', topic: { id: 'openalex:T200', display_name: 'Sleep' }, by: 'ed', at: NOW.toISOString() })!)
    const g = await service.getTagGraph({ minSupport: 1 })
    if (!g.ok) throw new Error(g.error)
    expect(g.data.records).toBe(3)
    expect(Object.fromEntries(g.data.nodes.map((n) => [n.key, n.topic_id]))).toEqual({ adhd: null, sleep: 'openalex:T200' })
    expect(await service.getTagGraph({ focus: '   ' })).toEqual({ ok: false, error: 'invalid_input' })
  })
})

describe('编辑与作者', () => {
  it('⑥ 绑定候选：引用证据排前，名字证据与名次保留', async () => {
    const { service, ext } = make()
    const r = await service.suggestBindings('adhd', { limit: 2 })
    if (!r.ok) throw new Error(r.error)
    expect(ext.calls).toContain('dois:4')
    expect(r.data.map((s) => [s.topic_id, s.rank, s.name_match, s.cited?.in_topic ?? null])).toEqual([
      ['openalex:T777', null, 'none', 3],
      ['openalex:T10537', 0, 'none', 1],
      ['openalex:T999', 1, 'exact', 0],
    ])
    expect(r.data[0].cited).toMatchObject({ works: 4, share: 0.75 })
  })
  it('⑥ 编辑确认：先核实主题存在，显示名取外部源的', async () => {
    const { service, bindings } = make()
    const r = await service.curate({ tag: 'ADHD', topic_id: 'openalex:T10537', by: 'editor-7' })
    if (!r.ok) throw new Error(r.error)
    expect(r.data).toMatchObject({ tag_key: 'adhd', kind: 'curated', topic_name: 'Attention Deficit Hyperactivity Disorder', bound_by: 'editor-7' })
    expect((await bindings.get('adhd'))?.topic_id).toBe('openalex:T10537')
    expect(await service.curate({ tag: 'adhd', topic_id: 'openalex:X1', by: null })).toEqual({ ok: false, error: 'invalid_input' })
    const noStore = createEvidenceService({ onsite: createMemoryOnsiteSource([]) })
    expect(await noStore.curate({ tag: 'a', topic_id: null, by: null })).toEqual({ ok: false, error: 'not_configured' })
  })
  it('作者入库反馈', () => {
    const { service } = make()
    const r = service.intake({ id: 'x', title: 'T', effect: { metric: 'or', value: -1 } })
    expect(r.issues.map((i) => i.code)).toEqual(['ratio_not_positive'])
    expect(r.record?.provenance).toEqual({ source_label: 'Site', license: 'CC BY 4.0', retrieved_at: NOW.toISOString() })
  })
})

describe('⑦ 宿主端口出错', () => {
  // @spec SMV-SOURCE-004
  it('文章源抛错 ⇒ unavailable（不是空图）；日志不含读者信息', async () => {
    const log = jest.fn()
    const service = createEvidenceService({ onsite: { listArticles: async () => { throw new Error('db down') } }, log })
    expect(await service.getTagMap('adhd')).toEqual({ ok: false, error: 'unavailable' })
    expect(log).toHaveBeenCalledWith('[evidence.service] failed', { error: 'db down' })
  })
  it('缓存抛错 ⇒ 照常取数', async () => {
    const broken: EvidenceCache = { get: async () => { throw new Error('kv') }, set: async () => { throw new Error('kv') } }
    const { service } = make({ cache: broken })
    const r = await service.getTagMap('adhd')
    expect(r.ok && r.data.external_match).toBe('matched')
  })

describe('审查修复', () => {
  it('共现图不进宿主缓存（它的键来自读者输入，不许挤掉花了外部额度的条目）', async () => {
    const cache = createMemoryCache()
    const { service } = make({ cache })
    await service.getTagMap('adhd')
    const before = cache.size()
    for (let i = 1; i <= 20; i++) await service.getTagGraph({ minSupport: 1, maxNodes: i })
    expect(cache.size()).toBe(before)
  })
  it('编辑改绑定后，任何一张共现图立刻反映（包括带参数的、以别的标签为中心的）', async () => {
    const { service } = make()
    const q = { focus: 'sleep', minSupport: 1 }
    const before = await service.getTagGraph(q)
    expect(before.ok && before.data.nodes.find((n) => n.key === 'adhd')!.topic_id).toBeNull()
    await service.curate({ tag: 'adhd', topic_id: 'openalex:T10537', by: 'ed' })
    const after = await service.getTagGraph(q)
    expect(after.ok && after.data.nodes.find((n) => n.key === 'adhd')!.topic_id).toBe('openalex:T10537')
  })
  it('引用太多时按确定性伪随机抽样，且只查一次', async () => {
    const many = Array.from({ length: 300 }, (_, i) => `10.${1001 + (i % 5)}/r${i}`)
    const ext = fakeExternal()
    const service = createEvidenceService({
      onsite: createMemoryOnsiteSource([{ id: 1, title: 'A', tags: ['adhd'], references: many }]), external: ext.src, maxReferenceDois: 100, log: () => {},
    })
    await service.suggestBindings('adhd')
    await service.suggestBindings('adhd')
    expect(ext.calls.filter((c) => c.startsWith('dois'))).toEqual(['dois:100'])
  })
})
})

describe('编辑待办队列', () => {
  it('只列还没有编辑结论的标签，按文章数排；带读者现在看到的状态与机器候选', async () => {
    const { service, bindings, ext } = make({ machineBinding: 'exact_only' }, { exactAdhd: false })
    await bindings.put(createCuratedBinding({ tag: 'sleep', topic: null, by: 'ed', at: NOW.toISOString() })!) // 已否决：不进队列
    const r = await service.bindingQueue()
    if (!r.ok) throw new Error(r.error)
    expect(r.data).toEqual([{
      tag_key: 'adhd', label: 'ADHD', articles: 2, external_match: 'needs_review', binding: null,
      candidate: { topic_id: 'openalex:T10537', display_name: 'Attention Deficit Hyperactivity Disorder' },
    }])
    await service.bindingQueue()
    expect(ext.calls.filter((c) => c.startsWith('suggest'))).toHaveLength(1) // 自动补全结果缓存
    const noStore = createEvidenceService({ onsite: createMemoryOnsiteSource(articles) })
    expect(await noStore.bindingQueue()).toEqual({ ok: false, error: 'not_configured' })
  })
  it('first_hit 策略：读者看到的是机器绑定；minArticles 过滤长尾', async () => {
    const { service } = make({}, { exactAdhd: false })
    const r = await service.bindingQueue({ minArticles: 2 })
    expect(r.ok && r.data.map((x) => [x.tag_key, x.external_match, x.binding?.confidence])).toEqual([['adhd', 'matched', 'first_hit'], ['sleep', 'matched', 'exact']])
    expect(await service.bindingQueue({ minArticles: 3 })).toEqual({ ok: true, data: [] })
  })
})

describe('残缺缩放包', () => {
  // @spec SMV-SOURCE-003
  it('兄弟没取全的缩放包照常用，但不写长缓存（半分钟后还会去取）', async () => {
    let calls = 0
    let at = NOW.getTime()
    const ext = fakeExternal({
      async nodeBundle(level, id) {
        calls++
        return { node: topic(level, id, 'X', null), ancestors: [], siblings: [], partial: true }
      },
    })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource([]), external: ext.src, now: () => new Date(at), log: () => {} })
    expect((await service.getNodeMap('field', '27')).ok).toBe(true)
    expect((await service.getNodeMap('field', '27')).ok).toBe(true)
    expect(calls).toBe(1)
    at += 31_000
    expect((await service.getNodeMap('field', '27')).ok).toBe(true)
    expect(calls).toBe(2)
  })
})

describe('图谱里的边', () => {
  it('标签图谱带上记录之间的边：站内文章引用的外部示例、共有别的标签的站内文章', async () => {
    const withRefs = [
      { id: 1, title: 'A', tags: ['adhd', 'sleep'], references: ['10.1000/w1'] },
      { id: 2, title: 'B', tags: ['adhd', 'sleep'] },
    ]
    const ext = fakeExternal({ async sampleWorks() { return [{ ...work('W1'), doi: 'https://doi.org/10.1000/W1' }] } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(withRefs), external: ext.src, log: () => {} })
    const r = await service.getTagMap('adhd')
    expect(r.ok && r.data.edges).toEqual([
      { from: 'onsite:1', to: 'openalex:W1', kind: 'cites' },
      { from: 'onsite:1', to: 'onsite:2', kind: 'shares_tag' },
    ])
  })
})

describe('引用为什么引（0.5.0）', () => {
  it('站内文章在参考文献里申报的用途随引用边下发；没申报的那条照常连，不带用途', async () => {
    const withRefs = [
      { id: 1, title: 'A', tags: ['adhd'], references: [{ doi: '10.1000/w1', functions: ['cito:usesMethodIn', 'confirms'] }, '10.1000/w2'] },
    ]
    const ext = fakeExternal({ async sampleWorks() { return [{ ...work('W1'), doi: 'https://doi.org/10.1000/W1' }, { ...work('W2'), doi: 'https://doi.org/10.1000/W2' }] } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(withRefs), external: ext.src, log: () => {} })
    const r = await service.getTagMap('adhd')
    expect(r.ok && r.data.edges).toEqual([
      { from: 'onsite:1', to: 'openalex:W1', kind: 'cites', purpose: { functions: ['uses_method', 'confirms'], declared_by: 'author' } },
      { from: 'onsite:1', to: 'openalex:W2', kind: 'cites' },
    ])
  })
})

describe('往里一层（0.4.0 下钻）', () => {
  const kid = (level: ExternalLevel, id: string, n: number | null, parent: string) => ({ ...topic(level, id, `${level} ${id}`, parent), works_count: n })
  // @spec SMV-SOURCE-003
  it('上级三级问外部树并缓存；没取全的照用、标 partial、不写长缓存；没问成 ⇒ null（不是「往里没有」）', async () => {
    let calls = 0
    let mode: 'ok' | 'partial' | 'fail' = 'ok'
    const ext = fakeExternal({
      async nodeBundle(level, id) { return { node: topic(level, id, `${level} ${id}`), ancestors: [], siblings: [] } },
      async children(level, id) {
        calls++
        if (mode === 'fail') return null
        const children = [kid('subfield', '2738', 900, `openalex:${id}`), kid('subfield', '2701', 50, `openalex:${id}`)]
        return mode === 'partial' ? { children: children.slice(0, 1), partial: true } : { children }
      },
    })
    let at = NOW.getTime()
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource([]), external: ext.src, now: () => new Date(at), log: () => {} })
    const a = await service.getNodeMap('field', '27')
    if (!a.ok) throw new Error(a.error)
    expect(a.data.children?.map((c) => [c.level, c.external_id, c.works_count])).toEqual([['subfield', '2738', 900], ['subfield', '2701', 50]])
    expect(a.data.children_partial).toBeUndefined()
    await service.getNodeMap('field', '27')
    expect(calls).toBe(1) // 缓存命中
    mode = 'partial'
    const p1 = await service.getNodeMap('field', '28')
    const p2 = await service.getNodeMap('field', '28')
    expect(p1.ok && [p1.data.children?.length, p1.data.children_partial]).toEqual([1, true])
    expect(p2.ok && p2.data.children_partial).toBe(true)
    expect(calls).toBe(2) // 残缺的在进程里记半分钟（SMV-SOURCE-022）
    at += 31_000
    await service.getNodeMap('field', '28')
    expect(calls).toBe(3) // 不进长缓存，过了半分钟照样去取
    mode = 'fail'
    const f = await service.getNodeMap('domain', '4')
    expect(f.ok && f.data.children).toBeNull()
    at += 31_000 // 过了退避（SMV-SOURCE-014）
    await service.getNodeMap('domain', '4')
    expect(calls).toBe(5) // 没问成不缓存
  })
  it('外部源没有 children 方法 ⇒ 不下发这个字段（旧适配器照常用）', async () => {
    const ext = fakeExternal({ async nodeBundle(level, id) { return { node: topic(level, id, 'X'), ancestors: [], siblings: [] } } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource([]), external: ext.src, log: () => {} })
    const r = await service.getNodeMap('field', '27')
    expect(r.ok && 'children' in r.data).toBe(false)
  })
  it('主题往里是编辑绑到它的站内标签：篇数是带这个标签的站内文章，按篇数排；不问外部树', async () => {
    const children = jest.fn(async () => ({ children: [] }))
    const { service, bindings } = make({ external: fakeExternal({ children }).src })
    for (const tag of ['adhd', 'sleep', 'insomnia']) {
      await bindings.put(createCuratedBinding({ tag, topic: { id: 'openalex:T10537', display_name: 'x' }, by: 'ed', at: NOW.toISOString() })!)
    }
    const r = await service.getNodeMap('topic', 'T10537')
    if (!r.ok) throw new Error(r.error)
    // 显示名取最常见的原文写法（同数取字典序在前的）；绑了但眼下没有公开文章的标签照列，篇数 0
    expect(r.data.children?.map((c) => [c.id, c.display_name, c.works_count, c.level, c.parent_id])).toEqual([
      ['onsite:adhd', 'ADHD', 2, 'tag', 'openalex:T10537'],
      ['onsite:sleep', 'Sleep', 2, 'tag', 'openalex:T10537'],
      ['onsite:insomnia', 'insomnia', 0, 'tag', 'openalex:T10537'],
    ])
    expect(children).not.toHaveBeenCalled()
  })
  it('主题级：没配绑定表 ⇒ 不下发；绑定表抛错 ⇒ null', async () => {
    const plain = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: fakeExternal().src, log: () => {} })
    const a = await plain.getNodeMap('topic', 'T10537')
    expect(a.ok && 'children' in a.data).toBe(false)
    const broken = createMemoryBindingStore()
    broken.listByTopic = async () => { throw new Error('db down') }
    const svc = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: fakeExternal().src, bindings: broken, log: () => {} })
    const b = await svc.getNodeMap('topic', 'T10537')
    expect(b.ok && b.data.children).toBeNull()
  })
  it('外部示例自带的引用（同一批里的）连成引用边；指向这批以外的不连', async () => {
    const ext = fakeExternal({
      async sampleWorks() {
        return [{ ...work('W1'), cites: ['openalex:W2', 'openalex:W9'] }, { ...work('W2'), cites: ['openalex:W1'] }, work('W3')]
      },
    })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource([]), external: ext.src, log: () => {} })
    const r = await service.getNodeMap('topic', 'T10537')
    expect(r.ok && r.data.edges).toEqual([
      { from: 'openalex:W1', to: 'openalex:W2', kind: 'cites' },
      { from: 'openalex:W2', to: 'openalex:W1', kind: 'cites' },
    ])
  })
})

describe('⑨ 审阅门槛（0.4.0）', () => {
  // 1、3 审阅过；2、5 没有（5 只带 'diet'：只出现在没审阅的文章上的标签）
  const reviewed = [
    { id: 1, title: 'A', tags: ['ADHD', 'sleep'], year: 2024, reviewed_at: '2026-09-01T00:00:00Z' },
    { id: 2, title: 'B', tags: ['adhd', 'sleep'], year: 2023 },
    { id: 3, title: 'C', tags: ['Sleep'], year: 2023, reviewed_at: '2026-09-02' },
    { id: 5, title: 'E', tags: ['diet'], year: 2022 },
  ]
  const gated = (extra: Record<string, unknown> = {}) => {
    const ext = fakeExternal()
    const bindings = createMemoryBindingStore()
    const service = createEvidenceService({
      onsite: createMemoryOnsiteSource(reviewed), external: ext.src, bindings, now: () => NOW, log: () => {},
      settings: { 'onsite.reviewGate': 'reviewed_only' }, ...extra,
    })
    return { service, ext, bindings }
  }
  // @spec SMV-INTAKE-006
  it('标签图谱：只计入审阅过的，onsite_pending 数出在等的；没审阅的标签不去问外部源', async () => {
    const { service, ext } = gated()
    const r = await service.getTagMap('adhd')
    if (!r.ok) throw new Error(r.error)
    expect(r.data.records.filter((x) => x.source === 'onsite').map((x) => x.id)).toEqual(['onsite:1'])
    expect(r.data.onsite_pending).toBe(1)
    expect(r.data.focus?.works_count).toBe(1)
    const diet = await service.getTagMap('diet')
    if (!diet.ok) throw new Error(diet.error)
    expect([diet.data.records.length, diet.data.onsite_pending, diet.data.external_match]).toEqual([0, 1, 'not_queried'])
    expect(ext.calls.some((c) => c.startsWith('suggest:diet'))).toBe(false)
  })
  it('站内层、共现图、编辑待办都按同一个门槛；作者入库反馈说「在等审阅」', async () => {
    const { service } = gated()
    const counts = await service.getTagCounts('sleep')
    expect(counts.ok && [counts.data.total, counts.data.pending]).toEqual([2, 1])
    const graph = await service.getTagGraph({ minSupport: 1 })
    if (!graph.ok) throw new Error(graph.error)
    expect([graph.data.records, graph.data.pending]).toEqual([2, 2])
    expect(graph.data.nodes.map((n) => n.key)).not.toContain('diet')
    const queue = await service.bindingQueue()
    expect(queue.ok && queue.data.map((q) => [q.tag_key, q.articles])).toEqual([['sleep', 2], ['adhd', 1]])
    expect(service.intake({ id: 9, title: 'New' }).issues.map((i) => i.code)).toEqual(['awaiting_review'])
    expect(service.intake({ id: 9, title: 'New', reviewed_at: '2026-10-01' }).issues).toEqual([])
  })
  it('主题级：往里一层的站内标签篇数与图谱都只算审阅过的', async () => {
    const { service, bindings } = gated()
    for (const tag of ['adhd', 'sleep']) {
      await bindings.put(createCuratedBinding({ tag, topic: { id: 'openalex:T10537', display_name: 'x' }, by: 'ed', at: NOW.toISOString() })!)
    }
    const r = await service.getNodeMap('topic', 'T10537')
    if (!r.ok) throw new Error(r.error)
    expect(r.data.children?.map((c) => [c.external_id, c.works_count])).toEqual([['sleep', 2], ['adhd', 1]])
    expect(r.data.onsite_pending).toBe(1)
    const counts = await service.getCounts('topic', 'T10537')
    expect(counts.ok && [counts.data.onsite?.total, counts.data.onsite?.pending]).toEqual([2, 1])
  })
  it('门槛没开（缺省）：一切照旧，不下发 pending；作者入库不提审阅', async () => {
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(reviewed), external: fakeExternal().src, log: () => {} })
    const r = await service.getTagMap('adhd')
    expect(r.ok && [r.data.records.filter((x) => x.source === 'onsite').length, 'onsite_pending' in r.data]).toEqual([2, false])
    const c = await service.getTagCounts('sleep')
    expect(c.ok && 'pending' in c.data).toBe(false)
    expect(service.intake({ id: 9, title: 'New' }).issues).toEqual([])
  })
  it('后台切换门槛立刻生效（共现图的缓存键带着门槛）', async () => {
    let gate: 'off' | 'reviewed_only' = 'off'
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(reviewed), settings: () => ({ 'onsite.reviewGate': gate }), log: () => {} })
    const a = await service.getTagGraph({ minSupport: 1 })
    gate = 'reviewed_only'
    const b = await service.getTagGraph({ minSupport: 1 })
    expect(a.ok && b.ok && [a.data.records, b.data.records, b.data.pending]).toEqual([4, 2, 2])
  })
})

describe('黑盒核实后补的规则', () => {
  // @spec SMV-SOURCE-008
  it('缓存未命中回 null（常见 KV 的做法）也当未命中：照常去问、写回缓存，不当成「没问成」', async () => {
    const run = async (miss: null | undefined) => {
      const store = new Map<string, unknown>()
      const sets: string[] = []
      const cache: EvidenceCache = {
        get: async (k) => (store.has(k) ? store.get(k) : miss),
        set: async (k, v) => { sets.push(k); store.set(k, v) },
      }
      const log = jest.fn()
      const { service, ext } = make({ cache, log })
      const tag = await service.getTagMap('ADHD')
      const node = await service.getNodeMap('topic', 'T10537')
      return { match: tag.ok && tag.data.external_match, binding: tag.ok && tag.data.binding?.kind, node: node.ok, calls: ext.calls.length, sets: sets.length, logs: log.mock.calls.length }
    }
    const withUndefined = await run(undefined)
    expect(withUndefined).toMatchObject({ match: 'matched', binding: 'machine', node: true })
    expect(withUndefined.calls).toBeGreaterThan(0)
    expect(withUndefined.sets).toBeGreaterThan(0)
    expect(await run(null)).toEqual(withUndefined)
  })

  // @spec SMV-SOURCE-010
  it('外部源明说没有这个节点 ⇒ not_found，记住不再出网；没问成仍是 unavailable；不会分辨的外部源照旧', async () => {
    let answer: 'gone' | 'down' = 'gone'
    const looks: string[] = []
    const ext = fakeExternal({
      async nodeLookup(level, id) {
        looks.push(`${level}:${id}`)
        if (id === 'T10537') return { kind: 'found', bundle: (await ext.src.nodeBundle(level, id))! }
        return answer === 'gone' ? { kind: 'not_found' } : null
      },
    })
    let at = NOW.getTime()
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, bindings: createMemoryBindingStore(), now: () => new Date(at), log: jest.fn() })
    expect(await service.getNodeMap('topic', 'T99999')).toEqual({ ok: false, error: 'not_found' })
    expect(await service.getCounts('topic', 'T99999')).toEqual({ ok: false, error: 'not_found' })
    expect(await service.getNodeMap('topic', 'T99999')).toEqual({ ok: false, error: 'not_found' })
    expect(looks).toEqual(['topic:T99999'])
    // 找得到的照常，而且走的是会分辨的那个方法
    expect((await service.getNodeMap('topic', 'T10537')).ok).toBe(true)
    expect(ext.calls.filter((c) => c.startsWith('bundle:'))).toEqual(['bundle:topic:T10537']) // 夹具里 nodeLookup 自己调的那一次
    // 编辑确认绑定：不存在 ⇒ not_found；没问成 ⇒ unavailable（不把「没问成」说成「没有」）
    expect(await service.curate({ tag: 'adhd', topic_id: 'openalex:T99999', by: 'ed' })).toEqual({ ok: false, error: 'not_found' })
    answer = 'down'
    expect(await service.getNodeMap('topic', 'T88888')).toEqual({ ok: false, error: 'unavailable' })
    at += 31_000
    expect(await service.getCounts('topic', 'T88888')).toEqual({ ok: false, error: 'unavailable' })
    at += 31_000
    expect(await service.curate({ tag: 'adhd', topic_id: 'openalex:T88888', by: 'ed' })).toEqual({ ok: false, error: 'unavailable' })
    expect(looks.filter((l) => l === 'topic:T88888')).toHaveLength(3) // 没问成不当结果记：过了退避每次再问
    // 「没有」只记十分钟：过后再问一次（对方、代理或地址配置回的 404 分不清，弄错了会自己好）
    answer = 'gone'
    at += 601_000
    expect(await service.getNodeMap('topic', 'T99999')).toEqual({ ok: false, error: 'not_found' })
    expect(looks.filter((l) => l === 'topic:T99999')).toHaveLength(2)
    answer = 'down'
    // 外部源没有会分辨的方法：null 只能当没问成（图谱、计数），编辑确认照旧回 not_found
    const plain = make()
    expect(await plain.service.getNodeMap('domain', '4')).toEqual({ ok: false, error: 'unavailable' })
    expect(await plain.service.curate({ tag: 'adhd', topic_id: 'openalex:T10537', by: 'ed' })).toMatchObject({ ok: true })
    const blind = fakeExternal({ async nodeBundle() { return null } })
    const blindService = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: blind.src, bindings: createMemoryBindingStore(), now: () => NOW, log: jest.fn() })
    expect(await blindService.curate({ tag: 'adhd', topic_id: 'openalex:T10537', by: 'ed' })).toEqual({ ok: false, error: 'not_found' })
  })

  // @spec SMV-SOURCE-010
  it('「没有这个节点」不靠候选建议的缓存时长：把那个时长设成 0，仍然回 not_found', async () => {
    const ext = fakeExternal({ async nodeLookup() { return { kind: 'not_found' } } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, ttl: { suggest: 0 }, now: () => NOW, log: jest.fn() })
    expect(await service.getNodeMap('topic', 'T5')).toEqual({ ok: false, error: 'not_found' })
    expect(await service.getCounts('topic', 'T5')).toEqual({ ok: false, error: 'not_found' })
    // 同时进来的几个请求合并成一次出网，每一个都拿到「不存在」
    const lone = fakeExternal({ async nodeLookup() { lone.calls.push('look'); return { kind: 'not_found' } } })
    const s2 = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: lone.src, ttl: { suggest: 0 }, now: () => NOW, log: jest.fn() })
    expect(await Promise.all([s2.getNodeMap('topic', 'T6'), s2.getNodeMap('topic', 'T6'), s2.getCounts('topic', 'T6')]))
      .toEqual([{ ok: false, error: 'not_found' }, { ok: false, error: 'not_found' }, { ok: false, error: 'not_found' }])
    expect(lone.calls.filter((c) => c === 'look')).toHaveLength(1)
  })

  // @spec SMV-SOURCE-014
  it('外部源刚刚没问成：半分钟内同一个请求不再出网，照「没问成」回；过后再问；不同的键互不影响', async () => {
    let down = true
    let at = NOW.getTime()
    const ext = fakeExternal({
      async suggestTopics(tag) { ext.calls.push(`suggest:${tag}`); return down ? null : [{ topic_id: 'openalex:T200', display_name: 'Sleep', works_count: 500 }] },
      async sampleWorks(level, id) { ext.calls.push(`sample:${id}`); return down ? null : [work('W1')] },
      async nodeBundle(level, id) { ext.calls.push(`bundle:${id}`); return down ? null : { node: topic('topic', id, 'Sleep'), ancestors: [], siblings: [] } },
    })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, now: () => new Date(at), log: jest.fn() })
    for (let i = 0; i < 20; i++) {
      const r = await service.getTagMap('sleep')
      expect(r.ok && r.data.external_match).toBe('unavailable')
      expect(await service.getNodeMap('topic', 'T200')).toEqual({ ok: false, error: 'unavailable' })
      at += 1000
    }
    expect(ext.calls).toEqual(['suggest:Sleep', 'bundle:T200']) // 20 轮只各出网一次；节点没问成就不去取示例
    // 别的键不受这一次失败连累
    await service.getTagMap('adhd')
    expect(ext.calls.filter((c) => c === 'suggest:ADHD')).toHaveLength(1)
    // 过了半分钟再问；外部源好了就拿到结果，而且不是把「没问成」留成了结果
    down = false
    at += 31_000
    const back = await service.getTagMap('sleep')
    expect(back.ok && [back.data.external_match, back.data.records.some((x) => x.source === 'openalex')]).toEqual(['matched', true])
    expect((await service.getNodeMap('topic', 'T200')).ok).toBe(true)
  })
  // @spec SMV-SOURCE-014
  it('外部源抛错的那一种也退避：其间不出网，结果与出网失败时一样（unavailable），不进宿主缓存', async () => {
    let at = NOW.getTime()
    let boom = true
    const cache = createMemoryCache()
    const ext = fakeExternal({ async suggestTopics(tag) { ext.calls.push(`suggest:${tag}`); if (boom) throw new Error('boom'); return [] } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, cache, now: () => new Date(at), log: jest.fn() })
    expect(await service.getTagMap('sleep')).toEqual({ ok: false, error: 'unavailable' })
    expect(await service.getTagMap('sleep')).toEqual({ ok: false, error: 'unavailable' })
    expect(ext.calls).toEqual(['suggest:Sleep'])
    expect(cache.size()).toBe(0)
    boom = false
    at += 31_000
    const r = await service.getTagMap('sleep')
    expect(r.ok && r.data.external_match).toBe('no_match')
  })

  // @spec SMV-SOURCE-015
  it('标签绑定指着的主题已经不在了：是确定的「没有对应的主题」，不是「这次没连上」，也不为它取示例', async () => {
    const store = createMemoryBindingStore()
    await store.put(createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T5', display_name: 'Gone' }, by: 'ed', at: NOW.toISOString() })!)
    const ext = fakeExternal({ async nodeLookup(level, id) { ext.calls.push(`look:${id}`); return { kind: 'not_found' } } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, bindings: store, now: () => NOW, log: jest.fn() })
    const r = await service.getTagMap('adhd')
    if (!r.ok) throw new Error(r.error)
    expect([r.data.external_match, r.data.binding?.kind, r.data.parent, r.data.onsite_only]).toEqual(['no_match', 'curated', null, true])
    expect(r.data.records.every((x) => x.source === 'onsite')).toBe(true)
    await service.getTagMap('adhd')
    expect(ext.calls).toEqual(['look:T5']) // 没取示例；第二次也不再出网
    // 对照：主题这次没问成 ⇒ 仍是「这次没连上」
    const down = fakeExternal({ async nodeLookup() { return null } })
    const s2 = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: down.src, bindings: store, now: () => NOW, log: jest.fn() })
    const u = await s2.getTagMap('adhd')
    expect(u.ok && u.data.external_match).toBe('unavailable')
  })

  // @spec SMV-SOURCE-011
  it('兄弟由服务层排：按篇数从多到少，没有篇数的排最后，同数按 id；不看外部源给的次序', async () => {
    const sib = (id: string, n: number | null): EvidenceTopic => ({ ...topic('topic', id, id, 'openalex:2738'), works_count: n })
    const given = [sib('T5', 5), sib('Tnull', null), sib('T900', 900), sib('T50b', 50), sib('T50a', 50), sib('T0', 0)]
    const ext = fakeExternal({ async nodeBundle(level, id) { return { node: topic(level, id, 'Focus', 'openalex:2738'), ancestors: [], siblings: [...given] } } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, now: () => NOW, log: jest.fn() })
    const r = await service.getNodeMap('topic', 'T10537')
    expect(r.ok && r.data.siblings.map((s) => [s.external_id, s.works_count])).toEqual([['T900', 900], ['T50a', 50], ['T50b', 50], ['T5', 5], ['T0', 0], ['Tnull', null]])
    // 缓存里读回来的也一样
    const again = await service.getNodeMap('topic', 'T10537')
    expect(again.ok && again.data.siblings.map((s) => s.external_id)).toEqual(['T900', 'T50a', 'T50b', 'T5', 'T0', 'Tnull'])
  })
})

// ── 特征测试（只钉现状，不带场景标记）────────────────────────────────────────────────
// 服务门面里「读缓存 → 没有就取（并发合并）→ 写回」那一段：键怎么拼、各存多久、先读哪条、缓存抛错记什么、哪些结果不写。
// 要把这一段从门面的闭包里搬出去，先有这一份。
describe('特征：服务缓存的键、时长与先后', () => {
  /** 记下每次读写的缓存（里面是一份内存缓存）；可以让读或写抛错 */
  const recording = (fail: { get?: unknown; set?: unknown } = {}) => {
    const inner = createMemoryCache()
    const ops: Array<[string, string, (number | string)?]> = []
    const cache: EvidenceCache = {
      get: async (k) => {
        if ('get' in fail) { ops.push(['get', k, 'throw']); throw fail.get }
        const v = await inner.get(k)
        ops.push(['get', k, v === undefined ? 'miss' : 'hit'])
        return v
      },
      set: async (k, v, seconds) => {
        ops.push(['set', k, seconds])
        if ('set' in fail) throw fail.set
        await inner.set(k, v, seconds)
      },
    }
    return { cache, ops, inner }
  }
  const DAY = 86_400

  it('标签图谱：先解析标签、再取缩放包、再取示例；每一步先读后写；键带版本前缀与外部源名；第二次全部命中、不出网', async () => {
    const rec = recording()
    const { service, ext } = make({ cache: rec.cache })
    const r = await service.getTagMap('ＡＤＨＤ')
    expect(r.ok && r.data.external_match).toBe('matched')
    expect(rec.ops).toEqual([
      ['get', 'sm1|resolve2|openalex|adhd', 'miss'], ['set', 'sm1|resolve2|openalex|adhd', 30 * DAY],
      ['get', 'sm1|bundle2|openalex|topic|T999', 'miss'], ['set', 'sm1|bundle2|openalex|topic|T999', 30 * DAY],
      ['get', 'sm1|sample2|openalex|topic|T999|25', 'miss'], ['set', 'sm1|sample2|openalex|topic|T999|25', 7 * DAY],
    ])
    expect(ext.calls).toEqual(['suggest:ADHD:10', 'bundle:topic:T999', 'sample:topic:T999:25'])
    rec.ops.length = 0
    await service.getTagMap('adhd')
    await service.getNodeMap('topic', 'T999')
    expect(rec.ops).toEqual([
      ['get', 'sm1|resolve2|openalex|adhd', 'hit'], ['get', 'sm1|bundle2|openalex|topic|T999', 'hit'], ['get', 'sm1|sample2|openalex|topic|T999|25', 'hit'],
      ['get', 'sm1|bundle2|openalex|topic|T999', 'hit'], ['get', 'sm1|sample2|openalex|topic|T999|25', 'hit'],
    ])
    expect(ext.calls).toHaveLength(3)
  })

  it('时长跟着设置走：代码里给的秒数、后台设置的天数（后者优先）；示例篇数进键', async () => {
    const rec = recording()
    const { service } = make({ cache: rec.cache, ttl: { resolve: 111, bundle: 222, sample: 333 }, sampleSize: 7 })
    await service.getTagMap('adhd')
    expect(rec.ops.filter((o) => o[0] === 'set')).toEqual([
      ['set', 'sm1|resolve2|openalex|adhd', 111], ['set', 'sm1|bundle2|openalex|topic|T999', 222], ['set', 'sm1|sample2|openalex|topic|T999|7', 333],
    ])
    const rec2 = recording()
    const viaSettings = make({ cache: rec2.cache, ttl: { resolve: 111, bundle: 222, sample: 333 }, settings: { 'cache.resolveDays': 2, 'cache.sampleDays': 3 } })
    await viaSettings.service.getTagMap('adhd')
    expect(rec2.ops.filter((o) => o[0] === 'set').map((o) => o[2])).toEqual([2 * DAY, 222, 3 * DAY])
  })

  it('没问成不写：解析没问成只读不写；缩放包没取全（partial）照用但不写；示例没问成不写', async () => {
    const rec = recording()
    const down = fakeExternal({ async suggestTopics() { return null } })
    const s1 = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: down.src, cache: rec.cache, now: () => NOW, log: jest.fn() })
    const r1 = await s1.getTagMap('adhd')
    expect(r1.ok && r1.data.external_match).toBe('unavailable')
    expect(rec.ops).toEqual([['get', 'sm1|resolve2|openalex|adhd', 'miss']])

    // 缩放包没取全：照用，但不写进长缓存；示例照常写
    const rec2 = recording()
    const partial = fakeExternal({ async nodeBundle(level, id) { return { node: topic(level, id, 'N'), ancestors: [], siblings: [], partial: true } } })
    const s2 = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: partial.src, cache: rec2.cache, now: () => NOW, log: jest.fn() })
    const r2 = await s2.getTagMap('adhd')
    expect(r2.ok && r2.data.external_match).toBe('matched')
    expect(rec2.ops.filter((o) => o[0] === 'set')).toEqual([['set', 'sm1|resolve2|openalex|adhd', 30 * DAY], ['set', 'sm1|sample2|openalex|topic|T999|25', 7 * DAY]])

    // 示例没问成：整张图的外部层算没连上；解析与缩放包已经问成的照常写，示例不写
    const rec3 = recording()
    const noSample = fakeExternal({ async sampleWorks() { return null } })
    const s3 = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: noSample.src, cache: rec3.cache, now: () => NOW, log: jest.fn() })
    const r3 = await s3.getTagMap('adhd')
    expect(r3.ok && [r3.data.external_match, r3.data.records.map((x) => x.source)]).toEqual(['unavailable', ['onsite', 'onsite']])
    expect(rec3.ops.filter((o) => o[0] === 'set')).toEqual([['set', 'sm1|resolve2|openalex|adhd', 30 * DAY], ['set', 'sm1|bundle2|openalex|topic|T999', 30 * DAY]])
  })

  it('并发只问一次：外部源还没回的时候进来的同一个请求都等同一次取数；回来以后各自拿到结果', async () => {
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => { release = resolve })
    const ext = fakeExternal({
      async suggestTopics(tag) { ext.calls.push(`suggest:${tag}`); await gate; return [{ topic_id: 'openalex:T999', display_name: 'ADHD', works_count: 10 }] },
    })
    const rec = recording()
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, cache: rec.cache, now: () => NOW, log: jest.fn() })
    const all = [service.getTagMap('adhd'), service.getTagMap('ADHD'), service.getTagMap('#adhd'), service.getTagMap('a d h d')]
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(ext.calls.filter((c) => c.startsWith('suggest:'))).toEqual(['suggest:ADHD']) // 三个同键的并成一次；第四个是别的标签，没出现在公开文章里，不出网
    release!()
    const done = await Promise.all(all)
    expect(done.map((r) => r.ok && r.data.external_match)).toEqual(['matched', 'matched', 'matched', 'not_queried'])
    expect(ext.calls.filter((c) => c.startsWith('suggest:'))).toHaveLength(1)
    expect(ext.calls.filter((c) => c.startsWith('bundle:'))).toHaveLength(1)
    expect(ext.calls.filter((c) => c.startsWith('sample:'))).toHaveLength(1)
    // 每个键只写回一次
    expect(rec.ops.filter((o) => o[0] === 'set').map((o) => o[1])).toEqual(['sm1|resolve2|openalex|adhd', 'sm1|bundle2|openalex|topic|T999', 'sm1|sample2|openalex|topic|T999|25'])
  })

  it('并发的那一次没问成：一起等的请求拿到同一个「没问成」，其间只出网一次', async () => {
    let release: (() => void) | null = null
    const gate = new Promise<void>((resolve) => { release = resolve })
    const ext = fakeExternal({ async suggestTopics(tag) { ext.calls.push(`suggest:${tag}`); await gate; throw new Error('boom') } })
    const service = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, now: () => NOW, log: jest.fn() })
    const all = [service.getTagMap('adhd'), service.getTagMap('adhd')]
    await new Promise((resolve) => setTimeout(resolve, 5))
    release!()
    expect(await Promise.all(all)).toEqual([{ ok: false, error: 'unavailable' }, { ok: false, error: 'unavailable' }])
    expect(await service.getTagMap('adhd')).toEqual({ ok: false, error: 'unavailable' }) // 退避期内不再出网
    expect(ext.calls).toEqual(['suggest:ADHD'])
  })

  it('读缓存抛错：记一条日志（只有键的种类与错误文字，没有标签），照常取数、照常写回', async () => {
    const rec = recording({ get: new Error('kv down') })
    const { service, ext, log } = make({ cache: rec.cache })
    const r = await service.getTagMap('adhd')
    expect(r.ok && r.data.external_match).toBe('matched')
    expect(log.mock.calls).toEqual([
      ['[evidence.service] cache get failed', { kind: 'resolve2', error: 'kv down' }],
      ['[evidence.service] cache get failed', { kind: 'bundle2', error: 'kv down' }],
      ['[evidence.service] cache get failed', { kind: 'sample2', error: 'kv down' }],
    ])
    expect(rec.ops.filter((o) => o[0] === 'set')).toHaveLength(3)
    expect(ext.calls).toHaveLength(3)
    // 抛的不是 Error：转成字符串记
    const odd = recording({ get: 'plain string' })
    const o = make({ cache: odd.cache })
    await o.service.getTagMap('adhd')
    expect(o.log.mock.calls[0]).toEqual(['[evidence.service] cache get failed', { kind: 'resolve2', error: 'plain string' }])
  })

  it('写缓存抛错：记一条日志，结果照常返回；下一次还会去问（没存上）', async () => {
    const rec = recording({ set: new Error('kv full') })
    const { service, ext, log } = make({ cache: rec.cache })
    const r = await service.getTagMap('adhd')
    expect(r.ok && [r.data.external_match, r.data.records.length]).toEqual(['matched', 4])
    expect(log.mock.calls).toEqual([
      ['[evidence.service] cache set failed', { kind: 'resolve2', error: 'kv full' }],
      ['[evidence.service] cache set failed', { kind: 'bundle2', error: 'kv full' }],
      ['[evidence.service] cache set failed', { kind: 'sample2', error: 'kv full' }],
    ])
    await service.getTagMap('adhd')
    expect(ext.calls).toHaveLength(6)
    const odd = recording({ set: { code: 7 } })
    const o = make({ cache: odd.cache })
    await o.service.getTagMap('adhd')
    expect(o.log.mock.calls[0]).toEqual(['[evidence.service] cache set failed', { kind: 'resolve2', error: '[object Object]' }])
  })

  it('不要缓存（cache: null）：每次都出网；并发照样合并；没问成照样退避', async () => {
    const { service, ext } = make({ cache: null })
    await service.getTagMap('adhd')
    await service.getTagMap('adhd')
    expect(ext.calls).toEqual(['suggest:ADHD:10', 'bundle:topic:T999', 'sample:topic:T999:25', 'suggest:ADHD:10', 'bundle:topic:T999', 'sample:topic:T999:25'])
    ext.calls.length = 0
    await Promise.all([service.getTagMap('adhd'), service.getTagMap('adhd')])
    expect(ext.calls).toEqual(['suggest:ADHD:10', 'bundle:topic:T999', 'sample:topic:T999:25'])
    const down = fakeExternal({ async suggestTopics() { down.calls.push('suggest'); return null } })
    const s = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: down.src, cache: null, now: () => NOW, log: jest.fn() })
    await s.getTagMap('adhd')
    await s.getTagMap('adhd')
    expect(down.calls).toEqual(['suggest'])
  })

  it('共现图走引擎自己的小缓存：同一组参数第二次不再读文章；文章源抛错不退避，下一次照样去读', async () => {
    let reads = 0
    let broken = false
    const onsite = { listArticles: async () => { reads++; if (broken) throw new Error('db down'); return articles } }
    const rec = recording()
    const service = createEvidenceService({ onsite, cache: rec.cache, now: () => NOW, log: jest.fn() })
    expect((await service.getTagGraph({ minSupport: 1 })).ok).toBe(true)
    expect((await service.getTagGraph({ minSupport: 1 })).ok).toBe(true)
    expect(reads).toBe(1)
    expect((await service.getTagGraph({ minSupport: 1, maxNodes: 5 })).ok).toBe(true) // 参数不同是另一个键
    expect(reads).toBe(2)
    expect(rec.ops).toEqual([]) // 宿主缓存一次都没碰
    broken = true
    expect(await service.getTagGraph({ minSupport: 2 })).toEqual({ ok: false, error: 'unavailable' })
    expect(await service.getTagGraph({ minSupport: 2 })).toEqual({ ok: false, error: 'unavailable' })
    expect(reads).toBe(4)
    broken = false
    expect((await service.getTagGraph({ minSupport: 2 })).ok).toBe(true)
    expect(reads).toBe(5)
  })
})
