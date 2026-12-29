/**
 * 社区标注的裁决规则（纯函数、零 IO）：一批断言怎样变成每个 (作品, subject) 的结论，两次抄录算不算同一行，同一处的竞争值怎么处理，
 * 结局语境怎样对到受控概念，裁决状态怎样换成账本立场。门槛的缺省值也在这里。
 * 结果行生效的是哪一份数字在 community-row.ts，不带值的认可算给哪个值、结论指到哪一条在 community-claim.ts。
 * 不管导出文件怎么验形（community-export.ts）、怎么装成宿主端口（community-ports.ts）、怎么拉与怎么存（community-refresh.ts、community-shards.ts）。
 */
import type {
  EvidenceAnnotation, EvidenceAnnotationKind, EvidenceAnnotationPayload, EvidenceCommunityDecision, EvidenceCommunityPolicy, EvidenceCommunityState,
  EvidenceConcept, EvidenceDirection, EvidenceFacetId, EvidenceRowEffectInput, EvidenceTrustTier, EvidenceVerification, EvidenceWorkTag,
} from './types'
import { assessQuorum, DEFAULT_QUORUM_RULE } from './ledger'
import { normalizeTag } from './tags'
import type { SynthesisContext } from './synthesis'
import { actorKey, keepLatest, later } from './latest-per-actor'
import { attributeClaims, fallbackValue, proposalBehind, tagText } from './community-claim'
import { figures, followRow, rowClaims, slotText, weighRowStance, type RowClaim, type RowFigures, type RowHistory, type RowRules } from './community-row'
import { COUNTED, isPerson, text, tierRank } from './community-shared'

/** 缺省参数（平台配置随导出下发时以导出里的为准）。 */
export const DEFAULT_COMMUNITY_POLICY: EvidenceCommunityPolicy = {
  quorum: DEFAULT_QUORUM_RULE,
  row: { require_re_extraction: true, tolerance: { relative: 0.005, absolute: 0.005 } },
  min_tier: { binding: 'editor', independence: 'editor', appraisal: 'editor' },
  model_min_confidence: 0.5,
}

/** 两次抄录是不是同一行：度量与方向相等；点估计与区间在容差内（相对或绝对，取大者；相对容差按 `a` 的数算，所以差在边上时换个先后结果可以不同）；n 精确；p 比到 3 位有效数字。 */
export function matchReExtraction(
  a: { effect: EvidenceRowEffectInput | null; direction: EvidenceDirection | null } | null,
  b: { effect: EvidenceRowEffectInput | null; direction: EvidenceDirection | null } | null,
  tol: EvidenceCommunityPolicy['row']['tolerance'] = DEFAULT_COMMUNITY_POLICY.row.tolerance,
): { match: boolean; diffs: string[] } {
  const diffs: string[] = []
  if (!a || !b) return { match: false, diffs: ['missing'] }
  if ((a.direction ?? null) !== (b.direction ?? null)) diffs.push('direction')
  const x = a.effect
  const y = b.effect
  if (!x !== !y) diffs.push('effect')
  else if (x && y) {
    if (x.metric !== y.metric) diffs.push('metric')
    if ((x.higher_is_better ?? null) !== (y.higher_is_better ?? null)) diffs.push('higher_is_better')
    const near = (left: number | null | undefined, right: number | null | undefined) => {
      const [p, q] = [left ?? null, right ?? null]
      if (p === null || q === null) return p === q
      if (!Number.isFinite(p) || !Number.isFinite(q)) return false
      // 恰好等于容差算一致：小数相减有舍入误差（0.425 − 0.42 比 0.005 大一点点），上限留十亿分之一的余量
      return Math.abs(p - q) <= Math.max(Math.abs(p) * tol.relative, tol.absolute) * (1 + 1e-9)
    }
    for (const f of ['value', 'ci_low', 'ci_high'] as const) if (!near(x[f], y[f])) diffs.push(f)
    if ((x.n ?? null) !== (y.n ?? null)) diffs.push('n')
    const sig = (p: number | null) => (p === null || !Number.isFinite(p) ? null : Number(p.toPrecision(3)))
    if (sig(x.p_value) !== sig(y.p_value)) diffs.push('p_value')
  }
  return { match: diffs.length === 0, diffs }
}

