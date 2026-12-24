/**
 * 读口的分发表：每条路由一行，写明后台用哪个开关关它、谁来验参数并调服务。加一条读口＝路由表加一行、这里加一行加一个处理函数；
 * 漏了这里的一行，类型检查不过。不管传输那一层：认方法、拆地址、读设置、拼缓存头、兜底的 500 都在 http.ts；路径的字面量在 routes.ts。
 */
import type { EvidenceCountScope, EvidenceSettings } from './types'
import { EVIDENCE_COUNT_SCOPES } from './types'
import type { EvidenceService, ServiceResult } from './service-api'
import { EXTERNAL_LEVELS } from './ports'
import type { ExternalLevel } from './ports'
import { EVIDENCE_ROUTES } from './routes'
import type { EvidenceRoute } from './routes'

const MAX_TAG = 200

/** 地址里问号后面的参数：只用到「取第一个值」与「有没有」 */
export interface RouteQuery {
  get(name: string): string | null
  has(name: string): boolean
}

/** 一次请求交到路由手里的东西：参数、服务、怎么把服务的结果回出去、怎么回「参数不对」 */
export interface RouteCall {
  q: RouteQuery
  service: EvidenceService
  done: <T>(r: ServiceResult<T>) => Response
  bad: () => Response
}

export interface ReadRoute {
  /** 后台设置里管这条读口开关的那一项；关掉的回 404 */
  enabledBy: 'http.route.map' | 'http.route.counts' | 'http.route.tagCounts' | 'http.route.tagGraph'
  handle: (call: RouteCall) => Promise<Response>
}

const intParam = (v: string | null, min: number, max: number): number | undefined | null => {
  if (v === null || v === '') return undefined
  if (!/^\d{1,4}$/.test(v)) return null
  const n = Number(v)
  return n >= min && n <= max ? n : null
}
const tagParam = (q: RouteQuery) => { const t = q.get('tag'); return t !== null && t.length > 0 && t.length <= MAX_TAG ? t : null }
const levelParam = (q: RouteQuery) => { const l = q.get('level'); return l && (EXTERNAL_LEVELS as readonly string[]).includes(l) ? (l as ExternalLevel) : null }
const idParam = (q: RouteQuery) => { const id = q.get('id'); return id && /^[A-Za-z0-9]{1,16}$/.test(id) ? id : null }

/** 研究图谱：给了 tag 就按标签，否则按外部节点（level + id） */
const map = async ({ q, service, done, bad }: RouteCall): Promise<Response> => {
  if (q.has('tag')) { const t = tagParam(q); return t ? done(await service.getTagMap(t)) : bad() }
  const level = levelParam(q); const id = idParam(q)
  return level && id ? done(await service.getNodeMap(level, id)) : bad()
}

/** 外部节点的计数 */
const counts = async ({ q, service, done, bad }: RouteCall): Promise<Response> => {
  const level = levelParam(q); const id = idParam(q)
  const scope = (q.get('scope') ?? 'primary_topic') as EvidenceCountScope
  if (!level || !id || !(EVIDENCE_COUNT_SCOPES as readonly string[]).includes(scope)) return bad()
  return done(await service.getCounts(level, id, scope))
}

/** 标签的站内层 */
const tagCounts = async ({ q, service, done, bad }: RouteCall): Promise<Response> => {
  const t = tagParam(q)
  return t ? done(await service.getTagCounts(t)) : bad()
}

/** 标签共现图 */
const tagGraph = async ({ q, service, done, bad }: RouteCall): Promise<Response> => {
  const focus = q.get('focus')
  const minSupport = intParam(q.get('min_support'), 1, 50)
  const maxNodes = intParam(q.get('max_nodes'), 1, 200)
  if (minSupport === null || maxNodes === null || (focus !== null && focus.length > MAX_TAG)) return bad()
  return done(await service.getTagGraph({ focus: focus || null, minSupport, maxNodes }))
}

/** 分发表。键是路由名，与路由表一一对应：路由表加了一条而这里没写，这一行编译不过。 */
export const READ_ROUTES: Record<EvidenceRoute, ReadRoute> = {
  map: { enabledBy: 'http.route.map', handle: map },
  counts: { enabledBy: 'http.route.counts', handle: counts },
  tag_counts: { enabledBy: 'http.route.tagCounts', handle: tagCounts },
  tag_graph: { enabledBy: 'http.route.tagGraph', handle: tagGraph },
}

const ROUTE_AT = new Map<string, EvidenceRoute>((Object.keys(EVIDENCE_ROUTES) as EvidenceRoute[]).map((name) => [EVIDENCE_ROUTES[name], name]))

/** 前缀后面的这段路径是哪条读口；不是任何一条就回 null。按整段路径认，大小写、多一段、少一段都不算。 */
export function readRouteAt(path: string | null): ReadRoute | null {
  const name = path === null ? undefined : ROUTE_AT.get(path)
  return name === undefined ? null : READ_ROUTES[name]
}

/** 这条读口在当前设置下是不是被后台关掉了 */
export const isRouteClosed = (route: ReadRoute, settings: EvidenceSettings): boolean => settings[route.enabledBy] === false
