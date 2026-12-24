/**
 * 特征测试（只钉现状，不带场景标记）：把导出装成宿主端口之后，`outcomes()` 里研究编号的先后，与 `records()` 的两处细节——
 * 取数时间从哪来、给每篇作品取结果行时是按作品键查的。拆 `createCommunityPorts` 时这两处各改写过一行，先钉住。
 * `records()` 的第二处看着不像本意（已记进疑似缺陷清单），照现状钉。
 */
import { createCommunityPorts } from '../src/community'
import type { EvidenceCommunityExport, EvidenceCommunityWork } from '../src/types'

const AT = '2026-11-02T09:00:00Z'
const decision = (workId: string) => ({
  work_id: workId, subject: 'row:r1', kind: 'row' as const, state: 'accepted' as const, decided_by: 'contributor' as const, support: {}, quorum: null,
  verification: 'double' as const, re_extractions: 1, effective_id: null, value: null, issues: [], last_changed: AT, reasons: [],
})
const row = (workId: string): EvidenceCommunityWork['rows'][number] => ({
  row_id: 'r1',
  input: {
    kind: 'row',
    context: { row_id: 'r1', outcome: 'Depression', population: 'adults', comparison: 'placebo', timepoint: '8w', unit: 'score', analysis: 'itt', kind: 'continuous', locator: 'Table 2' },
    effect: { metric: 'smd', value: 0.5, ci_low: 0.1, ci_high: 0.9, n: 100, p_value: 0.04, higher_is_better: false }, direction: 'favours',
  },
  decision: decision(workId),
})
const work = (workId: string, aliases: string[], withRow: boolean): EvidenceCommunityWork => ({
  work_id: workId, aliases,
  card: {
    id: null, doi: null, pmid: null, title: `Work ${workId}`, year: 2020, authors: [], venue: null, publication_type: null, topics: [], keywords: [], mesh: [],
    abstract: null, language: null, cited_by_count: null, is_open_access: null, oa_url: null, is_retracted: false,
  },
  tags: [], pending: [], facets: {}, rows: withRow ? [row(workId)] : [], unsure: 0, updated_at: AT,
})
const exportOf = (works: EvidenceCommunityWork[], generated_at = AT): EvidenceCommunityExport => ({
  manifest: { label: 'Community annotations', license: 'CC0-1.0', generated_at } as EvidenceCommunityExport['manifest'],
  works, bindings: [], concepts: [], frames: [],
})

describe('特征：createCommunityPorts(...).records', () => {
  it('取数时间：装端口时给了 retrieved_at 就用它，没给用导出的生成时间；记录的出处与数字的出处写的是同一个', () => {
    const exp = exportOf([work('openalex:W2', [], true)])
    const given = createCommunityPorts(exp, { retrieved_at: '2026-12-01T00:00:00Z' }).records().records
    expect(given.map((r) => [r.id, r.provenance.retrieved_at, r.data_provenance?.retrieved_at])).toEqual([
      ['community:openalex:W2/r1', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'],
    ])
    const fallback = createCommunityPorts(exp).records().records
    expect(fallback.map((r) => [r.provenance.retrieved_at, r.data_provenance?.retrieved_at])).toEqual([[AT, AT]])
  })

  it('导出没写生成时间、装端口时也没给：用调用那一刻的时间', () => {
    const before = Date.now()
    const at = Date.parse(createCommunityPorts(exportOf([work('openalex:W2', [], true)], '')).records().records[0]!.provenance.retrieved_at)
    expect(at).toBeGreaterThanOrEqual(before)
    expect(at).toBeLessThanOrEqual(Date.now())
  })

  it('数字的出处带着这一行的核验档、裁决层级与原文位置', () => {
    const [record] = createCommunityPorts(exportOf([work('openalex:W2', [], true)])).records().records
    expect(record!.data_provenance).toEqual({
      source_label: 'Community annotations', license: 'CC0-1.0', retrieved_at: AT, locator: 'Table 2', verification: 'double', decided_by: 'contributor',
    })
  })

  it('现状：作品键被排在前面的另一篇记成了别名时，它的结果行取不到，只按整篇出一条（没有逐行的记录与语境）', () => {
    const plain = createCommunityPorts(exportOf([work('doi:10.1000/a', [], false), work('openalex:W2', [], true)])).records()
    expect(plain.records.map((r) => r.id)).toEqual(['community:doi:10.1000/a', 'community:openalex:W2/r1'])
    expect(plain.contexts.map((c) => c.record_id)).toEqual(['community:openalex:W2/r1'])

    const clash = createCommunityPorts(exportOf([work('doi:10.1000/a', ['openalex:W2'], false), work('openalex:W2', [], true)]))
    // 按键查到的是前面那一篇（它没有结果行）
    expect(clash.work('openalex:W2')!.work_id).toBe('doi:10.1000/a')
    expect(clash.outcomes('openalex:W2')).toEqual([])
    const out = clash.records()
    expect(out.records.map((r) => r.id)).toEqual(['community:doi:10.1000/a', 'community:openalex:W2'])
    expect(out.records.map((r) => r.data_provenance)).toEqual([undefined, undefined])
    expect(out.contexts).toEqual([])
    expect(out.issues).toEqual([])
  })
})

describe('特征：createCommunityPorts(...).outcomes', () => {
  it('研究编号的先后：编辑层独立性断言给的 → 行里自己写的 → 作品键；相依编号只认断言给的，否则用作品键', () => {
    const independence = { study_id: 'nct:editor', dependence_id: 'dep:editor', independence_verified: true }
    const idsOf = (own: string | null, asserted: boolean) => {
      const w = work('openalex:W2', [], true)
      const r = w.rows[0]!
      if (own) r.input.context.study_id = own
      if (asserted) r.decision.independence = independence
      return createCommunityPorts(exportOf([w])).outcomes('openalex:W2').map((o) => [o.context.study_id, o.context.dependence_id])
    }
    expect(idsOf('nct:row', true)).toEqual([['nct:editor', 'dep:editor']])
    expect(idsOf('nct:row', false)).toEqual([['nct:row', 'openalex:W2']])
    expect(idsOf(null, false)).toEqual([['openalex:W2', 'openalex:W2']])
  })
})
