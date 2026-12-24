/**
 * 站内层——宿主自己的「学术文章」怎么进引擎、怎么被数、标签之间怎么连（纯函数、零 IO；主入口导出）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【文件】这里只做逐名转出，不写逻辑：
 *   · 输入形状 onsite-article.ts：`OnsiteArticle`、入库的选项与结果、来源名与许可的缺省值；
 *   · 验形与审阅门 onsite-intake.ts：`intakeArticle`（每个字段一个检查函数，先后写在一张顺序表里）、`applyReviewGate`；
 *   · 计数与连边 onsite-counts.ts：维度注册表、一维格子、证据与缺口图、共现图、记录之间的边、整层组装。
 * 「记录太少」的门槛在 small-corpus.ts，DOI 归一在 doi.ts，链接检查在 url.ts；为了从入口拿得到，也从这里转出。
 */
export { ONSITE_DEFAULT_LABEL, ONSITE_DEFAULT_LICENSE, ONSITE_MAX_TAGS } from './onsite-article'
export type { IntakeResult, OnsiteArticle, OnsiteArticleEffect, OnsiteIntakeOptions, OnsiteReference } from './onsite-article'
export { applyReviewGate, intakeArticle, intakeArticles, isReviewed } from './onsite-intake'
export {
  buildRecordEdges, buildTagGraph, countOnsite, countOnsiteLayer, crossOnsite, ONSITE_DIMENSIONS, ONSITE_EGM_PAIR, onsiteDimensionsMatchContract,
  onsiteValueCount, TAG_GRAPH_DEFAULTS,
} from './onsite-counts'
export type { OnsiteCountOptions, OnsiteDimensionSpec, RecordEdgeOptions, TagGraphOptions } from './onsite-counts'
export { normalizeDoi } from './doi'
export { safeHttpUrl } from './url'
export { SMALL_CORPUS } from './small-corpus'
