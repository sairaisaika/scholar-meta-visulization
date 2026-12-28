/**
 * 社区导出的验形（纯函数、零 IO）：平台发的清单、作品分片与附带文件（绑定 / 概念 / frame）怎样读成 `EvidenceCommunityExport`——
 * 坏条目逐条报并跳过、不抛；名片进导出之前把摘要置空也在这里。
 * 不管裁决怎么算（community-decide.ts），不拉文件、不核哈希（community-refresh.ts、community-shards.ts），不装端口（community-ports.ts）。
 */
import type {
  EvidenceAnnotationKind, EvidenceAnnotationPayload, EvidenceCommunityDecision, EvidenceCommunityExport, EvidenceCommunityExportIssue,
  EvidenceCommunityExportManifest, EvidenceCommunityState, EvidenceCommunityWork, EvidenceConcept, EvidenceFacetId, EvidenceTagBinding,
  EvidenceTrustTier, EvidenceVerification, EvidenceWorkCard, EvidenceWorkTag,
} from './types'
import {
  EVIDENCE_COMMUNITY_STATES, EVIDENCE_CONTRACT_VERSION, EVIDENCE_FACET_IDS, EVIDENCE_TAG_BINDING_KINDS, EVIDENCE_TRUST_TIERS, EVIDENCE_VERIFICATIONS,
  EVIDENCE_WORK_TAG_STATES,
} from './types'
import { normalizeWorkId } from './tagging'
import { workRefOfKey } from './workref'
import { DEFAULT_COMMUNITY_POLICY } from './community-decide'
import { isRecord, text } from './community-shared'

/** 名片进仓 / 进导出之前把摘要置空：摘要不是 CC0 的一部分，只在浏览器里现取现显。 */
export function publicWorkCard(card: EvidenceWorkCard): EvidenceWorkCard {
  return { ...card, abstract: null }
}

type ReadResult =
  | { ok: true; value: EvidenceCommunityExport; issues: EvidenceCommunityExportIssue[] }
  | { ok: false; issues: EvidenceCommunityExportIssue[] }

export const COMMUNITY_EXPORT_MAX_WORKS = 200_000

const majorMinor = (v: string) => v.split('.').slice(0, 2).join('.')

// ── 读取表：一个类型的每个字段各写一个读法 ─────────────────────────────────────────────

/** 读法回它 ⇒ 这一整条不要了（为什么不要，由那个读法自己报进问题清单） */
const SKIP = Symbol('skip')
type Issues = EvidenceCommunityExportIssue[]
const skip = (issues: Issues, code: EvidenceCommunityExportIssue['code'], path: string): typeof SKIP => { issues.push({ code, path }); return SKIP }

/**
 * 一个类型的读取表：`T` 的每个字段（可选的也算）都得写「怎么从原始对象里读它」，漏写一个类型检查就失败——
 * 契约里给导出的类型加了字段，这里不跟上就编不过。
 * 表里的先后有三重意思，改次序前想清楚：读的先后、问题清单里的先后、读出来的对象里键的先后（宿主把它存成 JSON）。
 * 读法回 `undefined` ⇒ 结果里不出现这个键（只有可选字段回得了）；回 `SKIP` ⇒ 整条不要，后面的字段不再读。
 */
export type FieldReaders<T, Ctx> = { [K in keyof T]-?: (raw: Record<string, unknown>, ctx: Ctx) => T[K] | typeof SKIP }

/**
 * 照读取表做一个读取函数：把一个原始对象读成 `T`；有读法说整条不要 ⇒ null。
 * 字段的先后在这里取一次（表里写的先后），之后每读一条都照它走。
 */
export function fieldReader<T, Ctx>(readers: FieldReaders<T, Ctx>): (raw: Record<string, unknown>, ctx: Ctx) => T | null {
  const keys = Object.keys(readers) as Array<keyof T & string>
  return (raw, ctx) => {
    const out: Record<string, unknown> = {}
    for (const key of keys) {
      const value = readers[key](raw, ctx)
      if (value === SKIP) return null
      if (value !== undefined) out[key] = value
    }
    return out as T
  }
}

