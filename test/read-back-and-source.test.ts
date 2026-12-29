/**
 * 读回、外部源、服务与分格的一批行为修正（0.6.17）：读回的数值范围与问题码、不认识的代码怎么显示、外部源交回的怪数与 DOI 写法、
 * 节点没问成就不多花请求、绑定的主题查不到了怎么说、共现图的缓存键、缓存天数的显示、合成表分格前的归一。
 */
import { readCommunityExport } from '../src/community'
import { EVIDENCE_MESSAGES, mergeMessages } from '../src/messages'
import { createOpenAlexClient } from '../src/openalex'
import { presentCommunityDecision, presentCommunityWork, presentEvidenceMap, presentFrames, presentView } from '../src/present'
import { createEvidenceService, createMemoryBindingStore, createMemoryOnsiteSource } from '../src/service'
import type { ExternalEvidenceSource, ExternalLevel } from '../src/service'
import { buildSynthesisTable, summarizeFrames, synthesisFrameKey } from '../src/synthesis'
import type { SynthesisContext } from '../src/synthesis'
import { createCuratedBinding } from '../src/tags'
import type { EvidenceCommunityDecision, EvidenceMapData, EvidenceTopic } from '../src/types'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'
import { record } from './fixtures'

const NOW = new Date('2026-12-28T00:00:00Z')
const MANIFEST = { contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, license: 'CC0-1.0' }
const readWork = (over: Record<string, unknown>) => {
  const r = readCommunityExport(MANIFEST, [[{ work_id: 'doi:10.1000/w1', ...over }]])
  if (!r.ok) throw new Error('not ok')
  return { work: r.value.works[0]!, issues: r.issues }
}

describe('读回：数值范围与问题码', () => {
  // @spec SMV-HOST-020
  it.each([-1, 1.5, NaN, Infinity, '3', null])('「不确定」人数、年份、被引数是 %p', (bad) => {
    const { work, issues } = readWork({ unsure: bad, card: { title: 'T', year: bad === -1 ? 2020.5 : bad, cited_by_count: bad } })
    expect([work.unsure, work.card!.year, work.card!.cited_by_count, issues]).toEqual([0, null, null, []])
  })
  // @spec SMV-HOST-026
  it.each([['https://example.org:99999/'], ['https://real.org@evil.example/'], ['javascript:alert(1)']])('名片的全文链接 %s 不交给界面', (oa_url) => {
    const { work } = readWork({ card: { title: 'T', oa_url } })
    expect(work.card!.oa_url).toBeNull()
    // 旧版存下的分片里还留着原样的链接：显示时再过一遍
    expect(presentCommunityWork({ ...work, card: { ...work.card!, oa_url } }, { locale: 'zh' }).card!.oa_url).toBeNull()
    expect(readWork({ card: { title: 'T', oa_url: 'https://example.org:8443/a?b=c' } }).work.card!.oa_url).toBe('https://example.org:8443/a?b=c')
  })
  // @spec SMV-HOST-020
  it('合格的照收（0 也是数）；公元前的年份是整数，不管', () => {
    const { work } = readWork({ unsure: 0, card: { title: 'T', year: 2020, cited_by_count: 0 } })
    expect([work.unsure, work.card!.year, work.card!.cited_by_count]).toEqual([0, 2020, 0])
    expect(readWork({ unsure: 3, card: { title: 'T', year: 2020 } }).work.unsure).toBe(3)
  })
  // @spec SMV-HOST-020
  it('标签：没有键（或整条不成形）报 bad_work；键在、状态或层级不对才报 bad_state；都跳过那一条', () => {
    const ok = { tag_key: 'adhd', label: 'ADHD', state: 'present', decided_by: 'editor' }
    const { work, issues } = readWork({ tags: [{ ...ok, tag_key: undefined }, 'x', { ...ok, tag_key: ' ', state: 'nope' }, { ...ok, state: 'nope' }, { ...ok, decided_by: 'boss' }, ok] })
    expect(issues.map((i) => [i.code, i.path.replace('shards[0][0]', '')])).toEqual([
      ['bad_work', '.tags[0]'], ['bad_work', '.tags[1]'], ['bad_work', '.tags[2]'], ['bad_state', '.tags[3]'], ['bad_state', '.tags[4]'],
    ])
    expect(work.tags.map((t) => t.tag_key)).toEqual(['adhd'])
  })
})

