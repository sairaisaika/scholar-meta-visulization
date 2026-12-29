/**
 * 一条结果行的来龙去脉：几个人先后提出、认可、改口之后，生效的是哪一份数字，每个人最后的表态对它算什么。
 * 不管票怎么数、状态怎么定（community-decide.ts），也不管两份数字怎样算一致——那条规则由调用方传进来。本文件不从入口导出，接入方不要依赖。
 *
 * 生效的数字：编辑层（比例裁决那一层之上）有人提出或认可过，就固定为那一份，低一层的人之后再提换不掉；
 * 同层或更高层的人要换（数字、或结局这类决定它归在哪一格的语境），得自己提交这一行并在 `note` 写理由；改的人又收回，就退回他改之前那份。编辑层没人表态时，取真人还在主张的最新一份，真人都没提过才取模型的。
 */
import type { EvidenceAnnotation, EvidenceAnnotationPayload, EvidenceDirection, EvidenceRowEffectInput } from './types'
import { actorKey, later } from './latest-per-actor'
import { isPerson, text, tierRank } from './community-shared'
import { normalizeTag } from './tags'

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
  /** 两份数字是不是一个不差（容差为 0） */
  identical: (effective: RowFigures, other: RowFigures) => boolean
}
export interface RowHistory {
  /** 每人最后一次算数的表态（被挡下的改数不在内） */
  latest: Map<string, EvidenceAnnotation>
  /** 生效的那一份 */
  content: RowProposal | null
  proposers: ReadonlySet<string>
  /** 已被编辑写明理由的改数取代的认可：不再计票 */
  superseded: ReadonlySet<EvidenceAnnotation>
  /** 每条表态说的是哪一份：认可看发出时生效的那份（那时还没有人提 ⇒ null）；没写理由、当成认可收下的提交看它认可的那份；自己提的不在里面 */
  seen: ReadonlyMap<EvidenceAnnotation, RowProposal | null>
  /** 编辑层改数（或换结局）没写理由、被挡下的提交 */
  refused: readonly EvidenceAnnotation[]
}
interface Approval { rank: number; content: RowProposal; by: EvidenceAnnotation }
/** 编辑层的一次改数，与改之前在册的认可 */
interface Correction { rank: number; by: RowProposal; before: Approval[] }

/** 这一条里写的数字：提出的那行，或评议附的复录；没有 ⇒ null */
const figures = ({ payload }: EvidenceAnnotation): RowFigures | null =>
  (payload?.kind === 'row' ? payload : payload?.kind === 'review' ? payload.re_extraction ?? null : null)
const isRowProposal = (a: EvidenceAnnotation): a is RowProposal => a.op === 'add' && a.payload?.kind === 'row'
const SLOT = ['outcome', 'comparison', 'population', 'timepoint', 'unit', 'analysis', 'kind'] as const
/** 两份说的是同一个结局位置（不计大小写与空白）：给旧位置的认可，换了位置就不算 */
const sameSlot = (a: RowPayload, b: RowPayload) =>
  SLOT.every((f) => (normalizeTag(a.context?.[f]) ?? a.context?.[f] ?? null) === (normalizeTag(b.context?.[f]) ?? b.context?.[f] ?? null))
/**
 * 数字与结局位置都对得上。相对容差按第一个数算，所以谁当基准有讲究：`basis` 给生效的那份——判旧认可有没有被取代时是新的那份，
 * 与计票同一个方向；反过来比，差在容差边上的一对会从「被取代」变成「反对」。
 */
const agrees = (basis: RowProposal, other: RowProposal, { same }: RowRules) => same(basis.payload, other.payload) && sameSlot(basis.payload, other.payload)
/** 只补了原来空着的出处：数字与决定归在哪一格的语境都一个不差 */
function onlyFillsLocator(held: RowPayload, next: RowPayload, identical: RowRules['identical']): boolean {
  const untouched = SLOT.every((f) => held.context?.[f] === next.context?.[f])
  return untouched && !text(held.context?.locator) && text(next.context?.locator) && identical(held, next)
}
const newestFirst = (x: { by: EvidenceAnnotation }, y: { by: EvidenceAnnotation }) => (later(x.by, y.by) ? -1 : 1)
/** 换成新的一份之后，这份认可还留不留：认可的那份与他自己写的数都要对得上新的——计票比的就是他自己写的 */
const stands = ({ content, by }: Approval, next: RowProposal, rules: RowRules) =>
  agrees(next, content, rules) && rules.same(next.payload, figures(by) ?? content.payload)

