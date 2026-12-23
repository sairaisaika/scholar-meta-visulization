/**
 * 社区标注——公开平台的裁决、导出读取与宿主端口（纯函数、零 IO；主入口导出）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 任何人都可以给公开论文打标签（L0）、说它是什么研究（L1 分面）、从原文抄一行数字（L2 结果行），也可以给别人的标注投
 * 「认可 / 不认可 / 不确定」。这里只定**规则与形状**；账号、存储（GitHub 仓库）、入库 Action、页面都在标注平台自己的仓里。
 *
 * 【裁决】`resolveAnnotations`，每个 (作品, subject) 独立裁决，与标签账本同一套层级规则（`resolveWorkTags`）再加一条：
 *   1. 每个断言者只算最新立场；模型断言只记不算（公开社区里没有可信的置信门槛）；
 *   2. 从最高层往下找第一个有人表态的层级：编辑 / 维护者层一致 ⇒ confirmed / removed，分歧 ⇒ disputed（不投票）；
 *   3. 只有贡献者层有立场时按**比例**裁决（`assessQuorum`：Wilson 区间整体高于 / 低于门槛；反对人数不够只算「挑战」）；
 *   4. 结果行是**整行原子**：认可必须带整行盲复录，在容差内一致才算一票（`matchReExtraction`），不一致自动变成不认可；
 *      行要 accepted 还得有第二个人独立复录一致（或编辑层提出 / 认可），否则停在 pending；同一处两个不同的数值 ⇒ 都 disputed；
 *   5. 没写原文出处的研究设计 / 数字最多到 pending。
 * 【导出】平台按 `EvidenceCommunityExport` 的形状发一份静态文件；宿主用 `readCommunityExport` 验形（坏条目逐条报、不抛），
 *   再用 `createCommunityPorts` 装成现成的端口交给 `createEvidenceService`——宿主不写解析代码，引擎不拉文件、不认识任何平台。
 */
import type {
  EvidenceAnnotation, EvidenceAnnotationKind, EvidenceAnnotationPayload, EvidenceCommunityDecision, EvidenceCommunityExport, EvidenceCommunityExportIssue,
  EvidenceCommunityExportManifest, EvidenceCommunityPolicy, EvidenceCommunityState, EvidenceCommunityWork, EvidenceConcept, EvidenceFacetId,
  EvidenceRowEffectInput, EvidenceTagBinding, EvidenceTrustTier, EvidenceVerification, EvidenceWorkCard, EvidenceWorkTag, EvidenceDirection,
} from './types'
import {
  EVIDENCE_COMMUNITY_STATES, EVIDENCE_CONTRACT_VERSION, EVIDENCE_FACET_IDS, EVIDENCE_TRUST_TIERS, EVIDENCE_WORK_TAG_STATES, EVIDENCE_TAG_BINDING_KINDS,
} from './types'
import { assessQuorum, DEFAULT_QUORUM_RULE } from './ledger'
import { normalizeTag } from './tags'
import { normalizeWorkId } from './tagging'
import { intakeOutcomeRows, type SynthesisContext } from './synthesis'
import { workRefOfKey } from './workref'
import type { OnsiteArticleSource, TagBindingStore, WorkTagSource } from './ports'
import type { EvidenceRecord } from './types'
import { validateSettings } from './settings'
import { communityRecordsFromRows, dropExternalDuplicates } from './community-records'

/** 缺省参数（平台配置随导出下发时以导出里的为准）。 */
export const DEFAULT_COMMUNITY_POLICY: EvidenceCommunityPolicy = {
  quorum: DEFAULT_QUORUM_RULE,
  row: { require_re_extraction: true, tolerance: { relative: 0.005, absolute: 0.005 } },
  min_tier: { binding: 'editor', independence: 'editor', appraisal: 'editor' },
  model_min_confidence: 0.5,
}

const VERIFICATION_RANK: Record<EvidenceVerification, number> = { single: 0, double: 1, editor: 2 }
const COUNTED: readonly EvidenceCommunityState[] = ['accepted', 'confirmed']
const later = (a: EvidenceAnnotation, b: EvidenceAnnotation) => a.at > b.at || (a.at === b.at && a.id > b.id)
const actorKey = (a: EvidenceAnnotation) => `${a.by.kind}:${a.by.id}`
const tierRank = (t: EvidenceTrustTier) => { const i = EVIDENCE_TRUST_TIERS.indexOf(t); return i < 0 ? EVIDENCE_TRUST_TIERS.length : i }
const isPerson = (a: EvidenceAnnotation) => a.by.kind === 'person'
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0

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

/** 名片进仓 / 进导出之前把摘要置空：摘要不是 CC0 的一部分，只在浏览器里现取现显。 */
export function publicWorkCard(card: EvidenceWorkCard): EvidenceWorkCard {
  return { ...card, abstract: null }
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

function decideSubject(group: readonly EvidenceAnnotation[], policy: EvidenceCommunityPolicy): EvidenceCommunityDecision | null {
  const proposals = group.filter((a) => a.kind !== 'review' && a.kind !== 'independence' && (a.op === 'add' || a.op === 'remove'))
  if (proposals.length === 0) return null
  const kind: EvidenceAnnotationKind = proposals[0]!.kind
  const minTier = policy.min_tier[kind as 'binding' | 'independence' | 'appraisal']
  const eligible = (a: EvidenceAnnotation) => !minTier || tierRank(a.by.tier) <= tierRank(minTier)
  const quorumRank = tierRank(policy.quorum.tier)
  // 行：提出它的那条（最新 add）决定它的内容；认可必须复录这整行
  const proposer = proposals.filter((a) => a.op === 'add' && eligible(a)).sort((x, y) => (later(x, y) ? -1 : 1))[0] ?? null
  const rowPayload = proposer && proposer.payload.kind === 'row' ? proposer.payload : null

  // 每人最新立场（人与模型分开；模型只记不算）
  const latest = new Map<string, EvidenceAnnotation>()
  for (const a of group) {
    if (a.kind === 'independence') continue
    if (!['add', 'remove', 'endorse', 'dispute', 'unsure'].includes(a.op)) continue
    if (a.kind !== 'review' && !eligible(a)) continue
    const k = actorKey(a)
    const prev = latest.get(k)
    if (!prev || later(a, prev)) latest.set(k, a)
  }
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
        else if (!p.peeked && proposer && actorKey(a) !== actorKey(proposer)) reExtractors.add(actorKey(a))
      } else if (!editorPlus && policy.row.require_re_extraction) {
        counted = false // 贡献者层对数字的「认可」必须带复录，否则不算票
      }
    }
    stances.push({ op, a, counted, conflict })
  }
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
  const addCount = winnerAdds.length
  const removeCount = removes.length + (adds.length - winnerAdds.length)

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

  // 行：核验档与复录要求；研究设计 / 行缺出处封顶 pending
  let verification: EvidenceVerification | null = null
  if (kind === 'row') {
    const editorPlus = human.some((s) => s.op === 'add' && tierRank(s.a.by.tier) < quorumRank)
    verification = editorPlus ? 'editor' : reExtractors.size > 0 ? 'double' : 'single'
    if (policy.row.require_re_extraction && verification === 'single' && (state === 'accepted' || state === 'pending')) {
      state = 'pending'
      issues.push('needs_re_extraction')
    }
  }
  // 生效的那条：行是提出它的；分面是胜出值最新的带值断言（认可不带值）；标签是最新的 add
  const effective = (kind === 'row' ? proposer
    : winnerAdds.filter((s) => (kind === 'facet' ? s.a.payload.kind === 'facet' : true)).sort((x, y) => (later(x.a, y.a) ? -1 : 1))[0]?.a) ?? null
  const locatorMissing = effective
    ? (effective.payload.kind === 'facet' && effective.payload.facet === 'design' && !text(effective.payload.locator))
      || (effective.payload.kind === 'row' && !text(effective.payload.context?.locator))
    : false
  if (locatorMissing && (state === 'accepted' || state === 'confirmed')) { state = 'pending'; issues.push('missing_locator') }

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
    state,
    decided_by: top,
    support,
    quorum,
    verification,
    re_extractions: reExtractors.size,
    effective_id: effective?.id ?? null,
    value,
    issues,
    ...(alternatives ? { alternatives } : {}),
    ...(kind === 'row' ? { independence: independence ? { study_id: independence.payload.study_id, dependence_id: independence.payload.dependence_id, independence_verified: independence.payload.independence_verified } : null } : {}),
    last_changed: group.map((a) => a.at).sort().at(-1) ?? first.at,
    reasons,
  }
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
    return [r.decision.work_id, ...[c.outcome, c.comparison, c.population, c.timepoint, c.unit, c.analysis].map((x) => normalizeTag(x) ?? x), c.kind, r.input.effect?.metric ?? '-'].join('\u0000')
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

// ── 导出读取 ─────────────────────────────────────────────────────────────────────

type ReadResult =
  | { ok: true; value: EvidenceCommunityExport; issues: EvidenceCommunityExportIssue[] }
  | { ok: false; issues: EvidenceCommunityExportIssue[] }

export const COMMUNITY_EXPORT_MAX_WORKS = 200_000

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const majorMinor = (v: string) => v.split('.').slice(0, 2).join('.')

