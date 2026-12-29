/**
 * 服务层接社区导出（0.6.0）：
 *   ① 设置 `community.apply` 缺省 off ⇒ 图谱与 0.5.0 完全一样（不碰社区端口）；
 *   ② `tags_and_records` ⇒ 社区作品作为 `source: 'community'` 的记录并进标签级图谱，带研究设计与抄录的效应；
 *      与外部示例同一篇（DOI 相同）时留社区记录、丢外部示例；来源脚注分开印；
 *   ③ 主题级同样并入（按编辑绑定的标签键）；
 *   ④ 社区端口抛错 ⇒ unavailable（不拿一半数据凑图）。
 */
import { createEvidenceService, createMemoryBindingStore, createMemoryOnsiteSource } from '../src/service'
import type { ExternalEvidenceSource } from '../src/service'
import { createCuratedBinding } from '../src/tags'
import { createCommunityPorts, readCommunityExport, DEFAULT_COMMUNITY_POLICY } from '../src/community'
import type { EvidenceCommunityExport, EvidenceCommunityWork, EvidenceRecord, EvidenceTopic } from '../src/types'
import { EVIDENCE_CONTRACT_VERSION } from '../src/types'
import { presentEvidenceMap } from '../src/present'
import { EVIDENCE_MESSAGES } from '../src/messages'
import { record } from './fixtures'

const AT = '2026-10-31T00:00:00Z'
const topic: EvidenceTopic = { id: 'openalex:T1', source: 'openalex', external_id: 'T1', level: 'topic', display_name: 'ADHD', description: null, parent_id: null, works_count: 100 }
const ext = (id: string, doi: string | null): EvidenceRecord => record({
  id, external_id: id.split(':')[1]!, title: id, doi, topic_ids: ['openalex:T1'], publication_type: 'article', cited_by_count: 5,
  provenance: { source_label: 'OpenAlex', license: 'CC0', retrieved_at: AT },
})
const external: ExternalEvidenceSource = {
  id: 'openalex',
  async suggestTopics() { return [{ topic_id: 'openalex:T1', display_name: 'ADHD', works_count: 100 }] },
  async nodeBundle() { return { node: topic, ancestors: [], siblings: [] } },
  async sampleWorks() { return [ext('openalex:W1', '10.1016/j.jad.2020.01.001'), ext('openalex:W2', '10.1/other')] },
}
const decision = (subject: string, kind: 'tag' | 'facet' | 'row', value: string | null, verification: 'double' | null) => ({
  work_id: 'doi:10.1016/j.jad.2020.01.001', subject, kind, state: 'accepted' as const, decided_by: 'contributor' as const, support: { contributor: { add: 2, remove: 0 } },
  quorum: { n: 2, add: 2, remove: 0, unsure: 0, challengers: 0, challenged: false, share: 1, ci_low: 0.549, ci_high: 1, z: 1.2816, threshold: 0.5, confidence: 0.8, min_independent: 2 },
  verification, re_extractions: verification ? 1 : 0, effective_id: null, value, issues: [], last_changed: AT, reasons: [],
})
const work: EvidenceCommunityWork = {
  work_id: 'doi:10.1016/j.jad.2020.01.001', aliases: ['openalex:W1'],
  card: { id: 'openalex:W1', doi: '10.1016/j.jad.2020.01.001', pmid: null, title: 'Community-annotated trial', year: 2020, authors: ['A'], venue: null, publication_type: 'article', topics: [], keywords: [], mesh: [], abstract: null, language: 'en', cited_by_count: 5, is_open_access: false, oa_url: null, is_retracted: false },
  tags: [{ tag_key: 'adhd', label: 'ADHD', state: 'present', decided_by: 'contributor', support: { contributor: { add: 2, remove: 0 } }, last_changed: AT, request_id: null }],
  pending: [],
  facets: { design: { value: 'rct', decision: decision('facet:design', 'facet', 'rct', null), locators: ['Methods'] } },
  rows: [{
    row_id: 'o1',
    input: { kind: 'row', context: { row_id: 'o1', outcome: 'ADHD-RS', comparison: 'mph vs placebo', population: 'adults', timepoint: '8 weeks', unit: 'pts', analysis: 'unadjusted', kind: 'continuous', locator: 'Table 2' },
      effect: { metric: 'smd', value: -0.42, ci_low: -0.71, ci_high: -0.13, n: 212, p_value: 0.004, higher_is_better: false }, direction: null },
    decision: decision('row:o1', 'row', null, 'double'),
  }],
  unsure: 0, updated_at: AT,
}
const manifest = {
  contract: EVIDENCE_CONTRACT_VERSION, export_version: 1, generated_at: AT, source_commit: null, label: 'Community annotations', license: 'CC0-1.0', repository: 'https://example.org/r',
  policy: DEFAULT_COMMUNITY_POLICY, facet_vocab: {}, concepts_version: '1', maintainers: [], shards: [], counts: { works: 1, assertions: 0, contributors: 0, accepted: 0, pending: 0, disputed: 0, frames: 0 },
}
const exp = (readCommunityExport(manifest, [[work]]) as { ok: true; value: EvidenceCommunityExport }).value
const onsite = createMemoryOnsiteSource([{ id: 1, title: 'Site article', tags: ['ADHD'], study_design: 'cohort', is_public: true }])
const bindings = createMemoryBindingStore([createCuratedBinding({ tag: 'adhd', topic: { id: 'openalex:T1', display_name: 'ADHD' }, by: 'ed', at: AT })!])
const make = (apply: 'off' | 'tags_only' | 'tags_and_records', community = createCommunityPorts(exp).articles) =>
  createEvidenceService({ onsite, external, bindings, community, cache: null, settings: { 'community.apply': apply }, now: () => new Date(AT), log: () => {} })

