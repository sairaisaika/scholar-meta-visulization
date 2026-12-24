/**
 * 功能登记表——**每个功能都有生产端与消费端**，写明中间流的是哪个契约类型、从哪个入口拿、走哪个读口。
 * ─────────────────────────────────────────────────────────────────────────────
 * 这张表不是文档，是约束：`test/features.test.ts` 逐行核对
 *   ① 生产端 / 消费端的导出真实存在且是函数（服务方法会真的构造一个服务去看）；
 *   ② payload 是契约（types.ts）里真实导出的类型；
 *   ③ 读口在服务端路由表与浏览器客户端路由表里都有、路径一致；每个读口至少被一个功能用到（没有孤儿读口）。
 * 加一个功能 = 在这里加一行 + 写两端；少写一端测试就红。
 *
 * 生产端＝从原始输入（记录、格子、外部源、编辑操作）算出 payload 的那段代码（服务端）；
 * 消费端＝把 payload 变成读者 / 作者 / 编辑能看的东西的那段代码（present.ts 的视图模型，浏览器里跑）。
 */
import type { EvidenceRoute } from './routes'

export type EvidenceEntry = 'scholar-meta' | 'scholar-meta/openalex' | 'scholar-meta/service' | 'scholar-meta/http' | 'scholar-meta/client'

export interface EvidenceFeatureEnd {
  entry: EvidenceEntry
  /** src/ 下的模块名（不带扩展名） */
  module: string
  export: string
  /** 生产端是服务对象上的方法时：`createEvidenceService(...)` 返回值上的方法名 */
  method?: string
}

export interface EvidenceFeature {
  id: string
  /** 它替谁回答什么问题 */
  answers: string
  /** 两端之间流动的契约类型（types.ts 里的导出名） */
  payload: string
  producer: EvidenceFeatureEnd
  consumer: EvidenceFeatureEnd
  /** 走哪个公开读口；作者 / 编辑侧的功能不经公开读口，为 null */
  route: EvidenceRoute | null
  audience: 'reader' | 'author' | 'editor'
}

const main = (module: string, exp: string): EvidenceFeatureEnd => ({ entry: 'scholar-meta', module, export: exp })
const svc = (method: string): EvidenceFeatureEnd => ({ entry: 'scholar-meta/service', module: 'service', export: 'createEvidenceService', method })