describe('不认识的代码：印代码原文', () => {
  const read = (over: Record<string, unknown>) => readWork({
    pending: [{ subject: 'row:o1', decision: { subject: 'row:o1', kind: 'row', state: 'pending', ...over } }],
  }).work.pending[0]!.decision
  // @spec SMV-HOST-019
  it.each(['zh', 'en'])('种类与问题码（%s）：读回保留，显示印原文；对象自带的名字也一样', (locale) => {
    const d = read({ kind: 'constructor', issues: ['missing_locator', 'brand_new_issue', 'toString'] })
    expect([d.kind, d.issues]).toEqual(['constructor', ['missing_locator', 'brand_new_issue', 'toString']])
    const v = presentCommunityDecision(d, { locale })
    expect(v.kind_text).toBe('constructor')
    expect(v.issues_text).toEqual([EVIDENCE_MESSAGES[locale as 'zh'].communityIssue.missing_locator, 'brand_new_issue', 'toString'])
  })
  // @spec SMV-HOST-019
  it.each(['new_metric', 'constructor'])('汇总那一句遇到不认识的度量 %s：印原文', (metric) => {
    const estimate = { metric: metric as never, estimate: 0.2, ci_low: 0.1, ci_high: 0.3, pi_low: 0, pi_high: 0.4, i2: 0.1, tau2: 0, k: 5 }
    const v = presentView({ kind: 'forest', usable: 5, total: 5, downgrade_reason: null }, { allowed: true, reason: 'ok', studies: 5, estimate } as never, { locale: 'zh' })
    expect(v.estimate_text).toContain(`用${metric}算`)
  })
  // @spec SMV-HOST-019
  it('宿主自己拼的裁决里带着怪核验档、怪度量、怪方向：也印原文，不印 undefined 或函数', () => {
    const d = { ...read({}), verification: 'toString' } as unknown as EvidenceCommunityDecision
    expect(presentCommunityDecision(d, { locale: 'zh' }).verification_text).toContain('toString')
    const context = { row_id: 'o1', outcome: 'X', comparison: 'a vs b', population: 'adults', timepoint: '8 weeks', unit: 'pts', analysis: 'unadjusted', kind: 'continuous', locator: 'T2' }
    const effect = { metric: 'new_metric', value: 1, ci_low: null, ci_high: null, n: null, p_value: null, higher_is_better: null }
    const { work } = readWork({ rows: [
      { row_id: 'o1', input: { kind: 'row', context, effect, direction: null }, decision: { subject: 'row:o1', kind: 'row', state: 'pending' } },
      { row_id: 'o2', input: { kind: 'row', context, effect: null, direction: 'constructor' }, decision: { subject: 'row:o2', kind: 'row', state: 'pending' } },
    ], facets: { design: { value: 'constructor', decision: { subject: 'facet:design', kind: 'facet', state: 'accepted' } } } })
    const view = presentCommunityWork(work, { locale: 'zh' })
    expect(view.rows[0]!.text).toContain('new_metric')
    expect(view.rows[1]!.text).toContain('constructor')
    expect(view.facets[0]!.text).toContain('constructor')
    expect(JSON.stringify(view)).not.toMatch(/undefined|native code/)
  })
})