/**
 * 结局语境 → 受控概念 id（按别名 / 显示名归一后比较；只认 `active` 的概念）。解析不到的分面不出现在结果里。
 * 导出时做：词表每加一条别名，历史行立即并框；标注者不被词表卡住。
 */
export function resolveConcepts(
  context: Partial<Pick<SynthesisContext, 'outcome' | 'population' | 'comparison' | 'timepoint'>>,
  concepts: readonly EvidenceConcept[],
): Partial<Record<EvidenceFacetId, string>> {
  const out: Partial<Record<EvidenceFacetId, string>> = {}
  const index = new Map<string, string>()
  for (const c of concepts) {
    if (c.status !== 'active') continue
    for (const alias of [...Object.values(c.label), ...c.aliases]) {
      const k = normalizeTag(alias)
      if (k && !index.has(`${c.facet}\u0000${k}`)) index.set(`${c.facet}\u0000${k}`, c.id)
    }
  }
  for (const facet of ['outcome', 'population', 'comparison', 'timepoint'] as const) {
    const raw = context[facet]
    const k = raw ? normalizeTag(raw) : null
    const id = k ? index.get(`${facet}\u0000${k}`) : undefined
    if (id) out[facet] = id
  }
  return out
}

/** 一个人最后的立场；`claim` 是赞成算给哪个值（只有分面与绑定有） */
type Stance = { op: 'add' | 'remove' | 'unsure'; a: EvidenceAnnotation; counted: boolean; claim: string | null }

/**
 * 一批断言 → 每个 (作品, subject) 的裁决（按作品键、subject 排序）。
 * `opts.blocklist`：这些账号的断言留档但不计（`by.id`）。
 */
export function resolveAnnotations(
  annotations: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy = DEFAULT_COMMUNITY_POLICY, opts: { blocklist?: readonly string[] } = {},
): EvidenceCommunityDecision[] {
  const blocked = new Set(opts.blocklist ?? [])
  const groups = new Map<string, EvidenceAnnotation[]>()
  for (const a of annotations) {
    if (!a || typeof a !== 'object' || !text(a.work_id) || !text(a.subject) || !a.by) continue
    if (blocked.has(a.by.id)) continue
    const key = `${a.work_id}\u0000${a.subject}`
    const g = groups.get(key) ?? []
    g.push(a)
    groups.set(key, g)
  }
  const out: EvidenceCommunityDecision[] = []
  for (const [, group] of groups) {
    const d = decideSubject(group, policy)
    if (d) out.push(d)
  }
  return out.sort((x, y) => (x.work_id < y.work_id ? -1 : x.work_id > y.work_id ? 1 : x.subject < y.subject ? -1 : x.subject > y.subject ? 1 : 0))
}

/** 裁决各段都要用的前提：这一条是哪一类、贡献者层排第几、哪些断言够格（从早到晚）、结果行按什么规则走 */
interface Standing {
  kind: EvidenceAnnotationKind
  quorumRank: number
  voices: readonly EvidenceAnnotation[]
  rowRules: RowRules
}
/** 每人最新立场；结果行另有它的来龙去脉，分面与绑定另有每条赞成算给哪个值 */
interface Latest { stances: ReadonlyMap<string, EvidenceAnnotation>; row: RowHistory | null; claims: ReadonlyMap<EvidenceAnnotation, string | null> | null }
/** 复录比对的结果；`conflict`：`noted` 只标抄录冲突，`contests` 还会让贡献者层变成有争议；`settled`：每一处对不上的都早于编辑的回应；`copies`：见 `COPIES` */
interface Compared { stances: Stance[]; reExtractors: Set<string>; copies: Copies; conflict: 'none' | 'noted' | 'contests'; settled: boolean }
/** 最高表态层的计票结果 */
interface Tally {
  /** 算数的人的立场（模型与不算票的认可不在内） */
  human: Stance[]
  support: EvidenceCommunityDecision['support']
  top: EvidenceTrustTier
  unsure: number
  value: string | null
  alternatives: EvidenceCommunityDecision['alternatives']
  addCount: number
  removeCount: number
  /** 同一个标签在这一层绑了不止一个主题 */
  rivalBindings: boolean
  /** 结论指到的那一条 */
  effective: EvidenceAnnotation | null
}
interface Verdict { state: EvidenceCommunityState; quorum: EvidenceCommunityDecision['quorum']; issues: EvidenceCommunityDecision['issues'] }

