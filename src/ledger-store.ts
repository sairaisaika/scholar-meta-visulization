/**
 * 标签账本存在哪、怎么读写：存储端口、内存实现、把规则与存储接起来的门面（`createTagLedger`）。
 * 不管谁说了算——裁决、写入闸、修改申请的规则都在 `ledger.ts`（纯函数）；这里只负责取出来、交给规则、存回去。
 *
 * 【门面】作品 id 一律过 `normalizeWorkId`（同一篇论文只有一个键）；与自己现有立场相同的断言不重复写。
 * 每个方法是一个顶层函数，第一个参数是写明类型的上下文，分读、写、申请三组；`createTagLedger` 只建上下文、逐个接上。
 */
import type {
  EvidenceChangeRequestStatus, EvidenceLedgerRefusal, EvidenceTagActor, EvidenceTagAssertion, EvidenceTagChangeRequest, EvidenceTrustTier, EvidenceWorkTag,
} from './types'
import { actorKey, keepLatest } from './latest-per-actor'
import { checkAssertion, decideChangeRequest, DEFAULT_LEDGER_POLICY, openChangeRequest, resolveWorkTags, withdrawChangeRequest } from './ledger'
import type { LedgerPolicy } from './ledger'
import { normalizeWorkId } from './tagging'
import type { TagSuggestionView } from './tagging'
import { normalizeTag } from './tags'

/** 账本存在哪由接入方定（一张断言表 + 一张申请表）。断言只追加，不改不删——那是审计线索。 */
export interface TagLedgerStore {
  append(assertions: readonly EvidenceTagAssertion[]): Promise<void>
  listByWork(workId: string): Promise<EvidenceTagAssertion[]>
  /** 可选：一次取多篇（服务给一批记录找结论时用；没有就逐篇 listByWork） */
  listByWorks?(workIds: readonly string[]): Promise<EvidenceTagAssertion[]>
  putRequest(request: EvidenceTagChangeRequest): Promise<void>
  getRequest(id: string): Promise<EvidenceTagChangeRequest | null>
  listRequests(query: { status?: EvidenceChangeRequestStatus; work_id?: string }): Promise<EvidenceTagChangeRequest[]>
}

export function createMemoryTagLedgerStore(): TagLedgerStore {
  const assertions: EvidenceTagAssertion[] = []
  const requests = new Map<string, EvidenceTagChangeRequest>()
  return {
    async append(list) { assertions.push(...list.map((a) => ({ ...a }))) },
    async listByWork(workId) { return assertions.filter((a) => a.work_id === workId).map((a) => ({ ...a })) },
    async listByWorks(workIds) { const want = new Set(workIds); return assertions.filter((a) => want.has(a.work_id)).map((a) => ({ ...a })) },
    async putRequest(r) { requests.set(r.id, { ...r }) },
    async getRequest(id) { const r = requests.get(id); return r ? { ...r } : null },
    async listRequests(q) {
      return [...requests.values()].filter((r) => (!q.status || r.status === q.status) && (!q.work_id || r.work_id === q.work_id)).map((r) => ({ ...r }))
    },
  }
}

const defaultNewId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  return c?.randomUUID ? c.randomUUID() : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export interface TagWriteResult {
  written: EvidenceTagAssertion[]
  /** 与这个断言者现有的立场一样，没有重复写（标签键）。只说明立场已在档，不代表现行结论与它一致——结论看 `workTags` */
  unchanged: string[]
  /** 没写进去的：作品 id 或标签不合法、或要推翻更高一级的结论（得提修改申请） */
  refused: Array<{ tag: string; refusal: EvidenceLedgerRefusal }>
}

/** 门面的上下文：一个账本一份。策略与时刻都是用到时现取，不在建账本时定死 */
interface LedgerContext {
  /** 接入方给的选项原样：存储从这里拿 */
  opts: { readonly store: TagLedgerStore }
  policy: () => LedgerPolicy
  /** 现在的时刻，ISO 字符串 */
  now: () => string
  newId: () => string
}

