/**
 * 社区标注的裁决规则（纯函数、零 IO）：一批断言怎样变成每个 (作品, subject) 的结论，两次抄录算不算同一行，同一处的竞争值怎么处理，
 * 结局语境怎样对到受控概念，裁决状态怎样换成账本立场。门槛的缺省值也在这里。
 * 不管导出文件怎么验形（community-export.ts）、怎么装成宿主端口（community-ports.ts）、怎么拉与怎么存（community-refresh.ts、community-shards.ts）。
 */
import type {
  EvidenceAnnotation, EvidenceAnnotationKind, EvidenceAnnotationPayload, EvidenceCommunityDecision, EvidenceCommunityPolicy, EvidenceCommunityState,
  EvidenceConcept, EvidenceDirection, EvidenceFacetId, EvidenceRowEffectInput, EvidenceTrustTier, EvidenceVerification, EvidenceWorkTag,
} from './types'
import { EVIDENCE_TRUST_TIERS } from './types'
import { assessQuorum, DEFAULT_QUORUM_RULE } from './ledger'
import { normalizeTag } from './tags'
import type { SynthesisContext } from './synthesis'
import { actorKey, keepLatest, later } from './latest-per-actor'
import { COUNTED, text } from './community-shared'

/** 缺省参数（平台配置随导出下发时以导出里的为准）。 */
export const DEFAULT_COMMUNITY_POLICY: EvidenceCommunityPolicy = {
  quorum: DEFAULT_QUORUM_RULE,
  row: { require_re_extraction: true, tolerance: { relative: 0.005, absolute: 0.005 } },
  min_tier: { binding: 'editor', independence: 'editor', appraisal: 'editor' },
  model_min_confidence: 0.5,
}

