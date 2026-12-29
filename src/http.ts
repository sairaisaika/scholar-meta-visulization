/**
 * 读口——Web 标准的 `(Request) => Promise<Response>`（服务端）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 不依赖任何框架：Next.js Route Handler（`export const GET = handler`）、Cloudflare Workers、Deno、Bun、
 * Node 18+（配 `@whatwg-node/server` 之类的适配）都能直接挂。只暴露**读者**需要的四个读口；
 * 编辑用的操作（候选、绑定）不在这里——那些要鉴权，宿主在自己的后台路由里调 `service.suggestBindings / curate`。
 *
 *   GET {base}/map?tag=ADHD                      标签级研究图谱
 *   GET {base}/map?level=topic&id=T10537         外部节点的研究图谱（缩放）
 *   GET {base}/counts?level=topic&id=T10537&scope=primary_topic
 *   GET {base}/tags/counts?tag=ADHD              标签的站内层
 *   GET {base}/tags/graph?focus=ADHD&min_support=2&max_nodes=60
 *
 * 安全与隐私：只收 GET / HEAD；参数逐个验形、有长度上限；错误只回错误码，不回显输入；
 * 不读 cookie、不读任何读者标识、日志里只有路由名与错误信息。响应与读者无关，所以可以放心走 CDN 缓存。
 */
import type { EvidenceSettings } from './types'
import { defaultSettings } from './settings'
import type { EvidenceService, ServiceError, ServiceResult } from './service'
import { isRouteClosed, readRouteAt } from './http-routes'

/** 读口路由表（客户端与功能登记表共用这一份；定义在 routes.ts，每条路由怎么验参数、调哪个方法在 http-routes.ts）。 */
export { EVIDENCE_ROUTES } from './routes'
export type { EvidenceRoute } from './routes'

export interface EvidenceHandlerOptions {
  /** 挂载前缀，缺省 `/api/evidence` */
  basePath?: string
  /**
   * 成功响应的 Cache-Control。缺省按服务的设置 `http.cacheMaxAge`（缺省 300 秒）拼：
   * `public, max-age=<秒>, stale-while-revalidate=86400`。给了这个选项就用它，不看设置。
   * 例外：结果里带着「这次没取到」的部分（外部那一层、往里一层、确定性评级）时一律 `no-store`，不用这里的值。
   * 这种回应 CDN 挡不住，每个请求都会到源站；服务层对刚刚没问成的请求退避 30 秒，其间不再出网。
   */
  cacheControl?: string
  log?: (message: string, detail: Record<string, unknown>) => void
}

const STATUS: Record<ServiceError, number> = { invalid_input: 400, not_found: 404, unavailable: 503, not_configured: 501 }

const json = (status: number, body: unknown, headers: Record<string, string>, head: boolean): Response =>
  new Response(head ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers },
  })

/**
 * 一份成功的结果里有没有「这次没取到」的部分：外部那一层没问成（`external_match: 'unavailable'`）、
 * 同级没取全（`siblings_partial`）、往里一层没取到或没取全（`children: null` / `children_partial`）、确定性评级没取到（`certainty: null`）。
 * 问到了、确实没有（`no_match`、`[]`）与防滥用闸挡下的（`not_queried`）是确定的结果，不算。
 */
function missedSomething(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false
  const d = data as { external_match?: unknown; children?: unknown; children_partial?: unknown; siblings_partial?: unknown; certainty?: unknown }
  return d.external_match === 'unavailable' || d.siblings_partial === true || d.children === null || d.children_partial === true || d.certainty === null
}

export function createEvidenceHandler(service: EvidenceService, opts: EvidenceHandlerOptions = {}): (request: Request) => Promise<Response> {
  const base = (opts.basePath ?? '/api/evidence').replace(/\/+$/, '')
  const log = opts.log ?? ((m: string, d: Record<string, unknown>) => console.error(m, d))

  return async (request: Request): Promise<Response> => {
    const head = request.method === 'HEAD'
    if (request.method !== 'GET' && !head) {
      return json(405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD', 'cache-control': 'no-store' }, false)
    }
    let url: URL
    try { url = new URL(request.url) } catch { return json(400, { error: 'invalid_input' }, { 'cache-control': 'no-store' }, head) }
    const path = url.pathname.replace(/\/+$/, '')
    const route = path.startsWith(base) ? path.slice(base.length) || '/' : null
    const q = url.searchParams
    // 设置现读：后台关掉的读口回 404，缓存时长跟着设置走
    let settings: EvidenceSettings
    try { settings = await service.settings() } catch { settings = defaultSettings() }
    const cacheControl = opts.cacheControl ?? `public, max-age=${settings['http.cacheMaxAge']}, stale-while-revalidate=86400`
    const target = readRouteAt(route)
    if (target !== null && isRouteClosed(target, settings)) return json(404, { error: 'not_found' }, { 'cache-control': 'no-store' }, head)
    // 成功结果里带着「这次没取到」的部分时不许缓存：「没问成」不能被 CDN 或浏览器留给下一位读者
    const done = <T>(r: ServiceResult<T>): Response => r.ok
      ? json(200, r.data, { 'cache-control': missedSomething(r.data) ? 'no-store' : cacheControl }, head)
      : json(STATUS[r.error], { error: r.error }, { 'cache-control': 'no-store', ...(r.error === 'unavailable' ? { 'retry-after': '60' } : {}) }, head)
    const bad = () => json(400, { error: 'invalid_input' }, { 'cache-control': 'no-store' }, head)

    try {
      if (target === null) return json(404, { error: 'not_found' }, { 'cache-control': 'no-store' }, head)
      // 这里要等它做完再回：处理函数里抛的错才落得进下面的兜底
      return await target.handle({ q, service, done, bad })
    } catch (e) {
      log('[evidence.http] handler failed', { route, error: e instanceof Error ? e.message : String(e) })
      return json(500, { error: 'internal' }, { 'cache-control': 'no-store' }, head)
    }
  }
}