describe('合成表：不认识的度量与分格', () => {
  const ctx = (id: string, over: Partial<SynthesisContext> = {}): SynthesisContext => ({
    record_id: id, report_id: id, study_id: id, dependence_id: id, outcome: 'Total score', population: 'adults', comparison: 'a vs b', timepoint: '8 weeks',
    unit: 'points', analysis: 'adjusted:model-A', kind: 'continuous', locator: 'T2', reviewed: true, independence_verified: true, ...over,
  })
  const rec = (id: string, metric = 'smd') => record({
    id, study_type: 'rct', effect: { metric: metric as never, value: -0.4, ci_low: -0.7, ci_high: -0.1, n: 100, higher_is_better: false },
  })
  // @spec SMV-SYNTH-009
  it('一条度量不认识：只有它那一组不能汇总，别的组照常出数，标题印度量原文', () => {
    const good = ['a', 'b', 'c', 'd', 'e'].map((id) => rec(id))
    const table = buildSynthesisTable([...good, rec('bad', 'constructor')], [...good.map((r) => ctx(r.id)), ctx('bad')])
    expect(table.rows.map((r) => r.issues)).toEqual([[], [], [], [], [], ['unsupported_kind_metric']])
    expect(table.facets).toHaveLength(2)
    expect(table.facets[0]!.pooling).toMatchObject({ allowed: true })
    expect(table.facets[1]).toMatchObject({ record_ids: ['bad'], pooling: null, blockers: ['unsupported_kind_metric', 'mixed_metrics'] })
    const titles = presentFrames(summarizeFrames(table), { locale: 'en' }).map((f) => f.title)
    expect(titles.join()).not.toMatch(/undefined|native code/)
    expect(titles.filter((t) => t.includes('constructor'))).toHaveLength(1)
  })
  // @spec SMV-SYNTH-011
  it('解析到的干预不同：分两组，不合成一个数记在第一种干预名下；都没解析到的照旧同组、键的写法不变', () => {
    const on = (id: string, intervention?: string, analysis = 'ITT') => ctx(id, { analysis, ...(intervention ? { concept_ids: { intervention } } : {}) })
    const ids = ['a', 'b', 'c', 'd', 'e']
    const table = buildSynthesisTable(ids.map((id) => rec(id)), ids.map((id, i) => on(id, i < 2 ? 'c:intervention/a' : 'c:intervention/b', i < 2 ? 'ITT' : 'itt')))
    expect(table.facets.map((f) => [f.record_ids, f.pooling?.allowed ?? false])).toEqual([[['a', 'b'], false], [['c', 'd', 'e'], false]])
    expect(summarizeFrames(table).map((f) => f.facets.intervention).sort()).toEqual(['c:intervention/a', 'c:intervention/b'])
    const concepts = [{ id: 'c:intervention/a', facet: 'intervention', label: { en: 'Drug A' }, aliases: [], status: 'active' }] as never
    const titles = presentFrames(summarizeFrames(table, { concepts }), { locale: 'en' }).map((f) => f.title).sort()
    expect(titles.map((t) => t.split(' · ')[0])).toEqual(['Drug A', 'c:intervention/b'])
    expect(buildSynthesisTable([rec('a'), rec('b')], [on('a', 'c:intervention/a'), on('b')]).facets).toHaveLength(2)
    expect(buildSynthesisTable([rec('a'), rec('b')], [on('a'), on('b')]).facets).toHaveLength(1)
    expect(JSON.parse(synthesisFrameKey(on('a'), rec('a')))).toHaveLength(10)
  })
  // @spec SMV-SYNTH-010
  it('分析方式不分大小写；自由文字去首尾空格、合并连续空白；原文照显', () => {
    const table = buildSynthesisTable([rec('a'), rec('b')], [
      ctx('a', { outcome: ' Total  score ', analysis: 'Adjusted:Model-A ' }), ctx('b', { population: 'adults\t', timepoint: '8\u00a0 weeks', unit: ' points' }),
    ])
    expect(table.facets.map((f) => f.record_ids)).toEqual([['a', 'b']])
    expect(summarizeFrames(table)[0]!.facets).toMatchObject({ outcome: ' Total  score ', analysis: 'Adjusted:Model-A ' })
  })
  // @spec SMV-SYNTH-010
  it.each<[string, Partial<SynthesisContext>]>([
    ['单位', { unit: 'Points' }], ['结局', { outcome: 'total score' }], ['人群', { population: 'Adults' }], ['对照', { comparison: 'A vs b' }], ['时点', { timepoint: '8 Weeks' }],
  ])('%s只差大小写：仍分两格', (_name, over) => {
    expect(synthesisFrameKey(ctx('a'), rec('a'))).not.toBe(synthesisFrameKey(ctx('a', over), rec('a')))
  })
  it('有概念 id 的用 id，不动它', () => {
    expect(JSON.parse(synthesisFrameKey(ctx('a', { concept_ids: { outcome: 'c:outcome/X  y' } }), rec('a')))[0]).toBe('c:outcome/X  y')
  })
})