const tierRank = (t: EvidenceTrustTier) => { const i = EVIDENCE_TRUST_TIERS.indexOf(t); return i < 0 ? EVIDENCE_TRUST_TIERS.length : i }
const isPerson = (a: EvidenceAnnotation) => a.by.kind === 'person'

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
    const near = (p: number | null, q: number | null) => {
      if (p === null || q === null) return p === q
      if (!Number.isFinite(p) || !Number.isFinite(q)) return false
      return Math.abs(p - q) <= Math.max(Math.abs(p) * tol.relative, tol.absolute)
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

type Stance = { op: 'add' | 'remove' | 'unsure'; a: EvidenceAnnotation; counted: boolean; conflict: boolean }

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

/** 裁决各段都要用的前提：这一条是哪一类、谁有资格表态、贡献者层排第几、谁提出的（行还要它的内容） */
interface Standing {
  kind: EvidenceAnnotationKind
  eligible: (a: EvidenceAnnotation) => boolean
  quorumRank: number
  proposer: EvidenceAnnotation | null
  rowPayload: Extract<EvidenceAnnotationPayload, { kind: 'row' }> | null
}
/** 最高表态层的计票结果 */
interface Tally {
  /** 算数的人的立场（模型与不算票的认可不在内） */
  human: Stance[]
  support: EvidenceCommunityDecision['support']
  top: EvidenceTrustTier
  unsure: number
  value: string | null
  alternatives: EvidenceCommunityDecision['alternatives']
  winnerAdds: Stance[]
  addCount: number
  removeCount: number
}
interface Verdict { state: EvidenceCommunityState; quorum: EvidenceCommunityDecision['quorum']; issues: EvidenceCommunityDecision['issues'] }

/** 一个 (作品, subject) 的裁决：六段按这个顺序做——筛资格、每人最新立场、复录比对、计票、定状态、挂问题。哪一段说「不裁决」就整条不出现（null）。 */
function decideSubject(group: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy): EvidenceCommunityDecision | null {
  const standing = screenEligibility(group, policy)
  if (!standing) return null
  const { kind } = standing
  const latest = latestStances(group, standing)
  const { stances, reExtractors, conflicts } = compareReExtractions(latest, standing, policy)
  const tally = countVotes(stances, kind)
  if (!tally) return null
  const verdict = decideState(tally, standing.quorumRank, conflicts, policy)
  if (!verdict) return null
  const { verification, effective } = attachIssues(verdict, tally, standing, reExtractors, policy)

  const independence = group
    .filter((a): a is EvidenceAnnotation & { payload: Extract<EvidenceAnnotationPayload, { kind: 'independence' }> } =>
      a.kind === 'independence' && a.payload.kind === 'independence' && tierRank(a.by.tier) <= tierRank(policy.min_tier.independence ?? 'editor'))
    .sort((x, y) => (later(x, y) ? -1 : 1))[0]
  const reasons = [...new Set(stances
    .filter((s) => s.op === 'remove' && s.a.payload.kind === 'review' && text(s.a.payload.reason))
    .map((s) => (s.a.payload as { reason: string }).reason.trim().slice(0, 200)))].slice(0, 10)
  const first = group[0]!
  return {
    work_id: first.work_id,
    subject: first.subject,
    kind,
    state: verdict.state,
    decided_by: tally.top,
    support: tally.support,
    quorum: verdict.quorum,
    verification,
    re_extractions: reExtractors.size,
    effective_id: effective?.id ?? null,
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
}

/** ① 筛资格：这一条是哪一类（看第一条提议）、谁够格表态（按这一类的最低层级）、谁提出的。没有人提议（add / remove）⇒ null。 */
function screenEligibility(group: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy): Standing | null {
  const proposals = group.filter((a) => a.kind !== 'review' && a.kind !== 'independence' && (a.op === 'add' || a.op === 'remove'))
  if (proposals.length === 0) return null
  const kind: EvidenceAnnotationKind = proposals[0]!.kind
  const minTier = policy.min_tier[kind as 'binding' | 'independence' | 'appraisal']
  const eligible = (a: EvidenceAnnotation) => !minTier || tierRank(a.by.tier) <= tierRank(minTier)
  const quorumRank = tierRank(policy.quorum.tier)
  // 行：提出它的那条（最新 add）决定它的内容；认可必须复录这整行
  const proposer = proposals.filter((a) => a.op === 'add' && eligible(a)).sort((x, y) => (later(x, y) ? -1 : 1))[0] ?? null
  const rowPayload = proposer && proposer.payload.kind === 'row' ? proposer.payload : null
  return { kind, eligible, quorumRank, proposer, rowPayload }
}

/** ② 每人最新立场（人与模型分开；模型只记不算）：独立性断言、认不得的动作、不够格的提议不参与。 */
function latestStances(group: readonly EvidenceAnnotation[], { eligible }: Standing): Map<string, EvidenceAnnotation> {
  const latest = new Map<string, EvidenceAnnotation>()
  for (const a of group) {
    if (a.kind === 'independence') continue
    if (!['add', 'remove', 'endorse', 'dispute', 'unsure'].includes(a.op)) continue
    if (a.kind !== 'review' && !eligible(a)) continue
    keepLatest(latest, actorKey(a.by), a)
  }
  return latest
}

/** ③ 复录比对：每条最新立场折成 赞成 / 反对 / 不确定；对行的「认可」带了复录就比，对不上变反对并记一次冲突，没带的贡献者层认可不算票。 */
function compareReExtractions(
  latest: ReadonlyMap<string, EvidenceAnnotation>, { kind, quorumRank, proposer, rowPayload }: Standing, policy: EvidenceCommunityPolicy,
): { stances: Stance[]; reExtractors: Set<string>; conflicts: number } {
  const reExtractors = new Set<string>()
  let conflicts = 0
  const stances: Stance[] = []
  for (const a of latest.values()) {
    let op: Stance['op'] = a.op === 'add' || a.op === 'endorse' ? 'add' : a.op === 'remove' || a.op === 'dispute' ? 'remove' : 'unsure'
    let counted = true
    let conflict = false
    if (kind === 'row' && a.op === 'endorse') {
      const p = a.payload.kind === 'review' ? a.payload : null
      const editorPlus = tierRank(a.by.tier) < quorumRank
      if (p?.re_extraction) {
        const m = matchReExtraction({ effect: rowPayload?.effect ?? null, direction: rowPayload?.direction ?? null }, p.re_extraction, policy.row.tolerance)
        if (!m.match) { op = 'remove'; conflict = true; conflicts++ }
        else if (!p.peeked && proposer && actorKey(a.by) !== actorKey(proposer.by)) reExtractors.add(actorKey(a.by))
      } else if (!editorPlus && policy.row.require_re_extraction) {
        counted = false // 贡献者层对数字的「认可」必须带复录，否则不算票
      }
    }
    stances.push({ op, a, counted, conflict })
  }
  return { stances, reExtractors, conflicts }
}

/** ④ 计票：各层赞成 / 反对各几票；只看有人明确表态的最高一层，那一层的赞成、反对、不确定各几个。没有人明确表态 ⇒ null。 */
function countVotes(stances: readonly Stance[], kind: EvidenceAnnotationKind): Tally | null {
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
  const picked = pickValue(kind, adds, atTop)
  if (!picked) return null
  const { value, alternatives, winnerAdds } = picked
  const addCount = winnerAdds.length
  const removeCount = removes.length + (adds.length - winnerAdds.length)
  return { human, support, top, unsure, value, alternatives, winnerAdds, addCount, removeCount }
}

/** 计票里定「值」的一段。分面单选：票数最多的值胜出，其余值的票算作反对（没有人带值 ⇒ null）；标签取第一条赞成（没有就取这一层第一条）的标签。 */
function pickValue(
  kind: EvidenceAnnotationKind, adds: Stance[], atTop: readonly Stance[],
): { value: string | null; alternatives: EvidenceCommunityDecision['alternatives']; winnerAdds: Stance[] } | null {
  // 分面单选：票数最多的值胜出；其余值的票算作反对
  let value: string | null = null
  let alternatives: EvidenceCommunityDecision['alternatives']
  let winnerAdds = adds
  if (kind === 'facet') {
    const tally = new Map<string, Stance[]>()
    const endorsements: Stance[] = []
    for (const s of adds) {
      const v = s.a.payload.kind === 'facet' ? s.a.payload.value : null
      if (!v) { endorsements.push(s); continue } // 「认可」不带值：算给当前胜出的值
      tally.set(v, [...(tally.get(v) ?? []), s])
    }
    const ranked = [...tally.entries()].sort((x, y) => y[1].length - x[1].length || (x[0] < y[0] ? -1 : 1))
    if (ranked.length === 0) return null
    value = ranked[0]![0]
    winnerAdds = [...ranked[0]![1], ...endorsements]
    if (ranked.length > 1) alternatives = ranked.map(([v, ss], i) => ({ value: v, votes: ss.length + (i === 0 ? endorsements.length : 0) }))
  } else if (kind === 'tag') {
    const p = (adds[0] ?? atTop[0])!.a.payload
    value = p.kind === 'tag' ? p.tag : null
  }
  return { value, alternatives, winnerAdds }
}

/** ⑤ 定状态：最高表态层是贡献者层 ⇒ 按比例（`assessQuorum`）；在它之上 ⇒ 一致即定、分歧即争议（不投票）；在它之下（模型）⇒ null。复录对不上先记一个问题。 */
function decideState(tally: Tally, quorumRank: number, conflicts: number, policy: EvidenceCommunityPolicy): Verdict | null {
  const { top, addCount, removeCount, unsure } = tally
  let state: EvidenceCommunityState
  let quorum: EvidenceCommunityDecision['quorum'] = null
  const issues: EvidenceCommunityDecision['issues'] = []
  if (tierRank(top) === quorumRank) {
    const q = assessQuorum({ add: addCount, remove: removeCount, unsure }, policy.quorum)
    state = q.state
    quorum = q.quorum
  } else if (tierRank(top) < quorumRank) {
    state = addCount > 0 && removeCount > 0 ? 'disputed' : addCount > 0 ? 'confirmed' : 'removed'
  } else {
    return null // 比贡献者还低的层（模型）不裁决
  }
  if (conflicts > 0) {
    issues.push('extraction_conflict')
    // 复录对不上就是实打实的分歧：不管反对人数够不够计票，这一行先 disputed（编辑层已表态的除外）
    if (tierRank(top) === quorumRank) state = 'disputed'
  }
  return { state, quorum, issues }
}

/** ⑥ 挂问题（会改 `verdict` 的状态与问题清单）：行的核验档与「还要复录」，生效的是哪一条，研究设计 / 行缺出处封顶 pending。 */
function attachIssues(
  verdict: Verdict, { human, winnerAdds }: Tally, { kind, quorumRank, proposer }: Standing, reExtractors: ReadonlySet<string>, policy: EvidenceCommunityPolicy,
): { verification: EvidenceVerification | null; effective: EvidenceAnnotation | null } {
  // 行：核验档与复录要求；研究设计 / 行缺出处封顶 pending
  let verification: EvidenceVerification | null = null
  if (kind === 'row') {
    const editorPlus = human.some((s) => s.op === 'add' && tierRank(s.a.by.tier) < quorumRank)
    verification = editorPlus ? 'editor' : reExtractors.size > 0 ? 'double' : 'single'
    if (policy.row.require_re_extraction && verification === 'single' && (verdict.state === 'accepted' || verdict.state === 'pending')) {
      verdict.state = 'pending'
      verdict.issues.push('needs_re_extraction')
    }
  }
  // 生效的那条：行是提出它的；分面是胜出值最新的带值断言（认可不带值）；标签是最新的 add
  const effective = (kind === 'row' ? proposer
    : winnerAdds.filter((s) => (kind === 'facet' ? s.a.payload.kind === 'facet' : true)).sort((x, y) => (later(x.a, y.a) ? -1 : 1))[0]?.a) ?? null
  const locatorMissing = effective
    ? (effective.payload.kind === 'facet' && effective.payload.facet === 'design' && !text(effective.payload.locator))
      || (effective.payload.kind === 'row' && !text(effective.payload.context?.locator))
    : false
  if (locatorMissing && (verdict.state === 'accepted' || verdict.state === 'confirmed')) { verdict.state = 'pending'; verdict.issues.push('missing_locator') }
  return { verification, effective }
}

/**
 * 竞争值检查（导出时做，手上有原始行）：同一作品里语境相同、度量相同的 ≥ 2 条 accepted 行，
 * 两两都在容差内 ⇒ 互为一次独立复录（single 升 double）；只要有一对不在 ⇒ 这一组全部降 disputed 并标 `competing_value`。
 * 一对「在容差内」＝拿哪一条当基准都在容差内（相对容差等于按两个数里绝对值较小的算）。结论不随行的先后变。
 */
export function reconcileRows(
  rows: ReadonlyArray<{ decision: EvidenceCommunityDecision; input: Extract<EvidenceAnnotationPayload, { kind: 'row' }> }>,
  policy: EvidenceCommunityPolicy = DEFAULT_COMMUNITY_POLICY,
): void {
  const slot = (r: (typeof rows)[number]) => {
    const c = r.input.context
    return [
      r.decision.work_id, ...[c.outcome, c.comparison, c.population, c.timepoint, c.unit, c.analysis].map((x) => normalizeTag(x) ?? x),
      c.kind, r.input.effect?.metric ?? '-',
    ].join('\u0000')
  }
  const groups = new Map<string, Array<(typeof rows)[number]>>()
  for (const r of rows) {
    if (!COUNTED.includes(r.decision.state) && !(r.decision.state === 'pending' && r.decision.issues.includes('needs_re_extraction'))) continue
    const k = slot(r)
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue
    // 两两比：容差不传递（甲乙一致、甲丙一致，乙丙可以不一致），只与第一行比的话结论会随顺序变
    // 一对要正着比、反着比都一致才算一致：`matchReExtraction` 的相对容差按第一个数算，只比一个方向时，差落在容差边上的一对谁排前面结论不同
    const side = (r: (typeof rows)[number]) => ({ effect: r.input.effect, direction: r.input.direction })
    const agree = (r: (typeof rows)[number], o: (typeof rows)[number]) =>
      matchReExtraction(side(r), side(o), policy.row.tolerance).match && matchReExtraction(side(o), side(r), policy.row.tolerance).match
    const allMatch = g.every((r, i) => g.slice(i + 1).every((o) => agree(r, o)))
    for (const r of g) {
      const d = r.decision
      if (allMatch) {
        if (d.verification === 'single') { d.verification = 'double'; d.re_extractions = Math.max(d.re_extractions, 1) }
        if (d.state === 'pending' && d.issues.includes('needs_re_extraction')) {
          d.issues = d.issues.filter((i) => i !== 'needs_re_extraction')
          if (d.quorum && d.quorum.ci_low !== null && d.quorum.n >= d.quorum.min_independent && d.quorum.ci_low > d.quorum.threshold) d.state = 'accepted'
        }
      } else {
        d.state = 'disputed'
        if (!d.issues.includes('competing_value')) d.issues.push('competing_value')
      }
    }
  }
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