export const EVIDENCE_FEATURES: readonly EvidenceFeature[] = [
  {
    id: 'synthesis_table', audience: 'editor', route: null, payload: 'EvidenceRecord',
    answers: '多结局/多时间点分面列证据，核对出处和独立性后才允许同组数值合成，不生成跨结局总分',
    producer: main('synthesis', 'intakeOutcomeRows'), consumer: main('synthesis', 'buildSynthesisTable'),
  },
  {
    id: 'community_records', audience: 'reader', route: 'map', payload: 'EvidenceRecord',
    answers: '公开社区给这个标签 / 主题下的论文抄了哪些研究设计与数字（设置 community.apply 为 tags_and_records 时并进图谱；来源与出处分开印）',
    producer: svc('getTagMap'), consumer: main('present', 'presentEvidenceMap'),
  },
  {
    id: 'work_card', audience: 'author', route: null, payload: 'EvidenceWorkCard',
    answers: '贴进来的 DOI / 编号 / 链接是哪一篇：书目、期刊、外部源的主题与关键词（只当标签建议的来源，不当标签）',
    producer: { entry: 'scholar-meta/openalex', module: 'openalex', export: 'workCardOf' }, consumer: main('present', 'presentWorkCard'),
  },
  {
    id: 'ladder_gap', audience: 'author', route: null, payload: 'EvidenceLadderGap',
    answers: '加上这篇之后这个标签能画到哪一级、到再上一级还差几条带什么字段的记录、汇总还差几项',
    producer: main('ladder', 'describeLadderGap'), consumer: main('present', 'presentLadderGap'),
  },
  {
    id: 'frame_preview', audience: 'author', route: null, payload: 'EvidenceFrameChange',
    answers: '同结局、同比较、同度量的那一框加上这篇之后有什么变化（级别、能不能汇总、条数、阻止原因）',
    producer: main('synthesis', 'previewFrameChange'), consumer: main('present', 'presentFrameChange'),
  },
  {
    id: 'tagging_quality', audience: 'editor', route: null, payload: 'EvidenceTagQuality',
    answers: '一组标签建议（某个模型或某位贡献者的）对人标的标准答案有多准：精确率、召回率、F1、覆盖了多少篇、哪些标签常错',
    producer: main('quality', 'scoreTagSets'), consumer: main('present', 'presentTagQuality'),
  },
  {
    id: 'study_frames', audience: 'author', route: null, payload: 'EvidenceFrameNeighborhood',
    answers: '这篇论文研究的是谁、用了什么、对比什么、量什么（标签经概念词表分组），哪些研究在做同一件事（核心 / 相近 / 相关三圈，逐槽说明对到哪一级），同组原始研究的干预 × 结局分布，以及下一步该去抽哪几篇的数字',
    // 生产端还有一个整池的入口 `alignStudyFramePool`：池里每篇各当一次种子，每一项与这里登记的逐篇函数逐字相同（同一个功能，不另登记一行）
    producer: main('frames', 'alignStudyFrames'), consumer: main('present', 'presentFrameNeighborhood'),
  },
  {
    id: 'community_export', audience: 'editor', route: null, payload: 'EvidenceCommunityWork',
    answers: '一篇公开论文现在被社区说成什么：标签、研究设计、结果行各自的裁决、票数与区间、复录档、争议理由',
    producer: main('community', 'readCommunityExport'), consumer: main('present', 'presentCommunityWork'),
  },
  {
    id: 'evidence_map', audience: 'reader', route: 'map', payload: 'EvidenceMapData',
    answers: '一个标签（或一个主题）下有哪些站内与站外研究，能诚实画到哪一级',
    producer: svc('getTagMap'), consumer: main('present', 'presentEvidenceMap'),
  },
  {
    id: 'node_map', audience: 'reader', route: 'map', payload: 'EvidenceMapData',
    answers: '缩小一级（主题 → 子领域 → 领域 → 大类）之后看到什么',
    producer: svc('getNodeMap'), consumer: main('present', 'presentEvidenceMap'),
  },
  {
    id: 'node_children', audience: 'reader', route: 'map', payload: 'EvidenceTopic',
    answers: '往里一层：一个节点分成哪些更细的节点（大类 → 领域 → 子领域 → 主题 → 站内标签），各有多少篇',
    producer: svc('getNodeMap'), consumer: main('present', 'presentNodeChildren'),
  },
  {
    id: 'work_details', audience: 'reader', route: 'map', payload: 'EvidenceRecord',
    answers: '一个节点里的作品：发在哪本期刊、能不能免费读（链接）、还挂着哪些别的主题、在这批里引用了谁',
    producer: { entry: 'scholar-meta/openalex', module: 'openalex', export: 'createOpenAlexSource' }, consumer: main('present', 'presentWorks'),
  },
  {
    id: 'record_facets', audience: 'reader', route: 'map', payload: 'EvidenceTopicRef',
    answers: '这批作品还挂着哪些别的主题与站内标签、发在哪些期刊（只在这批里数，不代表全体）',
    producer: svc('getNodeMap'), consumer: main('present', 'presentRecordFacets'),
  },
  {
    id: 'evidence_view', audience: 'reader', route: 'map', payload: 'EvidenceViewDecision',
    answers: '这批记录最强能画成什么图，为什么不是更强的那一种',
    producer: main('ladder', 'pickEvidenceView'), consumer: main('present', 'presentView'),
  },
  {
    id: 'pooling', audience: 'reader', route: 'map', payload: 'EvidencePooling',
    answers: '能不能画汇总菱形；能画时汇总估计、置信区间与预测区间是多少',
    producer: main('ladder', 'poolEvidence'), consumer: main('present', 'presentView'),
  },
  {
    id: 'pooling_sensitivity', audience: 'reader', route: 'map', payload: 'EvidencePoolingSensitivity',
    answers: '去掉偏倚风险高的研究之后，汇总的结论还站不站得住（主分析不变）',
    producer: main('ladder', 'poolEvidence'), consumer: main('present', 'presentView'),
  },
  {
    id: 'risk_of_bias', audience: 'reader', route: 'map', payload: 'EvidenceRiskOfBias',
    answers: '每项研究的偏倚风险是谁评的、评成什么（引擎不评，只验形与转述；没评过不当成低风险）',
    producer: main('appraisal', 'checkRiskOfBias'), consumer: main('present', 'presentRiskOfBias'),
  },
  {
    id: 'certainty', audience: 'reader', route: 'map', payload: 'EvidenceCertainty',
    answers: '编辑或外部综述对某个结局的证据确定性（GRADE）评成哪一档、为什么升降级',
    producer: main('appraisal', 'checkCertainty'), consumer: main('present', 'presentCertainty'),
  },
  {
    id: 'tag_binding', audience: 'reader', route: 'map', payload: 'EvidenceTagBinding',
    answers: '这个标签对应外部哪个主题，是编辑确认的还是机器按名字猜的',
    producer: main('tags', 'resolveTagBinding'), consumer: main('present', 'presentBinding'),
  },
  {
    id: 'record_edges', audience: 'reader', route: 'map', payload: 'EvidenceEdge',
    answers: '这批记录之间谁引用了谁（站内文章申报的参考文献、外部作品自带的引用，只连同一批里的）、哪些站内文章共有别的标签（共现，不是引用）',
    producer: main('onsite', 'buildRecordEdges'), consumer: main('present', 'presentEvidenceMap'),
  },
  {
    id: 'citation_purpose', audience: 'reader', route: 'map', payload: 'EvidenceCitationPurpose',
    answers: '一条引用为什么引（用了方法、往前推进、结果一致或不一致……）、是谁标的、推进了什么；没申报的明说没申报，引擎不猜',
    producer: main('onsite', 'buildRecordEdges'), consumer: main('present', 'presentCitations'),
  },
  {
    id: 'article_context', audience: 'reader', route: 'map', payload: 'EvidenceMapData',
    answers: '一篇文章在这批里的位置：它是什么样的研究、这种研究能回答什么；它引用了谁、谁引用了它、各自拿它做了什么',
    producer: svc('getTagMap'), consumer: main('present', 'presentArticleContext'),
  },
  {
    id: 'external_counts', audience: 'reader', route: 'counts', payload: 'EvidenceCountsData',
    answers: '这个主题的全量文献按年份、机构、国家、语言、开放获取……怎么分布（分母各自声明）',
    producer: { entry: 'scholar-meta/openalex', module: 'openalex-counts', export: 'fetchEvidenceCounts' }, consumer: main('present', 'presentCounts'),
  },
  {
    id: 'chart_availability', audience: 'reader', route: 'counts', payload: 'EvidenceChartAvailability',
    answers: '每个维度下哪些图能画、画不了的差什么',
    producer: main('charts', 'chartAvailability'), consumer: main('present', 'presentChartMenu'),
  },
  {
    id: 'onsite_counts', audience: 'reader', route: 'tag_counts', payload: 'EvidenceOnsiteCounts',
    answers: '一个标签下的站内文章按年份、研究设计、共现标签、自报结果怎么分布',
    producer: main('onsite', 'countOnsiteLayer'), consumer: main('present', 'presentOnsiteCounts'),
  },
  {
    id: 'tag_graph', audience: 'reader', route: 'tag_graph', payload: 'EvidenceTagGraph',
    answers: '站内标签之间谁常和谁一起出现（共现，不是引用），被门槛折叠了多少',
    producer: main('onsite', 'buildTagGraph'), consumer: main('present', 'presentTagGraph'),
  },
  {
    id: 'review_gate', audience: 'reader', route: 'map', payload: 'EvidenceMapData',
    answers: '开了审阅门槛时：哪些站内文章算进标签与研究图谱（接入方标了审阅时间的），还有几篇在等审阅',
    producer: main('onsite', 'applyReviewGate'), consumer: main('present', 'presentEvidenceMap'),
  },
  {
    id: 'article_intake', audience: 'author', route: null, payload: 'EvidenceIntakeIssue',
    answers: '作者申报的研究设计、效应量、区间、p 值哪里不对，引擎怎么处理了',
    producer: main('onsite', 'intakeArticle'), consumer: main('present', 'presentIntakeIssues'),
  },
  {
    id: 'binding_suggestions', audience: 'editor', route: null, payload: 'EvidenceBindingSuggestion',
    answers: '一个标签该绑到哪个主题：按名字的候选与按引用的证据',
    producer: svc('suggestBindings'), consumer: main('present', 'presentBindingSuggestions'),
  },
  {
    id: 'binding_queue', audience: 'editor', route: null, payload: 'EvidenceBindingQueueItem',
    answers: '哪些标签还没有编辑结论、各有多少篇文章、读者现在看到的是什么、机器给的候选是什么',
    producer: svc('bindingQueue'), consumer: main('present', 'presentBindingQueue'),
  },
  {
    id: 'plugin_settings', audience: 'editor', route: null, payload: 'EvidenceSettings',
    answers: '后台插件页上这个插件有哪些设置、现在的值、哪些值不合法被退回了缺省值',
    producer: main('settings', 'validateSettings'), consumer: main('present', 'presentSettingsForm'),
  },
  {
    id: 'plugin_manifest', audience: 'editor', route: null, payload: 'EvidencePluginManifest',
    answers: 'GitHub 上的新版本比已装的多了哪些设置与功能（升级之前就能看到）',
    producer: main('manifest', 'buildPluginManifest'), consumer: main('manifest', 'diffPluginManifests'),
  },
  {
    id: 'auto_tagging', audience: 'editor', route: null, payload: 'EvidenceTagAssertion',
    answers: '接入方自己的模型给论文打了哪些标签（验过形、带置信度与模型版本），写进账本之前给人看',
    producer: main('tagging', 'runTagger'), consumer: main('present', 'presentTagSuggestions'),
  },
  {
    id: 'tag_ledger', audience: 'editor', route: null, payload: 'EvidenceWorkTag',
    answers: '一篇论文现在有哪些标签、由哪一级决定、哪些有争议（人压过模型，最高一级内部分歧即争议）',
    producer: main('ledger', 'resolveWorkTags'), consumer: main('present', 'presentWorkTags'),
  },
  {
    id: 'tag_change_requests', audience: 'editor', route: null, payload: 'EvidenceTagChangeRequest',
    answers: '谁申请改哪篇论文的标签、理由、审核结果（不能审自己的，层级要够）',
    producer: main('ledger', 'decideChangeRequest'), consumer: main('present', 'presentChangeRequests'),
  },
  {
    id: 'tag_contributions', audience: 'editor', route: null, payload: 'EvidenceTagContribution',
    answers: '愿意共享的人把自己模型打的标签打包交来；收包方验形（用自己的词表、自己定层级）后写进账本',
    producer: main('tagging', 'buildTagContribution'), consumer: main('tagging', 'validateTagContribution'),
  },
  {
    id: 'curation', audience: 'editor', route: null, payload: 'EvidenceTagBinding',
    answers: '编辑确认或否决一条绑定（之后标签级与主题级都按它来）',
    producer: svc('curate'), consumer: main('present', 'presentBinding'),
  },
]