/**
 * 改数的人收回了：退回他改之前的样子，期间改口的除外。改数之后有人认可过改成的那份、或与他同层以上的人另有认可，就不退；
 * 但那人的层级低于原先核过的人时挡不住——维护者核过的，编辑换不掉。退回来的认可若又被期间还算数的改数取代，就记到那次改数名下，等那个人也收回再说。
 */
function undoWithdrawn(
  approvals: Map<string, Approval>, replaced: Correction[], latest: ReadonlyMap<string, EvidenceAnnotation>, rules: RowRules,
): void {
  const holds = (x: { by: EvidenceAnnotation }) => latest.get(actorKey(x.by.by)) === x.by
  const blocked = ({ rank, by, before }: Correction) => {
    const best = Math.min(...before.filter(holds).map((given) => given.rank))
    return [...approvals.values()].some((x) => !before.some((given) => given.by === x.by) && x.rank <= best && (x.rank <= rank || x.content === by))
  }
  for (let i = replaced.length - 1; i >= 0; i--) {
    if (holds(replaced[i]!) || blocked(replaced[i]!)) continue
    const [gone] = replaced.splice(i, 1)
    const since = replaced.slice(i)
    for (const given of gone!.before.filter(holds)) {
      const beaten = since.find((c) => holds(c) && c.rank <= given.rank && !stands(given, c.by, rules))
      if (!beaten) approvals.set(actorKey(given.by.by), given)
      for (const c of beaten ? [beaten] : since) c.before.push(given)
    }
    i = replaced.length // 退了一次，别的可能也退得了：从头再看
  }
}

/**
 * 先前认可时附的复录当时对不上、现在与生效的对上了：从这时起算他核过。核过、后来被改数取代的不走这里，数字碰巧又接近也不算——
 * 不然改数的人收回时退不回去。
 */
function caughtUp(now: EvidenceAnnotation, content: RowProposal, seen: RowHistory['seen'], { same }: RowRules): boolean {
  const own = now.op === 'endorse' ? figures(now) : null
  const then = seen.get(now)
  return !!own && !!then && sameSlot(content.payload, then.payload) && same(content.payload, own)
}

/** 名次高的在前，同层取最新 */
const byRank = (x: Approval, y: Approval) => x.rank - y.rank || newestFirst(x, y)