/** `reconcileRows` 收的一行 */
interface RowInput { decision: EvidenceCommunityDecision; input: Extract<EvidenceAnnotationPayload, { kind: 'row' }> }

/** 一行上算数的盲抄；`none`：生效的数字没人主张（提出的人收回了，或是模型提的）、也没人盲抄过，等于一份独立抄录都没有 */
interface Copies {
  blind: readonly RowFigures[]
  none: boolean
  /** 见 `rowClaims`：换行号的冲突逐条按它们的先后算 */
  claims: readonly RowClaim[]
  /** 见 `RowHistory.settledBy` */
  settledBy: EvidenceAnnotation | null
  /** 见 `RowHistory.refiledBy` */
  refiledBy: EvidenceAnnotation | null
}
/**
 * 每条结果行裁决背后的独立抄录与编辑的回应。`reconcileRows` 按它判能不能互相印证、换行号的冲突回应过没有。
 * 契约里没有这一项，只在同一次运行里按对象记着——裁决存过再读回来就认不出了，所以两步要接着做。
 */
const COPIES = new WeakMap<EvidenceCommunityDecision, Copies>()

/** 一个 (作品, subject) 的裁决：六段按这个顺序做——筛资格、每人最新立场、复录比对、计票、定状态、挂问题。哪一段说「不裁决」就整条不出现（null）。 */
function decideSubject(group: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy): EvidenceCommunityDecision | null {
  const standing = screenEligibility(group, policy)
  if (!standing) return null
  const { kind } = standing
  const latest = latestStances(standing)
  const compared = compareReExtractions(latest, standing)
  const { stances, reExtractors } = compared
  const tally = countVotes(stances, latest, standing)
  if (!tally) return null
  const verdict = decideState(tally, standing.quorumRank, compared, policy)
  if (!verdict) return null
  const verification = attachIssues(verdict, tally, standing, reExtractors, policy)

  const independence = group
    .filter((a): a is EvidenceAnnotation & { payload: Extract<EvidenceAnnotationPayload, { kind: 'independence' }> } =>
      a.kind === 'independence' && a.payload.kind === 'independence' && tierRank(a.by.tier) <= tierRank(policy.min_tier.independence ?? 'editor'))
    .sort((x, y) => (later(x, y) ? -1 : 1))[0]
  const reasons = [...new Set(stances
    .filter((s) => s.op === 'remove' && s.a.payload.kind === 'review' && text(s.a.payload.reason))
    .map((s) => (s.a.payload as { reason: string }).reason.trim().slice(0, 200)))].slice(0, 10)
  const first = group[0]!
  const decision: EvidenceCommunityDecision = {
    work_id: first.work_id,
    subject: first.subject,
    kind,
    state: verdict.state,
    decided_by: tally.top,
    support: tally.support,
    quorum: verdict.quorum,
    verification,
    re_extractions: reExtractors.size,
    effective_id: tally.effective?.id ?? null,
    value: tally.value,
    issues: verdict.issues,
    ...(tally.alternatives ? { alternatives: tally.alternatives } : {}),
    ...(kind === 'row' ? {
      independence: independence
        ? {
          study_id: independence.payload.study_id, dependence_id: independence.payload.dependence_id,
          independence_verified: independence.payload.independence_verified,
        }
        : null,
    } : {}),
    last_changed: group.map((a) => a.at).sort().at(-1) ?? first.at,
    reasons,
  }
  if (kind === 'row') COPIES.set(decision, compared.copies)
  return decision
}

/**
 * ① 筛资格：这一条是哪一类（看第一条提议）、哪些断言够格表态（提议按这一类的最低层级；独立性断言与认不得的动作不参与），从早到晚排好——
 * 之后几段都照这个次序走，所以结论只看时刻、不看交进来的次序。没有人提议（add / remove）⇒ null。
 */
