/**
 * 宿主门面——**一个函数把整条链装起来**：站内文章 → 标签 → 绑定 → 外部源 → 阶梯 / 格子 / 共现图。
 * ─────────────────────────────────────────────────────────────────────────────
 * 只在服务端用（它会通过外部源出网）。宿主要做的只有实现几个端口（ports.ts），然后：
 *
 *   const evidence = createEvidenceService({
 *     onsite: { listArticles: ({ tagKeys }) => db.publicArticles({ tagKeys }) },
 *     bindings: myBindingTable,                                  // 可选：编辑绑定
 *     external: createOpenAlexSource({ apiKey: () => env.KEY, dailyCreditBudget: 5000 }), // 可选
 *     cache: myKv,                                               // 可选：缺省进程内 LRU
 *     onsiteLabel: '站名', onsiteLicense: 'CC BY 4.0',
 *   })
 *   const r = await evidence.getTagMap('ADHD')                   // { ok: true, data } | { ok: false, error }
 *
 * 规则在这里**替宿主守住**（宿主不用、也没法写错）：
 *   · 「没问成」（error）永不写缓存；「查无」（no_match）照实缓存；
 *   · 防滥用闸（`externalGate: 'onsite_tags_only'`，缺省）：只有出现在公开文章里的标签、或编辑绑过的标签才去问外部源——
 *     读者随手输入的字符串不会变成对第三方的查询，也不会烧掉站点的外部额度；
 *   · 主题级只汇总**编辑绑定**的标签（机器匹配只在标签级用，并且带 `machine_binding` 图注）；
 *   · 同一个键的并发请求合并成一次（一篇热门文章上线时不会同时打十次外部源）；
 *   · 宿主缓存抛错只记日志、照常取数；日志里只有键的种类，不含读者信息。
 *
 * 这个文件只做两件事：把上下文建起来、把方法逐个接上；对外的类型与常量从 service-api.ts 逐名转出。
 * 实现在 service-*.ts：对外类型（api）、生效配置（config）、缓存读写（cache）、上下文（context）、
 * 站内记录（records）、向外部源取数（external）、读者用的方法（read）、编辑与作者用的方法（bindings）。
 */
import type { EvidenceService, EvidenceServiceOptions } from './service-api'
import { bindingQueue, curate, intake, suggestBindings } from './service-bindings'
import { createServiceContext } from './service-context'
import { getCounts, getNodeMap, getTagCounts, getTagGraph, getTagMap, settings } from './service-read'

export * from './ports'
export { DEFAULT_TTL, isValidNodeId } from './service-api'
export type { CurateInput, EvidenceService, EvidenceServiceOptions, ServiceError, ServiceResult, TagGraphQuery } from './service-api'

export function createEvidenceService(opts: EvidenceServiceOptions): EvidenceService {
  const ctx = createServiceContext(opts)
  return {
    getTagMap: (tag) => getTagMap(ctx, tag),
    getNodeMap: (level, externalId) => getNodeMap(ctx, level, externalId),
    getCounts: (level, externalId, scope) => getCounts(ctx, level, externalId, scope),
    getTagCounts: (tag) => getTagCounts(ctx, tag),
    getTagGraph: (query) => getTagGraph(ctx, query),
    suggestBindings: (tag, o) => suggestBindings(ctx, tag, o),
    curate: (input) => curate(ctx, input),
    bindingQueue: (o) => bindingQueue(ctx, o),
    intake: (article) => intake(ctx, article),
    settings: () => settings(ctx),
  }
}