// ── 清单 ───────────────────────────────────────────────────────────────────────────

const numOr = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const tierOr = (v: unknown, fallback: EvidenceTrustTier): EvidenceTrustTier =>
  (typeof v === 'string' && (EVIDENCE_TRUST_TIERS as readonly string[]).includes(v) ? (v as EvidenceTrustTier) : fallback)

/** 裁决参数：缺的、类型不对的逐项退回缺省值（三类断言的最低层级缺省都是编辑层） */
function readPolicy(raw: Record<string, unknown>): EvidenceCommunityExportManifest['policy'] {
  const policy = isRecord(raw.policy) ? raw.policy : null
  const q = policy && isRecord(policy.quorum) ? policy.quorum : null
  const d = DEFAULT_COMMUNITY_POLICY
  const row = policy && isRecord(policy.row) ? policy.row : null
  const tol = row && isRecord(row.tolerance) ? row.tolerance : null
  const minTier = policy && isRecord(policy.min_tier) ? policy.min_tier : null
  return {
    quorum: {
      tier: tierOr(q?.tier, d.quorum.tier), threshold: numOr(q?.threshold, d.quorum.threshold), confidence: numOr(q?.confidence, d.quorum.confidence),
      min_independent: numOr(q?.min_independent, d.quorum.min_independent), min_disputers: numOr(q?.min_disputers, d.quorum.min_disputers),
    },
    row: {
      require_re_extraction: typeof row?.require_re_extraction === 'boolean' ? row.require_re_extraction : d.row.require_re_extraction,
      tolerance: { relative: numOr(tol?.relative, d.row.tolerance.relative), absolute: numOr(tol?.absolute, d.row.tolerance.absolute) },
    },
    min_tier: {
      binding: tierOr(minTier?.binding, 'editor'), independence: tierOr(minTier?.independence, 'editor'), appraisal: tierOr(minTier?.appraisal, 'editor'),
    },
    model_min_confidence: numOr(policy?.model_min_confidence, d.model_min_confidence),
  }
}

function readFacetVocab(raw: Record<string, unknown>): EvidenceCommunityExportManifest['facet_vocab'] {
  if (!isRecord(raw.facet_vocab)) return {}
  return Object.fromEntries(Object.entries(raw.facet_vocab).filter(([, v]) => isRecord(v) && Array.isArray(v.values)).map(([k, v]) => {
    const o = v as Record<string, unknown>
    return [k, {
      values: (o.values as unknown[]).filter(text), maps_to: o.maps_to === 'study_type' ? 'study_type' as const : null,
      locator_required: o.locator_required === true,
    }]
  }))
}

function readCounts(raw: Record<string, unknown>): EvidenceCommunityExportManifest['counts'] {
  const counts = isRecord(raw.counts) ? raw.counts : {}
  const c = (k: string) => numOr(counts[k], 0)
  return {
    works: c('works'), assertions: c('assertions'), contributors: c('contributors'), accepted: c('accepted'), pending: c('pending'), disputed: c('disputed'),
    frames: c('frames'),
  }
}

/** 清单的读取表。契约版本、导出版本、许可三项不对 ⇒ 整份清单不要（各报一条）；其余字段缺了取缺省。 */
const MANIFEST_FIELDS: FieldReaders<EvidenceCommunityExportManifest, Issues> = {
  contract: (raw, issues) => {
    if (!text(raw.contract) || !/^\d+\.\d+\.\d+$/.test(raw.contract)) return skip(issues, 'bad_manifest', 'manifest.contract')
    if (majorMinor(raw.contract) !== majorMinor(EVIDENCE_CONTRACT_VERSION)) return skip(issues, 'contract_mismatch', 'manifest.contract')
    return raw.contract
  },
  export_version: (raw, issues) => (raw.export_version !== 1 ? skip(issues, 'bad_manifest', 'manifest.export_version') : 1),
  generated_at: (raw) => (text(raw.generated_at) ? raw.generated_at : ''),
  source_commit: (raw) => (text(raw.source_commit) ? raw.source_commit : null),
  label: (raw) => (text(raw.label) ? raw.label.trim().slice(0, 100) : 'Community annotations'),
  license: (raw, issues) => (raw.license !== 'CC0-1.0' ? skip(issues, 'bad_manifest', 'manifest.license') : 'CC0-1.0'),
  repository: (raw) => (text(raw.repository) ? raw.repository : ''),
  policy: readPolicy,
  facet_vocab: readFacetVocab,
  concepts_version: (raw) => (text(raw.concepts_version) ? raw.concepts_version : ''),
  maintainers: (raw) => (Array.isArray(raw.maintainers) ? raw.maintainers.filter(text).slice(0, 100) : []),
  shards: (raw) => (Array.isArray(raw.shards) ? raw.shards.filter(isRecord).map((s) => ({
    path: text(s.path) ? s.path : '', bytes: numOr(s.bytes, 0), sha256: text(s.sha256) ? s.sha256 : '', works: numOr(s.works, 0),
  })) : []),
  counts: readCounts,
}
const readManifestFields = fieldReader(MANIFEST_FIELDS)

