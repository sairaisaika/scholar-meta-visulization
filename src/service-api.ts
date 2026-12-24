/**
 * 服务门面对外的类型与常量：选项、结果的形状、九个方法的签名、缺省缓存时长、外部节点编号的验形。
 * 不管怎么取数、怎么缓存——那些在 service-*.ts 的其余文件里。这个文件只被引、不回头引服务的其他文件。
 */
import type {
  EvidenceBindingQueueItem, EvidenceBindingSuggestion, EvidenceCountScope, EvidenceCountsData, EvidenceMapData, EvidenceOnsiteCounts,
  EvidenceSettings, EvidenceTagBinding, EvidenceTagGraph,
} from './types'
import type { MachineBindingPolicy } from './tags'
import type { IntakeResult } from './onsite'
import type { SettingsInput } from './settings'
import { EXTERNAL_LEVELS } from './ports'
import type {
  CertaintySource, EvidenceCache, ExternalEvidenceSource, ExternalLevel, OnsiteArticleSource, TagBindingStore, WorkTagSource,
} from './ports'

/** 缺省缓存时长（秒）。外部分类树很少变；下钻示例与计数一周；站内派生的共现图五分钟。 */
export const DEFAULT_TTL = {
  resolve: 30 * 86400,
  bundle: 30 * 86400,
  sample: 7 * 86400,
  counts: 7 * 86400,
  suggest: 86400,
  dois: 30 * 86400,
  onsite: 300,
} as const

export type ServiceError =
  /** 输入不合法（空标签、id 形状不对、参数越界） */
  | 'invalid_input'
  /** 外部源里没有这个节点 / 这个主题 */
  | 'not_found'
  /** 这次没取到（外部源或宿主数据源出错、预算用完）；稍后再试，**不是**「没有研究」 */
  | 'unavailable'
  /** 这个功能需要的端口没配（比如没配外部源却要计数） */
  | 'not_configured'

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: ServiceError }

export interface EvidenceServiceOptions {
  onsite: OnsiteArticleSource
  external?: ExternalEvidenceSource | null
  bindings?: TagBindingStore | null
  /**
   * 可选：标签账本（`createTagLedger(...)` 直接传进来）。给了 ⇒ 站内记录的标签先按账本的生效结论改（设置 `ledger.apply`），
   * 图注标出「有模型决定的标签」「有争议的没计入」。账本取不到 ⇒ 这次回 unavailable，不拿没裁决过的标签凑数。
   */
  workTags?: WorkTagSource | null
  /**
   * 可选：证据确定性评级（0.3.0）。给了 ⇒ 标签级与节点级的研究图谱带上这个范围的评级（逐条验形，不合格的丢掉并记日志）；
   * 取不到 ⇒ `certainty: null`（UI 说「这次没取到」）。不给 ⇒ 不下发这个字段。
   */
  certainty?: CertaintySource | null
  /**
   * 可选：公开社区标注平台的导出（0.6.0），装成站内文章端口的同形实现（`createCommunityPorts(...).articles`）。
   * 设置 `community.apply` 为 `tags_and_records` 时，社区作品作为 `source: 'community'` 的记录并进标签级与主题级图谱
   * （同一套验形与阶梯；与外部示例同一篇时留社区记录、丢外部示例）；`tags_only` / `off` 时服务层不动它——
   * 社区标签并进账本由宿主用 `mergeWorkTagSources` 自己做。计数层与共现图不收社区记录。
   */
  community?: (OnsiteArticleSource & { label?: string; license?: string }) | null
  cache?: EvidenceCache | null
  /** 站内文章在脚注里的来源名（宿主的站名 / 栏目名） */
  onsiteLabel?: string
  /** 站内文章的许可 */
  onsiteLicense?: string
  /** 机器绑定策略，缺省 `first_hit` */
  machineBinding?: MachineBindingPolicy
  /** 防滥用闸，缺省 `onsite_tags_only` */
  externalGate?: 'onsite_tags_only' | 'any'
  /** 可选：节点读口（按 id 缩放 / 计数）放不放行；缺省全放行（配合外部源的每日预算） */
  allowNode?: (level: ExternalLevel, externalId: string) => boolean | Promise<boolean>
  /** 下钻示例取几篇，缺省 25 */
  sampleSize?: number
  /** 「按引用推荐绑定」最多查多少个 DOI，缺省 200（每 50 个 1 credit） */
  maxReferenceDois?: number
  ttl?: Partial<Record<keyof typeof DEFAULT_TTL, number>>
  /**
   * 后台插件页存的设置（`createLiveSettings(读库)` 现读、一个同步函数、或一个静态对象）。优先级：这里给了的键 > 上面的代码选项 > 注册表缺省值。
   * 服务每次请求取一次（现读的有自己的短缓存），所以后台改了下一次请求就生效。
   */
  settings?: SettingsInput | null
  now?: () => Date
  log?: (message: string, detail: Record<string, unknown>) => void
}

