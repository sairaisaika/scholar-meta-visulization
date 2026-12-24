/**
 * 标签账本的规则——论文的标签由谁、按什么规则说了算（纯函数，零 IO）。
 * 不管账本存在哪、怎么读写：存储端口、内存实现与门面在 `ledger-store.ts`，它引这里，这里不回头引它。
 * ─────────────────────────────────────────────────────────────────────────────
 * 用途：愿意的人（或他们跑的模型）给论文打完标签后，把结论存进一个共享的地方；多方意见冲突时有章可循；
 * 以后想改某篇论文的标签，有明确的申请与审核流程。引擎只定规则与形状，「那个地方」（账号、鉴权、存储、审核界面）由接入方托管。
 *
 * 【裁决】`resolveWorkTags`，每个标签独立裁决，规则可以一句话讲清：
 *   1. 每个断言者只算**最新**一次立场（改主意就是新立场，旧的留档不作废）；
 *   2. 模型的最新立场低于置信门槛 ⇒ 它在这个标签上没有立场（不回退到它更早的结论）；
 *   3. 从最高信任层级往下找，**第一个有人表态的层级说了算**——人永远压过模型，编辑压过贡献者；
 *   4. 这一级有经审核通过的立场（修改申请通过后写入的）⇒ 最近的那条说了算；
 *   5. 否则这一级意见一致 ⇒ present / absent；不一致 ⇒ **disputed**（不投票、不取多数：分歧本身就是要人看的信号，交给审核来定）。
 * 【写入闸】`checkAssertion`：低一级的断言如果与高一级的现行结论相反（或者要去碰高一级的争议），不能直接写，回 `needs_change_request`；
 *   经审核的结论，同级也不能直接推翻，要再提一次申请（由别人审）。
 * 【修改申请】`openChangeRequest` / `decideChangeRequest` / `withdrawChangeRequest`：只有人能申请与审核；不能审自己的申请；
 *   审核人的层级要 ≥ 设定的审核门槛，并且 ≥ 所涉标签现行结论的层级；通过后以审核人的名义写入断言，带上申请 id，全程留痕；
 *   **通过即生效**：这条经审核的立场在它那一级说了算，同级的旧立场不再构成争议。
 * 【优待自己人】层级顺序与审核门槛是策略参数：接入方把自家编辑放在 editor / maintainer，社区贡献者放在 contributor，模型在最低。
 */
import type {
  EvidenceCaveat, EvidenceChangeRequestStatus, EvidenceLedgerRefusal, EvidenceQuorum, EvidenceQuorumRule, EvidenceTagActor, EvidenceTagAssertion,
  EvidenceTagChangeRequest, EvidenceTrustTier, EvidenceWorkTag,
} from './types'
import { EVIDENCE_TRUST_TIERS } from './types'
import { normalizeTag } from './tags'
import { normalQuantile, wilsonInterval } from './stats'
import { normalizeWorkId } from './tagging'
import { actorKey, keepLatest, later } from './latest-per-actor'

export interface LedgerPolicy {
  /** 从高到低；缺省 maintainer > editor > contributor > model */
  tierOrder: readonly EvidenceTrustTier[]
  /** 模型断言至少多高的置信度才算（没给置信度的算） */
  modelMinConfidence: number
  /** 审核修改申请的最低层级 */
  reviewTier: EvidenceTrustTier
  /**
   * 0.6.0：在某一层（缺省 contributor）改用**比例**裁决而不是「一致 / 分歧」——公开社区里这一层的人互不认识、人数不定。
   * 不设 ⇒ 行为与 0.5.0 逐字相同。规则见 `assessQuorum`。
   */
  quorum?: EvidenceQuorumRule
}

export const DEFAULT_LEDGER_POLICY: LedgerPolicy = { tierOrder: EVIDENCE_TRUST_TIERS, modelMinConfidence: 0.5, reviewTier: 'editor' }