function readManifest(raw: unknown, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityExportManifest | null {
  if (!isRecord(raw)) { issues.push({ code: 'not_an_object', path: 'manifest' }); return null }
  if (!text(raw.contract) || !/^\d+\.\d+\.\d+$/.test(raw.contract)) { issues.push({ code: 'bad_manifest', path: 'manifest.contract' }); return null }
  if (majorMinor(raw.contract) !== majorMinor(EVIDENCE_CONTRACT_VERSION)) { issues.push({ code: 'contract_mismatch', path: 'manifest.contract' }); return null }
  if (raw.export_version !== 1) { issues.push({ code: 'bad_manifest', path: 'manifest.export_version' }); return null }
  if (raw.license !== 'CC0-1.0') { issues.push({ code: 'bad_manifest', path: 'manifest.license' }); return null }
  const policy = isRecord(raw.policy) ? raw.policy : null
  const q = policy && isRecord(policy.quorum) ? policy.quorum : null
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
  const tier = (v: unknown, fallback: EvidenceTrustTier): EvidenceTrustTier => (typeof v === 'string' && (EVIDENCE_TRUST_TIERS as readonly string[]).includes(v) ? (v as EvidenceTrustTier) : fallback)
  const d = DEFAULT_COMMUNITY_POLICY
  const row = policy && isRecord(policy.row) ? policy.row : null
  const tol = row && isRecord(row.tolerance) ? row.tolerance : null
  const minTier = policy && isRecord(policy.min_tier) ? policy.min_tier : null
  const shards = Array.isArray(raw.shards) ? raw.shards.filter(isRecord).map((s) => ({
    path: text(s.path) ? s.path : '', bytes: num(s.bytes, 0), sha256: text(s.sha256) ? s.sha256 : '', works: num(s.works, 0),
  })) : []
  const counts = isRecord(raw.counts) ? raw.counts : {}
  const c = (k: string) => num(counts[k], 0)
  return {
    contract: raw.contract,
    export_version: 1,
    generated_at: text(raw.generated_at) ? raw.generated_at : '',
    source_commit: text(raw.source_commit) ? raw.source_commit : null,
    label: text(raw.label) ? raw.label.trim().slice(0, 100) : 'Community annotations',
    license: 'CC0-1.0',
    repository: text(raw.repository) ? raw.repository : '',
    policy: {
      quorum: {
        tier: tier(q?.tier, d.quorum.tier), threshold: num(q?.threshold, d.quorum.threshold), confidence: num(q?.confidence, d.quorum.confidence),
        min_independent: num(q?.min_independent, d.quorum.min_independent), min_disputers: num(q?.min_disputers, d.quorum.min_disputers),
      },
      row: {
        require_re_extraction: typeof row?.require_re_extraction === 'boolean' ? row.require_re_extraction : d.row.require_re_extraction,
        tolerance: { relative: num(tol?.relative, d.row.tolerance.relative), absolute: num(tol?.absolute, d.row.tolerance.absolute) },
      },
      min_tier: {
        binding: tier(minTier?.binding, 'editor'), independence: tier(minTier?.independence, 'editor'), appraisal: tier(minTier?.appraisal, 'editor'),
      },
      model_min_confidence: num(policy?.model_min_confidence, d.model_min_confidence),
    },
    facet_vocab: isRecord(raw.facet_vocab) ? Object.fromEntries(Object.entries(raw.facet_vocab).filter(([, v]) => isRecord(v) && Array.isArray(v.values)).map(([k, v]) => {
      const o = v as Record<string, unknown>
      return [k, { values: (o.values as unknown[]).filter(text), maps_to: o.maps_to === 'study_type' ? 'study_type' as const : null, locator_required: o.locator_required === true }]
    })) : {},
    concepts_version: text(raw.concepts_version) ? raw.concepts_version : '',
    maintainers: Array.isArray(raw.maintainers) ? raw.maintainers.filter(text).slice(0, 100) : [],
    shards,
    counts: { works: c('works'), assertions: c('assertions'), contributors: c('contributors'), accepted: c('accepted'), pending: c('pending'), disputed: c('disputed'), frames: c('frames') },
  }
}

const TIERS = EVIDENCE_TRUST_TIERS as readonly string[]
const STATES = EVIDENCE_COMMUNITY_STATES as readonly string[]
const TAG_STATES = EVIDENCE_WORK_TAG_STATES as readonly string[]

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
function readQuorum(raw: unknown): EvidenceCommunityDecision['quorum'] {
  if (!isRecord(raw)) return null
  return {
    n: num(raw.n) ?? 0, add: num(raw.add) ?? 0, remove: num(raw.remove) ?? 0, unsure: num(raw.unsure) ?? 0, challengers: num(raw.challengers) ?? 0,
    challenged: raw.challenged === true, share: num(raw.share), ci_low: num(raw.ci_low), ci_high: num(raw.ci_high), z: num(raw.z) ?? 0,
    threshold: num(raw.threshold) ?? 0.5, confidence: num(raw.confidence) ?? 0.8, min_independent: num(raw.min_independent) ?? 2,
  }
}

function readDecision(raw: unknown, work: string, path: string, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityDecision | null {
  if (!isRecord(raw) || !text(raw.subject) || !text(raw.kind)) { issues.push({ code: 'bad_work', path }); return null }
  if (!text(raw.state) || !STATES.includes(raw.state)) { issues.push({ code: 'bad_state', path: `${path}.state` }); return null }
  const n = num
  return {
    work_id: work,
    subject: raw.subject,
    kind: raw.kind as EvidenceAnnotationKind,
    state: raw.state as EvidenceCommunityState,
    decided_by: text(raw.decided_by) && TIERS.includes(raw.decided_by) ? (raw.decided_by as EvidenceTrustTier) : 'contributor',
    support: isRecord(raw.support) ? (raw.support as EvidenceCommunityDecision['support']) : {},
    quorum: readQuorum(raw.quorum),
    verification: text(raw.verification) && raw.verification in VERIFICATION_RANK ? (raw.verification as EvidenceVerification) : null,
    re_extractions: n(raw.re_extractions) ?? 0,
    effective_id: text(raw.effective_id) ? raw.effective_id : null,
    value: text(raw.value) ? raw.value : null,
    issues: Array.isArray(raw.issues) ? (raw.issues.filter(text) as EvidenceCommunityDecision['issues']) : [],
    ...(Array.isArray(raw.alternatives) ? { alternatives: raw.alternatives.filter(isRecord).map((a) => ({ value: String(a.value), votes: n(a.votes) ?? 0 })) } : {}),
    ...(isRecord(raw.independence) ? { independence: { study_id: String(raw.independence.study_id ?? ''), dependence_id: String(raw.independence.dependence_id ?? ''), independence_verified: raw.independence.independence_verified === true } } : {}),
    last_changed: text(raw.last_changed) ? raw.last_changed : '',
    reasons: Array.isArray(raw.reasons) ? raw.reasons.filter(text).slice(0, 10) : [],
  }
}

function readWork(raw: unknown, path: string, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityWork | null {
  if (!isRecord(raw) || !text(raw.work_id)) { issues.push({ code: 'bad_work', path }); return null }
  const ref = workRefOfKey(raw.work_id)
  if (!ref) { issues.push({ code: 'bad_work', path: `${path}.work_id` }); return null }
  const work = raw.work_id
  let card: EvidenceWorkCard | null = null
  if (isRecord(raw.card)) {
    const c = raw.card
    const title = c.title
    if (!text(title)) { issues.push({ code: 'bad_work', path: `${path}.card.title` }); return null }
    if (c.abstract !== null && c.abstract !== undefined) issues.push({ code: 'abstract_not_allowed', path: `${path}.card.abstract` })
    const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter(text).slice(0, max) : [])
    card = {
      id: text(c.id) ? c.id : null, doi: text(c.doi) ? c.doi : null, pmid: text(c.pmid) ? c.pmid : null, title: title.trim(),
      year: typeof c.year === 'number' ? c.year : null, authors: strs(c.authors, 20),
      venue: isRecord(c.venue) && text(c.venue.id) && text(c.venue.name) ? {
        id: c.venue.id, name: c.venue.name, type: text(c.venue.type) ? c.venue.type : null, is_oa: typeof c.venue.is_oa === 'boolean' ? c.venue.is_oa : null,
        issn_l: text(c.venue.issn_l) ? c.venue.issn_l : null, publisher: text(c.venue.publisher) ? c.venue.publisher : null,
      } : null,
      publication_type: text(c.publication_type) ? c.publication_type : null,
      topics: Array.isArray(c.topics) ? c.topics.filter((t): t is { id: string; display_name: string } => isRecord(t) && text(t.id) && text(t.display_name)).slice(0, 10).map((t) => ({ id: t.id, display_name: t.display_name })) : [],
      keywords: strs(c.keywords, 20), mesh: strs(c.mesh, 50), abstract: null, language: text(c.language) ? c.language : null,
      cited_by_count: typeof c.cited_by_count === 'number' ? c.cited_by_count : null, is_open_access: typeof c.is_open_access === 'boolean' ? c.is_open_access : null,
      oa_url: text(c.oa_url) && /^https?:\/\//i.test(c.oa_url) ? c.oa_url : null, is_retracted: c.is_retracted === true,
    }
  }
  const tags: EvidenceWorkTag[] = []
  for (const [i, t] of (Array.isArray(raw.tags) ? raw.tags : []).entries()) {
    if (!isRecord(t) || !text(t.tag_key) || !text(t.state) || !TAG_STATES.includes(t.state) || !text(t.decided_by) || !TIERS.includes(t.decided_by)) {
      issues.push({ code: 'bad_state', path: `${path}.tags[${i}]` }); continue
    }
    tags.push({
      tag_key: t.tag_key, label: text(t.label) ? t.label : t.tag_key, state: t.state as EvidenceWorkTag['state'], decided_by: t.decided_by as EvidenceTrustTier,
      support: isRecord(t.support) ? (t.support as EvidenceWorkTag['support']) : {}, last_changed: text(t.last_changed) ? t.last_changed : '',
      request_id: text(t.request_id) ? t.request_id : null, ...(isRecord(t.quorum) ? { quorum: readQuorum(t.quorum) } : {}),
    })
  }
  const pending: EvidenceCommunityWork['pending'] = []
  for (const [i, p] of (Array.isArray(raw.pending) ? raw.pending : []).entries()) {
    if (!isRecord(p) || !text(p.subject)) { issues.push({ code: 'bad_work', path: `${path}.pending[${i}]` }); continue }
    const d = readDecision(p.decision, work, `${path}.pending[${i}].decision`, issues)
    if (d) pending.push({ subject: p.subject, decision: d })
  }
  const facets: EvidenceCommunityWork['facets'] = {}
  for (const [k, f] of Object.entries(isRecord(raw.facets) ? raw.facets : {})) {
    if (!isRecord(f) || !text(f.value)) { issues.push({ code: 'bad_work', path: `${path}.facets.${k}` }); continue }
    const d = readDecision(f.decision, work, `${path}.facets.${k}.decision`, issues)
    if (d) facets[k] = { value: f.value, decision: d, locators: Array.isArray(f.locators) ? f.locators.filter(text) : [] }
  }
  const rows: EvidenceCommunityWork['rows'] = []
  for (const [i, r] of (Array.isArray(raw.rows) ? raw.rows : []).entries()) {
    const input = isRecord(r) && isRecord(r.input) && r.input.kind === 'row' && isRecord(r.input.context) ? (r.input as Extract<EvidenceAnnotationPayload, { kind: 'row' }>) : null
    if (!isRecord(r) || !text(r.row_id) || !input) { issues.push({ code: 'bad_work', path: `${path}.rows[${i}]` }); continue }
    const d = readDecision(r.decision, work, `${path}.rows[${i}].decision`, issues)
    if (!d) continue
    const ids = isRecord(r.concept_ids) ? Object.fromEntries(Object.entries(r.concept_ids).filter(([f, v]) => (EVIDENCE_FACET_IDS as readonly string[]).includes(f) && text(v))) as Partial<Record<EvidenceFacetId, string>> : undefined
    rows.push({ row_id: r.row_id, input, ...(ids && Object.keys(ids).length > 0 ? { concept_ids: ids } : {}), decision: d })
  }
  return {
    work_id: work,
    aliases: Array.isArray(raw.aliases) ? raw.aliases.filter(text).slice(0, 10) : [],
    card, tags, pending, facets, rows,
    unsure: typeof raw.unsure === 'number' ? raw.unsure : 0,
    updated_at: text(raw.updated_at) ? raw.updated_at : '',
  }
}

/**
 * 读一份社区导出：`manifest` 与若干分片（每片是作品数组，或 `{ works: [...] }`），可选的绑定 / 概念 / frame 文件。
 * 契约主次版本对不上、清单形状不对 ⇒ `ok: false`；作品条目坏的逐条报并跳过（`issues`），摘要不为空的置空并报 `abstract_not_allowed`。
 * 不校验 sha256（引擎不引 crypto）：宿主拉文件时自己按 manifest 核对。
 */
export function readCommunityExport(manifest: unknown, shards: readonly unknown[], extras: { bindings?: unknown; concepts?: unknown; frames?: unknown } = {}): ReadResult {
  const issues: EvidenceCommunityExportIssue[] = []
  const m = readManifest(manifest, issues)
  if (!m) return { ok: false, issues }
  const works = readWorkShards(shards, issues)
  return { ok: true, value: { manifest: m, works, ...readExtras(extras, issues) }, issues }
}

/** 若干分片 → 验过形的作品（坏条目逐条报并跳过；同一批里重复的作品只留第一条）。`first`：问题路径里分片下标的起点。 */
function readWorkShards(shards: readonly unknown[], issues: EvidenceCommunityExportIssue[], first = 0): EvidenceCommunityWork[] {
  const works: EvidenceCommunityWork[] = []
  const seen = new Set<string>()
  let total = 0
  outer: for (const [i, shard] of shards.entries()) {
    const si = first + i
    const list = Array.isArray(shard) ? shard : isRecord(shard) && Array.isArray(shard.works) ? shard.works : null
    if (!list) { issues.push({ code: 'not_an_object', path: `shards[${si}]` }); continue }
    for (const [wi, raw] of list.entries()) {
      if (++total > COMMUNITY_EXPORT_MAX_WORKS) { issues.push({ code: 'too_many_works', path: `shards[${si}]` }); break outer }
      const w = readWork(raw, `shards[${si}][${wi}]`, issues)
      if (!w) continue
      const key = normalizeWorkId(w.work_id) ?? w.work_id
      if (seen.has(key)) { issues.push({ code: 'duplicate_work', path: `shards[${si}][${wi}]` }); continue }
      seen.add(key)
      works.push(w)
    }
  }
  return works
}

/** 附带文件（绑定 / 概念 / frame）→ 验过形的值；不是数组的当没有，坏条目逐条报并跳过。 */
function readExtras(
  extras: { bindings?: unknown; concepts?: unknown; frames?: unknown }, issues: EvidenceCommunityExportIssue[],
): Pick<EvidenceCommunityExport, 'bindings' | 'concepts' | 'frames'> {
  const bindings: EvidenceTagBinding[] = []
  for (const [i, b] of (Array.isArray(extras.bindings) ? extras.bindings : []).entries()) {
    if (!isRecord(b) || !text(b.tag_key) || !text(b.kind) || !(EVIDENCE_TAG_BINDING_KINDS as readonly string[]).includes(b.kind) || b.kind === 'machine') {
      issues.push({ code: 'bad_binding', path: `bindings[${i}]` }); continue
    }
    bindings.push({
      tag_key: b.tag_key, topic_id: text(b.topic_id) ? b.topic_id : null, topic_name: text(b.topic_name) ? b.topic_name : null,
      kind: b.kind as EvidenceTagBinding['kind'], confidence: null, bound_at: text(b.bound_at) ? b.bound_at : '', bound_by: text(b.bound_by) ? b.bound_by : null,
      note: text(b.note) ? b.note : null,
    })
  }
  const concepts: EvidenceConcept[] = []
  for (const [i, c] of (Array.isArray(extras.concepts) ? extras.concepts : []).entries()) {
    if (!isRecord(c) || !text(c.id) || !text(c.facet) || !(EVIDENCE_FACET_IDS as readonly string[]).includes(c.facet) || !isRecord(c.label)) {
      issues.push({ code: 'bad_concept', path: `concepts[${i}]` }); continue
    }
    concepts.push({
      id: c.id, facet: c.facet as EvidenceFacetId, label: Object.fromEntries(Object.entries(c.label).filter(([, v]) => text(v))) as Record<string, string>,
      aliases: Array.isArray(c.aliases) ? c.aliases.filter(text) : [], broader: Array.isArray(c.broader) ? c.broader.filter(text) : [],
      ...(isRecord(c.mappings) ? { mappings: Object.fromEntries(Object.entries(c.mappings).filter(([, v]) => text(v))) as Record<string, string> } : {}),
      ...(c.grouping === true ? { grouping: true } : {}),
      default_kind: text(c.default_kind) ? (c.default_kind as NonNullable<EvidenceConcept['default_kind']>) : null,
      default_higher_is_better: typeof c.default_higher_is_better === 'boolean' ? c.default_higher_is_better : null,
      status: c.status === 'deprecated' || c.status === 'orphan' ? c.status : 'active', replaced_by: text(c.replaced_by) ? c.replaced_by : null,
    })
  }
  const frames = Array.isArray(extras.frames) ? (extras.frames.filter((f) => isRecord(f) && text(f.key) && Array.isArray(f.record_ids)) as EvidenceCommunityExport['frames']) : []
  return { bindings, concepts, frames }
}

// ── 宿主端口 ──────────────────────────────────────────────────────────────────────

export interface CommunityPortsOptions {
  /** 缺省 `present_only`：只把「有」交给账本合并（merge 模式下任何非「有」的结论都会去掉作者原标签） */
  tagStates?: 'present_only' | 'with_negative'
  /** 社区抄录的数字至少要到哪一档核验才进记录，缺省 `double` */
  minVerification?: EvidenceVerification
  /** 记录脚注的取数时间；缺省导出的 generated_at */
  retrieved_at?: string
}

export interface CommunityPorts {
  /** 站内文章端口的同形实现：一篇作品一行（`OnsiteArticle` 形状），标签是「有」的标签，研究设计取 accepted / confirmed 的 design */
  articles: OnsiteArticleSource & { label: string; license: string }
  /** 账本结论端口：按 tagStates 过滤；作品键与别名都能查 */
  workTags: WorkTagSource
  /** 编辑层的绑定（只读；`put` 不做事） */
  bindings: TagBindingStore
  /** 一篇作品里能进统计的结果行（给 `intakeOutcomeRows` 的 outcomes 形状） */
  outcomes(workId: string, opts?: { minVerification?: EvidenceVerification }): Array<{ id: string; effect: EvidenceRowEffectInput | null; direction: EvidenceDirection | null; context: Omit<SynthesisContext, 'record_id' | 'report_id'> }>
  /** 全部作品 → 记录与语境（社区来源；走 `intakeOutcomeRows` 的同一套验形） */
  records(opts?: { minVerification?: EvidenceVerification }): { records: import('./types').EvidenceRecord[]; contexts: SynthesisContext[]; issues: Array<{ work_id: string; row: number | null; codes: string[] }> }
  /** 按作品键（或别名）取作品 */
  work(workId: string): EvidenceCommunityWork | null
}

const meets = (v: EvidenceVerification | null, min: EvidenceVerification) => v !== null && VERIFICATION_RANK[v] >= VERIFICATION_RANK[min]

const presentTags = (w: EvidenceCommunityWork) => w.tags.filter((t) => t.state === 'present')
const design = (w: EvidenceCommunityWork) => {
  const f = w.facets.design
  return f && COUNTED.includes(f.decision.state) ? f.value : null
}
const rowsOf = (w: EvidenceCommunityWork, min: EvidenceVerification) =>
  w.rows.filter((r) => COUNTED.includes(r.decision.state) && meets(r.decision.verification, min)).sort((a, b) => (a.row_id < b.row_id ? -1 : 1))
/** 一篇作品 → 站内文章端口同形的一行（标签是「有」的标签，研究设计取 accepted / confirmed 的 design，数字取最小核验档以上的第一行） */
const article = (w: EvidenceCommunityWork, min: EvidenceVerification) => {
  const c = w.card
  const primary = rowsOf(w, min)[0] ?? null
  return {
    id: w.work_id,
    title: c?.title ?? w.work_id,
    tags: presentTags(w).map((t) => t.label),
    year: c?.year ?? null,
    authors: c?.authors ?? [],
    doi: c?.doi ?? (w.work_id.startsWith('doi:') ? w.work_id.slice(4) : null),
    url: c?.oa_url ?? (c?.doi ? `https://doi.org/${c.doi}` : c?.id ? `https://openalex.org/${c.id.replace(/^openalex:/, '')}` : null),
    publication_type: c?.publication_type ?? null,
    study_design: design(w),
    effect: primary?.input.effect ?? null,
    direction: primary?.input.direction ?? null,
    is_retracted: c?.is_retracted ?? false,
    is_public: true,
  }
}
/** 带这些标签（引擎键）的、未撤稿的作品，一篇一行；`tagKeys` 为 null ⇒ 全部 */
function communityArticles(exp: EvidenceCommunityExport, tagKeys: readonly string[] | null, min: EvidenceVerification) {
  const want = tagKeys ? new Set(tagKeys) : null
  return exp.works
    .filter((w) => !w.card?.is_retracted)
    .filter((w) => !want || presentTags(w).some((t) => want.has(t.tag_key)))
    .map((w) => article(w, min))
}

/** 把导出装成宿主端口。纯内存、零 IO；宿主自己负责拉文件、校哈希、缓存与定时刷新。 */
export function createCommunityPorts(exp: EvidenceCommunityExport, opts: CommunityPortsOptions = {}): CommunityPorts {
  const tagStates = opts.tagStates ?? 'present_only'
  const minVerification = opts.minVerification ?? 'double'
  const byKey = new Map<string, EvidenceCommunityWork>()
  for (const w of exp.works) {
    for (const k of [w.work_id, ...w.aliases]) {
      const n = normalizeWorkId(k)
      if (n && !byKey.has(n)) byKey.set(n, w)
    }
  }
  const lookup = (id: string) => byKey.get(normalizeWorkId(id) ?? id) ?? null
  const outcomes: CommunityPorts['outcomes'] = (workId, o = {}) => {
    const w = lookup(workId)
    if (!w) return []
    const min = o.minVerification ?? minVerification
    return rowsOf(w, min).map((r) => {
      const c = r.input.context
      const ind = r.decision.independence ?? null
      return {
        id: r.row_id,
        effect: r.input.effect,
        direction: r.input.direction,
        context: {
          study_id: ind?.study_id ?? c.study_id ?? w.work_id,
          dependence_id: ind?.dependence_id ?? w.work_id,
          outcome: c.outcome, population: c.population, comparison: c.comparison, timepoint: c.timepoint, unit: c.unit, analysis: c.analysis, kind: c.kind,
          locator: c.locator,
          // 只有编辑层核验的行算「审核过」；独立性只由编辑层的 independence 断言置 true
          reviewed: r.decision.verification === 'editor',
          independence_verified: ind?.independence_verified === true,
          ...(r.concept_ids ? { concept_ids: r.concept_ids } : {}),
          ...(c.timepoint_raw ? { timepoint_raw: c.timepoint_raw } : {}),
        },
      }
    })
  }
  const label = exp.manifest.label
  const license = exp.manifest.license
  return {
    articles: {
      label, license,
      async listArticles({ tagKeys }) {
        return communityArticles(exp, tagKeys ?? null, minVerification)
      },
    },
    workTags: {
      async forWorks(ids) {
        const out = new Map<string, readonly EvidenceWorkTag[]>()
        for (const id of ids) {
          const w = lookup(id)
          if (!w) continue
          out.set(id, tagStates === 'with_negative' ? w.tags : presentTags(w))
        }
        return out
      },
    },
    bindings: {
      async get(tagKey) { return exp.bindings.find((b) => b.tag_key === tagKey) ?? null },
      async listByTopic(topicId) { return exp.bindings.filter((b) => b.topic_id === topicId) },
      async put() { /* 只读：社区绑定由平台的编辑层经断言改 */ },
      async getMany(tagKeys) {
        const out = new Map<string, EvidenceTagBinding>()
        for (const k of tagKeys) { const b = exp.bindings.find((x) => x.tag_key === k); if (b) out.set(k, b) }
        return out
      },
    },
    outcomes,
    records(o = {}) {
      const min = o.minVerification ?? minVerification
      const records: import('./types').EvidenceRecord[] = []
      const contexts: SynthesisContext[] = []
      const issues: Array<{ work_id: string; row: number | null; codes: string[] }> = []
      const retrieved_at = opts.retrieved_at ?? (exp.manifest.generated_at || new Date().toISOString())
      for (const w of exp.works) {
        const rows = outcomes(w.work_id, { minVerification: min })
        const r = intakeOutcomeRows(article(w, min), rows, { source: 'community', source_label: label, license, retrieved_at })
        for (const rec of r.records) {
          const row = rows.find((x) => rec.id.endsWith(`/${x.id}`))
          const decision = row ? w.rows.find((x) => x.row_id === row.id)?.decision : undefined
          if (decision) {
            rec.data_provenance = { source_label: label, license, retrieved_at, locator: row?.context.locator ?? null, verification: decision.verification ?? 'single', decided_by: decision.decided_by }
          }
          records.push(rec)
        }
        contexts.push(...r.contexts)
        for (const i of r.issues) issues.push({ work_id: w.work_id, row: i.row, codes: i.codes })
      }
      return { records, contexts, issues }
    },
    work: lookup,
  }
}

/** 几个账本端口合一：按归一后的作品键对，**先到先得**（宿主自己的账本放前面就优先）。任一来源抛错整体抛错（取不到不凑数）。 */
export function mergeWorkTagSources(sources: readonly WorkTagSource[]): WorkTagSource {
  return {
    async forWorks(ids) {
      const out = new Map<string, readonly EvidenceWorkTag[]>()
      const taken = new Set<string>()
      for (const s of sources) {
        const got = await s.forWorks(ids)
        for (const [id, tags] of got) {
          const k = normalizeWorkId(id) ?? id
          if (taken.has(k)) continue
          taken.add(k)
          out.set(id, tags)
        }
      }
      return out
    },
  }
}

// ── 宿主插件层：拉取与合并（0.6.1） ─────────────────────────────────────────────────
// 宿主不走服务层、自己装配图谱时，只需定时调 `refreshCommunityExport`、在装配处调 `mergeCommunityRecords`。
// 引擎不出网：取文件的函数（`get`）与哈希函数（`sha256`）都由宿主传进来，宿主照旧用自己的服务端包装与白名单。

/** 一份可直接存成 JSON 的社区导出快照（宿主存它；下次刷新与合并都只认它） */
export interface CommunityExportSnapshot {
  /** 导出根，末尾不带 `/` */
  base: string
  /** 内容最后一次真的变了、被取回的时刻（记录脚注的取数时间用它） */
  fetched_at: string
  /** 清单里的分片：路径 → sha256（判「没变」用） */
  shards: Record<string, string>
  /** 附带文件的 sha256；没有该文件为 null */
  extras: { bindings: string | null; concepts: string | null; frames: string | null }
  /** 引擎读回的导出（`readCommunityExport` 的结果） */
  export: EvidenceCommunityExport
}

/** 刷新失败的原因：`unreachable` 取不到文件（含非 200）；`bad_path` 清单里的路径不是相对路径；`hash_mismatch` 分片哈希对不上；
 *  `bad_json` 文件不是合法 JSON / JSON Lines；`bad_export` 引擎读回不过（契约版本不符、清单形状不对、整片坏、附带文件不是数组）；
 *  `incomplete` 读到的作品数不等于清单的分片之和或 `counts.works`；`host_error` 宿主传进来的 `sha256` / `now` 抛了 */
export type CommunityRefreshFailure = 'unreachable' | 'bad_path' | 'hash_mismatch' | 'bad_json' | 'bad_export' | 'incomplete' | 'host_error'

export interface CommunityRefreshResult {
  /** `updated` 内容变了，存新快照；`unchanged` 没变；`failed` 这次没成，`snapshot` 原样是上一份（可能为 null） */
  status: 'updated' | 'unchanged' | 'failed'
  snapshot: CommunityExportSnapshot | null
  reason: CommunityRefreshFailure | null
  /** 出问题的文件（相对导出根）；没有为 null */
  path: string | null
  /** 引擎读回时的逐条问题（成功时也可能有不致命的，如摘要被置空） */
  issues: EvidenceCommunityExportIssue[]
}

export interface CommunityRefreshOptions {
  /** 导出根地址，例如 `https://<平台>/export/v1` */
  base: string
  /** 取一个文件；宿主传自己的服务端取数（只要有 `status` 与 `text()`） */
  get: (url: string) => Promise<{ status: number; text(): Promise<string> }>
  /** 对 UTF-8 文本算 sha256（十六进制小写） */
  sha256: (text: string) => string | Promise<string>
  /** 上一份快照；没有就 null */
  previous?: CommunityExportSnapshot | null
  now?: () => Date
}

const EXTRA_FILES = ['bindings', 'concepts', 'frames'] as const
const SAFE_PATH = /^[A-Za-z0-9_\-.]+(\/[A-Za-z0-9_\-.]+)*$/
/** 清单里「变了就算内容变了」的元信息：生成时间、来源提交、计数不算（它们每次导出都可能变，而作品与裁决没变） */
const manifestMeta = (m: EvidenceCommunityExportManifest) =>
  JSON.stringify([m.contract, m.label, m.license, m.repository, m.policy, m.facet_vocab, m.concepts_version, m.maintainers])

/**
 * 拉一次社区导出：清单 → 附带文件 → 分片（分片集合与哈希都没变就复用上一份的作品，不下载）→ 逐个核 sha256 → 逐行解析 → `readCommunityExport`。
 * 作品数必须等于清单各分片之和、不能有整片坏掉。任何一步不成都返回 `failed` 并原样交回上一份——失败不等于没有数据。从不抛。
 */
export async function refreshCommunityExport(opts: CommunityRefreshOptions): Promise<CommunityRefreshResult> {
  const previous = opts.previous ?? null
  try {
    return await refreshOnce(opts, previous)
  } catch {
    // 只会是宿主传进来的函数（sha256 / now）抛了：照样交回上一份，不让定时任务崩
    return { status: 'failed', snapshot: previous, reason: 'host_error', path: null, issues: [] }
  }
}

/** 快照的形状能不能拿来复用（存储读回的可能缺字段）；不能就当没有上一份来拉，失败时仍原样交回 */
function reusableSnapshot(x: CommunityExportSnapshot | null): x is CommunityExportSnapshot {
  return x !== null && isRecord(x) && typeof x.base === 'string' && isRecord(x.shards) && isRecord(x.extras)
    && isRecord(x.export) && Array.isArray(x.export.works) && isRecord(x.export.manifest)
}

async function refreshOnce(opts: CommunityRefreshOptions, previous: CommunityExportSnapshot | null): Promise<CommunityRefreshResult> {
  const base = opts.base.replace(/\/+$/, '')
  const fail = (reason: CommunityRefreshFailure, path: string | null, issues: EvidenceCommunityExportIssue[] = []): CommunityRefreshResult =>
    ({ status: 'failed', snapshot: previous, reason, path, issues })
  const load = async (path: string): Promise<{ status: number; text: string } | null> => {
    try {
      const res = await opts.get(`${base}/${path}`)
      return { status: res.status, text: res.status === 200 ? await res.text() : '' }
    } catch {
      return null
    }
  }
  const parse = (t: string): { ok: true; value: unknown } | { ok: false } => {
    try { return { ok: true, value: JSON.parse(t) } } catch { return { ok: false } }
  }

  const mres = await load('manifest.json')
  if (!mres || mres.status !== 200) return fail('unreachable', 'manifest.json')
  const mjson = parse(mres.text)
  if (!mjson.ok) return fail('bad_json', 'manifest.json')
  const rawShards = isRecord(mjson.value) && Array.isArray(mjson.value.shards) ? mjson.value.shards : null
  if (!rawShards) return fail('bad_export', 'manifest.json')
  const shards: Record<string, string> = {}
  let expected = 0
  for (const sh of rawShards) {
    const path = isRecord(sh) && text(sh.path) ? sh.path : ''
    if (!SAFE_PATH.test(path) || path.split('/').includes('..')) return fail('bad_path', path || null)
    shards[path] = isRecord(sh) && text(sh.sha256) ? sh.sha256.toLowerCase() : ''
    expected += isRecord(sh) && typeof sh.works === 'number' ? sh.works : 0
  }

  const extras: Record<(typeof EXTRA_FILES)[number], unknown> = { bindings: undefined, concepts: undefined, frames: undefined }
  const extraHashes: CommunityExportSnapshot['extras'] = { bindings: null, concepts: null, frames: null }
  for (const name of EXTRA_FILES) {
    const res = await load(`${name}.json`)
    if (!res || (res.status !== 200 && res.status !== 404)) return fail('unreachable', `${name}.json`)
    if (res.status === 404) continue
    const j = parse(res.text)
    if (!j.ok) return fail('bad_json', `${name}.json`)
    if (!Array.isArray(j.value)) return fail('bad_export', `${name}.json`)
    extras[name] = j.value
    extraHashes[name] = String(await opts.sha256(res.text)).toLowerCase()
  }

  const samePaths = (a: Record<string, string>, b: Record<string, string>) => {
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b).sort()
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
  }
  const reuse = reusableSnapshot(previous) && previous.base === base && samePaths(previous.shards, shards)
  const shardArrays: unknown[][] = []
  if (reuse && previous) {
    shardArrays.push(previous.export.works as unknown[])
  } else {
    for (const path of Object.keys(shards)) {
      const res = await load(path)
      if (!res || res.status !== 200) return fail('unreachable', path)
      if (String(await opts.sha256(res.text)).toLowerCase() !== shards[path]) return fail('hash_mismatch', path)
      const rows: unknown[] = []
      for (const line of res.text.split('\n')) {
        if (!line.trim()) continue
        const j = parse(line)
        if (!j.ok) return fail('bad_json', path)
        rows.push(j.value)
      }
      shardArrays.push(rows)
    }
  }

  const r = readCommunityExport(mjson.value, shardArrays, extras)
  if (!r.ok) return fail('bad_export', 'manifest.json', r.issues)
  if (r.issues.some((i) => i.code === 'not_an_object' || i.code === 'too_many_works')) return fail('bad_export', null, r.issues)
  if (r.value.works.length !== expected || r.value.works.length !== r.value.manifest.counts.works) return fail('incomplete', null, r.issues)

  if (reuse && previous && manifestMeta(previous.export.manifest) === manifestMeta(r.value.manifest)
    && EXTRA_FILES.every((n) => previous.extras[n] === extraHashes[n])) {
    return { status: 'unchanged', snapshot: previous, reason: null, path: null, issues: r.issues }
  }
  const at = (opts.now ?? (() => new Date()))().toISOString()
  return { status: 'updated', snapshot: { base, fetched_at: at, shards, extras: extraHashes, export: r.value }, reason: null, path: null, issues: r.issues }
}

export interface CommunityMergeInput {
  /** 这张图的站内标签（任何写法；函数里换成引擎 `normalizeTag` 键）。标签级是当前标签，主题级是对应到该主题的站内标签 */
  tags: readonly string[]
  /** 这张图的外部示例记录 */
  external: readonly EvidenceRecord[]
  /** 引擎设置（只看 `community.apply` 与 `community.minVerification`；缺的取缺省，不合法的退回缺省） */
  settings?: Readonly<Record<string, unknown>> | null
}

/** 合并前的两样准备：设置（缺的取缺省，不合法的退回缺省）与这张图的标签键（引擎 `normalizeTag` 形，去重）。 */
function mergePlan(input: CommunityMergeInput) {
  const values = validateSettings(input.settings ?? {}).values
  const keys = [...new Set(input.tags.map((t) => normalizeTag(t)).filter((k): k is string => k !== null))]
  return { on: values['community.apply'] === 'tags_and_records' && keys.length > 0, keys, minVerification: values['community.minVerification'] }
}

/** 合并的那一段（整份快照与分片存储两条路共用，只有这一份）：导出里带这些标签键的作品 → 记录，再从外部示例里去掉同一篇。 */
function mergeExportRecords(
  exp: EvidenceCommunityExport, fetchedAt: string, keys: readonly string[], minVerification: EvidenceVerification, external: readonly EvidenceRecord[],
): { community: EvidenceRecord[]; external: EvidenceRecord[] } {
  const rows = communityArticles(exp, keys, minVerification)
  // 行已经按导出里的 tag_key 挑过；不再按标签显示名二次过滤（显示名与键可以不同）
  const { records } = communityRecordsFromRows(rows, { label: exp.manifest.label, license: exp.manifest.license, retrieved_at: fetchedAt }, null)
  return { community: records, external: dropExternalDuplicates(external, records) }
}

/**
 * 把社区导出并进一张图：`community.apply` 是 `tags_and_records` 且有快照时，取带这些标签的社区作品（一篇一条记录，来源 community，
 * 出处是导出的来源名与 CC0），并从外部示例里去掉同一篇（同 DOI 或同 OpenAlex 编号）；否则社区为空、外部示例原样。纯函数，零 IO。
 */
export function mergeCommunityRecords(
  snapshot: Pick<CommunityExportSnapshot, 'export' | 'fetched_at'> | null | undefined,
  input: CommunityMergeInput,
): { community: EvidenceRecord[]; external: EvidenceRecord[] } {
  const plan = mergePlan(input)
  if (!snapshot || !plan.on) return { community: [], external: [...input.external] }
  return mergeExportRecords(snapshot.export, snapshot.fetched_at, plan.keys, plan.minVerification, input.external)
}

// ── 宿主分片存储：作品多了以后按分片存、只下载变了的分片（0.6.3） ──────────────────────────────
// 整份快照把全部作品放进一个 JSON：每张图都要把它整份读出来，改一篇也要整份重写。这里换一种存法——
// 宿主实现一个五个动作的存储端口（读 / 写索引，读 / 写 / 删一个分片），引擎负责刷新与读取：
//   · 分片按内容寻址（键 = 清单里的路径 + `@` + sha256），哈希没变的分片不下载、不重写；
//   · 生效的分片清单在索引里，**最后才换**：读的人看到的总是完整的一版，任何一步不成索引都不动；
//   · 写到一半被杀：动手写分片之前先把要写的键记进索引的 `pending`；下次刷新开头把其中没生效的删掉（端口不需要「列出所有键」）；
//   · 有人正在读旧版：换索引时旧键不马上删，记进 `retired`，下一次刷新开头才删——正在读的请求有一个刷新周期的时间读完。
//   · 存储自己丢了分片：刷新看不到（没变的分片它不读）；宿主定期调体检入口 `checkCommunityShards`，它按索引逐片读一遍、报缺哪片，只读不写。
// 整份快照的两个函数（`refreshCommunityExport` / `mergeCommunityRecords`）照旧保留，小站照旧能用。

/** 索引里的一片：存储键、哈希、作品数、这一片里出现过的标签键 */
export interface CommunityShardEntry {
  /** 存储键：`${清单里的路径}@${sha256}`（对端口来说是不透明字符串） */
  key: string
  sha256: string
  works: number
  /** 这一片里出现过的全部 `tag_key`（不分状态，排序去重）。读取时用它挑分片——是超集：列着的标签不一定「有」，没列的一定没有 */
  tags: string[]
}

/** 分片存储的索引（可直接存成 JSON）。读取与合并只认索引里「生效」的那份清单 */
export interface CommunityShardIndex {
  /** 导出根，末尾不带 `/` */
  base: string
  /** 内容最后一次真的变了、被取回的时刻（记录脚注的取数时间用它） */
  fetched_at: string
  /** 引擎读回的清单 */
  manifest: EvidenceCommunityExportManifest
  /** 生效的分片：清单里的路径 → 这一片 */
  shards: Record<string, CommunityShardEntry>
  /** 附带文件：哈希与读回后的值（没有该文件 ⇒ sha256 为 null、值为空数组） */
  extras: {
    bindings: { sha256: string | null; value: EvidenceTagBinding[] }
    concepts: { sha256: string | null; value: EvidenceConcept[] }
    frames: { sha256: string | null; value: EvidenceCommunityExport['frames'] }
  }
  /** 写到一半的键（动手写分片之前先记在这里；下次刷新开头删掉其中没生效的） */
  pending: string[]
  /** 上一版退下来的键（下一次刷新开头才删，给正在读的请求留一个刷新周期） */
  retired: string[]
}

/**
 * 宿主实现的分片存储端口：键是不透明字符串，值可直接存成 JSON。宿主用自己的表或键值存储实现。
 * 要求：`writeIndex` 与 `writeShard` 各自原子（要么整个写进去、要么没写；不需要跨调用的事务）；`readShard` 没有这个键回 null；
 * `deleteShard` 删不存在的键不算错（清理可能重复做）；存储不能自己淘汰分片（不要设过期时间）；失败就抛，引擎接住。
 */
export interface CommunityShardStore {
  readIndex(): Promise<CommunityShardIndex | null>
  writeIndex(index: CommunityShardIndex): Promise<void>
  readShard(key: string): Promise<readonly EvidenceCommunityWork[] | null>
  writeShard(key: string, works: readonly EvidenceCommunityWork[]): Promise<void>
  deleteShard(key: string): Promise<void>
}

export interface CommunityShardRefreshOptions {
  /** 导出根地址，例如 `https://<平台>/export/v1` */
  base: string
  /** 取一个文件；宿主传自己的服务端取数（只要有 `status` 与 `text()`） */
  get: CommunityRefreshOptions['get']
  /** 对 UTF-8 文本算 sha256（十六进制小写） */
  sha256: CommunityRefreshOptions['sha256']
  store: CommunityShardStore
  now?: () => Date
}

export interface CommunityShardRefreshResult {
  /** `updated` 内容变了，索引已换成新的一版；`unchanged` 没变，什么都没写（开头的清理除外）；`failed` 这次没成，生效的那一版原样还在 */
  status: 'updated' | 'unchanged' | 'failed'
  /** 失败原因：整份快照的那几种，再加 `store_error`（存储端口抛了） */
  reason: CommunityRefreshFailure | 'store_error' | null
  /** 出问题的文件（相对导出根）；没有为 null */
  path: string | null
  /** 引擎读回时的逐条问题（只含这次下载的分片与附带文件；成功时也可能有不致命的） */
  issues: EvidenceCommunityExportIssue[]
  /** `downloaded` 这次下载并验过的分片数；`reused` 哈希没变、没下载的分片数；`removed` 上一版有、这一版清单里没有的路径数 */
  shards: { downloaded: number; reused: number; removed: number }
  /** 开头清理掉的键数（上次写到一半的、上一版退下来的） */
  cleaned: number
  /** 没清成的次数（端口抛了：没删掉的键留到下次；清理后的索引没写回也算一次）。不致命 */
  cleanup_failed: number
}

export type CommunityShardReadFailure = 'no_index' | 'missing_shard' | 'store_error'

export type CommunityShardReadResult =
  | { ok: true; index: CommunityShardIndex; works: EvidenceCommunityWork[]; shards_read: number; duplicates: number }
  /** `no_index` 还没刷新成功过（或索引读回形状不可用）；`missing_shard` 索引指着的分片读不到或与索引对不上；`store_error` 端口抛了 */
  | { ok: false; reason: CommunityShardReadFailure; path: string | null }

const shardKey = (path: string, sha256: string) => `${path}@${sha256}`
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined)
const keyList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === 'string' && k.length > 0))] : [])
const workKey = (w: EvidenceCommunityWork) => normalizeWorkId(w.work_id) ?? w.work_id
const shardEntries = (index: CommunityShardIndex): CommunityShardEntry[] => Object.keys(index.shards).map((p) => index.shards[p]!)

