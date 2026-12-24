/**
 * OpenAlex 适配器——第一个外部证据源。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【用法】`createOpenAlexClient({ apiKey, baseUrl, fetch, log, dailyCreditBudget, onCredits }, settings?)`；全部可选。
 *   第二个参数是后台存的设置包（静态对象、函数或 `createLiveSettings` 的结果）：用 `external.dailyCreditBudget` 与 `external.sampleSize`，
 *   给了的键压过代码选项，认不出的键忽略——后台改了值就生效，上游加了设置项、接入方不改代码也能用上。
 *   · `apiKey`：OpenAlex 免费 key（每天 $1 额度；不带 key 是匿名，约 $0.1）。可以传函数，每次请求现取（宿主从 env 读）。
 *   · `baseUrl`：默认 `https://api.openalex.org`；自建镜像或代理时改它。
 *   · `fetch` / `log`：注入自己的实现（测试、日志系统）；不传就用全局 `fetch` 与 `console.error`，**调用时才取**，便于测试替换。
 *   · `dailyCreditBudget`：每个 UTC 日最多花多少 credit（按响应头 `x-ratelimit-credits-used` 累计）。花完之后，
 *     要花钱的请求（列表 / 计数 / group_by / 上级三级实体）直接当失败回 null，免费的（自动补全、主题实体）照常。
 *     多人站点必须设：计数读口一个节点冷启动约 17 credit，放任爬虫遍历主题，匿名额度一小时就见底，之后当天全站外部层都挂。
 *     计数器在客户端实例内存里；多实例部署用 `onCredits` 接宿主自己的共享计数。
 *   · `onCredits`：每次请求花了几 credit 的回调（只给数字，不给路径——路径里有读者在看的话题）。
 *
 * 【隐私：放在哪一侧出网由宿主决定】多人使用的站点里，读者在看某个健康话题时若让浏览器直连第三方，
 * 读者 IP + 他关心什么就落进了对方日志。这种宿主应当只在服务端调用本适配器，并确保请求里**只带主题词，不带任何读者标识**
 * （本文件从不附带任何读者信息；它也不读任何环境变量——key 由宿主传进来）。单人本机使用（CLI、自己的浏览器）没有这个问题。
 *
 *
 * 【实测成本】每种请求花几个 credit、匿名额度多少、为什么不读实体自带的 `siblings[]`：按日期记的实测搬到了
 * `docs/integration.md` 的「外部源的实测成本」一节；改计费相关的判断（`isFreeOpenAlexPath`）前先看那里。
 *
 * 【许可】OpenAlex 数据 CC0（公共领域，可落库、可再分发）——
 * https://github.com/ourresearch/openalex-docs/blob/main/license.md
 *
 * 【响应必须验形】Europe PMC 的教训（实测 15%–35% 概率回 HTTP 200 + 空体、无任何错误信号）提醒：
 * 外部源的「成功」不等于「有数据」。适配器各文件的解析都先验形，形状不对一律当失败**返回 null**，
 * 由调用方决定降级，绝不把空响应渲染成「这个主题没有研究」。
 *
 * 【标签语言不分类】任何标签都**原样**去问，不翻译、不按语言分支、不硬凑：
 * 英文标签配英文主题；中文标签（如 `焦虑`，OpenAlex 主题名是英文，实测 0 结果）如实回「查无」。
 * 「查无」与「这次没问成」是**两件事**：`resolveTopicForTag` 回三态，调用方不许把「没问成」当「查无」缓存起来。
 *
 * 【API key 只走请求头】`Authorization: Bearer`，永不进 URL——请求的类别会进日志，query 会进 `provenance.query`
 * （宿主往往把它原样展示给读者，好让人复打核对）；这把 key 同时是 openalex.org 账号的登录凭据。
 *
 * 【这个文件管什么】传输：拼地址、带 key、超时、429 退避、每日额度的计数，以及全仓唯一调 `fetch` 的地方（外部源这一侧）。
 * 各组查询在 `openalex-taxonomy`（主题树）、`openalex-candidates`（标签与文献对到主题）、`openalex-works`（作品）、
 * `openalex-group-by` 与 `openalex-counts`（计数）；它们把传输当参数收，自己不出网。本文件把公开的名字逐个转出。
 */

