/**
 * 把一个 OpenAlex 客户端包成服务层认的外部源端口（`ExternalEvidenceSource`）：端口的每个方法对到客户端的哪个方法。
 * 只做对接与改字段名（外部编号加上 `openalex:` 前缀）；客户端由调用方造好传进来，这里不造、也不出网。
 */
import { fetchEvidenceCounts } from './openalex-counts'
import type { OpenAlexClient } from './openalex-client'
import type { OpenAlexTopicCandidate } from './openalex-types'
import type { ExternalEvidenceSource, ExternalTopicCandidate } from './ports'

export function openAlexSourceOver(client: OpenAlexClient): ExternalEvidenceSource {
  const cand = (c: OpenAlexTopicCandidate): ExternalTopicCandidate =>
    ({ topic_id: `openalex:${c.external_id}`, display_name: c.display_name, works_count: c.works_count })
  return {
    id: 'openalex',
    async suggestTopics(tag, limit) {
      const r = await client.suggestTopicsForTag(tag, limit)
      return r ? r.map(cand) : null
    },
    nodeBundle: (level, externalId) => client.fetchNodeBundle(level, externalId),
    nodeLookup: (level, externalId) => client.lookupNode(level, externalId),
    children: (level, externalId) => client.fetchNodeChildren(level, externalId),
    sampleWorks: (level, externalId, limit) => client.fetchWorksForNode(level, externalId, limit),
    counts: (level, externalId, scope, displayName) => fetchEvidenceCounts(client, level, externalId, scope, { display_name: displayName }),
    async topicsForDois(dois) {
      const r = await client.fetchPrimaryTopicsForDois(dois)
      return r ? r.map((x) => ({ doi: x.doi, topic: x.topic ? cand(x.topic) : null })) : null
    },
  }
}