export function readManifest(raw: unknown, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityExportManifest | null {
  if (!isRecord(raw)) { issues.push({ code: 'not_an_object', path: 'manifest' }); return null }
  return readManifestFields(raw, issues)
}

// ── 裁决 ───────────────────────────────────────────────────────────────────────────

const TIERS = EVIDENCE_TRUST_TIERS as readonly string[]
const STATES = EVIDENCE_COMMUNITY_STATES as readonly string[]
const TAG_STATES = EVIDENCE_WORK_TAG_STATES as readonly string[]
const VERIFICATIONS = EVIDENCE_VERIFICATIONS as readonly string[]

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** 条数、人数：非负整数，别的（负数、小数、无穷大、不是数字）当没有 */
const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null)
function readQuorum(raw: unknown): EvidenceCommunityDecision['quorum'] {
  if (!isRecord(raw)) return null
  return {
    n: num(raw.n) ?? 0, add: num(raw.add) ?? 0, remove: num(raw.remove) ?? 0, unsure: num(raw.unsure) ?? 0, challengers: num(raw.challengers) ?? 0,
    challenged: raw.challenged === true, share: num(raw.share), ci_low: num(raw.ci_low), ci_high: num(raw.ci_high), z: num(raw.z) ?? 0,
    threshold: num(raw.threshold) ?? 0.5, confidence: num(raw.confidence) ?? 0.8, min_independent: num(raw.min_independent) ?? 2,
  }
}

/** 读一条作品或一条裁决时手上有的：它属于哪篇作品、问题路径、问题清单 */
interface EntryCtx { work: string; path: string; issues: Issues }

/** 裁决的读取表。没有 subject / kind、状态不认识 ⇒ 整条裁决不要；其余字段缺了取缺省，`alternatives` 与 `independence` 没有就不出现。 */
const DECISION_FIELDS: FieldReaders<EvidenceCommunityDecision, EntryCtx> = {
  work_id: (_raw, c) => c.work,
  subject: (raw, c) => (text(raw.subject) ? raw.subject : skip(c.issues, 'bad_work', c.path)),
  kind: (raw, c) => (text(raw.kind) ? (raw.kind as EvidenceAnnotationKind) : skip(c.issues, 'bad_work', c.path)),
  state: (raw, c) => (text(raw.state) && STATES.includes(raw.state) ? (raw.state as EvidenceCommunityState) : skip(c.issues, 'bad_state', `${c.path}.state`)),
  decided_by: (raw) => (text(raw.decided_by) && TIERS.includes(raw.decided_by) ? (raw.decided_by as EvidenceTrustTier) : 'contributor'),
  support: (raw) => (isRecord(raw.support) ? (raw.support as EvidenceCommunityDecision['support']) : {}),
  quorum: (raw) => readQuorum(raw.quorum),
  verification: (raw) => (text(raw.verification) && VERIFICATIONS.includes(raw.verification) ? (raw.verification as EvidenceVerification) : null),
  re_extractions: (raw) => num(raw.re_extractions) ?? 0,
  effective_id: (raw) => (text(raw.effective_id) ? raw.effective_id : null),
  value: (raw) => (text(raw.value) ? raw.value : null),
  issues: (raw) => (Array.isArray(raw.issues) ? (raw.issues.filter(text) as EvidenceCommunityDecision['issues']) : []),
  // 值没写或不是字符串的那一项不收：转成字符串的话，读者会看到字面的 undefined
  alternatives: (raw) => (Array.isArray(raw.alternatives)
    ? raw.alternatives.filter(isRecord).flatMap((a) => (text(a.value) ? [{ value: a.value, votes: num(a.votes) ?? 0 }] : []))
    : undefined),
  independence: (raw) => (isRecord(raw.independence) ? {
    study_id: String(raw.independence.study_id ?? ''), dependence_id: String(raw.independence.dependence_id ?? ''),
    independence_verified: raw.independence.independence_verified === true,
  } : undefined),
  last_changed: (raw) => (text(raw.last_changed) ? raw.last_changed : ''),
  reasons: (raw) => (Array.isArray(raw.reasons) ? raw.reasons.filter(text).slice(0, 10) : []),
}
const readDecisionFields = fieldReader(DECISION_FIELDS)