import { bindOpenAlexClient } from './openalex-client'
import type { OpenAlexClient } from './openalex-client'
import { routeOf } from './openalex-meta'
import { openAlexSourceOver } from './openalex-source'
import type { GetJson, OpenAlexOptions, OpenAlexTransport } from './openalex-types'
import { OPENALEX_WORKS_LIMIT } from './openalex-works'
import type { ExternalEvidenceSource } from './ports'
import { isLiveSettings, settingsReader } from './settings'
import type { SettingsInput } from './settings'
import type { EvidenceSettings } from './types'

export { OPENALEX_DOI_BATCH } from './openalex-candidates'
export type { OpenAlexClient } from './openalex-client'
export { fetchEvidenceCounts, PROVISIONAL_YEARS } from './openalex-counts'
export { OPENALEX_PROVENANCE } from './openalex-meta'
export type {
  OpenAlexCountResult, OpenAlexGroup, OpenAlexLevel, OpenAlexNodeBundle, OpenAlexNodeLevel, OpenAlexNodeLookup, OpenAlexOptions,
  OpenAlexTopicBundle, OpenAlexTopicCandidate, OpenAlexWorkHit, TagTopicResolution, WorkCardResolution,
} from './openalex-types'
export { OPENALEX_WORKS_LIMIT, workCardOf } from './openalex-works'

const DEFAULT_BASE = 'https://api.openalex.org'
const TIMEOUT_MS = 8000

/**
 * 429 最多重试几次、每次最长等多久。实测：一个节点冷启动的十几次 group_by 同时在飞时，
 * 个别请求回 429（每秒次数限制，不是日配额）；一律当失败会让整组计数落空。
 * 官方错误响应为零 credit；实际仍记录头。有 Retry-After 就照它，过长等待交宿主，避免把一次页面请求拖太久。
 */
const RETRY_429 = 2
const RETRY_MAX_WAIT_MS = 4000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * 不花 credit 的请求：自动补全与主题实体 `/topics/{id}`（2026-09-28 实测；上级三级实体各 1 credit，不在这里）。
 * 预算花完后它们照常放行。
 */
export function isFreeOpenAlexPath(path: string): boolean {
  return path.startsWith('/autocomplete/') || /^\/topics\/T\d+$/.test(path)
}

/** 每日额度的计数（UTC 日；OpenAlex 的日额度也按 UTC 午夜重置）。每个客户端一份，不共用。 */
interface CreditMeter { day: string; spent: number }

/** 今天（UTC）已经花掉多少；换了一天先清零。 */
function spentToday(meter: CreditMeter): number {
  const day = new Date().toISOString().slice(0, 10)
  if (day !== meter.day) { meter.day = day; meter.spent = 0 }
  return meter.spent
}

/** 一个客户端自己的那份连接配置与状态：往哪发、带什么选项、设置包里给了什么、日志、额度计数。每造一个客户端新建一份。 */
interface Connection {
  base: string
  opts: OpenAlexOptions
  /** 设置包里给了的键（现读的设置在这里等它读好） */
  provided: () => Promise<Partial<EvidenceSettings>>
  log: OpenAlexTransport['log']
  credits: CreditMeter
}

/** 有 key 才带 `Authorization` 头（见头注：永不进 URL）。 */
function authHeader(opts: OpenAlexOptions): Record<string, string> {
  const raw = typeof opts.apiKey === 'function' ? opts.apiKey() : opts.apiKey
  const key = raw?.trim()
  return key ? { authorization: `Bearer ${key}` } : {}
}

/**
 * 发一次请求：先看今天的额度，再带超时去取；每个响应先记花掉的 credit，429 按服务端要求等一等再试，
 * 非 2xx、正文不是对象、网络错一律回 null（`allow404` 时 404 单独交回）。
 */