/**
 * 索引的形状能不能当「生效的一版」用（存储读回的可能缺字段）。与 `reusableSnapshot` 同样宽松，另加一条：
 * 清单里的每一片都得在生效清单里——首次刷新写到一半留下的占位索引不满足这一条，所以读的人看到的是「还没有」，不是「空的」。
 */
function usableShardIndex(x: unknown): x is CommunityShardIndex {
  if (!isRecord(x) || typeof x.base !== 'string' || typeof x.fetched_at !== 'string') return false
  const m = x.manifest
  const shards = x.shards
  const extras = x.extras
  if (!isRecord(m) || !Array.isArray(m.shards) || typeof m.label !== 'string' || typeof m.license !== 'string') return false
  if (!isRecord(shards) || !isRecord(extras)) return false
  for (const k of Object.keys(shards)) {
    const e = shards[k]
    if (!isRecord(e) || !text(e.key) || !text(e.sha256) || typeof e.works !== 'number' || !Array.isArray(e.tags)) return false
  }
  for (const sh of m.shards) if (!isRecord(sh) || typeof sh.path !== 'string' || own(shards, sh.path) === undefined) return false
  return EXTRA_FILES.every((n) => { const e = extras[n]; return isRecord(e) && Array.isArray(e.value) })
}

/**
 * 增量刷新分片存储：清掉上次留下的待清理键 → 拉清单与附带文件 → 哈希没变的分片不下载 → 变了的逐片下载、核 sha256、验形
 * → **全部验过之后**才动存储：先把要写的键记进 `pending`，再逐片写到新键 → 最后换索引（旧键记进 `retired`）。
 * 任何一步不成：返回 `failed` 与原因，索引里生效的分片清单不动，读到的还是上一版完整数据——失败不等于没有数据。从不抛。
 * 同一时刻只应有一个刷新在跑（宿主的定时任务自己保证）；清理与写入绝不删除生效清单里的键。
 */