function screenEligibility(group: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy): Standing | null {
  const ordered = [...group].sort((x, y) => (later(x, y) ? 1 : later(y, x) ? -1 : 0))
  const proposal = ordered.find((a) => a.kind !== 'review' && a.kind !== 'independence' && (a.op === 'add' || a.op === 'remove'))
  if (!proposal) return null
  const { kind } = proposal
  const minTier = policy.min_tier[kind as 'binding' | 'independence' | 'appraisal']
  const quorumRank = tierRank(policy.quorum.tier)
  const voices = ordered.filter((a) => a.kind !== 'independence' && ['add', 'remove', 'endorse', 'dispute', 'unsure'].includes(a.op)
    && (a.kind === 'review' || !minTier || tierRank(a.by.tier) <= tierRank(minTier)))
  const rowRules: RowRules = {
    quorumRank, requireReExtraction: policy.row.require_re_extraction,
    // 同一份与自己总是对得上（哪怕里面有写坏的数）
    same: (x, y) => x === y || matchReExtraction(x, y, policy.row.tolerance).match,
    // p 值也要逐位相同：比对规则只看它的 3 位有效数字
    identical: (x, y) => x === y
      || (matchReExtraction(x, y, { relative: 0, absolute: 0 }).match && (x.effect?.p_value ?? null) === (y.effect?.p_value ?? null)),
  }
  return { kind, quorumRank, voices, rowRules }
}

/** ② 每人最新立场（人与模型分开；模型只记不算）。结果行与带值的种类要顺着先后走一遍，才知道每次认可认的是什么。 */
function latestStances({ kind, voices, rowRules }: Standing): Latest {
  if (kind === 'row') {
    const row = followRow(voices, rowRules)
    return { stances: row.latest, row, claims: null }
  }
  const stances = new Map<string, EvidenceAnnotation>()
  for (const a of voices) keepLatest(stances, actorKey(a.by), a)
  return { stances, row: null, claims: kind === 'facet' || kind === 'binding' ? attributeClaims(voices) : null }
}

/** 被挡下的提交与生效的那份数字一样（只是换了结局又没写理由）：不算抄录冲突 */
const sameFigures = (a: EvidenceAnnotation, content: RowHistory['content'], rules: RowRules) =>
  a.payload?.kind === 'row' && !!content && rules.same(content.payload, a.payload)

/**
 * 提出的人已经收回，或是模型提的：最早的一份盲抄算第一份抄录，不算第二份，别人的盲抄除了与生效的数比，还要与它比——各自贴着那个没人主张的数、
 * 彼此却对不上的，后抄的算反对（编辑核过的以编辑那份为准，不另算）。会改 `stances`、`reExtractors` 与 `found`。
 */
function firstCopy(stances: Stance[], reExtractors: Set<string>, row: RowHistory, { same }: RowRules, found: Set<Compared['conflict']>): void {
  const blind = stances.filter((s) => reExtractors.has(actorKey(s.a.by))).sort((x, y) => (later(x.a, y.a) ? 1 : -1))
  const base = blind[0] ? figures(blind[0].a) : null
  if (!blind[0] || !base) return
  reExtractors.delete(actorKey(blind[0].a.by))
  for (const s of blind.slice(1)) {
    if (same(base, figures(s.a)!)) continue
    reExtractors.delete(actorKey(s.a.by))
    if (!row.verified) { s.op = 'remove'; found.add('contests') }
  }
}

/** 这处分歧早于编辑的回应 */
const answered = (a: EvidenceAnnotation, settledBy: EvidenceAnnotation | null) => !!settledBy && later(settledBy, a)

