/** 测试共用的夹具：一条证据记录、一个外部源替身。各测试自己的缺省值用 `over` 传；这里不放断言。 */
import { EVIDENCE_DIMENSIONS } from '../src/dimensions'
import type { ExternalEvidenceSource } from '../src/ports'
import type { EvidenceCountsData, EvidenceRecord } from '../src/types'

/** 一条外部来源、什么都没填的记录（没有效应量、没有研究设计、不带 `publication_type` 键） */
export const record = (over: Partial<EvidenceRecord> = {}): EvidenceRecord => ({
  id: 'openalex:W1', source: 'openalex', external_id: 'W1', title: 't', year: 2020, authors: [], doi: null, url: null, topic_ids: [],
  study_type: null, self_reported_claim: null, direction: null, effect: null, cited_by_count: null, is_retracted: false, is_open_access: null,
  provenance: { source_label: 'OpenAlex', license: 'CC0', retrieved_at: '2026-09-22T00:00:00Z' },
  ...over,
})

/** 每个方法都有、都回「空但成功」的外部源；命名空间跟着 `over.id` 走（缺省 `openalex`） */
export const externalStub = (over: Partial<ExternalEvidenceSource> = {}): ExternalEvidenceSource => {
  const id = over.id ?? 'openalex'
  return {
    id,
    suggestTopics: async () => [{ topic_id: `${id}:T1`, display_name: 'Sleep', works_count: 0 }],
    nodeBundle: async (level, externalId) => ({
      node: { id: `${id}:${externalId}`, source: id, external_id: externalId, level, display_name: 'Sleep', description: null, parent_id: null, works_count: 0 },
      ancestors: [], siblings: [],
    }),
    sampleWorks: async () => [],
    children: async () => ({ children: [] }),
    topicsForDois: async () => [],
    counts: async (level, externalId, scope) => ({
      node: { id: `${id}:${externalId}`, level, display_name: 'Sleep' }, scope, total: 0, other_scope_total: 0, series: [], overlap: null,
      availability: Object.fromEntries(Object.keys(EVIDENCE_DIMENSIONS).map((d) => [d, []])) as unknown as EvidenceCountsData['availability'],
    }),
    ...over,
  }
}
