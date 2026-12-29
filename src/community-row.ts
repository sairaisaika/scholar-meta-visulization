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
  /** 提出生效那份的是真人、还在主张它；收回了的或模型提的，头一个独立抄出同一个数的人补的是他那一份 */
  vouched: boolean
  /** 生效那份有编辑层的人核过、还在册 */
  verified: boolean
  proposers: ReadonlySet<string>
  /** 已被后来的改数取代的认可：不再计票 */
  superseded: ReadonlySet<EvidenceAnnotation>
  /** 每条表态说的是哪一份：认可看发出时生效的那份（那时还没有人提 ⇒ null）；没写理由、当成认可收下的提交看它认可的那份；自己提的不在里面 */
  seen: ReadonlyMap<EvidenceAnnotation, RowProposal | null>
  /** 编辑层改数（或换结局）没写理由、被挡下的提交 */
  refused: readonly EvidenceAnnotation[]
  /** 编辑层最近一次带着数字、对上生效那份的表态（整行重抄一致，或自己提交并写了理由），还没收回；比它早的分歧算回应过了。没有 ⇒ null */
  settledBy: EvidenceAnnotation | null
  /** 同上，只看写了理由的提交：他重交了整行，这一行上先前说过的数（别的结局的也在内）都算回应过；之后再有人重抄，不作废 */
  refiledBy: EvidenceAnnotation | null
  /** 每人最近一次说出的数字（提交、带复录的认可或不认可）；之后只点认可不算改口，改成不确定或不带数字的反对才算收回。被挡下的不在内 */
  said: ReadonlyMap<string, EvidenceAnnotation>
  /** 说出时就与当时生效的那份对不上的数字 */
  atOdds: ReadonlySet<EvidenceAnnotation>
}
/** `origin`：这份数字最早是哪一条提出的——只补出处的提交换了内容，数字仍是原来那条提的 */
interface Approval { rank: number; content: RowProposal; by: EvidenceAnnotation; origin: RowProposal }

/** 这一条里写的数字：提出的那行，或评议附的复录；没有 ⇒ null */
export const figures = ({ payload }: EvidenceAnnotation): RowFigures | null =>
  (payload?.kind === 'row' ? payload : payload?.kind === 'review' ? payload.re_extraction ?? null : null)
const isRowProposal = (a: EvidenceAnnotation): a is RowProposal => a.op === 'add' && a.payload?.kind === 'row'
const SLOT = ['outcome', 'comparison', 'population', 'timepoint', 'unit', 'analysis', 'kind'] as const
/** 语境的一项拿来比「是不是同一个结局位置」时的写法：不计空白与大小写；单位只去空白——`mPa` 与 `MPa` 是两个单位，与合成表分格一致 */
export const slotText = (field: string, v: string | null | undefined): string | null => {
  if (typeof v !== 'string') return v ?? null
  return field === 'unit' ? v.trim().replace(/\s+/g, ' ') : normalizeTag(v) ?? v
}
/** 两份说的是同一个结局位置（不计空白；除单位外不计大小写）：给旧位置的认可，换了位置就不算 */
const sameSlot = (a: RowPayload, b: RowPayload) =>
  SLOT.every((f) => slotText(f, a.context?.[f]) === slotText(f, b.context?.[f]))
/**
 * 数字与结局位置都对得上。相对容差按第一个数算，所以谁当基准有讲究：`basis` 给生效的那份——判旧认可有没有被取代时是新的那份，
 * 与计票同一个方向；反过来比，差在容差边上的一对会从「被取代」变成「反对」。
 */
const agrees = (basis: RowProposal, other: RowProposal, { same }: RowRules) => same(basis.payload, other.payload) && sameSlot(basis.payload, other.payload)
/** 这条表态带的数字与 `held` 对不上 */
function differs(held: RowProposal | null, a: EvidenceAnnotation, { same }: RowRules): boolean {
  const own = figures(a)
  return !!held && !!own && !same(held.payload, own)
}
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
 * `y` 认的那份取代了 `x`：那份比 `x` 认的那份提得晚，两者对不上，`y` 的层级又不低于 `x`。认可改成的那份的人与改数的人一样算——
 * 改数的人收回了，还有人认着，就仍取代着；都收回了，自然退回改之前的样子，与谁先收回无关。
 * 比的是数字何时提的，不是何时认可的：再认可一次旧的数、给它补上出处，都不等于写理由改回去。
 */