/** 编辑层没人核过时取哪一份：真人在前、模型在后；比例裁决那一层及以上在前；提出的人还在主张的在前；都一样取最新。 */
function freshest(
  proposals: readonly RowProposal[], latest: ReadonlyMap<string, EvidenceAnnotation>, seen: RowHistory['seen'], { quorumRank, same }: RowRules,
): RowProposal | null {
  const stillClaimed = (p: RowProposal) => {
    const now = latest.get(actorKey(p.by))
    if (now === p) return true
    if (!now || now.op !== 'endorse') return false
    // 改口认可了：他那时看到的（附了复录就看复录的数）还是自己这一份，才算还在主张
    const then = seen.get(now)
    return !!then && sameSlot(p.payload, then.payload) && same(p.payload, figures(now) ?? then.payload)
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
  /** 编辑层历次改数（后来的在末尾）；改的人收回时照此退回去 */
  const replaced: Correction[] = []
  const seen = new Map<EvidenceAnnotation, RowProposal | null>()
  const editorial = (a: EvidenceAnnotation) => isPerson(a) && tierRank(a.by.tier) < rules.quorumRank
  /** 最说了算的那条认可；给了 `from` 就只看名次不小于它的层（同层与更低） */
  const governing = (from = 0) => [...approvals.values()].filter((x) => x.rank >= from).sort(byRank)[0] ?? null
  /** 被更高层改数取代、但本人没改口的认可：改数的人在场时不作数，仍拿来挡没写理由的改数 */
  const displaced = (from: number) => [...replaced].reverse()
    .flatMap(({ before }) => before.filter(({ by }) => latest.get(actorKey(by.by)) === by).sort(byRank)).find((x) => x.rank >= from) ?? null
  const current = () => governing()?.content ?? freshest(proposals, latest, seen, rules)
  const approve = (a: EvidenceAnnotation, content: RowProposal) => approvals.set(actorKey(a.by), { rank: tierRank(a.by.tier), content, by: a })

  /** 提出一份数字；编辑层改已经核过的数又没写理由 ⇒ 挡下，回 false */
  const propose = (a: RowProposal): boolean => {
    const rank = tierRank(a.by.tier)
    // 与同层、更低层已核过的比：更高层的人在场时也一样，免得他一收回，没写理由的数就生效
    const bare = editorial(a) && !text(a.note)
    const top = bare ? governing()?.content : null
    const held = !bare ? null : top && agrees(top, a, rules) ? top : (governing(rank) ?? displaced(rank))?.content ?? null
    if (held && !agrees(held, a, rules)) return false
    proposals.push(a)
    latest.set(actorKey(a.by), a)
    if (!editorial(a)) return true
    // 对得上又没写理由：算一次认可，生效的仍是原来那份——不然容差以内一次挪一点，数字就悄悄变了
    if (held && !onlyFillsLocator(held.payload, a.payload, rules.identical)) { seen.set(a, held); approve(a, held); return true }
    replaced.push({ rank, by: a, before: [...approvals.values()] })
    for (const [key, given] of [...approvals]) if (given.rank >= rank && !stands(given, a, rules)) approvals.delete(key)
    approve(a, a)
    return true
  }
  /** 认可、反对、不确定：反对与不确定收回自己先前的认可；编辑层的认可把当时生效的那份固定下来，附的复录对不上的不算 */
  const review = (a: EvidenceAnnotation) => {
    const at = current()
    const own = figures(a)
    // 平台要求复录时，贡献者光点的认可不算票：也就不盖掉他自己先前提的那份
    if (a.op === 'endorse' && !own && !editorial(a) && rules.requireReExtraction && latest.get(actorKey(a.by))?.op === 'add') return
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
    undoWithdrawn(approvals, replaced, latest, rules)
    if (approvals.size > 0) return
    // 没有可退的：先前被挡下的提交重新算
    const waiting = [...refused.values()].sort((x, y) => (later(x, y) ? 1 : -1))
    refused.clear(); waiting.forEach(take)
  }
  for (const a of ordered) {
    take(a)
    const content = current()
    const absent = [...latest.values()].filter((now) => editorial(now) && !approvals.has(actorKey(now.by)))
    const gone = new Set(replaced.flatMap(({ before }) => before.map((given) => given.by)))
    if (content) for (const now of absent) if (!gone.has(now) && caughtUp(now, content, seen, rules)) approve(now, content)
  }
  const superseded = new Set(replaced.flatMap(({ before }) => before.map((given) => given.by)).filter((by) => approvals.get(actorKey(by.by))?.by !== by))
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
  if (superseded.has(a)) return { ...plain, counted: false }
  if (!own && a.op === 'add') return plain
  // 说的是哪一份。还没有人提就先认可的，不知道他认的是哪个结局：不算票，带着复录也一样
  const then = isRowProposal(a) ? seen.get(a) ?? a : seen.get(a)
  if (content ? !then : !own) return { ...plain, counted: false }
  const samePlace = !!then && !!content && sameSlot(content.payload, then.payload)
  if (!own) {
    // 光点的认可只算给发出时生效的那份：数字或结局后来换了，这一票不跟着走
    const mayCount = !rules.requireReExtraction || tierRank(a.by.tier) < rules.quorumRank
    return { ...plain, counted: mayCount && samePlace && rules.same(content.payload, then.payload) }
  }
  if (matches) {
    if (!samePlace) return { ...plain, counted: false }
    const unseen = a.op === 'endorse' && a.payload.kind === 'review' && !a.payload.peeked
    return { ...plain, blind: unseen && isPerson(a) && !proposers.has(actorKey(a.by)) }
  }
  // 认可发出时对得上、后来换了结局：他认的是旧结局，不算票。当时就对不上的仍算反对，换个结局名抹不掉冲突
  if (then && then !== a && content && !samePlace && rules.same(then.payload, own!)) return { ...plain, counted: false }
  return { ...plain, against: true, conflict: !isPerson(a) ? 'none' : tierRank(a.by.tier) <= rules.quorumRank ? 'contests' : 'noted' }
}