// ── 读 ─────────────────────────────────────────────────────────────────────────

async function workTags(ctx: LedgerContext, workId: string) {
  const id = normalizeWorkId(workId)
  return id ? resolveWorkTags(await ctx.opts.store.listByWork(id), ctx.policy()) : []
}

async function tagsForWorks(ctx: LedgerContext, workIds: readonly string[]): Promise<Map<string, EvidenceWorkTag[]>> {
  const ids = [...new Set(workIds.map(normalizeWorkId).filter((x): x is string => x !== null))]
  if (ids.length === 0) return new Map()
  const log = ctx.opts.store.listByWorks
    ? await ctx.opts.store.listByWorks(ids)
    : (await Promise.all(ids.map((id) => ctx.opts.store.listByWork(id)))).flat()
  const byWork = new Map<string, EvidenceTagAssertion[]>()
  for (const a of log) {
    const list = byWork.get(a.work_id)
    if (list) list.push(a)
    else byWork.set(a.work_id, [a])
  }
  const p = ctx.policy()
  return new Map([...byWork].map(([id, list]) => [id, resolveWorkTags(list, p)] as const))
}

async function openRequests(ctx: LedgerContext, workId?: string) {
  if (workId === undefined) return ctx.opts.store.listRequests({ status: 'open' })
  const id = normalizeWorkId(workId)
  return id ? ctx.opts.store.listRequests({ status: 'open', work_id: id }) : []
}

// ── 写 ─────────────────────────────────────────────────────────────────────────

type TagWriteItem = { op: 'add' | 'remove'; tag: string; confidence?: number | null; note?: string | null }

async function writeAssertions(ctx: LedgerContext, rawWorkId: string, items: readonly TagWriteItem[], actor: EvidenceTagActor): Promise<TagWriteResult> {
  const workId = normalizeWorkId(rawWorkId)
  if (!workId) return { written: [], unchanged: [], refused: items.map((i) => ({ tag: i.tag, refusal: 'invalid_work' as const })) }
  const log = await ctx.opts.store.listByWork(workId)
  const current = resolveWorkTags(log, ctx.policy())
  const mine = new Map<string, EvidenceTagAssertion>() // 这个断言者在各标签上的最新立场
  for (const a of log) {
    if (actorKey(a.by) !== actorKey(actor)) continue
    keepLatest(mine, a.tag_key, a)
  }
  const written: EvidenceTagAssertion[] = []
  const unchanged: string[] = []
  const refused: TagWriteResult['refused'] = []
  const at = ctx.now()
  const last = new Map<string, (typeof items)[number]>() // 同一次写入里同一个标签只留最后一条（同一时刻的两种立场分不出先后）
  for (const item of items) {
    const key = normalizeTag(item.tag)
    if (!key) { refused.push({ tag: item.tag, refusal: 'invalid_tag' }); continue }
    last.delete(key)
    last.set(key, item)
  }
  for (const [key, item] of last) {
    const confidence = actor.kind === 'model' && typeof item.confidence === 'number' && Number.isFinite(item.confidence)
      ? Math.min(1, Math.max(0, item.confidence)) : null
    const prev = mine.get(key)
    if (prev && prev.op === item.op && prev.confidence === confidence && prev.by.tier === actor.tier) { unchanged.push(key); continue }
    const check = checkAssertion(current.find((t) => t.tag_key === key), { op: item.op, by: actor }, ctx.policy())
    if (!check.ok) { refused.push({ tag: item.tag, refusal: check.refusal }); continue }
    written.push({
      id: ctx.newId(), work_id: workId, tag_key: key, tag_label: item.tag.trim(), op: item.op, by: actor,
      confidence, at, note: item.note ?? null, request_id: null,
    })
  }
  if (written.length > 0) await ctx.opts.store.append(written)
  return { written, unchanged, refused }
}

// ── 修改申请 ───────────────────────────────────────────────────────────────────

