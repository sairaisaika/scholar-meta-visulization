/**
 * 服务的缓存读写：键怎么拼、读缓存 → 取 → 写回的先后、同一个键的并发合并、没问成之后的退避、没取全的值的短暂记忆。
 * 不管取什么、哪些值能写——那由各调用点用 `fetcher` 与 `storable` 说；也不管宿主缓存用什么实现。
 */
import { createMemoryCache } from './ports'
import type { EvidenceCache } from './ports'
import type { ServiceLog } from './service-api'

/**
 * 「刚刚没问成」的退避时长（秒）：对外部源的一次请求没问成后，这段时间里同一个键不再出网，直接照「没问成」回。
 * 这是**不去问**，不是把「没问成」当结果缓存：只记在进程里、不进宿主缓存，到点就再去问。
 * 没有它，外部源出事时每一次读者请求都会再打一遍正在出事的外部源（读口对这种回应不给公共缓存头，CDN 挡不住）。
 */
export const RETRY_BACKOFF_SECONDS = 30
/** 退避期间不出网时抛的错（原先那一次是抛错的，退避期间照样抛，结果与出网失败时一样） */
export const BACKOFF_ERROR = 'external source backing off after a failure'

/** 缓存键：`sm1` 前缀加各段，竖线连。接入方已有的缓存靠它命中——前缀与各段的次序都不能动。 */
export const ck = (...parts: Array<string | number>) => ['sm1', ...parts].join('|')

/** 读缓存 → 没有就取 → 能写才写回。后三个参数依次是：哪些值能写、用哪个缓存（缺省宿主缓存）、这一次的 null 算不算「没问成」。 */
export type CachedRead = <T>(
  key: string, seconds: number, fetcher: () => Promise<T | null>,
  storable?: (v: T) => boolean, cache?: EvidenceCache | null, failed?: () => boolean,
) => Promise<T | null>

export interface CachedReadDeps {
  /** 宿主缓存；null ＝ 不用缓存 */
  hostCache: EvidenceCache | null
  /** 服务的钟（毫秒）：退避跟它走，不另看系统时间 */
  clock: () => number
  log: ServiceLog
}

/** 造一个带自己状态的 `cached`：正在取的键（并发合并用）与刚刚没问成的键（退避用）都只在这一个实例里。 */
export function createCachedRead({ hostCache, clock, log }: CachedReadDeps): CachedRead {
  const inflight = new Map<string, Promise<unknown>>()
  /** 还没回的读取。其间同一个键在宿主缓存里读到了取全的 ⇒ `overtaken`：晚回来的残缺那份不再记下 */
  const active = new Set<{ key: string; overtaken: boolean }>()
  /**
   * 刚刚没问成或没取全的键。值是 'null' 或 'throw'（那一次是回了 null 还是抛了错），或 `{ value }`（没取全、不能写回的那一份）。
   * 只在进程里，最多 500 个。
   */
  const backoff = createMemoryCache({ maxEntries: 500, now: clock })

  /**
   * 读缓存 → 没有就取（并发合并）→ 非 null 才写回。`storable` 决定哪些值能写（比如「没问成」不能写）。
   * 外部源的请求（`cache` 是宿主缓存的那些）没问成后退避 `RETRY_BACKOFF_SECONDS` 秒：其间同一个键不出网，照那一次的样子回
   * （null 或抛错）。`failed` 说这一次的 null 算不算「没问成」（外部源明说没有的不算）。取回了、但 `storable` 说不能写的（没取全），
   * 同样在进程里记这么久：带着这种值的回应不进公共缓存，不记的话每个读者请求都会重问外部源。
   */
  async function cached<T>(
    key: string, seconds: number, fetcher: () => Promise<T | null>,
    storable: (v: T) => boolean = () => true, cache: EvidenceCache | null = hostCache, failed: () => boolean = () => true,
  ): Promise<T | null> {
    const call = { key, overtaken: false }
    active.add(call)
    try { return await read(call, seconds, fetcher, storable, cache, failed) } finally { active.delete(call) }
  }
  async function read<T>(
    call: { key: string; overtaken: boolean }, seconds: number, fetcher: () => Promise<T | null>,
    storable: (v: T) => boolean, cache: EvidenceCache | null, failed: () => boolean,
  ): Promise<T | null> {
    const { key } = call
    const external = cache === hostCache
    if (cache) {
      try {
        const hit = await cache.get(key)
        // null 也是未命中：服务层从不写 null（「没问成」不缓存），而常见的 KV 在没有这一条时回的就是 null
        if (hit !== undefined && hit !== null) {
          for (const c of active) if (c.key === key) c.overtaken = true
          await backoff.delete?.(key) // 宿主缓存里有了（可能是别的实例写的）：手上记着的那份作废
          return hit as T
        }
      } catch (e) {
        log('[evidence.service] cache get failed', { kind: key.split('|')[1], error: e instanceof Error ? e.message : String(e) })
      }
    }
    // 先看退避、再看并发合并：两步之间不能有等待，否则同时进来的请求会各取一遍
    const recent = external ? await backoff.get(key) : undefined
    const pending = inflight.get(key) as Promise<T | null> | undefined
    if (pending) return pending
    if (recent === 'throw') throw new Error(BACKOFF_ERROR)
    if (recent === 'null') return null
    if (recent) return (recent as { value: T }).value
    const p = (async () => {
      try {
        let v: T | null
        try { v = await fetcher() } catch (e) {
          if (external) await backoff.set(key, 'throw', RETRY_BACKOFF_SECONDS)
          throw e
        }
        if (v === null && external && failed()) await backoff.set(key, 'null', RETRY_BACKOFF_SECONDS)
        if (v !== null && !storable(v)) {
          if (external && !call.overtaken) await backoff.set(key, { value: v }, RETRY_BACKOFF_SECONDS)
        } else if (v !== null && cache) {
          try { await cache.set(key, v, seconds) } catch (e) {
            log('[evidence.service] cache set failed', { kind: key.split('|')[1], error: e instanceof Error ? e.message : String(e) })
          }
        }
        return v
      } finally {
        inflight.delete(key)
      }
    })()
    inflight.set(key, p)
    return p
  }
  return cached
}