const overrides = (y: Approval, x: Approval, rules: RowRules) => y.rank <= x.rank && later(y.origin, x.origin) && !stands(x, y.content, rules)
/** 只看名次不小于 `from` 的层（同层与更低）时，还在册、没被取代的认可，最说了算的在前 */
function standing(approvals: ReadonlyMap<string, Approval>, rules: RowRules, from = 0): Approval[] {
  const all = [...approvals.values()].filter((x) => x.rank >= from)
  return all.filter((x) => !all.some((y) => overrides(y, x, rules))).sort(byRank)
}

/** 先前认可时附的复录当时对不上、现在与生效的对上了：算他核过生效的这份。 */
function caughtUp(now: EvidenceAnnotation, content: RowProposal, seen: RowHistory['seen'], { same }: RowRules): boolean {
  const own = now.op === 'endorse' ? figures(now) : null
  const then = seen.get(now)
  return !!own && !!then && sameSlot(content.payload, then.payload) && same(content.payload, own)
}

/** 编辑层带着数字的一次表态；`said`：说的是哪一份（结局位置照它） */
interface Answer { by: EvidenceAnnotation; said: RowProposal }
/**
 * 这次表态能不能了结在它之前的抄录冲突：重抄要对上当时生效的那份（`before`）。自己提交的要写理由；没写的，数字没有因此换掉（`after` 仍是那份，
 * 或一个不差）才算重抄一致——在容差以内换一点，可能正好与别人的数拉开，那是他自己造成的冲突。
 * 没带数字的认可不算，也不冲掉他先前那次（⇒ undefined）；别的都不能了结，先前那次也作废（⇒ null）。
 */
function answerOf(a: EvidenceAnnotation, before: RowProposal | null, after: RowProposal | null, rules: RowRules): Answer | null | undefined {
  const own = figures(a)
  if (a.op === 'endorse' && !own) return undefined
  if (!isPerson(a) || tierRank(a.by.tier) >= rules.quorumRank) return null
  if (isRowProposal(a)) {
    const same = !!before && agrees(before, a, rules) && (after === before || rules.identical(before.payload, a.payload))
    return text(a.note) || same ? { by: a, said: a } : null
  }
  return a.op === 'endorse' && own && before && rules.same(before.payload, own) ? { by: a, said: before } : null
}
/** 记下新的一份；null ⇒ 作废，undefined ⇒ 照旧 */
function remember<T>(kept: Map<string, T>, key: string, next: T | null | undefined): void {
  if (next) kept.set(key, next)
  else if (next === null) kept.delete(key)
}
/** 一个人的回应：最近一次；最近一次写了理由的提交 */
interface Answers { last: Answer; refiled: Answer | null }
/** 记下这个人的回应。之后只是重抄的，先前写理由的那次留着；收回（null）则两样都作废 */
function rememberAnswer(kept: Map<string, Answers>, key: string, next: Answer | null | undefined): void {
  const reasoned = !!next && isRowProposal(next.by) && !!text(next.by.note)
  remember(kept, key, next && { last: next, refiled: reasoned ? next : kept.get(key)?.refiled ?? null })
}
/** 对着最后生效的那份仍然对得上的回应里，最近的一次 */
function lastAnswer(answers: ReadonlyMap<string, Answers>, which: keyof Answers, content: RowProposal | null, { same }: RowRules): EvidenceAnnotation | null {
  const holds = (x: Answer | null): x is Answer => !!x && !!content && sameSlot(content.payload, x.said.payload) && same(content.payload, figures(x.by)!)
  return [...answers.values()].map((x) => x[which]).filter(holds).sort(newestFirst)[0]?.by ?? null
}
const lastAnswers = (answers: ReadonlyMap<string, Answers>, content: RowProposal | null, rules: RowRules) =>
  ({ settledBy: lastAnswer(answers, 'last', content, rules), refiledBy: lastAnswer(answers, 'refiled', content, rules) })

