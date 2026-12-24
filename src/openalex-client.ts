/**
 * 把各组查询绑到同一份传输上，拼成客户端对象；客户端的类型 `OpenAlexClient` 就是这里推出来的。
 * 只做拼装：每个方法一行，转给对应那组查询。怎么发请求、怎么限流与记额度在入口 `openalex.ts`，这里不管。
 */
import type { EvidenceWorkRef } from './types'
import { fetchPrimaryTopicsForDois, resolveTopicForTag, suggestTopicsForTag } from './openalex-candidates'
import { countWorks, groupByWorks } from './openalex-group-by'
import { fetchNodeBundle, fetchNodeChildren, fetchTopicBundle, lookupNode } from './openalex-taxonomy'
import type { OpenAlexNodeLevel, OpenAlexTransport } from './openalex-types'
import { autocompleteWorks, fetchWorkCard, fetchWorksForNode, fetchWorksForTopic } from './openalex-works'

/** 客户端里不属于任何一组查询的两样：示例取几篇（调用方没给时读设置）、今天花了多少额度。都由造传输的那一方给。 */
export interface OpenAlexClientMeter {
  worksLimit: (limit?: number) => Promise<number>
  creditsSpentToday: () => number
}

/** 一份传输 → 客户端对象。方法的名字、参数与返回值就是公开的 `OpenAlexClient`，改这里等于改公开接口。 */
export function bindOpenAlexClient(ctx: OpenAlexTransport, meter: OpenAlexClientMeter) {
  return {
    resolveTopicForTag: (tag: string) => resolveTopicForTag(ctx, tag),
    fetchNodeBundle: (level: OpenAlexNodeLevel, id: string) => fetchNodeBundle(ctx, level, id),
    /** 同 `fetchNodeBundle`，但把「外部源明确回 404」与「没问成」分开（`fetchNodeBundle` 两种都回 null） */
    lookupNode: (level: OpenAlexNodeLevel, id: string) => lookupNode(ctx, level, id),
    fetchNodeChildren: (level: OpenAlexNodeLevel, id: string) => fetchNodeChildren(ctx, level, id),
    fetchTopicBundle: (externalId: string) => fetchTopicBundle(ctx, externalId),
    fetchWorksForTopic: async (externalId: string, limit?: number) => fetchWorksForTopic(ctx, externalId, await meter.worksLimit(limit)),
    fetchWorksForNode: async (level: OpenAlexNodeLevel, externalId: string, limit?: number) =>
      fetchWorksForNode(ctx, level, externalId, await meter.worksLimit(limit)),
    suggestTopicsForTag: (tag: string, limit?: number) => suggestTopicsForTag(ctx, tag, limit),
    fetchPrimaryTopicsForDois: (dois: readonly string[]) => fetchPrimaryTopicsForDois(ctx, dois),
    /** 单篇作品的名片（0.6.0；DOI / W 编号 / PMID，单实体 0 credit；三态） */
    fetchWorkCard: (ref: EvidenceWorkRef) => fetchWorkCard(ctx, ref),
    /** 按标题找作品（0.6.0；自动补全 0 credit） */
    autocompleteWorks: (q: string, limit?: number) => autocompleteWorks(ctx, q, limit),
    /** 今天（UTC）已经花掉的 credit（本实例内） */
    creditsSpentToday: () => meter.creditsSpentToday(),
    groupByWorks: (filter: string, groupBy: string) => groupByWorks(ctx, filter, groupBy),
    countWorks: (filter: string) => countWorks(ctx, filter),
  }
}

export type OpenAlexClient = ReturnType<typeof bindOpenAlexClient>
