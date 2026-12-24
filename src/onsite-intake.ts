/**
 * 站内文章怎么进引擎（纯函数、零 IO）：验形与审阅门。不管记录怎么数、怎么连（onsite-counts.ts）；输入形状在 onsite-article.ts。
 * ─────────────────────────────────────────────────────────────────────────────
 * 【生产端】宿主把自己的文章行映射成 `OnsiteArticle`（字段全是可选的，有什么给什么），交给 `intakeArticle`：
 *   · 每个字段先验形再进记录：写反的置信区间、不含点估计的区间、≤0 的比值、p = 0……都会被清掉，并回一条
 *     `EvidenceIntakeIssue` 说清楚动作（整条丢 / 清字段 / 改写 / 只标记）——这些问题可以原样回给作者看（`presentIntakeIssues`）。
 *   · 为什么这么严：阶梯（ladder.ts）按字段**有没有**决定画到哪一级，一个坏区间就能把整张图从证据缺口图抬成森林图。
 *   · 方向（direction）与点估计矛盾时，方向改为 `unclear`、「数值大＝好」清空：两者谁错了引擎判断不了，就都不拿来画「偏向谁」。
 *   · 自报显著性与 95% 区间矛盾（说显著但区间跨过无效应值，或反之）只做标记：显著性本来就只是标注，不进合成。
 *
 * 【怎么加一个字段】`intakeArticle` 先定整条要不要，再照 `FIELD_CHECKS` 从上到下逐个字段查。多收一个字段：
 *   在 `IntakeDraft` 与 `emptyDraft` 里给它一个位置，写一个检查函数，在 `FIELD_CHECKS` 里加一行，在 `recordOf` 里写它进记录的哪一格；
 *   别的字段的检查函数不用动。**表里的先后就是问题清单的先后**（对外行为，测试钉着）。
 */
import type {
  EvidenceCitationFunction, EvidenceCitationPurpose, EvidenceDirection, EvidenceEffect, EvidenceIntakeIssue, EvidenceRecord, EvidenceRiskOfBias,
  EvidenceSelfReportedClaim, EvidenceStudyDesign,
} from './types'
import {
  EVIDENCE_CITATION_DECLARERS, EVIDENCE_CITATION_FUNCTIONS, EVIDENCE_DIRECTIONS, EVIDENCE_SELF_REPORTED_CLAIMS, EVIDENCE_STUDY_DESIGNS,
} from './types'
import { EFFECT_METRICS, directionFromEffect, intervalExcludesNull, isEffectMetric } from './effects'
import { normalizeTag, TAG_MAX_LENGTH } from './tags'
import { normalizeDoi } from './doi'
import { safeHttpUrl } from './url'
import { checkRiskOfBias } from './appraisal'
import {
  ONSITE_DEFAULT_LABEL, ONSITE_DEFAULT_LICENSE, ONSITE_MAX_TAGS,
  type IntakeResult, type OnsiteArticleEffect, type OnsiteIntakeOptions, type OnsiteReference,
} from './onsite-article'

// ── 小工具 ───────────────────────────────────────────────────────────────────

/** 数字或数字样的字符串 → 有限数；其余 null。 */
function toNumber(x: unknown): number | null {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null
  if (typeof x === 'string' && /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(x)) {
    const n = Number(x)
    return Number.isFinite(n) ? n : null
  }
  return null
}
const present = (x: unknown) => x !== undefined && x !== null && !(typeof x === 'string' && x.trim() === '')