export interface TagGraphQuery {
  focus?: string | null | undefined
  minSupport?: number | undefined
  maxNodes?: number | undefined
}

export interface CurateInput {
  tag: string
  /** 主题 id（`openalex:T10537`）；null ＝ 否决：确认这个标签没有对应主题 */
  topic_id: string | null
  /** 编辑标识（别放个人信息） */
  by: string | null
  note?: string | null
}

export interface EvidenceService {
  /** 标签级研究图谱：站内文章 + （绑定到的主题下的）外部示例，阶梯结论与汇总判定 */
  getTagMap(tag: string): Promise<ServiceResult<EvidenceMapData>>
  /** 外部分类树上任意一级的研究图谱（缩小 / 放大） */
  getNodeMap(level: ExternalLevel, externalId: string): Promise<ServiceResult<EvidenceMapData>>
  /** 外部节点的全量格子（主题级附带编辑绑定标签下的站内层） */
  getCounts(level: ExternalLevel, externalId: string, scope?: EvidenceCountScope): Promise<ServiceResult<EvidenceCountsData>>
  /** 一个标签的站内层：各站内维度的格子、图种可用性、以它为中心的共现图 */
  getTagCounts(tag: string): Promise<ServiceResult<EvidenceOnsiteCounts>>
  /** 全站（或以某标签为中心的）标签共现图 */
  getTagGraph(query?: TagGraphQuery): Promise<ServiceResult<EvidenceTagGraph>>
  /** 编辑用：一个标签的候选主题（按名字 + 按引用两路证据） */
  suggestBindings(tag: string, opts?: { limit?: number }): Promise<ServiceResult<EvidenceBindingSuggestion[]>>
  /** 编辑用：确认 / 否决一条绑定（会先向外部源核实主题存在） */
  curate(input: CurateInput): Promise<ServiceResult<EvidenceTagBinding>>
  /** 编辑用：还没有编辑结论的标签，按文章数从多到少（自动补全 0 credit，结果缓存） */
  bindingQueue(opts?: { limit?: number; minArticles?: number }): Promise<ServiceResult<EvidenceBindingQueueItem[]>>
  /** 作者用：一篇文章入库会被怎么处理（问题清单可以原样回给作者） */
  intake(article: unknown): IntakeResult
  /** 当前生效的设置（后台 > 代码选项 > 缺省）；读口据此开关路由、定缓存时长 */
  settings(): Promise<EvidenceSettings>
}

/** 服务里记日志的函数（宿主给的，或缺省印到标准错误） */
export type ServiceLog = NonNullable<EvidenceServiceOptions['log']>

export const ok = <T>(data: T): ServiceResult<T> => ({ ok: true, data })
export const fail = <T>(error: ServiceError): ServiceResult<T> => ({ ok: false, error })

export const NODE_ID: Record<ExternalLevel, RegExp> = { topic: /^T\d{1,12}$/, subfield: /^\d{1,12}$/, field: /^\d{1,12}$/, domain: /^\d{1,12}$/ }
export function isValidNodeId(level: string, externalId: string): level is ExternalLevel {
  return (EXTERNAL_LEVELS as readonly string[]).includes(level) && NODE_ID[level as ExternalLevel].test(externalId)
}
