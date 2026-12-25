/**
 * 消费端——把引擎下发的数据变成「可以直接画」的视图模型（纯函数、零 IO、零框架；浏览器里跑）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【为什么消费端也要在引擎里】诚实规则最容易在最后一公里丢掉：前端拿到格子，顺手用「全部桶的和」当分母、
 * 给 3 篇文章印一个 66.7%、把多标签维画成饼图、忘了印图注。这里把这些规则钉死：
 *   · 百分比**只**用格子声明的分母算，永远不用桶和；
 *   · 每个百分比带 Wilson 95% 区间；分母 < 30 时不给百分比，只给计数（`reliability`）；
 *   · 多标签维标出 `sum_exceeds_denominator`，前端据此禁止 100% 堆叠；
 *   · 图注限定（caveats）、分母口径、缺失数、出处脚注都作为**字段**给出——组件只管排版。
 * 所有文字来自词典（文案在 messages/ 目录，messages.ts 只是转出口）；宿主可以传自己的词典（`{ messages }`）支持更多语言。
 * 视图模型只含字符串和数字，React / Vue / Svelte / 原生 DOM / Vega-Lite 都能直接吃。
 *
 * 【文件】这里只做逐名转出，不写逻辑：一类界面一个文件，视图的类型与函数放在一起，在 present/ 目录里。
 *   · 读者看的：series（格子与计数）、view（图种菜单、视图阶梯）、appraisal、map、works、citation、tag-graph、frames；
 *   · 编辑、作者与贡献者用的：binding、settings、ledger、community、quality；
 *   · 共用底座 context：语言与词典、数字与日期的写法、图注与脚注。文件之间只往一个方向引，不成环。
 */
// 小数位的规则与各度量的下限在一处（`effect-traits.ts`）；公开的名字仍从这里出去
export { effectDecimals } from './effect-traits'
export { formatProvenance } from './present/context'
export type { PresentOptions, CaveatView } from './present/context'
export { presentSeries, presentOnsiteCounts, presentCounts } from './present/series'
export type { SeriesRowView, SeriesView, OnsiteCountsView, CountsView } from './present/series'
export { presentChartMenu, presentView, presentLadderGap } from './present/view'
export type { ChartMenuItem, ViewSummary, LadderGapView } from './present/view'
export { presentRiskOfBias, presentRiskOfBiasSummary, presentCertainty } from './present/appraisal'
export type { RiskOfBiasView, RiskOfBiasSummaryView, CertaintyView } from './present/appraisal'
export { bindingBadge, presentBinding, presentBindingSuggestions, presentBindingQueue } from './present/binding'
export type { BindingView, BindingSuggestionView, BindingQueueRowView } from './present/binding'
export { presentEvidenceMap, presentNodeChildren } from './present/map'
export type { EvidenceMapView, NodeChildRowView, NodeChildrenView } from './present/map'
export { presentWorks, presentRecordFacets, presentIntakeIssues } from './present/works'
export type { WorkRowView, FacetRowView, FacetView, RecordFacetsView } from './present/works'
export { presentCitations, presentArticleContext } from './present/citation'
export type { CitationLinkView, CitationLegendRowView, CitationsView, ArticleContextView } from './present/citation'
export { presentTagGraph } from './present/tag-graph'
export type { TagGraphView } from './present/tag-graph'
export { presentSettingsForm } from './present/settings'
export type { SettingFieldView, SettingsFormView } from './present/settings'
export { presentTagSuggestions, presentWorkTags, presentChangeRequests, presentContributionIssues } from './present/ledger'
export type { WorkTagRowView } from './present/ledger'
export { presentWorkCard, presentCommunityDecision, presentCommunityWork, presentFrames, presentFrameChange } from './present/community'
export type { WorkCardView, CommunityDecisionView, CommunityWorkView, FrameView } from './present/community'
export { presentTagQuality, presentLabelAgreement } from './present/quality'
export type { TagQualityView } from './present/quality'
export { presentFrameNeighborhood } from './present/frames'
export type { FrameChipView, FrameNeighborView, FrameNeighborhoodView } from './present/frames'