/** 名次高的在前，同层取数字提得最晚的 */
const byRank = (x: Approval, y: Approval) =>
  x.rank - y.rank || (x.origin === y.origin ? newestFirst({ by: x.content }, { by: y.content }) : newestFirst({ by: x.origin }, { by: y.origin }))

/** 提出 `p` 的人还在主张它没有 */
function stillClaimed(p: RowProposal, latest: ReadonlyMap<string, EvidenceAnnotation>, seen: RowHistory['seen'], { same }: RowRules): boolean {
  const now = latest.get(actorKey(p.by))
  if (now === p) return true
  if (!now || now.op !== 'endorse') return false
  // 改口认可了：他那时看到的（附了复录就看复录的数）还是自己这一份，才算还在主张
  const then = seen.get(now)
  return !!then && sameSlot(p.payload, then.payload) && same(p.payload, figures(now) ?? then.payload)
}

/** 编辑层没人核过时取哪一份：真人在前、模型在后；比例裁决那一层及以上在前；提出的人还在主张的在前；都一样取最新。 */
function freshest(
  proposals: readonly RowProposal[], latest: ReadonlyMap<string, EvidenceAnnotation>, seen: RowHistory['seen'], rules: RowRules,
): RowProposal | null {
  const order = (p: RowProposal) => (isPerson(p) ? (tierRank(p.by.tier) <= rules.quorumRank ? 0 : 2) : 4) + (stillClaimed(p, latest, seen, rules) ? 0 : 1)
  return proposals.map((p) => ({ by: p, order: order(p) })).sort((x, y) => x.order - y.order || newestFirst(x, y))[0]?.by ?? null
}