export async function refreshCommunityShards(opts: CommunityShardRefreshOptions): Promise<CommunityShardRefreshResult> {
  const progress: ShardProgress = { shards: { downloaded: 0, reused: 0, removed: 0 }, cleaned: 0, cleanup_failed: 0, issues: [] }
  try {
    return await refreshShardsOnce(opts, progress)
  } catch {
    // 存储端口的抛错都在里面接住了；到这里的只会是宿主传进来的函数（sha256 / now）抛了。它们都在写 pending 与分片之前调用，所以没有留下写到一半的东西
    return shardResult(progress, 'failed', 'host_error', null)
  }
}

interface ShardProgress { shards: { downloaded: number; reused: number; removed: number }; cleaned: number; cleanup_failed: number; issues: EvidenceCommunityExportIssue[] }
const shardResult = (
  p: ShardProgress, status: CommunityShardRefreshResult['status'], reason: CommunityShardRefreshResult['reason'], path: string | null,
): CommunityShardRefreshResult =>
  ({ status, reason, path, issues: p.issues, shards: { ...p.shards }, cleaned: p.cleaned, cleanup_failed: p.cleanup_failed })
/** 调一次存储端口：抛了（同步或异步）都接住 */
async function port<T>(call: () => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try { return { ok: true, value: await call() } } catch { return { ok: false } }
}