async function requestChange(
  ctx: LedgerContext, workId: string, changes: ReadonlyArray<{ op: 'add' | 'remove'; tag: string }>, actor: EvidenceTagActor, reason: string,
) {
  const r = openChangeRequest({ id: ctx.newId(), work_id: workId, changes, by: actor, reason, at: ctx.now() })
  if (r.ok) await ctx.opts.store.putRequest(r.value)
  return r
}

async function decideRequest(ctx: LedgerContext, requestId: string, decision: 'accept' | 'reject', reviewer: EvidenceTagActor, note?: string | null) {
  const request = await ctx.opts.store.getRequest(requestId)
  if (!request) return { ok: false as const, refusal: 'not_found' as const }
  const r = decideChangeRequest(
    request, { decision, by: reviewer, note, at: ctx.now(), current: await workTags(ctx, request.work_id), newId: ctx.newId }, ctx.policy(),
  )
  if (r.ok) {
    if (r.value.assertions.length > 0) await ctx.opts.store.append(r.value.assertions)
    await ctx.opts.store.putRequest(r.value.request)
  }
  return r
}

async function withdrawRequest(ctx: LedgerContext, requestId: string, actor: EvidenceTagActor) {
  const request = await ctx.opts.store.getRequest(requestId)
  if (!request) return { ok: false as const, refusal: 'not_found' as const }
  const r = withdrawChangeRequest(request, actor, ctx.now())
  if (r.ok) await ctx.opts.store.putRequest(r.value)
  return r
}

/** 账本门面：把规则与存储接起来。鉴权（谁是哪一级）由接入方在调用前做好，传进 `actor`。 */
export function createTagLedger(input: {
  store: TagLedgerStore
  policy?: Partial<LedgerPolicy> | (() => Partial<LedgerPolicy>)
  now?: () => Date
  newId?: () => string
}) {
  const policy = (): LedgerPolicy => ({ ...DEFAULT_LEDGER_POLICY, ...(typeof input.policy === 'function' ? input.policy() : input.policy ?? {}) })
  const now = () => (input.now ?? (() => new Date()))().toISOString()
  const newId = input.newId ?? defaultNewId
  const ctx: LedgerContext = { opts: input, policy, now, newId }
  // 参数的形状直接写在这里，不用内部类型的名字：接入方从类型里看得到有哪些字段
  const write = (
    rawWorkId: string, items: ReadonlyArray<{ op: 'add' | 'remove'; tag: string; confidence?: number | null; note?: string | null }>, actor: EvidenceTagActor,
  ) => writeAssertions(ctx, rawWorkId, items, actor)
  return {
    policy,
    workTags: (workId: string) => workTags(ctx, workId),
    /** 一批作品的生效结论（服务的 `workTags` 端口直接收这个账本） */
    forWorks: (workIds: readonly string[]) => tagsForWorks(ctx, workIds),
    /** 人或模型直接写断言（受写入闸约束） */
    assert: write,
    /** 模型的建议（`runTagger` 的输出）写成 add 断言，带置信度与模型版本 */
    submitSuggestions: (workId: string, suggestions: readonly TagSuggestionView[], model: { id: string; version: string; tier?: EvidenceTrustTier }) =>
      write(workId, suggestions.map((s) => ({ op: 'add' as const, tag: s.label, confidence: s.confidence, note: s.rationale })),
        { kind: 'model', id: model.id, tier: model.tier ?? 'model', model_version: model.version }),
    requestChange: (workId: string, changes: ReadonlyArray<{ op: 'add' | 'remove'; tag: string }>, actor: EvidenceTagActor, reason: string) =>
      requestChange(ctx, workId, changes, actor, reason),
    decide: (requestId: string, decision: 'accept' | 'reject', reviewer: EvidenceTagActor, note?: string | null) =>
      decideRequest(ctx, requestId, decision, reviewer, note),
    withdraw: (requestId: string, actor: EvidenceTagActor) => withdrawRequest(ctx, requestId, actor),
    openRequests: (workId?: string) => openRequests(ctx, workId),
  }
}

export type TagLedger = ReturnType<typeof createTagLedger>