/** 按先后把一条结果行的断言走一遍（`ordered` 从早到晚、都够格表态）。 */
export function followRow(ordered: readonly EvidenceAnnotation[], rules: RowRules): RowHistory {
  const latest = new Map<string, EvidenceAnnotation>()
  const proposals: RowProposal[] = []
  const approvals = new Map<string, Approval>()
  const refused = new Map<string, EvidenceAnnotation>()
  const seen = new Map<EvidenceAnnotation, RowProposal | null>()
  const answers = new Map<string, Answers>()
  const [said, atOdds] = [new Map<string, EvidenceAnnotation>(), new Set<EvidenceAnnotation>()]
  const editorial = (a: EvidenceAnnotation) => isPerson(a) && tierRank(a.by.tier) < rules.quorumRank
  const governing = (from = 0) => standing(approvals, rules, from)[0] ?? null
  const current = () => governing()?.content ?? freshest(proposals, latest, seen, rules)
  const origins = new Map<RowProposal, RowProposal>()
  const originOf = (p: RowProposal) => origins.get(p) ?? p
  const approve = (a: EvidenceAnnotation, content: RowProposal) =>
    approvals.set(actorKey(a.by), { rank: tierRank(a.by.tier), content, by: a, origin: originOf(content) })

  /** 提出一份数字；编辑层改已经核过的数又没写理由 ⇒ 挡下，回 false */
  const propose = (a: RowProposal): boolean => {
    const rank = tierRank(a.by.tier)
    // 与同层、更低层已核过的比：更高层的人在场时也一样，免得他一收回，没写理由的数就生效
    const bare = editorial(a) && !text(a.note)
    const top = bare ? governing()?.content : null
    const held = !bare ? null : top && agrees(top, a, rules) ? top : governing(rank)?.content ?? null
    if (held && !agrees(held, a, rules)) return false
    proposals.push(a)
    latest.set(actorKey(a.by), a)
    if (!editorial(a)) return true
    // 对得上又没写理由：算一次认可，生效的仍是原来那份——不然容差以内一次挪一点，数字就悄悄变了
    if (held && !onlyFillsLocator(held.payload, a.payload, rules.identical)) { seen.set(a, held); approve(a, held); return true }
    if (held) origins.set(a, originOf(held))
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
  /** `again`：先前被挡下、现在重新算的——它提交时就没写理由，之后才来的数补不了 */
  const take = (a: EvidenceAnnotation, again = false) => {
    const [key, before] = [actorKey(a.by), current()]
    if (isRowProposal(a)) {
      if (!propose(a)) { refused.set(key, a); return }
      refused.delete(key)
    } else {
      review(a)
      // 光点一下认可不等于回应了自己先前那份不同的数字，挡下的仍记着
      if (a.op !== 'endorse' || figures(a)) refused.delete(key)
    }
    remember(said, key, figures(a) ? a : a.op === 'endorse' ? undefined : null)
    rememberAnswer(answers, key, again ? null : answerOf(a, before, current(), rules))
    if (differs(current(), a, rules)) atOdds.add(a)
    if (approvals.size > 0) return
    // 核过的人都收回了：先前被挡下的提交重新算
    const waiting = [...refused.values()].sort((x, y) => (later(x, y) ? 1 : -1))
    refused.clear(); waiting.forEach((w) => take(w, true))
  }
  for (const a of ordered) {
    take(a)
    const content = current()
    const absent = [...latest.values()].filter((now) => editorial(now) && !approvals.has(actorKey(now.by)))
    if (content) for (const now of absent) if (caughtUp(now, content, seen, rules)) approve(now, content)
  }
  const content = current()
  const inForce = new Set(standing(approvals, rules))
  // 认的正是生效那份的照样计票：更高层维持着旧的数时，低一层的改数没有生效
  const stale = (x: Approval) => !inForce.has(x) && !(content && x.origin === originOf(content))
  const superseded = new Set([...approvals.values()].filter(stale).map((x) => x.by))
  const vouched = !!content && isPerson(content) && stillClaimed(content, latest, seen, rules)
  return {
    latest, content, vouched, verified: governing() !== null, proposers: new Set(proposals.map((p) => actorKey(p.by))), superseded, seen,
    refused: [...refused.values()], said, atOdds, ...lastAnswers(answers, content, rules),
  }
}

/** 真人对某个结局位置说出的一份数字（语境加数字），`by` 是说出它的那条断言 */
export interface RowClaim { by: EvidenceAnnotation; payload: RowPayload }
/**
 * 这一行里还站得住的说法：每个真人说出、没收回的数字（被挡下的也算），各按他说的那个结局位置；生效的那份另有真人光点认可着的，也算，按点认可的那一刻。
 * 提出的人收回了、或只有模型提过，又没有真人认可的数，没人主张，不在内。
 */
export function rowClaims({ said, refused, seen, latest, content }: RowHistory, rules: RowRules): RowClaim[] {
  const out: RowClaim[] = []
  for (const by of [...said.values(), ...refused].filter(isPerson)) {
    // 表态时这一行还没人提交过：不知道他对着哪个位置，按生效的那份算
    const base = isRowProposal(by) ? by.payload : (seen.get(by) ?? content)?.payload
    if (base) out.push({ by, payload: { ...base, ...figures(by) } })
  }
  // 他认的是点认可时生效的那份：之后换成容差内的另一份，不替他改口
  for (const by of latest.values()) {
    const then = isPerson(by) && by.op === 'endorse' && !figures(by) ? seen.get(by) : null
    if (content && then && agrees(content, then, rules)) out.push({ by, payload: then.payload })
  }
  return out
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
export function weighRowStance(a: EvidenceAnnotation, { content, proposers, superseded, seen, atOdds }: RowHistory, rules: RowRules): RowVerdict {
  const plain: RowVerdict = { against: false, counted: true, conflict: 'none', blind: false }
  const own = figures(a)
  const matches = !!own && !!content && rules.same(content.payload, own)
  if (a.op === 'dispute') {
    const at = seen.get(a)
    // 换了结局：他抄的数当时对得上旧的，或正好等于新的，两边都不替他投
    if (own && at && content && !sameSlot(content.payload, at.payload) && (matches || rules.same(at.payload, own))) return { ...plain, counted: false }
    return own && !matches && isPerson(a) ? { ...plain, conflict: 'noted' } : plain
  }
  if (a.op !== 'add' && a.op !== 'endorse') return plain
  // 已被别人的改数取代：票不算。说出时就与当时生效的那份对不上的（更高层改过之后又提交旧的数），仍是没解决的分歧
  if (superseded.has(a)) return { ...plain, counted: false, conflict: own && !matches && isPerson(a) && atOdds.has(a) ? 'noted' : 'none' }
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