describe('外部源：怪数与 DOI 写法', () => {
  const client = (body: unknown, log = jest.fn()) =>
    createOpenAlexClient({ fetch: (async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => body })) as unknown as typeof fetch, log })
  // @spec SMV-SOURCE-016
  it.each([-1, 1.5, Infinity, NaN, 2 ** 60, '7', null])('总数是 %p ⇒ 没问成，记日志', async (count) => {
    const log = jest.fn()
    expect(await client({ meta: { count } }, log).countWorks('primary_topic.id:T1')).toBeNull()
    expect(log).toHaveBeenCalledTimes(1)
  })
  // @spec SMV-SOURCE-016
  it('0 是数，照收', async () => {
    expect((await client({ meta: { count: 0 } }).countWorks('primary_topic.id:T1'))?.total).toBe(0)
  })
  // @spec SMV-SOURCE-017
  it('交回来的 DOI 与发出去的同一套归一；归一不了的照旧交回', async () => {
    const results = [' https://doi.org/10.1000/A ', 'doi:10.1000/B', 'http://dx.doi.org/10.1000/C', 'https://doi.org/ODD'].map((doi) => ({ id: 'https://openalex.org/W1', doi, primary_topic: null }))
    expect((await client({ results }).fetchPrimaryTopicsForDois(['10.1000/a']))!.map((x) => x.doi)).toEqual(['10.1000/a', '10.1000/b', '10.1000/c', 'odd'])
  })
})

const topic = (level: ExternalLevel, id: string): EvidenceTopic => ({
  id: `openalex:${id}`, source: 'openalex', external_id: id, level, display_name: `N ${id}`, description: null, parent_id: null, works_count: 10,
})
const external = (over: Partial<ExternalEvidenceSource> = {}) => {
  const calls: string[] = []
  const src: ExternalEvidenceSource = {
    id: 'openalex',
    async suggestTopics() { return [] },
    async nodeBundle(level, id) { calls.push('bundle'); return { node: topic(level, id), ancestors: [], siblings: [] } },
    async sampleWorks() { calls.push('sample'); return [] },
    async children() { calls.push('children'); return { children: [] } },
    ...over,
  }
  return { src, calls }
}
const articles = [{ id: 1, title: 'A', tags: ['ADHD', 'sleep'], year: 2024 }, { id: 2, title: 'B', tags: ['ADHD', 'sleep'], year: 2023 }]

describe('服务：节点没问成、共现图的缓存、天数的显示', () => {
  // @spec SMV-SOURCE-018
  it.each<[ExternalLevel, string]>([['topic', 'T1'], ['subfield', '2738']])('%s 本身没问成 ⇒ unavailable，不取示例与往里一层', async (level, id) => {
    for (const nodeBundle of [async () => null, async () => { throw new Error('down') }]) {
      const ext = external({ nodeBundle })
      const s = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: ext.src, now: () => NOW, log: jest.fn() })
      expect(await s.getNodeMap(level, id)).toMatchObject({ ok: false, error: 'unavailable' })
      expect(ext.calls).toEqual([])
    }
    const up = external()
    const s = createEvidenceService({ onsite: createMemoryOnsiteSource(articles), external: up.src, now: () => NOW, log: jest.fn() })
    expect((await s.getNodeMap(level, id)).ok).toBe(true)
    expect([...up.calls].sort()).toEqual(level === 'topic' ? ['bundle', 'sample'] : ['bundle', 'children', 'sample'])
  })
  // @spec SMV-SOURCE-020
  it('共现图：改来源名、许可、账本怎么套，下一次就按新的；设置没变照旧用缓存', async () => {
    let settings: Record<string, unknown> = { 'onsite.label': 'Old', 'onsite.license': 'L1', 'ledger.apply': 'off' }
    const list = jest.fn(async () => articles)
    const absent = { tag_key: 'sleep', label: 'sleep', state: 'absent' as const, decided_by: 'editor' as const, support: {}, last_changed: '', request_id: null }
    const s = createEvidenceService({
      onsite: { listArticles: list }, settings: () => settings, now: () => NOW, log: jest.fn(),
      workTags: { forWorks: async (ids) => new Map(ids.map((id) => [id, [absent]])) },
    })
    const graph = async () => { const r = await s.getTagGraph(); if (!r.ok) throw new Error(r.error); return r.data }
    const first = await graph()
    expect(first.provenance).toMatchObject({ source_label: 'Old', license: 'L1' })
    expect(first.nodes.map((n) => n.key).sort()).toEqual(['adhd', 'sleep'])
    await graph()
    expect(list).toHaveBeenCalledTimes(1)
    settings = { ...settings, 'onsite.label': 'New' }
    expect((await graph()).provenance.source_label).toBe('New')
    settings = { ...settings, 'onsite.license': 'L2' }
    expect((await graph()).provenance.license).toBe('L2')
    settings = { ...settings, 'ledger.apply': 'merge' }
    expect((await graph()).nodes.map((n) => n.key)).toEqual(['adhd'])
    // 来源名里带分隔符，也不会与别的设置撞成同一个键
    settings = { ...settings, 'onsite.label': 'x|y', 'onsite.license': 'z' }
    await graph()
    settings = { ...settings, 'onsite.label': 'x', 'onsite.license': 'y|z' }
    expect((await graph()).provenance).toMatchObject({ source_label: 'x', license: 'y|z' })
  })
  // @spec SMV-SOURCE-021
  it.each([[0, 0], [1, 1], [3600, 1], [43_199, 1], [43_200, 1], [86_400, 1], [100_000, 1], [130_000, 2]])('缓存 %d 秒 ⇒ 显示 %d 天', async (seconds, days) => {
    const s = createEvidenceService({ onsite: createMemoryOnsiteSource([]), ttl: { resolve: seconds, bundle: seconds, sample: seconds, counts: seconds }, log: jest.fn() })
    const v = await s.settings()
    expect([v['cache.resolveDays'], v['cache.bundleDays'], v['cache.sampleDays'], v['cache.countsDays']]).toEqual([days, days, days, days])
  })
  // @spec SMV-SOURCE-021
  it('显示成 1 天，实际用的仍是代码给的秒数', async () => {
    const sets: Array<[string, number]> = []
    const s = createEvidenceService({
      onsite: createMemoryOnsiteSource(articles), external: external().src, ttl: { bundle: 3600 }, now: () => NOW, log: jest.fn(),
      cache: { get: async () => undefined, set: async (k, _v, sec) => { sets.push([k, sec]) } },
    })
    await s.getNodeMap('topic', 'T1')
    expect(sets.find(([k]) => k.includes('|bundle2|'))![1]).toBe(3600)
  })
})