/** 比例裁决的缺省参数：贡献者层、门槛 0.5、两侧 80%（下界 > 门槛 ≈ 单侧 90%）、至少 2 个独立账号、反对要 ≥ 2 人才计票。 */
export const DEFAULT_QUORUM_RULE: EvidenceQuorumRule = { tier: 'contributor', threshold: 0.5, confidence: 0.8, min_independent: 2, min_disputers: 2 }

export type QuorumState = 'accepted' | 'rejected' | 'disputed' | 'pending'

/**
 * 比例裁决：支持比例 k / n 的 Wilson 区间（两侧 `confidence`）整体高于门槛 ⇒ accepted；整体低于 ⇒ rejected；
 * 跨门槛且两边都有人 ⇒ disputed；其余（人还太少）⇒ pending。
 *   · `min_independent`：n 不到它，不可能 accepted / rejected；
 *   · `min_disputers`：反对人数不到它，反对票**不入 n**，只记成「挑战者」（`challenged: true`，进维护者队列）——
 *     不然一个新账号就能把 2:0 的 accepted 打成 disputed（2:1 的 80% 区间是 [0.321, 0.894]）；
 *   · `unsure` 不入 n，只记数。
 * 参数不合法（门槛不在 (0,1)、置信度不在 (0,1)、人数不是非负整数）按缺省值算，不抛错。
 */
export function assessQuorum(votes: { add: number; remove: number; unsure?: number }, rule: EvidenceQuorumRule = DEFAULT_QUORUM_RULE): { state: QuorumState; quorum: EvidenceQuorum } {
  const threshold = rule.threshold > 0 && rule.threshold < 1 ? rule.threshold : DEFAULT_QUORUM_RULE.threshold
  const confidence = rule.confidence > 0 && rule.confidence < 1 ? rule.confidence : DEFAULT_QUORUM_RULE.confidence
  const minIndependent = Number.isInteger(rule.min_independent) && rule.min_independent >= 0 ? rule.min_independent : DEFAULT_QUORUM_RULE.min_independent
  const minDisputers = Number.isInteger(rule.min_disputers) && rule.min_disputers >= 0 ? rule.min_disputers : DEFAULT_QUORUM_RULE.min_disputers
  const add = Math.max(0, Math.floor(votes.add))
  const rawRemove = Math.max(0, Math.floor(votes.remove))
  const unsure = Math.max(0, Math.floor(votes.unsure ?? 0))
  const challenged = rawRemove > 0 && rawRemove < minDisputers
  const remove = challenged ? 0 : rawRemove
  const n = add + remove
  const z = normalQuantile(0.5 + confidence / 2)
  const ci = n > 0 ? wilsonInterval(add, n, z) : null
  const quorum: EvidenceQuorum = {
    n, add, remove, unsure, challengers: challenged ? rawRemove : 0, challenged,
    share: n > 0 ? add / n : null, ci_low: ci?.low ?? null, ci_high: ci?.high ?? null,
    z, threshold, confidence, min_independent: minIndependent,
  }
  let state: QuorumState = 'pending'
  if (ci && n >= minIndependent && ci.low > threshold) state = 'accepted'
  else if (ci && n >= minIndependent && ci.high < threshold) state = 'rejected'
  else if (add > 0 && remove > 0) state = 'disputed'
  return { state, quorum }
}

const rankOf = (policy: LedgerPolicy) => {
  const order = new Map(policy.tierOrder.map((t, i) => [t, i]))
  return (t: EvidenceTrustTier) => order.get(t) ?? policy.tierOrder.length
}

/** 待定的标签：比例裁决还没到门槛，带着当前的票给页面与任务板看 */
export interface PendingWorkTag extends Omit<EvidenceWorkTag, 'state'> { quorum: EvidenceQuorum }

/**
 * 一篇论文的全部断言 → 生效结论 + 待定标签（0.6.0）。待定的只在设了 `policy.quorum` 时才会有；
 * 社区标注平台的导出用它把 pending 单列，宿主账本一般只用 `resolveWorkTags`。
 */
