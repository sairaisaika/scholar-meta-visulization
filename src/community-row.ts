/**
 * 一条结果行的来龙去脉：几个人先后提出、认可、改口之后，生效的是哪一份数字，每个人最后的表态对它算什么。
 * 不管票怎么数、状态怎么定（community-decide.ts），也不管两份数字怎样算一致——那条规则由调用方传进来。本文件不从入口导出，接入方不要依赖。
 *
 * 生效的数字：编辑层（比例裁决那一层之上）有人提出或认可过，就固定为那一份，低一层的人之后再提换不掉；
 * 同层或更高层的人要换，得自己提交这一行并在 `note` 写理由。编辑层没人表态时，取真人还在主张的最新一份，真人都没提过才取模型的。
 */
import type { EvidenceAnnotation, EvidenceAnnotationPayload, EvidenceDirection, EvidenceRowEffectInput } from './types'
import { actorKey, later } from './latest-per-actor'
import { isPerson, text, tierRank } from './community-shared'

export interface RowFigures { effect: EvidenceRowEffectInput | null; direction: EvidenceDirection | null }
type RowPayload = Extract<EvidenceAnnotationPayload, { kind: 'row' }>
export type RowProposal = EvidenceAnnotation & { payload: RowPayload }
export interface RowRules {
  /** 比例裁决那一层的名次；名次比它小的是编辑层 */
  quorumRank: number
  /** 光点的认可（没带复录）在贡献者层算不算票：平台要求复录时不算 */
  requireReExtraction: boolean
  /** 第二份数字与第一份（生效的那份）对不对得上 */
  same: (effective: RowFigures, other: RowFigures) => boolean
}
export interface RowHistory {
  /** 每人最后一次算数的表态（被挡下的改数不在内） */
  latest: Map<string, EvidenceAnnotation>
  /** 生效的那一份 */
  content: RowProposal | null
  proposers: ReadonlySet<string>
  /** 已被编辑写明理由的改数取代的认可：不再计票 */
  superseded: ReadonlySet<EvidenceAnnotation>
  /** 光点的认可发出时，生效的是哪一份 */
  seen: ReadonlyMap<EvidenceAnnotation, RowProposal | null>
  /** 编辑层改数没写理由、被挡下的提交 */
  refused: readonly EvidenceAnnotation[]
}
interface Approval { rank: number; content: RowProposal; by: EvidenceAnnotation }

/** 这一条里写的数字：提出的那行，或评议附的复录；没有 ⇒ null */
const figures = ({ payload }: EvidenceAnnotation): RowFigures | null =>
  (payload.kind === 'row' ? payload : payload.kind === 'review' ? payload.re_extraction ?? null : null)
const isRowProposal = (a: EvidenceAnnotation): a is RowProposal => a.op === 'add' && a.payload.kind === 'row'
const newestFirst = (x: { by: EvidenceAnnotation }, y: { by: EvidenceAnnotation }) => (later(x.by, y.by) ? -1 : 1)

/** 编辑层没人核过时取哪一份：真人在前、模型在后；比例裁决那一层及以上在前；提出的人还在主张的在前；都一样取最新。 */
function freshest(proposals: readonly RowProposal[], latest: ReadonlyMap<string, EvidenceAnnotation>, { quorumRank, same }: RowRules): RowProposal | null {
  const stillClaimed = (p: RowProposal) => {
    const now = latest.get(actorKey(p.by))
    if (now === p) return true
    if (!now || now.op !== 'endorse') return false
    const own = figures(now)
    return !own || same(p.payload, own)
  }
  const order = (p: RowProposal) => (isPerson(p) ? (tierRank(p.by.tier) <= quorumRank ? 0 : 2) : 4) + (stillClaimed(p) ? 0 : 1)
  return proposals.map((p) => ({ by: p, order: order(p) })).sort((x, y) => x.order - y.order || newestFirst(x, y))[0]?.by ?? null
}

