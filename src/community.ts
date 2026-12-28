/**
 * 社区标注——公开平台的裁决、导出读取与宿主端口（纯函数、零 IO；主入口导出）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 任何人都可以给公开论文打标签（L0）、说它是什么研究（L1 分面）、从原文抄一行数字（L2 结果行），也可以给别人的标注投
 * 「认可 / 不认可 / 不确定」。这里只定**规则与形状**；账号、存储（GitHub 仓库）、入库 Action、页面都在标注平台自己的仓里。
 *
 * 【文件】这里只做逐名转出，五件事各在一个文件里：
 *   · 裁决规则 community-decide.ts：`resolveAnnotations`（每个 (作品, subject) 独立裁决）、盲复录比对、竞争值、概念解析；
 *   · 导出验形 community-export.ts：`readCommunityExport`（坏条目逐条报、不抛）；
 *   · 宿主端口 community-ports.ts：`createCommunityPorts` 把导出装成现成的端口交给 `createEvidenceService`；
 *   · 整份快照的拉取与合并 community-refresh.ts：`refreshCommunityExport`、`mergeCommunityRecords`；
 *   · 分片存储 community-shards.ts：存储端口、增量刷新、按标签读、体检。
 * 裁决规则里结果行生效的是哪一份数字在 community-row.ts，不带值的认可算给哪个值、结论指到哪一条在 community-claim.ts；
 * 几个文件共用的小件在 community-shared.ts，社区作品变成记录与去重的规则在 community-records.ts（都不从入口导出）。
 */
export {
  DEFAULT_COMMUNITY_POLICY, communityStateToWorkTagState, matchReExtraction, reconcileRows, resolveAnnotations, resolveConcepts,
} from './community-decide'
export { COMMUNITY_EXPORT_MAX_WORKS, publicWorkCard, readCommunityExport } from './community-export'
export { createCommunityPorts, mergeWorkTagSources } from './community-ports'
export type { CommunityPorts, CommunityPortsOptions } from './community-ports'
export { mergeCommunityRecords, refreshCommunityExport } from './community-refresh'
export type {
  CommunityExportSnapshot, CommunityMergeInput, CommunityRefreshFailure, CommunityRefreshOptions, CommunityRefreshResult,
} from './community-refresh'
export {
  checkCommunityShards, createMemoryShardStore, mergeCommunityRecordsFromShards, readCommunityShards, refreshCommunityShards,
} from './community-shards'
export type {
  CommunityShardCheckResult, CommunityShardEntry, CommunityShardIndex, CommunityShardMismatch, CommunityShardReadFailure, CommunityShardReadResult,
  CommunityShardRefreshOptions, CommunityShardRefreshResult, CommunityShardStore,
} from './community-shards'