export function resolveWorkTagsWithPending(assertions: readonly EvidenceTagAssertion[], policy: LedgerPolicy = DEFAULT_LEDGER_POLICY): { tags: EvidenceWorkTag[]; pending: PendingWorkTag[] } {
  const rank = rankOf(policy)
  const pending: PendingWorkTag[] = []
  const byTag = new Map<string, Map<string, EvidenceTagAssertion>>()
  for (const a of assertions) {
    const perActor = byTag.get(a.tag_key) ?? new Map<string, EvidenceTagAssertion>()
    keepLatest(perActor, actorKey(a.by), a)
    byTag.set(a.tag_key, perActor)
  }
  const out: EvidenceWorkTag[] = []
  for (const [tag_key, perActor] of byTag) {
    // 先取每人最新立场，再按门槛筛：模型最新一次没把握，就等于它没有立场（不回退到它更早的高置信结论）
    const stances = [...perActor.values()]
      .filter((a) => !(a.by.kind === 'model' && a.confidence !== null && a.confidence < policy.modelMinConfidence))
      .sort((x, y) => (later(x, y) ? -1 : 1))
    if (stances.length === 0) continue
    const support: EvidenceWorkTag['support'] = {}
    for (const a of stances) {
      const s = support[a.by.tier] ?? { add: 0, remove: 0 }
      s[a.op === 'add' ? 'add' : 'remove']++
      support[a.by.tier] = s
    }
    const top = stances.map((a) => a.by.tier).sort((x, y) => rank(x) - rank(y))[0]!
    const s = support[top]!
    // 这一级有经审核通过的立场 ⇒ 最近的那条说了算（审核就是这一级解决分歧的办法）；否则意见不一即争议
    const reviewed = stances.find((a) => a.by.tier === top && a.request_id !== null)
    const label = (stances.find((a) => a.op === 'add') ?? stances[0]!).tag_label
    const base = { tag_key, label, decided_by: top, support, last_changed: stances[0]!.at, request_id: reviewed?.request_id ?? null }
    // 0.6.0：这一级按比例裁决（公开社区的贡献者层）——没有经审核的立场时才用；pending ＝ 账本没说，不出现在结论里
    if (!reviewed && policy.quorum && top === policy.quorum.tier) {
      const q = assessQuorum({ add: s.add, remove: s.remove }, policy.quorum)
      if (q.state === 'pending') { pending.push({ ...base, quorum: q.quorum }); continue }
      out.push({ ...base, state: q.state === 'accepted' ? 'present' : q.state === 'rejected' ? 'absent' : 'disputed', quorum: q.quorum })
      continue
    }
    const state = reviewed
      ? (reviewed.op === 'add' ? 'present' : 'absent')
      : s.add > 0 && s.remove > 0 ? 'disputed' : s.add > 0 ? 'present' : 'absent'
    out.push({ ...base, state })
  }
  const byKey = (a: { tag_key: string }, b: { tag_key: string }) => (a.tag_key < b.tag_key ? -1 : 1)
  return { tags: out.sort(byKey), pending: pending.sort(byKey) }
}

/** 一篇论文的全部断言 → 每个标签的生效结论（按标签键排序）。比例裁决为 pending 的标签不在结果里（账本「没说」）。 */
export function resolveWorkTags(assertions: readonly EvidenceTagAssertion[], policy: LedgerPolicy = DEFAULT_LEDGER_POLICY): EvidenceWorkTag[] {
  return resolveWorkTagsWithPending(assertions, policy).tags
}

/**
 * 写入闸：这条断言能不能直接写。更高一级随时可以改；同级可以表态（意见不一会成为争议），但**经审核的结论**同级不能直接推翻；
 * 低一级不能推翻高一级的结论，也不能去碰高一级的争议。不能直接写的，回 `needs_change_request`——走修改申请。
 */
