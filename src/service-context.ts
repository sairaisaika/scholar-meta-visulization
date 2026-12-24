/**
 * 服务的上下文：每个方法要用的端口、时钟、日志、配置与缓存，都挂在这一个写明类型的对象上；一个服务实例一份。
 * 不管任何一个方法怎么取数——这里只建上下文，外加每个方法共用的兜底（抛错 ⇒ 记日志、回「这次没取到」）。
 */
import { createMemoryCache } from './ports'
import type { EvidenceCache, ExternalEvidenceSource, TagBindingStore } from './ports'
import { fail } from './service-api'
import type { EvidenceServiceOptions, ServiceLog, ServiceResult } from './service-api'
import { createCachedRead } from './service-cache'
import type { CachedRead } from './service-cache'
import { createServiceConfig } from './service-config'
import type { ServiceConfig } from './service-config'

type OwnCache = ReturnType<typeof createMemoryCache>

export interface ServiceContext {
  /** 宿主给的选项原样：站内文章、社区、账本、评级这几个端口与 `allowNode` 从这里拿 */
  opts: EvidenceServiceOptions
  now: () => Date
  log: ServiceLog
  /** 外部源；没配 ⇒ null */
  ext: ExternalEvidenceSource | null
  /** 编辑绑定表；没配 ⇒ null */
  store: TagBindingStore | null
  /** 宿主缓存（没给 ⇒ 进程内的缺省实现；明写 null ⇒ 不用缓存）。手写上下文时要与造 `cached` 用的是同一个：退避只对它生效 */
  hostCache: EvidenceCache | null
  /** 这一次请求的生效配置；每次请求开头取一次，不跨请求存 */
  cfg: () => Promise<ServiceConfig>
  /** 同上，给必须同步的路径 */
  cfgNow: () => ServiceConfig
  /** 读缓存 → 取 → 写回（见 service-cache.ts） */
  cached: CachedRead
  /**
   * 站内派生的结果（共现图）放进**引擎自己的小缓存**，不进宿主缓存：它的键来自读者输入（focus × 门槛 × 上限），
   * 放进共享缓存会把花了外部额度的条目挤掉。编辑改绑定时整个清掉（便宜）。
   */
  onsiteCache: OwnCache
  /**
   * 外部源明说「没有这个节点」的编号，记在引擎自己的小缓存里（不进宿主缓存：键来自读者输入，会把花了额度的条目挤掉）。
   * 只有实现了 `nodeLookup` 的外部源才分得出「没有」；「没问成」照旧不记。
   */
  goneCache: OwnCache
}

export function createServiceContext(opts: EvidenceServiceOptions): ServiceContext {
  const now = opts.now ?? (() => new Date())
  const log = opts.log ?? ((m: string, d: Record<string, unknown>) => console.error(m, d))
  const hostCache = opts.cache === null ? null : opts.cache ?? createMemoryCache()
  const ext = opts.external ?? null
  const store = opts.bindings ?? null
  const { cfg, cfgNow } = createServiceConfig(opts)
  const onsiteCache = createMemoryCache({ maxEntries: 200 })
  // 退避与「没有这个节点」的记忆都跟服务的钟走（`opts.now`），不另看系统时间
  const clock = () => now().getTime()
  const cached = createCachedRead({ hostCache, clock, log })
  const goneCache = createMemoryCache({ maxEntries: 500, now: clock })
  return { opts, now, log, ext, store, hostCache, cfg, cfgNow, cached, onsiteCache, goneCache }
}

/** 每个异步方法的兜底：里面抛出来的错记一条日志，回 unavailable（「这次没取到」，不是「没有研究」） */
export const guard = async <T>(ctx: ServiceContext, fn: () => Promise<ServiceResult<T>>): Promise<ServiceResult<T>> => {
  const { log } = ctx
  try { return await fn() } catch (e) {
    log('[evidence.service] failed', { error: e instanceof Error ? e.message : String(e) })
    return fail('unavailable')
  }
}
