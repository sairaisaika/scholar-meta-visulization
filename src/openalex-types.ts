/**
 * OpenAlex 适配器各文件共用的类型：客户端选项、各组查询的结果形状、查询函数拿到的那份传输（`OpenAlexTransport`）。
 * 只有类型，没有任何运行时代码，也不回头引别的 `openalex*` 文件——谁都可以引它，不会绕成环。
 * 客户端对象本身的类型（`OpenAlexClient`）不在这里：它是从拼装函数推出来的，见 `openalex-client.ts`。
 */
import type { EvidenceScaleLevel, EvidenceTagBindingConfidence, EvidenceTopic, EvidenceWorkCard } from './types'

/** 外部树上的四级（`tag` 是站内入口，不在外部树上）。 */
export type OpenAlexNodeLevel = Exclude<EvidenceScaleLevel, 'tag'>

/** 同 `OpenAlexNodeLevel`（旧名，保留给已有调用方）。 */
export type OpenAlexLevel = OpenAlexNodeLevel

export interface OpenAlexOptions {
  /** OpenAlex API key；只进 `Authorization` 头。传函数则每次请求现取。 */
  apiKey?: string | (() => string | undefined)
  /** 默认 `https://api.openalex.org`。 */
  baseUrl?: string
  /** 默认全局 `fetch`（调用时才取）。 */
  fetch?: typeof fetch
  /** 默认 `console.error`（调用时才取）。参数里只有 path / 状态 / 错误信息，不含 key。 */
  log?: (message: string, detail: Record<string, unknown>) => void
  /** 每个 UTC 日的 credit 上限（见 `openalex.ts` 头注）；不设 = 不限。传函数则每次请求现取（接后台设置 `external.dailyCreditBudget`） */
  dailyCreditBudget?: number | (() => number | undefined)
  /** 每次请求花掉的 credit */
  onCredits?: (credits: number) => void
}

/** `allow404`：把 404 当「查到了、没有这篇」交给调用方（`json: null, status: 404`），不当失败；其余非 2xx 仍是 null */
export type GetJson = (path: string, attempt?: number, allow404?: boolean) => Promise<{ json: unknown; credits: number; status?: number } | null>
/** 各组查询拿到的传输：怎么发一次请求、往哪记日志。限流重试、日预算都在 `getJson` 后面，查询函数看不见也不用管。 */
export interface OpenAlexTransport { getJson: GetJson; log: NonNullable<OpenAlexOptions['log']> }

/**
 * 标签 → 外部主题的三态：
 * · `matched`：配上了，`confidence` 说配得多有把握——`exact` 主题名归一后与标签相同；`first_hit` 只是自动补全的第一条，
 *   **不是**确定的对应（短词、缩写常常只是字面上沾边），调用方要么标「机器匹配」，要么交编辑确认（`exact_only` 策略）；
 * · `no_match`：问到了，这个标签在 OpenAlex 没有对应主题（中文标签的常态）——调用方如实落缓存，免得每次都去撞同一堵墙；
 * · `error`：这次没问成（网络 / 超时 / 非 2xx / 响应形状不对）——**不是**「查无」，调用方不许把它写成缓存。
 */
export type TagTopicResolution =
  | { kind: 'matched'; external_id: string; display_name: string; works_count: number | null; confidence: EvidenceTagBindingConfidence }
  | { kind: 'no_match' }
  | { kind: 'error' }

/**
 * 一个节点的整条缩放阶梯：节点本身 + 祖先 + 同父兄弟。
 * 实体一次（topic 0 credit，上级三级 1 credit）+ 同级列表一次（1 credit；同父超过 100 个时每多一页再 1）。
 */
export interface OpenAlexNodeBundle {
  node: EvidenceTopic
  /** 从近到远：subfield → field → domain（field 级只有 domain；domain 级为空） */
  ancestors: EvidenceTopic[]
  /** 同父的其他节点（不含自己），带 works_count；列表没拿到时为 `[]`（实体拿到了就不整体失败） */
  siblings: EvidenceTopic[]
  /** 兄弟列表没拿全（某一页失败或到了翻页上限）时为 true——调用方别把残缺包写进长缓存 */
  partial?: boolean
}

/** 节点查找的三种结果：找到了（带整包）/ 外部源明确回 404（没有这个节点）/ null（这次没问成，或编号形状不对没去问）。 */
export type OpenAlexNodeLookup = { kind: 'found'; bundle: OpenAlexNodeBundle } | { kind: 'not_found' } | null

/** 兼容旧调用方：`fetchNodeBundle('topic', id)` 的薄包装，字段名 `topic` 不变。 */
export interface OpenAlexTopicBundle {
  topic: EvidenceTopic
  /** 从近到远：subfield → field → domain */
  ancestors: EvidenceTopic[]
  siblings: EvidenceTopic[]
  /** 兄弟列表没拿全（同 `OpenAlexNodeBundle.partial`） */
  partial?: boolean
}

/** 给编辑看的候选主题：自动补全的前几条（**0 credits**）。null = 这次没问成；[] = 问到了，没有。 */
export interface OpenAlexTopicCandidate { external_id: string; display_name: string; works_count: number | null }

/** 单篇作品查询的三态：`found` 找到了 · `not_found` 问到了、没有这篇（404）· `error` 这次没问成（不是「没有」）。 */
export type WorkCardResolution =
  | { kind: 'found'; card: EvidenceWorkCard }
  | { kind: 'not_found' }
  | { kind: 'error' }

/** 标题搜索的一条候选（自动补全给的几列；`hint` 是作者串）。 */
export interface OpenAlexWorkHit { id: string; title: string; hint: string | null; doi: string | null; year: number | null; cited_by_count: number | null }

export interface OpenAlexGroup { key: string; label: string; count: number; sub?: OpenAlexGroup[] }
export interface OpenAlexCountResult {
  /** 过滤后的作品总数（meta.count） */
  total: number
  groups: OpenAlexGroup[]
  /** 实际发出的查询（不含主机名），印进出处 */
  query: string
  credits: number
  retrieved_at: string
}