export function checkAssertion(
  current: EvidenceWorkTag | undefined, incoming: { op: 'add' | 'remove'; by: EvidenceTagActor }, policy: LedgerPolicy = DEFAULT_LEDGER_POLICY,
): { ok: true } | { ok: false; refusal: EvidenceLedgerRefusal } {
  if (!current) return { ok: true }
  const rank = rankOf(policy)
  const mine = rank(incoming.by.tier)
  const decided = rank(current.decided_by)
  if (mine < decided) return { ok: true }
  if (mine === decided && !current.request_id) return { ok: true }
  const contradicts = current.state === 'disputed'
    || (current.state === 'present' && incoming.op === 'remove')
    || (current.state === 'absent' && incoming.op === 'add')
  return contradicts ? { ok: false, refusal: 'needs_change_request' } : { ok: true }
}

type Result<T> = { ok: true; value: T } | { ok: false; refusal: EvidenceLedgerRefusal }

/** 开一个修改申请：只有人能申请；作品 id 要认得出；至少一处改动；标签要合法；理由必填。 */
export function openChangeRequest(input: {
  id: string; work_id: string; changes: ReadonlyArray<{ op: 'add' | 'remove'; tag: string }>; by: EvidenceTagActor; reason: string; at: string
}): Result<EvidenceTagChangeRequest> {
  if (input.by.kind !== 'person') return { ok: false, refusal: 'not_a_person' }
  const workId = normalizeWorkId(input.work_id)
  if (!workId) return { ok: false, refusal: 'invalid_work' }
  if (input.changes.length === 0 || !input.reason.trim()) return { ok: false, refusal: 'empty_request' }
  const changes: EvidenceTagChangeRequest['changes'] = []
  for (const c of input.changes) {
    const key = normalizeTag(c.tag)
    if (!key) return { ok: false, refusal: 'invalid_tag' }
    changes.push({ op: c.op, tag_key: key, tag_label: c.tag.trim() })
  }
  return {
    ok: true,
    value: {
      id: input.id, work_id: workId, changes, by: input.by, reason: input.reason.trim().slice(0, 2000), status: 'open',
      created_at: input.at, decided_at: null, decided_by: null, decision_note: null,
    },
  }
}

/**
 * 审核：只有人、不能审自己的、层级 ≥ 审核门槛且 ≥ 所涉标签现行结论的层级。
 * 通过 ⇒ 以审核人的名义为每处改动写一条断言（带申请 id），驳回 ⇒ 不写断言。两种都留下决定人、时间、说明。
 */
export function decideChangeRequest(
  request: EvidenceTagChangeRequest,
  input: { decision: 'accept' | 'reject'; by: EvidenceTagActor; note?: string | null | undefined; at: string; current: readonly EvidenceWorkTag[]; newId: () => string },
  policy: LedgerPolicy = DEFAULT_LEDGER_POLICY,
): Result<{ request: EvidenceTagChangeRequest; assertions: EvidenceTagAssertion[] }> {
  if (request.status !== 'open') return { ok: false, refusal: 'not_open' }
  if (input.by.kind !== 'person') return { ok: false, refusal: 'not_a_person' }
  if (actorKey(input.by) === actorKey(request.by)) return { ok: false, refusal: 'self_review' }
  const rank = rankOf(policy)
  const needed = [policy.reviewTier, ...request.changes
    .map((c) => input.current.find((t) => t.tag_key === c.tag_key)?.decided_by)
    .filter((t): t is EvidenceTrustTier => !!t)]
  if (needed.some((t) => rank(input.by.tier) > rank(t))) return { ok: false, refusal: 'insufficient_tier' }
  const status: EvidenceChangeRequestStatus = input.decision === 'accept' ? 'accepted' : 'rejected'
  const decided = { ...request, status, decided_at: input.at, decided_by: input.by, decision_note: input.note ?? null }
  const assertions = input.decision === 'accept'
    ? request.changes.map((c) => ({
      id: input.newId(), work_id: request.work_id, tag_key: c.tag_key, tag_label: c.tag_label, op: c.op, by: input.by,
      confidence: null, at: input.at, note: input.note ?? null, request_id: request.id,
    }))
    : []
  return { ok: true, value: { request: decided, assertions } }
}