async function refreshShardsOnce(opts: CommunityShardRefreshOptions, progress: ShardProgress): Promise<CommunityShardRefreshResult> {
  const base = opts.base.replace(/\/+$/, '')
  const store = opts.store
  const issues = progress.issues
  const fail = (reason: CommunityRefreshFailure | 'store_error', path: string | null = null) => shardResult(progress, 'failed', reason, path)
  const load = async (path: string): Promise<{ status: number; text: string } | null> => {
    try {
      const res = await opts.get(`${base}/${path}`)
      return { status: res.status, text: res.status === 200 ? await res.text() : '' }
    } catch {
      return null
    }
  }
  const parse = (t: string): { ok: true; value: unknown } | { ok: false } => {
    try { return { ok: true, value: JSON.parse(t) } } catch { return { ok: false } }
  }

  // ① 读索引（形状不可用就当没有），清掉上次留下的：写到一半的、上一版退下来的——生效清单里的键不删
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return fail('store_error')
  const raw = got.value
  const prev = usableShardIndex(raw) ? raw : null
  const active = new Set(prev ? shardEntries(prev).map((e) => e.key) : [])
  let pending = isRecord(raw) ? keyList(raw.pending) : []
  let retired = isRecord(raw) ? keyList(raw.retired) : []
  // 索引在但形状不可用（当没有来刷）：它里面还认得出的分片键也算退下来的，免得那些分片永远留在存储里
  if (!prev && isRecord(raw) && isRecord(raw.shards)) {
    const stale = Object.keys(raw.shards).map((p) => { const e = (raw.shards as Record<string, unknown>)[p]; return isRecord(e) && text(e.key) ? e.key : '' })
    retired = [...new Set([...retired, ...stale.filter((k) => k.length > 0)])]
  }
  if (pending.length + retired.length > 0) {
    const kept = new Set<string>()
    for (const key of new Set([...pending, ...retired])) {
      if (active.has(key)) continue
      if ((await port(() => store.deleteShard(key))).ok) progress.cleaned++
      else { progress.cleanup_failed++; kept.add(key) }
    }
    pending = pending.filter((k) => kept.has(k))
    retired = retired.filter((k) => kept.has(k) && !pending.includes(k))
    // 残缺的索引不写回（后面写新索引时会整个换掉；这次没走到那一步，下次再删一遍也无妨）
    if (prev && !(await port(() => store.writeIndex({ ...prev, pending, retired }))).ok) progress.cleanup_failed++
  }

  // ② 清单：路径只接受相对路径；清单读不回、各片作品数之和对不上 counts.works ⇒ 不往下走
  const mres = await load('manifest.json')
  if (!mres || mres.status !== 200) return fail('unreachable', 'manifest.json')
  const mjson = parse(mres.text)
  if (!mjson.ok) return fail('bad_json', 'manifest.json')
  const rawShards = isRecord(mjson.value) && Array.isArray(mjson.value.shards) ? mjson.value.shards : null
  if (!rawShards) return fail('bad_export', 'manifest.json')
  const plan: Array<{ path: string; sha256: string; works: number }> = []
  const paths = new Set<string>()
  let expected = 0
  for (const sh of rawShards) {
    const path = isRecord(sh) && text(sh.path) ? sh.path : ''
    if (!SAFE_PATH.test(path) || path.split('/').includes('..')) return fail('bad_path', path || null)
    if (paths.has(path)) return fail('bad_export', path) // 同一个路径列了两次
    paths.add(path)
    const works = isRecord(sh) && typeof sh.works === 'number' ? sh.works : 0
    plan.push({ path, sha256: isRecord(sh) && text(sh.sha256) ? sh.sha256.toLowerCase() : '', works })
    expected += works
  }
  const manifest = readManifest(mjson.value, issues)
  if (!manifest) return fail('bad_export', 'manifest.json')
  if (expected !== manifest.counts.works) return fail('incomplete', 'manifest.json')

  // 附带文件：200 或 404（当没有）；别的状态 ⇒ 没问成
  const extraRaw: Record<(typeof EXTRA_FILES)[number], unknown> = { bindings: undefined, concepts: undefined, frames: undefined }
  const extraHashes: Record<(typeof EXTRA_FILES)[number], string | null> = { bindings: null, concepts: null, frames: null }
  for (const name of EXTRA_FILES) {
    const res = await load(`${name}.json`)
    if (!res || (res.status !== 200 && res.status !== 404)) return fail('unreachable', `${name}.json`)
    if (res.status === 404) continue
    const j = parse(res.text)
    if (!j.ok) return fail('bad_json', `${name}.json`)
    if (!Array.isArray(j.value)) return fail('bad_export', `${name}.json`)
    extraRaw[name] = j.value
    extraHashes[name] = String(await opts.sha256(res.text)).toLowerCase()
  }
  const extraValues = readExtras(extraRaw, issues)

  // ③ 逐片：同路径、同哈希 ⇒ 复用（不下载）；否则下载、核哈希、逐行解析、验形、核作品数；这次下载的各片之间不许有同一篇
  const reusable = prev !== null && prev.base === base ? prev : null
  const entries = new Map<string, CommunityShardEntry>()
  const fresh: Array<{ path: string; key: string; works: EvidenceCommunityWork[] }> = []
  const seen = new Set<string>()
  for (const [si, sh] of plan.entries()) {
    const key = shardKey(sh.path, sh.sha256)
    const old = reusable ? own(reusable.shards, sh.path) : undefined
    if (old && old.key === key && old.sha256 === sh.sha256) {
      if (old.works !== sh.works) return fail('incomplete', sh.path)
      entries.set(sh.path, old)
      progress.shards.reused++
      continue
    }
    const res = await load(sh.path)
    if (!res || res.status !== 200) return fail('unreachable', sh.path)
    if (String(await opts.sha256(res.text)).toLowerCase() !== sh.sha256) return fail('hash_mismatch', sh.path)
    const rows: unknown[] = []
    for (const line of res.text.split('\n')) {
      if (!line.trim()) continue
      const j = parse(line)
      if (!j.ok) return fail('bad_json', sh.path)
      rows.push(j.value)
    }
    const found: EvidenceCommunityExportIssue[] = []
    const works = readWorkShards([rows], found, si)
    for (const i of found) issues.push(i)
    if (found.some((i) => i.code === 'not_an_object' || i.code === 'too_many_works')) return fail('bad_export', sh.path)
    if (works.length !== sh.works) return fail('incomplete', sh.path)
    for (const w of works) {
      const k = workKey(w)
      if (seen.has(k)) { issues.push({ code: 'duplicate_work', path: `shards[${si}]` }); return fail('incomplete', sh.path) }
      seen.add(k)
    }
    progress.shards.downloaded++
    fresh.push({ path: sh.path, key, works })
    entries.set(sh.path, { key, sha256: sh.sha256, works: works.length, tags: [...new Set(works.flatMap((w) => w.tags.map((t) => t.tag_key)))].sort() })
  }
  progress.shards.removed = prev ? Object.keys(prev.shards).filter((p) => !paths.has(p)).length : 0

  // 都没变（分片集合与次序、每个哈希、附带文件哈希、清单元信息）⇒ unchanged，什么都不写
  if (reusable && fresh.length === 0 && progress.shards.removed === 0
    && reusable.manifest.shards.length === plan.length && reusable.manifest.shards.every((sh, i) => sh.path === plan[i]!.path)
    && manifestMeta(reusable.manifest) === manifestMeta(manifest)
    && EXTRA_FILES.every((n) => reusable.extras[n].sha256 === extraHashes[n])) {
    return shardResult(progress, 'unchanged', null, null)
  }
  // 宿主的时钟在动存储之前问：它抛了也不会留下写到一半的东西
  const at = (opts.now ?? (() => new Date()))().toISOString()

  // ④ 动存储：先把要写的新键记进 pending（生效清单仍是旧的），再逐片写
  if (fresh.length > 0) {
    pending = [...new Set([...pending, ...fresh.map((f) => f.key)])]
    const holding: CommunityShardIndex = prev
      ? { ...prev, pending, retired }
      // 还没有生效的一版：占位索引只为记住 pending（清单里的分片不在生效清单里 ⇒ 读的人看到「还没有」）
      : { base, fetched_at: '', manifest, shards: {}, extras: { bindings: { sha256: null, value: [] }, concepts: { sha256: null, value: [] }, frames: { sha256: null, value: [] } }, pending, retired }
    if (!(await port(() => store.writeIndex(holding))).ok) return fail('store_error')
    for (const f of fresh) {
      if (!(await port(() => store.writeShard(f.key, f.works))).ok) return fail('store_error', f.path)
    }
  }

  // ⑥ 最后换索引：生效清单换成新的；旧清单里不再被引用的键退下来，下一次刷新开头才删
  const shards = Object.fromEntries(plan.map((sh) => [sh.path, entries.get(sh.path)!]))
  const nowActive = new Set(plan.map((sh) => entries.get(sh.path)!.key))
  const index: CommunityShardIndex = {
    base, fetched_at: at, manifest, shards,
    extras: {
      bindings: { sha256: extraHashes.bindings, value: extraValues.bindings },
      concepts: { sha256: extraHashes.concepts, value: extraValues.concepts },
      frames: { sha256: extraHashes.frames, value: extraValues.frames },
    },
    pending: pending.filter((k) => !nowActive.has(k)),
    retired: [...new Set([...retired, ...active])].filter((k) => !nowActive.has(k)),
  }
  if (!(await port(() => store.writeIndex(index))).ok) return fail('store_error')
  return shardResult(progress, 'updated', null, null)
}