/** ③ 复录比对：每条最新立场折成 赞成 / 反对 / 不确定。结果行上数字与生效的那份对不上的变反对，并记抄录冲突；说不清算给哪个值的认可不算票。 */
function compareReExtractions({ stances: latest, row, claims }: Latest, { rowRules }: Standing): Compared {
  const reExtractors = new Set<string>()
  const refused = row ? row.refused.filter((a) => !sameFigures(a, row.content, rowRules)) : []
  const found = new Set<Compared['conflict']>(refused.length > 0 ? ['noted'] : [])
  const settledBy = row?.settledBy ?? null
  let settled = refused.every((a) => answered(a, settledBy))
  const stances: Stance[] = []
  for (const a of latest.values()) {
    const op: Stance['op'] = a.op === 'add' || a.op === 'endorse' ? 'add' : a.op === 'remove' || a.op === 'dispute' ? 'remove' : 'unsure'
    if (row) {
      const w = weighRowStance(a, row, rowRules)
      found.add(w.conflict)
      if (w.conflict !== 'none' && !answered(a, settledBy)) settled = false
      if (w.blind) reExtractors.add(actorKey(a.by))
      stances.push({ op: w.against ? 'remove' : op, a, counted: w.counted, claim: null })
    } else {
      const claim = claims?.get(a) ?? null
      stances.push({ op, a, counted: !claims || op !== 'add' || claim !== null, claim })
    }
  }
  // 说过不同的数、之后只点了认可的：票照最后的表态算，那个数还没人回应
  for (const a of row?.said.values() ?? []) {
    if (!row || !isPerson(a) || latest.get(actorKey(a.by)) === a || weighRowStance(a, row, rowRules).conflict === 'none') continue
    found.add('noted')
    if (!answered(a, settledBy)) settled = false
  }
  const blind = stances.filter((s) => reExtractors.has(actorKey(s.a.by))).map((s) => figures(s.a)!)
  const none = !!row && !row.vouched && blind.length === 0
  const copies: Copies = { blind, none, claims: row ? rowClaims(row, rowRules) : [], settledBy, refiledBy: row?.refiledBy ?? null }
  if (row && !row.vouched) firstCopy(stances, reExtractors, row, rowRules, found)
  return { stances, reExtractors, copies, settled, conflict: found.has('contests') ? 'contests' : found.has('noted') ? 'noted' : 'none' }
}

/** ④ 计票：各层赞成 / 反对各几票；只看有人明确表态的最高一层，那一层的赞成、反对、不确定各几个。没有人明确表态 ⇒ null。 */
function countVotes(stances: readonly Stance[], { row }: Latest, { kind, voices }: Standing): Tally | null {
  const human = stances.filter((s) => isPerson(s.a) && s.counted)
  const support: EvidenceCommunityDecision['support'] = {}
  for (const s of stances) {
    if (s.op === 'unsure' || !s.counted) continue
    const t = s.a.by.tier
    const cur = support[t] ?? { add: 0, remove: 0 }
    cur[s.op]++
    support[t] = cur
  }
  const voting = human.filter((s) => s.op !== 'unsure')
  if (voting.length === 0) return null
  const top = voting.map((s) => s.a.by.tier).sort((x, y) => tierRank(x) - tierRank(y))[0]!
  const atTop = human.filter((s) => s.a.by.tier === top)
  const adds = atTop.filter((s) => s.op === 'add')
  const removes = atTop.filter((s) => s.op === 'remove')
  const unsure = atTop.filter((s) => s.op === 'unsure').length
  const picked = pickValue(kind, adds, human, voices)
  if (!picked) return null
  const { value, alternatives, winnerAdds, rivalBindings } = picked
  const effective = row ? row.content : picked.effective
  return {
    human, support, top, unsure, value, alternatives, rivalBindings, effective,
    addCount: winnerAdds.length, removeCount: removes.length + (adds.length - winnerAdds.length),
  }
}

/**
 * 计票里定「值」与「结论指到哪一条」的一段。分面与绑定单选：票数最多的值胜出，其余值的票算作反对；没有人支持任何值时，分面显示提过的值
 * （从来没人提过 ⇒ null）。没有支持票就不指到任何一条。标签的写法跟着指到的那条走。
 */