async function getJson(conn: Connection, path: string, attempt = 0, allow404 = false): ReturnType<GetJson> {
  const { opts, base, log, provided } = conn
  const budget = (await provided())['external.dailyCreditBudget']
    ?? (typeof opts.dailyCreditBudget === 'function' ? opts.dailyCreditBudget() : opts.dailyCreditBudget)
  if (budget !== undefined && !isFreeOpenAlexPath(path) && spentToday(conn.credits) >= budget) {
    log('[evidence.openalex] daily credit budget exhausted', { budget })
    return null
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await (opts.fetch ?? fetch)(`${base}${path}`, {
      signal: ctrl.signal,
      headers: { accept: 'application/json', ...authHeader(opts) },
      // 外部公共数据：不带任何 cookie / 凭据；不用宿主框架的 fetch 缓存（如 Next），缓存归宿主自己的表
      cache: 'no-store',
    })
    // 每个响应先读计费头；官方 4xx/5xx 应为零，不从状态猜费用，坏正文仍可已计费。
    const raw = Number(res.headers.get('x-ratelimit-credits-used') ?? '0')
    const credits = Number.isFinite(raw) && raw > 0 ? raw : 0
    if (credits > 0) {
      spentToday(conn.credits)
      conn.credits.spent += credits
      opts.onCredits?.(credits)
    }
    if (res.status === 429 && attempt < RETRY_429) {
      const remaining = res.headers.get('x-ratelimit-remaining')
      if (remaining !== null && remaining.trim() !== '' && Number(remaining) === 0) {
        log('[evidence.openalex] retry deferred', { status: 429, reason: 'allowance_exhausted', attempt })
        return null
      }
      const header = res.headers.get('retry-after')
      const seconds = header !== null && header.trim() !== '' ? Number(header) : NaN
      const date = header !== null && /^[A-Za-z]{3},/.test(header) ? Date.parse(header) : NaN
      const wait = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000
        : Number.isFinite(date) ? Math.max(0, date - Date.now()) : 800 * 2 ** attempt
      // 不提前于服务端要求重试；过长等待交还宿主调度，不占住请求。
      if (wait > RETRY_MAX_WAIT_MS) {
        log('[evidence.openalex] retry deferred', { status: 429, reason: 'retry_after', attempt })
        return null
      }
      clearTimeout(timer)
      await sleep(wait)
      return getJson(conn, path, attempt + 1, allow404)
    }
    if (res.status === 404 && allow404) return { json: null, credits, status: 404 }
    if (!res.ok) {
      log('[evidence.openalex] non-ok', { route: routeOf(path), status: res.status, attempt })
      return null
    }
    const json: unknown = await res.json().catch(() => null)
    if (json === null || typeof json !== 'object') {
      // 形状不对当失败（Europe PMC 式静默空体的同型防线）
      log('[evidence.openalex] malformed body', { route: routeOf(path) })
      return null
    }
    return { json, credits }
  } catch (e) {
    log('[evidence.openalex] fetch failed', { route: routeOf(path), error: e instanceof Error ? e.message : String(e) })
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 造一个 OpenAlex 客户端。所有取数函数共用同一套超时、429 退避与验形；任何一步失败都回 `null`
 * （`resolveTopicForTag` 回 `{ kind: 'error' }`），由调用方降级——绝不把失败当成「没有研究」。
 */
export function createOpenAlexClient(opts: OpenAlexOptions = {}, settings?: SettingsInput | null) {
  const base = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/+$/, '')
  // 设置包（后台存的值）：给了的键 > 代码选项 > 缺省；认不出的键忽略。用到 external.dailyCreditBudget 与 external.sampleSize
  const readSettings = settingsReader(settings)
  /** 发请求本来就是异步的：现读设置在这里等它读好（首个请求不会拿缺省值凑数），其余形态直接读 */
  const provided = async () => (isLiveSettings(settings) ? (await settings.get()).provided : readSettings?.().provided ?? {})
  const worksLimit = async (limit?: number) => limit ?? (await provided())['external.sampleSize'] ?? OPENALEX_WORKS_LIMIT
  const log = (msg: string, detail: Record<string, unknown>) => (opts.log ?? ((m, d) => console.error(m, d)))(msg, detail)
  const conn: Connection = { base, opts, provided, log, credits: { day: '', spent: 0 } }
  const transport: OpenAlexTransport = { getJson: (path, attempt, allow404) => getJson(conn, path, attempt, allow404), log }
  return bindOpenAlexClient(transport, { worksLimit, creditsSpentToday: () => spentToday(conn.credits) })
}

// ── 外部源适配（ExternalEvidenceSource）─────────────────────────────────────────

/**
 * 把 OpenAlex 客户端包成服务层认的 `ExternalEvidenceSource`。传客户端或客户端选项都行：
 * `createOpenAlexSource({ apiKey: () => env.OPENALEX_API_KEY, dailyCreditBudget: 5000 })`。
 */
export function createOpenAlexSource(clientOrOptions: OpenAlexClient | OpenAlexOptions = {}, settings?: SettingsInput | null): ExternalEvidenceSource {
  const client: OpenAlexClient = 'groupByWorks' in clientOrOptions ? clientOrOptions : createOpenAlexClient(clientOrOptions, settings)
  return openAlexSourceOver(client)
}