/**
 * 按标签读分片存储：`tags` 过 `normalizeTag` 去重，只读索引里列着这些标签键的分片（按清单的次序）。
 * 多片之间同一篇作品只留先读到的一条并记数（`duplicates`）。返回的只是这些分片里的作品——不保证都带所要的标签（分片的标签清单是超集）。
 * 索引指着的分片读不到（或条数与索引对不上、不成形）⇒ `missing_shard`：如实报失败，不拿残缺的数据凑数。从不抛。
 */
export async function readCommunityShards(store: CommunityShardStore, opts: { tags: readonly string[] }): Promise<CommunityShardReadResult> {
  const tags = opts && Array.isArray(opts.tags) ? opts.tags : []
  return readShardsByKeys(store, tags.map((t) => normalizeTag(t)).filter((k): k is string => k !== null))
}

/** 按已经归一好的标签键读（合并函数用它：键只归一一次，与整份快照那条路用的是同一组键） */
async function readShardsByKeys(store: CommunityShardStore, keys: readonly string[]): Promise<CommunityShardReadResult> {
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return { ok: false, reason: 'store_error', path: null }
  const index = got.value
  if (!usableShardIndex(index)) return { ok: false, reason: 'no_index', path: null }
  const want = new Set(keys)
  const works: EvidenceCommunityWork[] = []
  const seen = new Set<string>()
  const done = new Set<string>()
  let shardsRead = 0
  let duplicates = 0
  for (const sh of index.manifest.shards) {
    const entry = own(index.shards, sh.path)
    if (!entry || done.has(sh.path)) continue
    done.add(sh.path)
    if (!entry.tags.some((t) => want.has(t))) continue
    const r = await port<unknown>(() => store.readShard(entry.key))
    if (!r.ok) return { ok: false, reason: 'store_error', path: sh.path }
    const list = r.value
    if (!Array.isArray(list) || list.length !== entry.works || !list.every((w) => isRecord(w) && typeof w.work_id === 'string' && Array.isArray(w.tags))) {
      return { ok: false, reason: 'missing_shard', path: sh.path }
    }
    shardsRead++
    for (const w of list as EvidenceCommunityWork[]) {
      const k = workKey(w)
      if (seen.has(k)) { duplicates++; continue }
      seen.add(k)
      works.push(w)
    }
  }
  return { ok: true, index, works, shards_read: shardsRead, duplicates }
}