/** 按先后把一条结果行的断言走一遍（`ordered` 从早到晚、都够格表态）。 */
export function followRow(ordered: readonly EvidenceAnnotation[], rules: RowRules): RowHistory {
  const latest = new Map<string, EvidenceAnnotation>()
  const proposals: RowProposal[] = []
  const approvals = new Map<string, Approval>()
  const refused = new Map<string, EvidenceAnnotation>()
  const superseded = new Set<EvidenceAnnotation>()
  const seen = new Map<EvidenceAnnotation, RowProposal | null>()
  const editorial = (a: EvidenceAnnotation) => isPerson(a) && tierRank(a.by.tier) < rules.quorumRank
  const governing = () => [...approvals.values()].sort((x, y) => x.rank - y.rank || newestFirst(x, y))[0] ?? null
  const current = () => governing()?.content ?? freshest(proposals, latest, rules)
  const approve = (a: EvidenceAnnotation, content: RowProposal) => approvals.set(actorKey(a.by), { rank: tierRank(a.by.tier), content, by: a })

  /** 提出一份数字；编辑层改已经核过的数又没写理由 ⇒ 挡下，回 false */
  const propose = (a: RowProposal): boolean => {
    const held = governing()
    if (editorial(a) && held && tierRank(a.by.tier) <= held.rank && !rules.same(held.content.payload, a.payload)) {
      if (!text(a.note)) return false
      for (const [key, given] of approvals) {
        if (rules.same(a.payload, given.content.payload)) continue
        approvals.delete(key)
        superseded.add(latest.get(key)!)
      }
    }
    proposals.push(a)
    latest.set(actorKey(a.by), a)
    if (editorial(a)) approve(a, a)
    return true
  }
  /** 认可、反对、不确定：反对与不确定收回自己先前的认可；编辑层的认可把当时生效的那份固定下来，附的复录对不上的不算 */
  const review = (a: EvidenceAnnotation) => {
    const at = current()
    const own = figures(a)
    seen.set(a, at)
    latest.set(actorKey(a.by), a)
    if (a.op === 'endorse' && editorial(a) && at && (!own || rules.same(at.payload, own))) approve(a, at)
    else approvals.delete(actorKey(a.by))
  }
  const take = (a: EvidenceAnnotation) => {
    const key = actorKey(a.by)
    if (isRowProposal(a)) {
      if (!propose(a)) { refused.set(key, a); return }
      refused.delete(key)
    } else {
      review(a)
      // 光点一下认可不等于回应了自己先前那份不同的数字，挡下的仍记着
      if (a.op !== 'endorse' || figures(a)) refused.delete(key)
    }
    if (approvals.size > 0) return
    // 核过的人都收回了：先前被挡下的提交重新算
    const waiting = [...refused.values()].sort((x, y) => (later(x, y) ? 1 : -1))
    refused.clear()
    waiting.forEach(take)
    // 编辑先前附的复录当时对不上、现在与生效的对上了：从这时起算他核过
    const content = current()
    for (const now of latest.values()) {
      const own = now.op === 'endorse' && editorial(now) ? figures(now) : null
      if (approvals.size === 0 && content && own && rules.same(content.payload, own)) approve(now, content)
    }
  }
  ordered.forEach(take)
  return { latest, content: current(), proposers: new Set(proposals.map((p) => actorKey(p.by))), superseded, seen, refused: [...refused.values()] }
}

/** 一个人最后的表态对生效的那份算什么 */
export interface RowVerdict {
  /** 数字对不上的提出或认可：这一票算反对 */
  against: boolean
  counted: boolean
  /** 抄录冲突：`contests` 会让比例裁决那一层变成有争议，`noted` 只标记 */
  conflict: 'none' | 'noted' | 'contests'
  /** 没看过原值、独立抄出一致的数 */
  blind: boolean
}
export function weighRowStance(a: EvidenceAnnotation, { content, proposers, superseded, seen }: RowHistory, rules: RowRules): RowVerdict {
  const plain: RowVerdict = { against: false, counted: true, conflict: 'none', blind: false }
  const own = figures(a)
  const matches = !!own && !!content && rules.same(content.payload, own)
  if (a.op === 'dispute') return own && !matches && isPerson(a) ? { ...plain, conflict: 'noted' } : plain
  if (a.op !== 'add' && a.op !== 'endorse') return plain
  if (!own) {
    if (a.op === 'add') return plain
    // 光点的认可只算给发出时生效的那份数字：数字后来换了，这一票不跟着走
    const then = seen.get(a)
    const mayCount = !rules.requireReExtraction || tierRank(a.by.tier) < rules.quorumRank
    return { ...plain, counted: mayCount && !!then && !!content && rules.same(content.payload, then.payload) }
  }
  if (matches) {
    const unseen = a.op === 'endorse' && a.payload.kind === 'review' && !a.payload.peeked
    return { ...plain, blind: unseen && isPerson(a) && !proposers.has(actorKey(a.by)) }
  }
  if (superseded.has(a)) return { ...plain, counted: false }
  return { ...plain, against: true, conflict: !isPerson(a) ? 'none' : tierRank(a.by.tier) <= rules.quorumRank ? 'contests' : 'noted' }
}