function pickValue(
  kind: EvidenceAnnotationKind, adds: Stance[], human: readonly Stance[], voices: readonly EvidenceAnnotation[],
): Pick<Tally, 'value' | 'alternatives' | 'rivalBindings' | 'effective'> & { winnerAdds: Stance[] } | null {
  const behind = (winners: readonly Stance[], value: string | null) =>
    (winners.length > 0 ? proposalBehind(voices, kind, value, new Set(winners.map((s) => actorKey(s.a.by)))) : null)
  if (kind !== 'facet' && kind !== 'binding') {
    const effective = behind(adds, null)
    return { value: kind === 'tag' ? tagText(voices, effective) : null, alternatives: undefined, rivalBindings: false, effective, winnerAdds: adds }
  }
  const byClaim = new Map<string, Stance[]>()
  for (const s of adds) if (s.claim !== null) byClaim.set(s.claim, [...(byClaim.get(s.claim) ?? []), s])
  const ranked = [...byClaim.entries()].sort((x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : 1))
  const winner = ranked[0]
  const winnerAdds = winner ? winner[1] : []
  const effective = winner ? behind(winnerAdds, winner[0]) : null
  if (kind === 'binding') return { value: null, alternatives: undefined, rivalBindings: ranked.length > 1, effective, winnerAdds }
  const value = winner ? winner[0] : fallbackValue(voices, human.flatMap((s) => (s.claim === null ? [] : [{ a: s.a, claim: s.claim }])))
  if (value === null) return null
  const alternatives = ranked.length > 1 ? ranked.map(([v, ss]) => ({ value: v, votes: ss.length })) : undefined
  return { value, alternatives, rivalBindings: false, effective, winnerAdds }
}

/** ⑤ 定状态：最高表态层是贡献者层 ⇒ 按比例（`assessQuorum`）；在它之上 ⇒ 一致即定、分歧即争议（不投票）；在它之下（模型）⇒ null。抄录冲突先记一个问题。 */
function decideState(tally: Tally, quorumRank: number, { conflict, settled }: Compared, policy: EvidenceCommunityPolicy): Verdict | null {
  const { top, addCount, removeCount, unsure } = tally
  let state: EvidenceCommunityState
  let quorum: EvidenceCommunityDecision['quorum'] = null
  if (tierRank(top) === quorumRank) {
    const q = assessQuorum({ add: addCount, remove: removeCount, unsure }, policy.quorum)
    state = q.state
    quorum = q.quorum
    // 抄出来的数对不上就是实打实的分歧，绑到不同主题也一样：不管反对人数够不够计票，先 disputed（编辑层已表态的除外）
    if (conflict === 'contests' || tally.rivalBindings) state = 'disputed'
  } else if (tierRank(top) < quorumRank) {
    state = addCount > 0 && removeCount > 0 ? 'disputed' : addCount > 0 ? 'confirmed' : 'removed'
  } else {
    return null // 比贡献者还低的层（模型）不裁决
  }
  // 编辑回应过的去掉标记，历史分歧看账本；编辑之间还僵着的留着
  return { state, quorum, issues: conflict === 'none' || (settled && state !== 'disputed') ? [] : ['extraction_conflict'] }
}

/** ⑥ 挂问题（会改 `verdict` 的状态与问题清单）：行的核验档与「还要复录」，研究设计 / 行缺出处封顶 pending。回核验档（不是行 ⇒ null）。 */
function attachIssues(
  verdict: Verdict, { human, effective }: Tally, { kind, quorumRank }: Standing, reExtractors: ReadonlySet<string>, policy: EvidenceCommunityPolicy,
): EvidenceVerification | null {
  let verification: EvidenceVerification | null = null
  if (kind === 'row') {
    const editorPlus = human.some((s) => s.op === 'add' && tierRank(s.a.by.tier) < quorumRank)
    verification = editorPlus ? 'editor' : reExtractors.size > 0 ? 'double' : 'single'
    if (policy.row.require_re_extraction && verification === 'single' && (verdict.state === 'accepted' || verdict.state === 'pending')) {
      verdict.state = 'pending'
      verdict.issues.push('needs_re_extraction')
    }
  }
  const locatorMissing = effective
    ? (effective.payload.kind === 'facet' && effective.payload.facet === 'design' && !text(effective.payload.locator))
      || (effective.payload.kind === 'row' && !text(effective.payload.context?.locator))
    : false
  if (locatorMissing && (verdict.state === 'accepted' || verdict.state === 'confirmed')) { verdict.state = 'pending'; verdict.issues.push('missing_locator') }
  return verification
}