/** 体检时一片对不上的地方：`works` 篇数、`tags` 这一片里出现过的标签键、`shape` 不是作品数组、`key` 索引里这一片的存储键与它记的校验码（或清单里的校验码）对不上 */
export type CommunityShardMismatch = 'works' | 'tags' | 'shape' | 'key'

export interface CommunityShardCheckResult {
  /** 索引里的每一片都读到了，而且与索引记的对得上 */
  ok: boolean
  /**
   * `damaged` 有缺的或对不上的片（见 `missing` / `mismatched`）；`store_error` 端口抛了（读索引时，或读某几片时——后者列在 `unreadable`），没读成不等于缺；
   * `no_index` 没有可用的索引（还没刷新成功过、索引被删了、或读回形状不可用）；完好为 null
   */
  reason: 'damaged' | 'store_error' | 'no_index' | null
  /** 索引里生效的片数 */
  shards: number
  /** 读到了而且对得上的片数 */
  checked: number
  /** 存储里没有的片（清单里的路径，按清单的次序） */
  missing: string[]
  /** 读到了但与索引记的对不上的片，各带一处对不上的地方 */
  mismatched: Array<{ path: string; why: CommunityShardMismatch }>
  /** 读的时候端口抛了的片：不知道在不在，不算缺 */
  unreadable: string[]
}

