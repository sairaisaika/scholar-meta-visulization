/**
 * 特征测试（只钉现状，不带场景标记）：服务拆文件时逐字搬过、此前没有测试钉住的三处——
 *   ① 外部源明说「没有」之后，十分钟内同一节点不再出网（`src/service-external.ts`）；
 *   ② 社区端口没给名字与许可时，社区记录的出处用缺省值（`src/service-records.ts`）；
 *   ③ 绑定表按主题列出的行里，不是编辑绑定的、或属于别的主题的，不算进这个主题的站内标签（同上）。
 */
import { createEvidenceService, createMemoryBindingStore, createMemoryOnsiteSource } from '../src/service'
import type { EvidenceServiceOptions, ExternalEvidenceSource, TagBindingStore } from '../src/service'
import { createCuratedBinding } from '../src/tags'
import { createCommunityPorts, readCommunityExport, DEFAULT_COMMUNITY_POLICY } from '../src/community'
import type { EvidenceCommunityExport, EvidenceCommunityWork, EvidenceCountsData, EvidenceTopic } from '../src/types'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'

const AT = '2026-10-31T00:00:00Z'
const topic: EvidenceTopic = { id: 'openalex:T1', source: 'openalex', external_id: 'T1', level: 'topic', display_name: 'ADHD', description: null, parent_id: null, works_count: 100 }
const external: ExternalEvidenceSource = {
  id: 'openalex',
  async suggestTopics() { return [{ topic_id: 'openalex:T1', display_name: 'ADHD', works_count: 100 }] },
  async nodeBundle() { return { node: topic, ancestors: [], siblings: [] } },
  async sampleWorks() { return [] },
  async counts(level, id, scope, name) {
    return { node: { id: `openalex:${id}`, level, display_name: name ?? id }, scope, total: 10, other_scope_total: 20, series: [], overlap: null, availability: {} } as unknown as EvidenceCountsData
  },
}
const curated = (tag: string, topicId: string) => createCuratedBinding({ tag, topic: { id: topicId, display_name: tag }, by: 'ed', at: AT })!

describe('服务：拆文件时搬过的三处现状', () => {
  it('①「没有」记下后十分钟内同一节点不再出网，过了十分钟才再问', async () => {
    const looks: string[] = []
    let at = new Date(AT).getTime()
    const service = createEvidenceService({
      onsite: createMemoryOnsiteSource([]),
      external: { ...external, async nodeLookup(level, id) { looks.push(`${level}:${id}`); return { kind: 'not_found' } } },
      bindings: createMemoryBindingStore(), now: () => new Date(at), log: () => {},
    })
    expect(await service.getNodeMap('topic', 'T404')).toEqual({ ok: false, error: 'not_found' })
    at += 599_000
    expect(await service.getNodeMap('topic', 'T404')).toEqual({ ok: false, error: 'not_found' })
    expect(await service.getCounts('topic', 'T404')).toEqual({ ok: false, error: 'not_found' })
    expect(looks).toEqual(['topic:T404'])
    at += 2_000
    expect(await service.getNodeMap('topic', 'T404')).toEqual({ ok: false, error: 'not_found' })
    expect(looks).toEqual(['topic:T404', 'topic:T404'])
  })

  it('② 社区端口没给名字与许可 ⇒ 社区记录的出处是缺省的名字与 CC0-1.0', async () => {
    const work: EvidenceCommunityWork = {
      work_id: 'doi:10.1234/w1', aliases: [],
      card: { id: 'openalex:W1', doi: '10.1234/w1', pmid: null, title: 'Community work', year: 2020, authors: ['A'], venue: null, publication_type: 'article', topics: [], keywords: [], mesh: [], abstract: null, language: 'en', cited_by_count: 5, is_open_access: false, oa_url: null, is_retracted: false },
      tags: [{ tag_key: 'adhd', label: 'ADHD', state: 'present', decided_by: 'contributor', support: { contributor: { add: 2, remove: 0 } }, last_changed: AT, request_id: null }],
      pending: [], facets: {}, rows: [], unsure: 0, updated_at: AT,
    }
    const manifest = {
      contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, generated_at: AT, source_commit: null, label: 'Named export', license: 'CC0-1.0', repository: 'https://example.org/r',
      policy: DEFAULT_COMMUNITY_POLICY, facet_vocab: {}, concepts_version: '1', maintainers: [], shards: [], counts: { works: 1, assertions: 0, contributors: 0, accepted: 0, pending: 0, disputed: 0, frames: 0 },
    }
    const read = readCommunityExport(manifest, [[work]])
    if (!read.ok) throw new Error(JSON.stringify(read))
    const exp: EvidenceCommunityExport = read.value
    const full = createCommunityPorts(exp).articles
    const make = (community: EvidenceServiceOptions['community']) => createEvidenceService({
      onsite: createMemoryOnsiteSource([{ id: 1, title: 'Site article', tags: ['ADHD'], is_public: true }]),
      external, bindings: createMemoryBindingStore(), community, cache: null,
      settings: { 'community.apply': 'tags_and_records' }, now: () => new Date(AT), log: () => {},
    })
    const provenance = async (community: EvidenceServiceOptions['community']) => {
      const r = await make(community).getTagMap('ADHD')
      return r.ok ? r.data.records.filter((x) => x.source === 'community').map((x) => x.provenance) : null
    }
    // 只有取数方法、没有名字与许可的端口
    expect(await provenance({ listArticles: (q) => full.listArticles(q) })).toEqual([
      { source_label: 'Community annotations', license: 'CC0-1.0', retrieved_at: new Date(AT).toISOString() },
    ])
    // 端口给了就用端口的
    expect(await provenance({ listArticles: (q) => full.listArticles(q), label: 'Named export', license: 'CC-BY-4.0' })).toEqual([
      { source_label: 'Named export', license: 'CC-BY-4.0', retrieved_at: new Date(AT).toISOString() },
    ])
  })

  it('③ 绑定表按主题回了机器绑定或别的主题的行 ⇒ 不算进这个主题的站内标签', async () => {
    const rows = [
      curated('adhd', 'openalex:T1'),
      { ...curated('sleep', 'openalex:T1'), kind: 'machine' as const },
      curated('focus', 'openalex:T2'),
    ]
    const bindings: TagBindingStore = {
      async get(key) { return rows.find((b) => b.tag_key === key) ?? null },
      async listByTopic() { return rows }, // 不守约定的绑定表：不按主题、不按种类筛
      async put() {},
    }
    const service = createEvidenceService({
      onsite: createMemoryOnsiteSource([
        { id: 1, title: 'A', tags: ['ADHD'], is_public: true },
        { id: 2, title: 'S', tags: ['Sleep'], is_public: true },
        { id: 3, title: 'F', tags: ['Focus'], is_public: true },
      ]),
      external, bindings, cache: null, now: () => new Date(AT), log: () => {},
    })
    const node = await service.getNodeMap('topic', 'T1')
    expect(node.ok && node.data.children?.map((t) => t.external_id)).toEqual(['adhd'])
    expect(node.ok && node.data.records.filter((r) => r.source === 'onsite').map((r) => r.title)).toEqual(['A'])
    const counts = await service.getCounts('topic', 'T1')
    expect(counts.ok && counts.data.onsite?.scope.tag_keys).toEqual(['adhd'])
  })
})