const inVocab = <T extends string>(vocab: readonly T[], x: unknown): T | null => {
  if (typeof x !== 'string') return null
  const v = x.trim().toLowerCase()
  return (vocab as readonly string[]).includes(v) ? (v as T) : null
}
/** ISO 串或 Date → ISO 串；认不出的为 null。 */
function isoTime(x: unknown): string | null {
  const d = x instanceof Date ? x : typeof x === 'string' && x.trim().length > 0 && x.length <= 64 ? new Date(x) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

/**
 * 引用用途的别名：CiTO（Peroni & Shotton 2012）里意思落在同一档的属性名 → 我们的用途。
 * 只收这张表与 `EVIDENCE_CITATION_FUNCTIONS` 本身；`cito:` 前缀、完整 IRI、大小写、连字符都不计较。
 */
const CITO_ALIASES: Readonly<Record<string, EvidenceCitationFunction>> = {
  obtainsbackgroundfrom: 'background', citesforinformation: 'background', citesasrelated: 'background',
  usesmethodin: 'uses_method',
  usesdatafrom: 'uses_data', citesasdatasource: 'uses_data',
  confirms: 'confirms', supports: 'confirms',
  disputes: 'disputes', refutes: 'disputes', disagreeswith: 'disputes',
}
const MAX_FUNCTIONS_PER_REFERENCE = 16

function citationFunction(x: unknown): EvidenceCitationFunction | null {
  if (typeof x !== 'string' || x.length > 120) return null
  const v = x.trim().toLowerCase().replace(/^(https?:\/\/purl\.org\/spar\/cito\/|cito:)/, '')
  const own = v.replace(/[\s-]+/g, '_')
  if ((EVIDENCE_CITATION_FUNCTIONS as readonly string[]).includes(own)) return own as EvidenceCitationFunction
  return Object.prototype.hasOwnProperty.call(CITO_ALIASES, v.replace(/[\s_-]+/g, '')) ? CITO_ALIASES[v.replace(/[\s_-]+/g, '')] : null
}

/** 一条参考文献的用途：认得出的按词表顺序去重；`bad` ＝ 有认不出的用途或标注人。 */
function citationPurpose(ref: OnsiteReference): { value: EvidenceCitationPurpose | null; bad: boolean } {
  const listed = typeof ref.functions === 'string' ? [ref.functions] : Array.isArray(ref.functions) ? ref.functions.slice(0, MAX_FUNCTIONS_PER_REFERENCE) : []
  const raw = listed.filter((f) => present(f))
  if (raw.length === 0) return { value: null, bad: present(ref.functions) && typeof ref.functions !== 'string' && !Array.isArray(ref.functions) }
  const declared_by = present(ref.declared_by) ? inVocab(EVIDENCE_CITATION_DECLARERS, ref.declared_by) : 'author'
  if (!declared_by) return { value: null, bad: true }
  const got = new Set<EvidenceCitationFunction>()
  let bad = Array.isArray(ref.functions) && ref.functions.length > MAX_FUNCTIONS_PER_REFERENCE
  for (const f of raw) {
    const fn = citationFunction(f)
    if (fn) got.add(fn)
    else bad = true
  }
  const functions = EVIDENCE_CITATION_FUNCTIONS.filter((f) => got.has(f))
  return { value: functions.length > 0 ? { functions, declared_by } : null, bad }
}

// ── 草稿：各字段的检查往里写，后面的检查与最后的记录从里读 ─────────────────────────────

/**
 * 查到一半的文章。每个检查函数只写自己那一格（问题都压进 `issues`）；要用到别的字段查完的结果时也从这里读：
 * 方向、自报显著性与效应量互相核对（`checkEffectConsistency`），链接缺了拿 DOI 顶（`recordOf`）。
 */
export interface IntakeDraft {
  issues: EvidenceIntakeIssue[]
  year: number | null
  url: string | null
  /** 归一后的 DOI 链接（`https://doi.org/…`） */
  doi: string | null
  tags: string[]
  authors: string[]
  study_type: EvidenceStudyDesign | null
  publication_type: string | null
  self_reported_claim: EvidenceSelfReportedClaim | null
  direction: EvidenceDirection | null
  effect: EvidenceEffect | null
  risk_of_bias: EvidenceRiskOfBias | null
  reviewed_at: string | null
  references: string[]
  purposes: Map<string, EvidenceCitationPurpose>
}

const emptyDraft = (): IntakeDraft => ({
  issues: [], year: null, url: null, doi: null, tags: [], authors: [], study_type: null, publication_type: null, self_reported_claim: null,
  direction: null, effect: null, risk_of_bias: null, reviewed_at: null, references: [], purposes: new Map(),
})

/** 一个字段的检查：看文章的原始字段，把验过的值写进草稿，不对的压一条问题。从不抛。 */
export type FieldCheck = (a: Record<string, unknown>, draft: IntakeDraft, opts: OnsiteIntakeOptions) => void

// ── 每个字段一个检查函数（次序同下面的表）──────────────────────────────────────────────

/** 年份：显式 year 优先，其次 published_at */
const checkYear: FieldCheck = (a, draft, opts) => {
  const maxYear = opts.maxYear ?? new Date().getUTCFullYear() + 1
  if (present(a.year)) {
    const y = toNumber(a.year)
    if (y !== null && Number.isInteger(y) && y >= 1000 && y <= maxYear) draft.year = y
    else draft.issues.push({ code: 'invalid_year', field: 'year', action: 'field_cleared' })
  } else if (present(a.published_at)) {
    const d = a.published_at instanceof Date ? a.published_at : typeof a.published_at === 'string' ? new Date(a.published_at) : null
    const y = d && !Number.isNaN(d.getTime()) ? d.getUTCFullYear() : null
    if (y !== null && y >= 1000 && y <= maxYear) draft.year = y
    else draft.issues.push({ code: 'invalid_year', field: 'published_at', action: 'field_cleared' })
  }
}

const checkUrl: FieldCheck = (a, draft) => {
  if (present(a.url)) {
    draft.url = safeHttpUrl(a.url)
    if (!draft.url) draft.issues.push({ code: 'invalid_url', field: 'url', action: 'field_cleared' })
  }
}

const checkDoi: FieldCheck = (a, draft) => {
  if (present(a.doi)) {
    const d = normalizeDoi(a.doi)
    if (d) draft.doi = `https://doi.org/${d}`
    else draft.issues.push({ code: 'invalid_doi', field: 'doi', action: 'field_cleared' })
  }
}

/** 标签：原文去首尾空白保留；归一后重复的只留第一个写法；空的、太长的丢掉 */
const checkTags: FieldCheck = (a, draft, opts) => {
  const maxTags = opts.maxTags ?? ONSITE_MAX_TAGS
  const seen = new Set<string>()
  let badTag = false
  let tooMany = false
  for (const raw of Array.isArray(a.tags) ? a.tags : []) {
    const key = normalizeTag(raw)
    if (!key || typeof raw !== 'string' || raw.trim().length > TAG_MAX_LENGTH * 2) { badTag = true; continue }
    if (seen.has(key)) continue
    if (draft.tags.length >= maxTags) { tooMany = true; continue }
    seen.add(key)
    draft.tags.push(raw.trim())
  }
  if (badTag) draft.issues.push({ code: 'tag_invalid', field: 'tags', action: 'field_cleared' })
  if (tooMany) draft.issues.push({ code: 'too_many_tags', field: 'tags', action: 'value_adjusted' })
}

const checkAuthors: FieldCheck = (a, draft) => {
  draft.authors = (Array.isArray(a.authors) ? a.authors : [])
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter((x) => x.length > 0 && x.length <= 200)
    .slice(0, 20)
}

const checkStudyDesign: FieldCheck = (a, draft) => {
  if (present(a.study_design)) {
    draft.study_type = inVocab(EVIDENCE_STUDY_DESIGNS, a.study_design)
    if (!draft.study_type) draft.issues.push({ code: 'unknown_study_design', field: 'study_design', action: 'field_cleared' })
  }
}

const checkPublicationType: FieldCheck = (a, draft) => {
  draft.publication_type = typeof a.publication_type === 'string' && a.publication_type.trim().length > 0 && a.publication_type.trim().length <= 40
    ? a.publication_type.trim().toLowerCase()
    : null
}

const checkClaim: FieldCheck = (a, draft) => {
  if (present(a.claim)) {
    draft.self_reported_claim = inVocab(EVIDENCE_SELF_REPORTED_CLAIMS, a.claim)
    if (!draft.self_reported_claim) draft.issues.push({ code: 'unknown_claim', field: 'claim', action: 'field_cleared' })
  }
}

const checkDirection: FieldCheck = (a, draft) => {
  if (present(a.direction)) {
    draft.direction = inVocab(EVIDENCE_DIRECTIONS, a.direction)
    if (!draft.direction) draft.issues.push({ code: 'unknown_direction', field: 'direction', action: 'field_cleared' })
  }
}

function intakeEffect(raw: unknown, issues: EvidenceIntakeIssue[]): EvidenceEffect | null {
  if (!present(raw)) return null
  if (typeof raw !== 'object') { issues.push({ code: 'unknown_metric', field: 'effect', action: 'field_cleared' }); return null }
  const e = raw as OnsiteArticleEffect
  if (!isEffectMetric(e.metric)) { issues.push({ code: 'unknown_metric', field: 'effect.metric', action: 'field_cleared' }); return null }
  const spec = EFFECT_METRICS[e.metric]
  const outOfDomain = spec.nullValue === 1 ? 'ratio_not_positive' as const : 'value_out_of_range' as const
  // 点估计：没填 ⇒ null（只有精确 p 与样本量也收）；填了但不合法 ⇒ 只清点估计，p 与样本量照收
  let value: number | null = null
  if (present(e.value)) {
    const v = toNumber(e.value)
    if (v === null) issues.push({ code: 'effect_not_finite', field: 'effect.value', action: 'field_cleared' })
    else if (!spec.inDomain(v)) issues.push({ code: outOfDomain, field: 'effect.value', action: 'field_cleared' })
    else value = v
  }

  let ci_low: number | null = null
  let ci_high: number | null = null
  const hasLo = present(e.ci_low)
  const hasHi = present(e.ci_high)
  if (hasLo || hasHi) {
    const lo = toNumber(e.ci_low)
    const hi = toNumber(e.ci_high)
    // 区间要跟着点估计走：没有点估计，区间核不了（点估计在不在区间里），也画不了森林图的那一行
    if (value === null) issues.push({ code: 'ci_without_estimate', field: 'effect.ci', action: 'field_cleared' })
    else if (lo === null || hi === null) issues.push({ code: 'ci_incomplete', field: 'effect.ci', action: 'field_cleared' })
    else if (!spec.inDomain(lo) || !spec.inDomain(hi)) issues.push({ code: outOfDomain, field: 'effect.ci', action: 'field_cleared' })
    else if (lo >= hi) issues.push({ code: 'ci_inverted', field: 'effect.ci', action: 'field_cleared' })
    else if (value < lo || value > hi) issues.push({ code: 'ci_excludes_estimate', field: 'effect.ci', action: 'field_cleared' })
    else { ci_low = lo; ci_high = hi }
  }

  let n: number | null = null
  if (present(e.n)) {
    const x = toNumber(e.n)
    if (x !== null && Number.isInteger(x) && x > 0) n = x
    else issues.push({ code: 'n_invalid', field: 'effect.n', action: 'field_cleared' })
  }
  let p_value: number | null = null
  if (present(e.p_value)) {
    const x = toNumber(e.p_value)
    if (x !== null && x > 0 && x <= 1) p_value = x
    else issues.push({ code: 'p_invalid', field: 'effect.p_value', action: 'field_cleared' })
  }
  const higher_is_better = typeof e.higher_is_better === 'boolean' ? e.higher_is_better : null
  // 点估计、样本量、精确 p 一样都没留下 ⇒ 这条效应量没有可用的内容
  if (value === null && n === null && p_value === null) return null
  return { metric: e.metric, value, ci_low, ci_high, n, higher_is_better, p_value }
}

const checkEffect: FieldCheck = (a, draft) => {
  draft.effect = intakeEffect(a.effect, draft.issues)
}

/** 效应量与方向、自报显著性、p 互相核对：要排在这三样都查完之后 */
const checkEffectConsistency: FieldCheck = (_a, draft) => {
  const { effect, direction, self_reported_claim: claim } = draft
  if (!effect) return
  const derived = directionFromEffect(effect)
  if ((direction === 'favours' || direction === 'against') && (derived === 'favours' || derived === 'against') && derived !== direction) {
    draft.issues.push({ code: 'direction_conflicts_effect', field: 'direction', action: 'value_adjusted' })
    draft.direction = 'unclear'
    effect.higher_is_better = null
  } else if (direction === null && derived !== null) {
    draft.direction = derived
  }
  const excludes = intervalExcludesNull(effect)
  if (excludes !== null) {
    if ((claim === 'significant' && !excludes) || (claim === 'non_significant' && excludes)) {
      draft.issues.push({ code: 'claim_conflicts_ci', field: 'claim', action: 'flagged' })
    }
    const p = effect.p_value
    if (p != null && ((p <= 0.04 && !excludes) || (p >= 0.06 && excludes))) {
      draft.issues.push({ code: 'p_conflicts_ci', field: 'effect.p_value', action: 'flagged' })
    }
  }
}

const checkRiskOfBiasField: FieldCheck = (a, draft) => {
  const rob = checkRiskOfBias(a.risk_of_bias)
  if (rob.issue) draft.issues.push(rob.issue)
  draft.risk_of_bias = rob.value
}

const checkReviewedAt: FieldCheck = (a, draft, opts) => {
  draft.reviewed_at = isoTime(a.reviewed_at)
  if (opts.requireReview && !draft.reviewed_at) draft.issues.push({ code: 'awaiting_review', field: 'reviewed_at', action: 'flagged' })
}

/** 参考文献与引用用途：DOI 归一去重，最多 500 条 */
const checkReferences: FieldCheck = (a, draft) => {
  const refSeen = new Set<string>()
  let badPurpose = false
  for (const ref of Array.isArray(a.references) ? a.references : []) {
    const obj = ref && typeof ref === 'object' ? (ref as OnsiteReference) : null
    const d = normalizeDoi(typeof ref === 'string' ? ref : obj ? obj.doi : null)
    if (d && !refSeen.has(d)) { refSeen.add(d); draft.references.push(d) }
    if (d && obj && (present(obj.functions) || present(obj.declared_by))) {
      const p = citationPurpose(obj)
      if (p.bad) badPurpose = true
      // 同一条参考文献写了两次：同一个人标的用途合起来；不同的人标的，留先写的那份
      const cur = draft.purposes.get(d)
      if (p.value && !cur) draft.purposes.set(d, p.value)
      else if (p.value && cur && cur.declared_by === p.value.declared_by) {
        const all = new Set([...cur.functions, ...p.value.functions])
        cur.functions = EVIDENCE_CITATION_FUNCTIONS.filter((f) => all.has(f))
      }
    }
    if (draft.references.length >= 500) break
  }
  if (badPurpose) draft.issues.push({ code: 'unknown_citation_function', field: 'references', action: 'field_cleared' })
}

/** 顺序表：从上到下逐个查，**行序就是问题清单的先后**。加一个字段＝加一个检查函数，再在这里加一行。 */
export const FIELD_CHECKS: readonly FieldCheck[] = [
  checkYear,
  checkUrl,
  checkDoi,
  checkTags,
  checkAuthors,
  checkStudyDesign,
  checkPublicationType,
  checkClaim,
  checkDirection,
  checkEffect,
  checkEffectConsistency,
  checkRiskOfBiasField,
  checkReviewedAt,
  checkReferences,
]

// ── 入库 ──────────────────────────────────────────────────────────────────────

/** 查完的草稿 → 记录（对象里键的先后也是对外的样子） */
function recordOf(id: string, title: string, draft: IntakeDraft, opts: OnsiteIntakeOptions): EvidenceRecord {
  const source = opts.source === 'community' ? 'community' : 'onsite'
  return {
    id: `${source}:${id}`,
    source,
    external_id: id,
    title,
    year: draft.year,
    authors: draft.authors,
    doi: draft.doi,
    url: draft.url ?? draft.doi,
    topic_ids: [],
    study_type: draft.study_type,
    publication_type: draft.publication_type,
    self_reported_claim: draft.self_reported_claim,
    direction: draft.direction,
    effect: draft.effect,
    cited_by_count: null,
    is_retracted: false,
    is_open_access: null,
    provenance: {
      source_label: opts.source_label ?? ONSITE_DEFAULT_LABEL,
      license: opts.license ?? ONSITE_DEFAULT_LICENSE,
      retrieved_at: opts.retrieved_at ?? new Date().toISOString(),
    },
    tags: draft.tags,
    ...(draft.risk_of_bias ? { risk_of_bias: draft.risk_of_bias } : {}),
    ...(draft.reviewed_at ? { reviewed_at: draft.reviewed_at } : {}),
  }
}

/**
 * 一篇站内文章 → 一条 `EvidenceRecord`（或 null）+ 问题清单。**从不抛**：宿主的一行脏数据不该让整页读图崩掉。
 */
export function intakeArticle(article: unknown, opts: OnsiteIntakeOptions = {}): IntakeResult {
  const dropped = (code: EvidenceIntakeIssue['code'], field: string): IntakeResult =>
    ({ record: null, issues: [{ code, field, action: 'record_dropped' }], references: [], purposes: new Map() })
  if (!article || typeof article !== 'object') return dropped('missing_id', 'id')
  const a = article as Record<string, unknown>

  const idRaw = typeof a.id === 'number' && Number.isFinite(a.id) ? String(a.id) : typeof a.id === 'string' ? a.id.trim() : ''
  if (idRaw.length === 0 || idRaw.length > 128) return dropped('missing_id', 'id')
  const title = typeof a.title === 'string' ? a.title.trim() : ''
  if (title.length === 0 || title.length > 1000) return dropped('missing_title', 'title')
  if (a.is_public === false) return dropped('not_public', 'is_public')
  if (a.is_retracted === true) return dropped('retracted', 'is_retracted')

  const draft = emptyDraft()
  for (const check of FIELD_CHECKS) check(a, draft, opts)
  return { record: recordOf(idRaw, title, draft, opts), issues: draft.issues, references: draft.references, purposes: draft.purposes }
}

/** 这条记录有没有有效的审阅时间（接入方自己映射出来的记录也认，只要是认得出的时间）。 */
export function isReviewed(record: Pick<EvidenceRecord, 'reviewed_at'>): boolean {
  return typeof record.reviewed_at === 'string' && !Number.isNaN(Date.parse(record.reviewed_at))
}

/**
 * 审阅门槛（0.4.0）：站内记录只留审阅过的，其余数一个 `pending`（「另有 n 篇在等审阅」）。外部记录不受影响，原样留下。
 * 服务层在设置 `onsite.reviewGate: 'reviewed_only'` 时替宿主调；不用服务门面的接入方在自己的查询里过滤，或者调它。
 */
export function applyReviewGate<R extends Pick<EvidenceRecord, 'source' | 'reviewed_at'>>(records: readonly R[]): { records: R[]; pending: number } {
  const kept: R[] = []
  let pending = 0
  for (const r of records) {
    if (r.source !== 'onsite' || isReviewed(r)) kept.push(r)
    else pending++
  }
  return { records: kept, pending }
}

/** 一批文章入库；只把有问题的文章列进 `issues`。 */
export function intakeArticles(articles: readonly unknown[], opts: OnsiteIntakeOptions = {}) {
  const retrieved_at = opts.retrieved_at ?? new Date().toISOString()
  const records: EvidenceRecord[] = []
  const references = new Map<string, string[]>()
  const purposes = new Map<string, Map<string, EvidenceCitationPurpose>>()
  const issues: Array<{ article_id: string | null; issues: EvidenceIntakeIssue[] }> = []
  for (const a of articles) {
    const r = intakeArticle(a, { ...opts, retrieved_at })
    if (r.record) {
      records.push(r.record)
      if (r.references.length > 0) references.set(r.record.id, r.references)
      if (r.purposes && r.purposes.size > 0) purposes.set(r.record.id, r.purposes)
    }
    if (r.issues.length > 0) {
      const id = a && typeof a === 'object' ? (a as { id?: unknown }).id : null
      issues.push({ article_id: typeof id === 'string' || typeof id === 'number' ? String(id) : null, issues: r.issues })
    }
  }
  return { records, references, purposes, issues }
}