/**
 * 分片存储体检：读一次索引，再把索引里生效的每一片各读一次（不看标签、不碰待清理的键），报缺哪些片、哪些片与索引记的对不上。
 * **只读不写**——发现了问题也不修；恢复由宿主做（删掉自己存的索引再刷新一次，见接入指南）。刷新不替它发现丢片：没变的分片刷新不去读。
 * 核的是索引记着的东西：这一片在不在、篇数、出现过的标签键、作品的形状，以及索引里的键是不是「路径@校验码」且与清单里的校验码一致。
 * **核不了内容的校验码**：校验码是对导出原文算的，存储里放的是解析后的作品——篇数与标签都没变的改动（例如只改了题名）这里看不出来。
 * 读某一片时端口抛了 ⇒ 记进 `unreadable`（没读成不等于缺），其余照常查完。从不抛。
 */
export async function checkCommunityShards(store: CommunityShardStore): Promise<CommunityShardCheckResult> {
  const result: CommunityShardCheckResult = { ok: false, reason: null, shards: 0, checked: 0, missing: [], mismatched: [], unreadable: [] }
  const got = await port<unknown>(() => store.readIndex())
  if (!got.ok) return { ...result, reason: 'store_error' }
  const index = got.value
  if (!usableShardIndex(index)) return { ...result, reason: 'no_index' }
  const done = new Set<string>()
  for (const sh of index.manifest.shards) {
    const entry = own(index.shards, sh.path)
    if (!entry || done.has(sh.path)) continue
    done.add(sh.path)
    result.shards++
    if (entry.key !== shardKey(sh.path, entry.sha256) || String(sh.sha256).toLowerCase() !== entry.sha256) {
      result.mismatched.push({ path: sh.path, why: 'key' })
      continue
    }
    const r = await port<unknown>(() => store.readShard(entry.key))
    if (!r.ok) { result.unreadable.push(sh.path); continue }
    if (r.value === null || r.value === undefined) { result.missing.push(sh.path); continue }
    const why = shardMismatch(r.value, entry)
    if (why) result.mismatched.push({ path: sh.path, why })
    else result.checked++
  }
  result.reason = result.missing.length + result.mismatched.length > 0 ? 'damaged' : result.unreadable.length > 0 ? 'store_error' : null
  result.ok = result.reason === null
  return result
}

/** 存储读回的一片与索引记的哪里对不上；都对得上回 null */
function shardMismatch(list: unknown, entry: CommunityShardEntry): CommunityShardMismatch | null {
  if (!Array.isArray(list)) return 'shape'
  if (list.length !== entry.works) return 'works'
  const tags = new Set<string>()
  for (const w of list) {
    if (!isRecord(w) || typeof w.work_id !== 'string' || !Array.isArray(w.tags)) return 'shape'
    for (const t of w.tags) {
      if (!isRecord(t) || typeof t.tag_key !== 'string') return 'shape'
      tags.add(t.tag_key)
    }
  }
  const have = [...tags].sort()
  return have.length === entry.tags.length && have.every((k, i) => k === entry.tags[i]) ? null : 'tags'
}

/**
 * `mergeCommunityRecords` 的分片存储版：结果与对整份快照调 `mergeCommunityRecords` 相同，数据只从含这些标签的分片来。
 * `community.apply` 不是 `tags_and_records` 或没有标签 ⇒ 不读存储，社区为空、外部示例原样（`ok: true`）。
 * 读不成（还没有索引、分片读不到、端口抛了）⇒ 社区为空、外部示例原样、`ok: false` 并带原因——调用方据此区分「没有」与「没读成」。从不抛。
 */
export async function mergeCommunityRecordsFromShards(
  store: CommunityShardStore, input: CommunityMergeInput,
): Promise<{ community: EvidenceRecord[]; external: EvidenceRecord[]; ok: boolean; reason: CommunityShardReadFailure | null }> {
  const external = input && Array.isArray(input.external) ? [...input.external] : []
  try {
    const plan = mergePlan(input)
    if (!plan.on) return { community: [], external, ok: true, reason: null }
    const r = await readShardsByKeys(store, plan.keys)
    if (!r.ok) return { community: [], external, ok: false, reason: r.reason }
    const x = r.index.extras
    const exp: EvidenceCommunityExport = { manifest: r.index.manifest, works: r.works, bindings: x.bindings.value, concepts: x.concepts.value, frames: x.frames.value }
    return { ...mergeExportRecords(exp, r.index.fetched_at, plan.keys, plan.minVerification, input.external), ok: true, reason: null }
  } catch {
    // 存储读回的作品缺字段（引擎写进去的不会这样；值被别的东西改过）或参数形状不对：当没读成，不让装配图的地方崩
    return { community: [], external, ok: false, reason: 'store_error' }
  }
}

/**
 * 分片存储端口的内存参考实现（测试与示例用）。值进出都过一遍 JSON：存进去的与调用方手里的对象互不牵连，也顺带证明值能存成 JSON。
 * `keys()` 列出现存的分片键（排序），只给测试观察用——端口本身不需要「列出所有键」。
 */
export function createMemoryShardStore(): CommunityShardStore & { keys(): string[] } {
  let index: string | null = null
  const shards = new Map<string, string>()
  return {
    async readIndex() { return index === null ? null : (JSON.parse(index) as CommunityShardIndex) },
    async writeIndex(value) { index = JSON.stringify(value) },
    async readShard(key) { const t = shards.get(key); return t === undefined ? null : (JSON.parse(t) as EvidenceCommunityWork[]) },
    async writeShard(key, works) { shards.set(key, JSON.stringify(works)) },
    async deleteShard(key) { shards.delete(key) },
    keys() { return [...shards.keys()].sort() },
  }
}