/** 撤回：只有申请人，只在 open 时。 */
export function withdrawChangeRequest(request: EvidenceTagChangeRequest, by: EvidenceTagActor, at: string): Result<EvidenceTagChangeRequest> {
  if (request.status !== 'open') return { ok: false, refusal: 'not_open' }
  if (actorKey(by) !== actorKey(request.by)) return { ok: false, refusal: 'not_requester' }
  return { ok: true, value: { ...request, status: 'withdrawn', decided_at: at, decided_by: by, decision_note: null } }
}

// ── 结论用到统计上 ──────────────────────────────────────────────────────────────

export interface AppliedWorkTags<R> {
  records: R[]
  stats: {
    /** 账本里有结论的记录数 */
    works_with_decisions: number
    /** 账本加上的标签数 · 拿掉的标签数（作者打了、账本判没有或有争议） */
    added: number
    removed: number
    /** 账本里有争议、这次没计入的标签数 */
    disputed_excluded: number
    /** 计入的标签里由模型那一级决定的 */
    model_decided: number
  }
  /** 给图注：有模型决定的标签 ⇒ `model_decided_tags`；有争议没计入 ⇒ `disputed_tags_excluded` */
  caveats: EvidenceCaveat[]
}

/**
 * 把账本的生效结论用到记录的标签上（计数、画图之前）。只有 present 计入，disputed 一律先不计入。
 *   · `merge`（缺省）：作者原本的标签，去掉账本判 absent / disputed 的，加上账本判 present 的；账本没说的照旧；
 *   · `ledger_only`：只用账本判 present 的。
 * 记录按 id 找结论，也按 `doi:<doi>` 找（账本里用 DOI 记的论文与外部源的记录对得上；两处说法不同时 id 那处优先）。
 */
export function applyWorkTags<R extends { id: string; doi?: string | null; tags?: string[] }>(
  records: readonly R[], decisions: ReadonlyMap<string, readonly EvidenceWorkTag[]>, opts: { mode?: 'merge' | 'ledger_only' } = {},
): AppliedWorkTags<R> {
  const byWork = new Map<string, readonly EvidenceWorkTag[]>()
  for (const [k, v] of decisions) {
    const id = normalizeWorkId(k)
    if (id && !byWork.has(id)) byWork.set(id, v)
  }
  const stats: AppliedWorkTags<R>['stats'] = { works_with_decisions: 0, added: 0, removed: 0, disputed_excluded: 0, model_decided: 0 }
  const out = records.map((r) => {
    const decided = new Map<string, EvidenceWorkTag>()
    for (const key of [normalizeWorkId(r.id), r.doi ? normalizeWorkId(`doi:${r.doi}`) : null]) {
      for (const t of (key && byWork.get(key)) || []) if (!decided.has(t.tag_key)) decided.set(t.tag_key, t)
    }
    if (decided.size === 0 && opts.mode !== 'ledger_only') return r
    if (decided.size > 0) stats.works_with_decisions++
    const tags: string[] = []
    const kept = new Set<string>()
    for (const raw of r.tags ?? []) {
      const key = normalizeTag(raw)
      const d = key ? decided.get(key) : undefined
      if (key && (opts.mode === 'ledger_only' ? d?.state !== 'present' : d !== undefined && d.state !== 'present')) { stats.removed++; continue }
      tags.push(raw)
      if (key && !kept.has(key)) { kept.add(key); if (d?.decided_by === 'model') stats.model_decided++ }
    }
    for (const d of decided.values()) {
      if (d.state === 'disputed') stats.disputed_excluded++
      if (d.state !== 'present' || kept.has(d.tag_key)) continue
      tags.push(d.label)
      kept.add(d.tag_key)
      stats.added++
      if (d.decided_by === 'model') stats.model_decided++
    }
    return { ...r, tags }
  })
  const caveats: EvidenceCaveat[] = []
  if (stats.model_decided > 0) caveats.push('model_decided_tags')
  if (stats.disputed_excluded > 0) caveats.push('disputed_tags_excluded')
  return { records: out, stats, caveats }
}