function readDecision(raw: unknown, work: string, path: string, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityDecision | null {
  if (!isRecord(raw)) { issues.push({ code: 'bad_work', path }); return null }
  return readDecisionFields(raw, { work, path, issues })
}

// ── 作品 ───────────────────────────────────────────────────────────────────────────

/** 名片：没有就是 null；有而没题名 ⇒ 整篇作品不要；带了摘要 ⇒ 置空并报一条。 */
function readCard(raw: Record<string, unknown>, { path, issues }: EntryCtx): EvidenceWorkCard | null | typeof SKIP {
  let card: EvidenceWorkCard | null = null
  if (isRecord(raw.card)) {
    const c = raw.card
    const title = c.title
    if (!text(title)) { issues.push({ code: 'bad_work', path: `${path}.card.title` }); return SKIP }
    if (c.abstract !== null && c.abstract !== undefined) issues.push({ code: 'abstract_not_allowed', path: `${path}.card.abstract` })
    const strs = (v: unknown, max: number) => (Array.isArray(v) ? v.filter(text).slice(0, max) : [])
    card = {
      id: text(c.id) ? c.id : null, doi: text(c.doi) ? c.doi : null, pmid: text(c.pmid) ? c.pmid : null, title: title.trim(),
      year: Number.isInteger(c.year) ? (c.year as number) : null, authors: strs(c.authors, 20),
      venue: isRecord(c.venue) && text(c.venue.id) && text(c.venue.name) ? {
        id: c.venue.id, name: c.venue.name, type: text(c.venue.type) ? c.venue.type : null, is_oa: typeof c.venue.is_oa === 'boolean' ? c.venue.is_oa : null,
        issn_l: text(c.venue.issn_l) ? c.venue.issn_l : null, publisher: text(c.venue.publisher) ? c.venue.publisher : null,
      } : null,
      publication_type: text(c.publication_type) ? c.publication_type : null,
      topics: Array.isArray(c.topics)
        ? c.topics.filter((t): t is { id: string; display_name: string } => isRecord(t) && text(t.id) && text(t.display_name)).slice(0, 10)
          .map((t) => ({ id: t.id, display_name: t.display_name }))
        : [],
      keywords: strs(c.keywords, 20), mesh: strs(c.mesh, 50), abstract: null, language: text(c.language) ? c.language : null,
      cited_by_count: count(c.cited_by_count),
      is_open_access: typeof c.is_open_access === 'boolean' ? c.is_open_access : null,
      oa_url: text(c.oa_url) && /^https?:\/\//i.test(c.oa_url) ? c.oa_url : null, is_retracted: c.is_retracted === true,
    }
  }
  return card
}

/** 标签结论：没有键（或整条不成形）报 bad_work，状态或裁决层级不对报 bad_state；都是这一条不要，其余照读。 */
function readTags(raw: Record<string, unknown>, { path, issues }: EntryCtx): EvidenceWorkTag[] {
  const tags: EvidenceWorkTag[] = []
  for (const [i, t] of (Array.isArray(raw.tags) ? raw.tags : []).entries()) {
    if (!isRecord(t) || !text(t.tag_key)) { issues.push({ code: 'bad_work', path: `${path}.tags[${i}]` }); continue }
    if (!text(t.state) || !TAG_STATES.includes(t.state) || !text(t.decided_by) || !TIERS.includes(t.decided_by)) {
      issues.push({ code: 'bad_state', path: `${path}.tags[${i}]` }); continue
    }
    tags.push({
      tag_key: t.tag_key, label: text(t.label) ? t.label : t.tag_key, state: t.state as EvidenceWorkTag['state'], decided_by: t.decided_by as EvidenceTrustTier,
      support: isRecord(t.support) ? (t.support as EvidenceWorkTag['support']) : {}, last_changed: text(t.last_changed) ? t.last_changed : '',
      request_id: text(t.request_id) ? t.request_id : null, ...(isRecord(t.quorum) ? { quorum: readQuorum(t.quorum) } : {}),
    })
  }
  return tags
}

/** 还没定的：没有 subject 或裁决读不成 ⇒ 这一条不要。 */
function readPending(raw: Record<string, unknown>, { work, path, issues }: EntryCtx): EvidenceCommunityWork['pending'] {
  const pending: EvidenceCommunityWork['pending'] = []
  for (const [i, p] of (Array.isArray(raw.pending) ? raw.pending : []).entries()) {
    if (!isRecord(p) || !text(p.subject)) { issues.push({ code: 'bad_work', path: `${path}.pending[${i}]` }); continue }
    const d = readDecision(p.decision, work, `${path}.pending[${i}].decision`, issues)
    if (d) pending.push({ subject: p.subject, decision: d })
  }
  return pending
}

/** 分面：没有值或裁决读不成 ⇒ 这一个分面不要。 */
function readFacets(raw: Record<string, unknown>, { work, path, issues }: EntryCtx): EvidenceCommunityWork['facets'] {
  const facets: EvidenceCommunityWork['facets'] = {}
  for (const [k, f] of Object.entries(isRecord(raw.facets) ? raw.facets : {})) {
    if (!isRecord(f) || !text(f.value)) { issues.push({ code: 'bad_work', path: `${path}.facets.${k}` }); continue }
    const d = readDecision(f.decision, work, `${path}.facets.${k}.decision`, issues)
    if (d) facets[k] = { value: f.value, decision: d, locators: Array.isArray(f.locators) ? f.locators.filter(text) : [] }
  }
  return facets
}

/** 结果行：没有行号、抄录不是「行」的形状，或裁决读不成 ⇒ 这一行不要；概念编号只留认得的分面。 */
function readRows(raw: Record<string, unknown>, { work, path, issues }: EntryCtx): EvidenceCommunityWork['rows'] {
  const rows: EvidenceCommunityWork['rows'] = []
  for (const [i, r] of (Array.isArray(raw.rows) ? raw.rows : []).entries()) {
    const input = isRecord(r) && isRecord(r.input) && r.input.kind === 'row' && isRecord(r.input.context)
      ? (r.input as Extract<EvidenceAnnotationPayload, { kind: 'row' }>)
      : null
    if (!isRecord(r) || !text(r.row_id) || !input) { issues.push({ code: 'bad_work', path: `${path}.rows[${i}]` }); continue }
    const d = readDecision(r.decision, work, `${path}.rows[${i}].decision`, issues)
    if (!d) continue
    const ids = isRecord(r.concept_ids)
      ? Object.fromEntries(
        Object.entries(r.concept_ids).filter(([f, v]) => (EVIDENCE_FACET_IDS as readonly string[]).includes(f) && text(v)),
      ) as Partial<Record<EvidenceFacetId, string>>
      : undefined
    rows.push({ row_id: r.row_id, input, ...(ids && Object.keys(ids).length > 0 ? { concept_ids: ids } : {}), decision: d })
  }
  return rows
}

/** 作品的读取表（作品键在进表之前已经验过）。名片有而没题名 ⇒ 整篇不要；标签、待定、分面、结果行里的坏条目各自跳过。 */
const WORK_FIELDS: FieldReaders<EvidenceCommunityWork, EntryCtx> = {
  work_id: (_raw, c) => c.work,
  aliases: (raw) => (Array.isArray(raw.aliases) ? raw.aliases.filter(text).slice(0, 10) : []),
  card: readCard,
  tags: readTags,
  pending: readPending,
  facets: readFacets,
  rows: readRows,
  unsure: (raw) => count(raw.unsure) ?? 0,
  updated_at: (raw) => (text(raw.updated_at) ? raw.updated_at : ''),
}
const readWorkFields = fieldReader(WORK_FIELDS)

function readWork(raw: unknown, path: string, issues: EvidenceCommunityExportIssue[]): EvidenceCommunityWork | null {
  if (!isRecord(raw) || !text(raw.work_id)) { issues.push({ code: 'bad_work', path }); return null }
  const ref = workRefOfKey(raw.work_id)
  if (!ref) { issues.push({ code: 'bad_work', path: `${path}.work_id` }); return null }
  return readWorkFields(raw, { work: raw.work_id, path, issues })
}

/**
 * 读一份社区导出：`manifest` 与若干分片（每片是作品数组，或 `{ works: [...] }`），可选的绑定 / 概念 / frame 文件。
 * 契约主次版本对不上、清单形状不对 ⇒ `ok: false`；作品条目坏的逐条报并跳过（`issues`），摘要不为空的置空并报 `abstract_not_allowed`。
 * 不校验 sha256（引擎不引 crypto）：宿主拉文件时自己按 manifest 核对。
 */
export function readCommunityExport(
  manifest: unknown, shards: readonly unknown[], extras: { bindings?: unknown; concepts?: unknown; frames?: unknown } = {},
): ReadResult {
  const issues: EvidenceCommunityExportIssue[] = []
  const m = readManifest(manifest, issues)
  if (!m) return { ok: false, issues }
  const works = readWorkShards(shards, issues)
  return { ok: true, value: { manifest: m, works, ...readExtras(extras, issues) }, issues }
}

/** 若干分片 → 验过形的作品（坏条目逐条报并跳过；同一批里重复的作品只留第一条）。`first`：问题路径里分片下标的起点。 */
export function readWorkShards(shards: readonly unknown[], issues: EvidenceCommunityExportIssue[], first = 0): EvidenceCommunityWork[] {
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

/** 附带文件（绑定 / 概念 / frame）→ 验过形的值；没给（undefined 或 null）当没有，给了但不是数组报 `not_an_object`，坏条目逐条报并跳过。 */
export function readExtras(
  extras: { bindings?: unknown; concepts?: unknown; frames?: unknown }, issues: EvidenceCommunityExportIssue[],
): Pick<EvidenceCommunityExport, 'bindings' | 'concepts' | 'frames'> {
  for (const name of ['bindings', 'concepts', 'frames'] as const) {
    if (extras[name] != null && !Array.isArray(extras[name])) issues.push({ code: 'not_an_object', path: name })
  }
  const bindings: EvidenceTagBinding[] = []
  for (const [i, b] of (Array.isArray(extras.bindings) ? extras.bindings : []).entries()) {
    if (!isRecord(b) || !text(b.tag_key) || !text(b.kind) || !(EVIDENCE_TAG_BINDING_KINDS as readonly string[]).includes(b.kind) || b.kind === 'machine') {
      issues.push({ code: 'bad_binding', path: `bindings[${i}]` }); continue
    }
    bindings.push({
      tag_key: b.tag_key, topic_id: text(b.topic_id) ? b.topic_id : null, topic_name: text(b.topic_name) ? b.topic_name : null,
      kind: b.kind as EvidenceTagBinding['kind'], confidence: null, bound_at: text(b.bound_at) ? b.bound_at : '',
      bound_by: text(b.bound_by) ? b.bound_by : null,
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
  const frames = Array.isArray(extras.frames)
    ? (extras.frames.filter((f) => isRecord(f) && text(f.key) && Array.isArray(f.record_ids)) as EvidenceCommunityExport['frames'])
    : []
  return { bindings, concepts, frames }
}