describe('绑定的主题在外部索引里查不到了', () => {
  const mapOf = async (): Promise<EvidenceMapData> => {
    const bindings = createMemoryBindingStore()
    await bindings.put(createCuratedBinding({ tag: 'ADHD', topic: { id: 'openalex:T1', display_name: 'Old topic' }, by: 'e', at: NOW.toISOString() })!)
    const s = createEvidenceService({
      onsite: createMemoryOnsiteSource(articles), bindings, external: external({ nodeLookup: async () => ({ kind: 'not_found' }) }).src, now: () => NOW, log: jest.fn(),
    })
    const r = await s.getTagMap('adhd')
    if (!r.ok) throw new Error(r.error)
    return r.data
  }
  // @spec SMV-SOURCE-019
  it('说「查不到了，等编辑改绑」，提示与绑定卡同一句；有社区记录时不说只有站内文章', async () => {
    const map = await mapOf()
    expect([map.external_match, map.binding?.kind]).toEqual(['no_match', 'curated'])
    const v = presentEvidenceMap(map, { locale: 'zh' })
    expect(v.notices[0]).toMatch(/查不到.*编辑改绑.*只有站内文章/)
    expect(v.notices.join()).not.toContain('没有与这个标签对应的主题')
    expect(v.binding!.status_text).toBe(v.notices[0])
    const com = record({ id: 'community:doi:10.1000/x', source: 'community' })
    const both = presentEvidenceMap({ ...map, records: [...map.records, com] }, { locale: 'zh' })
    expect(both.notices[0]).toMatch(/查不到.*编辑改绑.*社区标注/)
    expect(presentEvidenceMap(map, { locale: 'en' }).notices[0]).toMatch(/no longer|cannot be found/)
  })
  // @spec SMV-SOURCE-019
  it('没有绑定、或编辑判了「没有对应主题」：仍是原来那句；自带整份词典没补这一句：用引擎自带的同语言说法', async () => {
    const map = await mapOf()
    const plain = EVIDENCE_MESSAGES.zh.external.no_match
    for (const binding of [null, { ...map.binding!, kind: 'rejected' as const, topic_id: null }, { ...map.binding!, kind: 'rejected' as const }]) {
      expect(presentEvidenceMap({ ...map, binding }, { locale: 'zh' }).notices[0]).toBe(plain)
    }
    const { external_binding_gone: _a, external_binding_gone_community: _b, ...text } = EVIDENCE_MESSAGES.zh.text
    expect(presentEvidenceMap(map, { locale: 'zh', messages: { ...mergeMessages(EVIDENCE_MESSAGES.zh, {}), text } }).notices[0]).toMatch(/查不到.*编辑改绑/)
  })
})