describe('服务层接社区导出', () => {
  // @spec SMV-HOST-009
  it('① 缺省 off：图谱里没有社区记录，外部示例原样', async () => {
    const r = await make('off').getTagMap('ADHD')
    expect(r.ok && r.data.records.map((x) => x.source)).toEqual(['onsite', 'openalex', 'openalex'])
    const t = await make('tags_only').getTagMap('ADHD')
    expect(t.ok && t.data.records.map((x) => x.source)).toEqual(['onsite', 'openalex', 'openalex'])
  })
  it('② tags_and_records：社区记录并入，同 DOI 的外部示例被替掉；研究设计与效应来自社区抄录；来源脚注分开', async () => {
    const r = await make('tags_and_records').getTagMap('ADHD')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.records.map((x) => [x.source, x.id])).toEqual([
      ['onsite', 'onsite:1'], ['community', 'community:doi:10.1016/j.jad.2020.01.001'], ['openalex', 'openalex:W2'],
    ])
    const c = r.data.records[1]!
    expect(c).toMatchObject({ study_type: 'rct', effect: { metric: 'smd', value: -0.42, ci_low: -0.71 }, direction: 'favours', doi: 'https://doi.org/10.1016/j.jad.2020.01.001', tags: ['ADHD'] })
    expect(c.provenance).toEqual({ source_label: 'Community annotations', license: 'CC0-1.0', retrieved_at: new Date(AT).toISOString() })
    expect(r.data.sources.map((s) => s.source_label).sort()).toEqual(['Community annotations', 'On-site articles', 'OpenAlex'])
    expect(r.data.view.kind).toBe('forest') // 社区抄的那一行有点估计与区间
  })
  // @spec SMV-HOST-016
  it('②b 同一篇认别名：外部示例没有 DOI、只有外部索引的编号时，也被社区那条替掉；没变成记录的社区行不让外部示例少一篇', async () => {
    const noDoi: ExternalEvidenceSource = { ...external, async sampleWorks() { return [ext('openalex:W1', null), ext('openalex:W2', '10.1/other'), ext('openalex:W3', null)] } }
    const run = async (community: Parameters<typeof createEvidenceService>[0]['community']) => {
      const r = await createEvidenceService({ onsite, external: noDoi, bindings, community, cache: null, settings: { 'community.apply': 'tags_and_records' }, now: () => new Date(AT), log: () => {} }).getTagMap('ADHD')
      return r.ok ? r.data.records.map((x) => x.id) : r.error
    }
    expect(await run(createCommunityPorts(exp).articles)).toEqual(['onsite:1', 'community:doi:10.1016/j.jad.2020.01.001', 'openalex:W2', 'openalex:W3'])
    // 宿主自己实现的社区端口：行里带 aliases 就认；没标题、过不了验形的那一行不算数
    const own = { label: 'Own', license: 'CC0-1.0', listArticles: async () => [
      { id: 'x1', title: 'Own row', tags: ['ADHD'], aliases: ['openalex:W2'], is_public: true },
      { id: 'x2', title: '', tags: ['ADHD'], aliases: ['openalex:W3'], is_public: true },
    ] }
    expect(await run(own)).toEqual(['onsite:1', 'community:x1', 'openalex:W1', 'openalex:W3'])
  })
  it('③ 主题级：按编辑绑定的标签键并入社区记录', async () => {
    const r = await make('tags_and_records').getNodeMap('topic', 'T1')
    expect(r.ok && r.data.records.map((x) => x.source)).toEqual(['onsite', 'community', 'openalex'])
  })
  // @spec SMV-HOST-010
  it('④ 社区端口抛错 ⇒ unavailable；没配社区端口时设置无效', async () => {
    const broken = { label: 'x', license: 'CC0-1.0', async listArticles(): Promise<readonly unknown[]> { throw new Error('offline') } }
    const r = await make('tags_and_records', broken).getTagMap('ADHD')
    expect(r).toEqual({ ok: false, error: 'unavailable' })
    const none = createEvidenceService({ onsite, external, bindings, cache: null, settings: { 'community.apply': 'tags_and_records' }, now: () => new Date(AT), log: () => {} })
    const n = await none.getTagMap('ADHD')
    expect(n.ok && n.data.records.map((x) => x.source)).toEqual(['onsite', 'openalex', 'openalex'])
  })
  // @spec SMV-HOST-017
  it('⑥ 给读者看的计数与提示：社区记录单独一句，不算进「被引最多的几篇」，也不说成只有站内文章', async () => {
    // 没接外部源：图上是站内 1 篇 + 社区 1 篇
    const alone = await createEvidenceService({ onsite, community: createCommunityPorts(exp).articles, cache: null, settings: { 'community.apply': 'tags_and_records' }, now: () => new Date(AT), log: () => {} }).getTagMap('ADHD')
    if (!alone.ok) throw new Error(alone.error)
    expect(alone.data.records.map((x) => x.source)).toEqual(['onsite', 'community'])
    const zh = presentEvidenceMap(alone.data, { locale: 'zh' })
    expect([zh.onsite_count, zh.community_count, zh.external_count]).toEqual([1, 1, 0])
    expect(zh.counts_text).toEqual(['站内文章 1 篇', '社区标注的记录 1 篇'])
    expect(zh.notices).toEqual([EVIDENCE_MESSAGES.zh.external.not_queried, '只有站内文章和社区标注的记录，没有外部文献库的示例，不是这个话题的全部研究。'])
    expect(zh.notices.join('')).not.toContain(EVIDENCE_MESSAGES.zh.text.onsite_only)
    const keys = zh.caveats.map((x) => x.key)
    expect(keys).toContain('community_annotated')
    expect(keys).not.toContain('sample_not_population')
    const en = presentEvidenceMap(alone.data, { locale: 'en' })
    expect(en.counts_text).toEqual(['On-site articles: 1', 'Community-annotated records: 1'])
    expect(en.notices.join(' ')).not.toContain(EVIDENCE_MESSAGES.en.text.onsite_only)
    // 外部源也给了示例：三句各说各的，外部那句只数外部的
    const both = await make('tags_and_records').getTagMap('ADHD')
    if (!both.ok) throw new Error(both.error)
    const v = presentEvidenceMap(both.data, { locale: 'zh' })
    expect([v.onsite_count, v.community_count, v.external_count]).toEqual([1, 1, 1])
    expect(v.counts_text).toEqual(['站内文章 1 篇', '社区标注的记录 1 篇', '外部文献只列了被引最多的 1 篇：示例，不代表全体'])
    expect(v.caveats.map((x) => x.key)).toEqual(expect.arrayContaining(['community_annotated', 'sample_not_population']))
    // 外部源这次没连上：那句话不再说「下面只有站内文章」
    const down = presentEvidenceMap({ ...alone.data, external_match: 'unavailable' }, { locale: 'zh' })
    expect(down.notices[0]).toBe('这次没能连上外部文献库，下面只有站内文章和社区标注的记录；稍后再试。')
    // 外部文献库里没有对应的主题：同样不说「下面只有站内文章」；绑定卡上的状态句与提示是同一句
    const none = presentEvidenceMap({ ...alone.data, external_match: 'no_match' }, { locale: 'zh' })
    expect(none.notices[0]).toBe('外部文献库里没有与这个标签对应的主题，下面只有站内文章和社区标注的记录。')
    expect(presentEvidenceMap({ ...alone.data, external_match: 'no_match' }, { locale: 'en' }).notices[0])
      .toBe('The external database has no topic for this tag; only on-site articles and community-annotated records are shown.')
    // 外部层的每一种状态、中英文：提示与绑定卡的状态句里都没有「只有站内文章」而不提社区记录的说法
    for (const locale of ['zh', 'en'] as const) {
      for (const external_match of ['matched', 'no_match', 'unavailable', 'not_queried', 'needs_review'] as const) {
        const v2 = presentEvidenceMap({ ...alone.data, external_match }, { locale })
        const said = [...v2.notices, v2.binding?.status_text ?? '']
        for (const line of said) {
          if (/只有站内文章|only on-site articles/i.test(line)) expect(line).toMatch(/社区标注的记录|community-annotated records/)
        }
        expect(v2.binding?.status_text).toBe(external_match === 'matched' ? EVIDENCE_MESSAGES[locale].external.matched : v2.notices[0])
      }
    }
    // 真的从服务层走一遍：外部源回「没有候选」⇒ no_match，两句不打架
    const noTopic = await createEvidenceService({
      onsite, community: createCommunityPorts(exp).articles, cache: null, settings: { 'community.apply': 'tags_and_records' }, now: () => new Date(AT), log: () => {},
      external: { id: 'openalex', suggestTopics: async () => [], nodeBundle: async () => null, sampleWorks: async () => [] },
    }).getTagMap('ADHD')
    if (!noTopic.ok) throw new Error(noTopic.error)
    expect(noTopic.data.external_match).toBe('no_match')
    expect(presentEvidenceMap(noTopic.data, { locale: 'zh' }).notices).toEqual([
      '外部文献库里没有与这个标签对应的主题，下面只有站内文章和社区标注的记录。',
      '只有站内文章和社区标注的记录，没有外部文献库的示例，不是这个话题的全部研究。',
    ])
    // 没有社区记录的图一个字不变；宿主自带的词典没有这几句时回落到引擎自带的
    const plain = presentEvidenceMap({ ...alone.data, records: alone.data.records.filter((x) => x.source === 'onsite') }, { locale: 'zh' })
    expect([plain.community_count, plain.counts_text, plain.notices]).toEqual([0, ['站内文章 1 篇'], [EVIDENCE_MESSAGES.zh.external.not_queried, EVIDENCE_MESSAGES.zh.text.onsite_only]])
    const { community_count: _a, onsite_only_community: _b, external_unavailable_community: _c, external_no_match_community: _d, ...text } = EVIDENCE_MESSAGES.zh.text
    expect(presentEvidenceMap(alone.data, { locale: 'zh', messages: { ...EVIDENCE_MESSAGES.zh, text } }).counts_text).toEqual(zh.counts_text)
    expect(presentEvidenceMap({ ...alone.data, external_match: 'no_match' }, { locale: 'zh', messages: { ...EVIDENCE_MESSAGES.zh, text } }).notices[0]).toBe(none.notices[0])
    const plainNone = presentEvidenceMap({ ...alone.data, external_match: 'no_match', records: alone.data.records.filter((x) => x.source === 'onsite') }, { locale: 'zh' })
    expect([plainNone.notices[0], plainNone.binding?.status_text]).toEqual([EVIDENCE_MESSAGES.zh.external.no_match, EVIDENCE_MESSAGES.zh.external.no_match])
  })
  // @spec SMV-HOST-011
  it('⑤ 五行社区数字结局各不相同、没有编辑审核 ⇒ 标签图与主题图都不画汇总菱形，原因写明以合成表为准', async () => {
    const works = ['pain', 'sleep', 'mood', 'recall', 'weight'].map((outcome, i): EvidenceCommunityWork => {
      const id = `doi:10.1016/j.x.${i}`
      const row = work.rows[0]!
      return { ...work, work_id: id, aliases: [], card: { ...work.card!, id: `openalex:W9${i}`, doi: id.slice(4) },
        rows: [{ ...row, input: { ...row.input, context: { ...row.input.context, outcome } }, decision: { ...row.decision, work_id: id } }] }
    })
    const five = (readCommunityExport(manifest, [works]) as { ok: true; value: EvidenceCommunityExport }).value
    const service = make('tags_and_records', createCommunityPorts(five).articles)
    for (const r of [await service.getTagMap('ADHD'), await service.getNodeMap('topic', 'T1')]) {
      if (!r.ok) throw new Error(r.error)
      expect(r.data.records.filter((x) => x.source === 'community' && x.effect)).toHaveLength(5)
      expect(r.data.pooling).toEqual({ allowed: false, reason: 'community_numbers', studies: 5, estimate: null })
      const v = presentEvidenceMap(r.data, { locale: 'zh' }).view
      expect([v.pooling_allowed, v.estimate_text]).toEqual([false, null])
      expect(v.pooling_text).toContain('以合成表为准')
    }
  })
})