/**
 * 竞争值检查（导出时做，手上有原始行）：同一作品里语境相同、度量相同的 ≥ 2 条 accepted 行，
 * 两两都在容差内 ⇒ 互为一次独立复录（single 升 double）；只要有一对不在 ⇒ 这一组全部降 disputed 并标 `competing_value`。
 * 编辑层定的行（`confirmed`）不受低层牵连：彼此一致时保持原状态，有低层的行与它对不上就标 `extraction_conflict`，对不上的低层行才 disputed 并标 `competing_value`。
 * 一对「在容差内」＝拿哪一条当基准都在容差内（相对容差等于按两个数里绝对值较小的算）。结论不随行的先后变。
 */
export function reconcileRows(
  rows: ReadonlyArray<{ decision: EvidenceCommunityDecision; input: Extract<EvidenceAnnotationPayload, { kind: 'row' }> }>,
  policy: EvidenceCommunityPolicy = DEFAULT_COMMUNITY_POLICY,
): void {
  const slot = (r: (typeof rows)[number]) => {
    const c = r.input.context
    return [
      r.decision.work_id, ...(['outcome', 'comparison', 'population', 'timepoint', 'unit', 'analysis'] as const).map((f) => slotText(f, c[f])),
      c.kind, r.input.effect?.metric ?? '-',
    ].join('\u0000')
  }
  const settledOrWaiting = (d: EvidenceCommunityDecision) => COUNTED.includes(d.state) || (d.state === 'pending' && d.issues.includes('needs_re_extraction'))
  // 只因票数不够而待定的：拿来找冲突，不拿来互相印证（不知道是不是同一个人提的）；缺出处的不比
  const comparable = (r: (typeof rows)[number]) => r.decision.state === 'pending' && !!text(r.input.context.locator)
  const groups = new Map<string, Array<(typeof rows)[number]>>()
  for (const r of rows) {
    if (!settledOrWaiting(r.decision) && !comparable(r)) continue
    const k = slot(r)
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  // 一对要正着比、反着比都一致才算一致：`matchReExtraction` 的相对容差按第一个数算，只比一个方向时，差落在容差边上的一对谁排前面结论不同
  const side = (r: (typeof rows)[number]) => ({ effect: r.input.effect, direction: r.input.direction })
  const agree = (r: (typeof rows)[number], o: (typeof rows)[number]) =>
    matchReExtraction(side(r), side(o), policy.row.tolerance).match && matchReExtraction(side(o), side(r), policy.row.tolerance).match
  // 出处逐条看：同一行后来的一份缺出处，抹不掉先前有出处的
  // 整行到现在都没有出处的，已成立或等着复录时照比（与上面分组同一条规矩）
  const claims = claimsBySlot(rows, slot, (r, c) => text(c.payload.context.locator)
    ? [...COUNTED, 'pending', 'disputed'].includes(r.decision.state) : settledOrWaiting(r.decision) && !text(r.input.context.locator))
  for (const g of groups.values()) {
    if (g.length < 2) continue
    // 两两比：容差不传递（甲乙一致、甲丙一致，乙丙可以不一致），只与第一行比的话结论会随顺序变
    const allAgree = (list: typeof g) => list.every((r, i) => list.slice(i + 1).every((o) => agree(r, o)))
    // 互为一次独立复录：只算已成立的与等着复录的，而且各自至少有一份独立抄录；这一行的每份抄录与生效的数，同那一行的逐个都要对得上
    const withCopies = (r: (typeof rows)[number]) => [r, ...(COPIES.get(r.decision)?.blind ?? []).map((own) => ({ ...r, input: { ...r.input, ...own } }))]
    const support = (list: typeof g) => {
      const full = list.filter((r) => settledOrWaiting(r.decision) && !COPIES.get(r.decision)?.none)
      const backed = full.filter((r) => full.some((o) => o !== r && withCopies(r).every((x) => withCopies(o).every((y) => agree(x, y)))))
      backed.forEach((r) => corroborate(r.decision))
    }
    if (allAgree(g)) { support(g); continue }
    const settled = g.filter((r) => r.decision.state === 'confirmed')
    if (settled.length === 0 || !allAgree(settled)) { g.forEach((r) => flag(r.decision, 'competing_value', 'disputed')); continue }
    // 先剔出对不上编辑的低层行，剩下的再照常互相比：多一条对不上的，不改变别的行之间的结论
    const rivals = g.filter((r) => !settled.includes(r) && !settled.every((s) => agree(s, r)))
    const rest = g.filter((r) => !rivals.includes(r))
    const restAgree = allAgree(rest)
    if (restAgree) support(rest)
    for (const r of restAgree ? rivals : g.filter((x) => !settled.includes(x))) flag(r.decision, 'competing_value', 'disputed')
  }
  // 编辑核过的行：别的行号上有人对同一个位置说过不同的数、两边的编辑都还没回应 ⇒ 标出来。不看对方那行眼下生效的是哪份
  for (const s of rows) {
    if (s.decision.state !== 'confirmed') continue
    const mine = COPIES.get(s.decision)?.settledBy ?? null
    const open = (c: SlotClaim) => c.row !== s.decision && !agree(s, { ...s, input: c.payload }) && !(c.by && answered(c.by, mine))
    if (claims.get(slot(s))?.some(open)) flag(s.decision, 'extraction_conflict')
  }
}
/** 一个行号上对某个结局位置的一份说法；`by` 为 null：裁决是存过再读回来的，不知道谁何时说的，一律当没回应过 */
interface SlotClaim { row: EvidenceCommunityDecision; by: EvidenceAnnotation | null; payload: RowInput['input'] }
/** 把各行的说法按结局位置归拢；那一行自己的编辑回应过的不算：写理由重交的管整行，只是重抄的只管他抄的那个位置 */
function claimsBySlot(
  rows: readonly RowInput[], slot: (r: RowInput) => string, usable: (r: RowInput, c: Pick<SlotClaim, 'payload'>) => boolean,
): Map<string, SlotClaim[]> {
  const out = new Map<string, SlotClaim[]>()
  for (const r of rows) {
    const known = COPIES.get(r.decision)
    const { settledBy = null, refiledBy = null } = known ?? {}
    for (const c of known?.claims ?? [{ by: null, payload: r.input }]) {
      const k = slot({ ...r, input: c.payload })
      if (!usable(r, c) || (c.by && answered(c.by, k === slot(r) ? settledBy : refiledBy))) continue
      out.set(k, [...(out.get(k) ?? []), { ...c, row: r.decision }])
    }
  }
  return out
}
/** 同一处的几条都对得上：互为一次独立复录，因为「还要复录」而待定的，票够了就成立。 */
function corroborate(d: EvidenceCommunityDecision): void {
  if (d.verification === 'single') { d.verification = 'double'; d.re_extractions = Math.max(d.re_extractions, 1) }
  if (d.state !== 'pending' || !d.issues.includes('needs_re_extraction')) return
  d.issues = d.issues.filter((i) => i !== 'needs_re_extraction')
  if (d.quorum && d.quorum.ci_low !== null && d.quorum.n >= d.quorum.min_independent && d.quorum.ci_low > d.quorum.threshold) d.state = 'accepted'
}
function flag(d: EvidenceCommunityDecision, issue: EvidenceCommunityDecision['issues'][number], state = d.state): void {
  d.state = state
  if (!d.issues.includes(issue)) d.issues.push(issue)
}

/** 裁决 → 账本立场：accepted / confirmed ⇒ present；rejected / removed ⇒ absent；disputed ⇒ disputed；pending ⇒ null（账本没说）。 */
export function communityStateToWorkTagState(state: EvidenceCommunityState): EvidenceWorkTag['state'] | null {
  switch (state) {
    case 'accepted': case 'confirmed': return 'present'
    case 'rejected': case 'removed': return 'absent'
    case 'disputed': return 'disputed'
    default: return null
  }
}
