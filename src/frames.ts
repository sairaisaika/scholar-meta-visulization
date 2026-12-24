/**
 * 研究框架：论文层、按角色分槽的复合标签 → 同议题的三圈邻居、证据地图、缺数字的队列（0.6.4）。
 * ─────────────────────────────────────────────────────────────────────────────
 * 写法约定（0.6.12）：标签写成「vs X」表示 X 是对照（如「vs placebo」「vs Methylphenidate」）；X 是干预概念时也进对照组。
 * 分工（docs/wiki/Study-frames.md）：
 *   · 本体（有哪些概念、谁是谁的上位）归维护者的概念词表，本文件只读它；
 *   · 归类（这篇的槽是哪个概念）＝ 标签经词表解析：标签自己知道属于哪个槽，人不必选槽；
 *   · 可比（两篇算不算同一件事）＝ 本文件确定性地算，不让任何人逐对判断，也不给相似度分数——只说哪个槽对到哪一级。
 * 研究框架不带数字，永不参与数值合并；森林图仍只来自核对过的结果行（`buildSynthesisTable` 的闸不变）。
 *
 * 对齐规则：
 *   · 一个值对另一个值：同一个**具体**概念（词表里没有更下位的概念，也没标 `grouping`）⇒ exact；同一个泛概念（如「药物治疗」，词表里还有下位）、
 *     或沿 `broader` 往上（各自最多 3 级）有共同的上位 ⇒ broader；否则 none。没解析到概念的标签只能按标签键 exact。
 *     泛概念不算 exact：一篇锻炼研究顺带被打了「药物治疗」，不等于它和一篇药物综述研究的是同一个干预。研究对象不用这条（见下）。
 *   · 一个槽：任一边没有值 ⇒ unknown（不算对上也不算对不上）；双方至少有一对 exact ⇒ exact；至少一对 broader ⇒ broader；否则 none。
 *     「至少一对」而不是「全部」：一篇综述讲五种药，一项只试其中一种药的试验也该和它同组。
 *     研究对象例外：它的值是**限定条件**（病症、年龄段）。这一槽里只有「同一个概念」或「一个是另一个的上位」（ADHD 与成人 ADHD）算配上；
 *     同属一个上位的兄弟（儿童 / 成人）不算。两边各剩下配不上的值 ⇒ none——成人试验不能和儿童试验同组。
 *   · 设计槽：同一设计 exact；同为原始研究或同为二次研究 broader；一边原始一边二次 none。none 时进不了核心（0.6.7），
 *     但内容上做同一件事的原始研究仍进「缺数字的队列」——读者打开一篇综述，正要看它讲的那些原始试验。
 *   · 圈：核心＝干预与结局都 exact、其余已知的内容槽也都 exact（同一个比较、量同一个结局——森林图的前提），
 *     而且设计同档（0.6.7：一边原始研究、一边综述 / meta 分析的进相近；设计「不知道」不算不同档）；
 *     相近＝已知的内容槽没有 none、至少 2 个、干预或结局至少对到上位；
 *     相关＝前两圈之外，共享至少 1 个主题并共享至少 `minSharedTags` 个标签，或至少一个内容槽 exact。
 *     池（含种子）至少 `minPoolForShare` 篇时，出现在超过 `maxShare` 比例作品上的主题与标签不算「共享」（人人都有的词没有信息）；
 *     0.6.11 起这条也用在对齐上：干预、对照、结局里这样的概念从两边拿掉再比，拿掉后有一边空了而两边原本共享它 ⇒ common（不算对上的一组）；
 *     研究对象照旧用完整的值比较（年龄段再常见也要比），只有「一样」完全靠这样的概念撑起来时才降为 common；
 *     池更小时比例没有意义，不过滤。池里同一个作品键出现多次时只留一份（结果行多的、其次值多的），池的顺序不影响结果。
 */
import type {
  EvidenceCommunityWork, EvidenceConcept, EvidenceFrameCaveat, EvidenceFrameConceptSlot, EvidenceFrameMatch, EvidenceFrameNeighbor,
  EvidenceFrameNeighborhood, EvidenceFrameRing, EvidenceFrameSlotAlignment, EvidenceFrameTerm, EvidenceFrameValue, EvidenceStudyDesign, EvidenceStudyFrame,
} from './types'
import { EVIDENCE_FACET_SLOT, EVIDENCE_FRAME_SLOTS } from './types'
import { normalizeTag } from './tags'

const CONCEPT_SLOTS: readonly EvidenceFrameConceptSlot[] = ['subject', 'intervention', 'comparison', 'outcome']
const PRIMARY: ReadonlySet<EvidenceStudyDesign> = new Set(['rct', 'non_randomised_controlled', 'cohort', 'case_control', 'cross_sectional', 'case_series', 'qualitative', 'mixed_methods'])
const SECONDARY: ReadonlySet<EvidenceStudyDesign> = new Set(['systematic_review', 'meta_analysis', 'narrative_review'])
/** 上位最多看几级（概念词表规定 ≤ 3 级） */
const MAX_DEPTH = 3

/**
 * 常见研究设计的标签写法 → 设计取值（英文通用名，与站点无关）。键是 `normalizeTag` 之后的样子。
 * 「纵向研究」不在里面：它可以是队列，也可以是重复横断面，不替人猜。
 */
export const FRAME_DESIGN_TAGS: Readonly<Record<string, EvidenceStudyDesign>> = {
  'randomized controlled trial': 'rct', 'randomised controlled trial': 'rct', 'rct': 'rct', 'randomized clinical trial': 'rct',
  'systematic review': 'systematic_review', 'meta analysis': 'meta_analysis', 'network meta analysis': 'meta_analysis',
  'narrative review': 'narrative_review', 'cohort study': 'cohort', 'prospective cohort study': 'cohort',
  'case control study': 'case_control', 'cross sectional study': 'cross_sectional', 'case series': 'case_series',
  'qualitative study': 'qualitative', 'mixed methods': 'mixed_methods',
  // 0.6.10：读摘要的模型用这些写法报设计
  'non randomized controlled study': 'non_randomised_controlled', 'non randomised controlled study': 'non_randomised_controlled',
  // 0.6.9：MeSH 里只在这种设计上用的主题词（「Randomized Controlled Trials as Topic」是讲试验的论文，不在这里）
  // 「Cohort Studies」索引得宽、「Single-Blind Method」不代表随机：这两个只算原始研究（见 FRAME_PRIMARY_HINTS）
  'case control studies': 'case_control', 'cross sectional studies': 'cross_sectional',
  'qualitative research': 'qualitative', 'double blind method': 'rct', 'random allocation': 'rct',
}

/**
 * 只说明「这是一项原始研究」、说不出具体设计的写法（0.6.9；键是 `normalizeTag` 之后的样子）：纵向、前瞻、随访、登记、调查。
 * 它们让「设计同档」规则能区分原始研究与综述，但不推具体设计（前瞻研究可以是队列也可以是试验）。
 */
export const FRAME_PRIMARY_HINTS: ReadonlySet<string> = new Set([
  'longitudinal studies', 'longitudinal study', 'prospective studies', 'retrospective studies', 'follow up studies', 'registries',
  'surveys and questionnaires', 'health surveys', 'feasibility studies', 'cohort studies', 'single blind method',
  // 0.6.10：读摘要的模型认出是原始研究、但不属于任何一种标准设计（遗传关联、方法验证、动物或实验室研究）时报这个
  'original research',
])
/** 「Cohort Studies」与这些同时出现才推成队列研究（独立评审抽查里它单独出现时把病例对照的影像研究推成了队列） */
const COHORT_SUPPORT = new Set(['longitudinal studies', 'longitudinal study', 'prospective studies', 'follow up studies'])

/**
 * 标题里明确写出的设计（0.6.9），按顺序取第一个命中的。只认明确的写法；「trial」单独出现、「open-label」这类说不准随机与否的不推设计，只算原始研究。
 * 非随机要排在随机前面（「non-randomized」里也有「randomized」）。
 */
const TITLE_DESIGNS: ReadonlyArray<[RegExp, EvidenceStudyDesign]> = [
  [/\b(non[- ]?randomi[sz]ed|quasi[- ]?experimental)\b/i, 'non_randomised_controlled'],
  [/\b(randomi[sz]ed|double[- ]blind(ed)?|placebo[- ]controlled|sham[- ]controlled)\b/i, 'rct'],
  [/\bcase[- ]control\b/i, 'case_control'],
  [/\bcross[- ]sectional\b/i, 'cross_sectional'],
  [/\bmixed[- ]methods?\b/i, 'mixed_methods'],
  [/\b(qualitative|interview study|focus groups?|thematic analysis)\b/i, 'qualitative'],
  [/\b(case reports?|case series|a case of)\b/i, 'case_series'],
  // 标题有「cohort」但同时写着 baseline / prevalence 的，多半是对某一轮基线数据的横断面分析，不推队列
  [/^(?!.*\b(baseline|prevalence)\b).*\bcohort\b/i, 'cohort'],
]
/** 标题里只说明是原始研究的写法 */
const TITLE_PRIMARY = /\b(trial|register[- ]based|registry|nationwide|population[- ]based|longitudinal|prospective|follow[- ]up study|survey)\b/i

export const FRAME_DEFAULTS = { limit: 50, minSharedTags: 2, maxShare: 0.2, minPoolForShare: 20 } as const

/** 标题里明说是二次研究的写法（0.6.7）：只用来判断「是不是原始研究」，不推具体设计 */
const SECONDARY_TITLE = /\b(systematic(?:\s+literature)?\s+review|meta-?\s?analys[ie]s|meta-?\s?regression|umbrella\s+review|scoping\s+review|narrative\s+review|literature\s+review|review\s+of\s+(?:reviews|the\s+literature)|^(?:an?\s+)?(?:(?:updated|comprehensive|critical|systematic|brief|narrative)\s+)?review\b)/i
/** 带「review」但其实是原始研究的写法：病历 / 记录回顾 */
const PRIMARY_REVIEW_TITLE = /\b(chart|records?|medical\s+records?|case\s+notes?|file)\s+review\b/i

/** 研究框架的输入：与平台无关的最小形状（社区导出的作品用 `studyFrameFromCommunity` 换成它） */
export interface StudyFrameInput {
  work_id: string
  title?: string | null
  year?: number | null
  publication_type?: string | null
  /** 标签：社区裁决成立的、模型建议的（不计票）；同一个键两边都有时算社区的 */
  tags: ReadonlyArray<{ label: string; source: 'community' | 'model' }>
  /** 社区裁决出的研究设计（有就优先） */
  design?: EvidenceStudyDesign | null
  topic_ids?: readonly string[]
  rows?: number
}

export interface StudyFrameOptions {
  /** 额外的设计写法（键会过 `normalizeTag`），并到 `FRAME_DESIGN_TAGS` 上 */
  designTags?: Readonly<Record<string, EvidenceStudyDesign>>
}

interface ConceptIndex { sig: string; byKey: Map<string, EvidenceConcept>; byId: Map<string, EvidenceConcept>; lineage: Map<string, Set<string>>; generic: Set<string> }
const indexCache = new WeakMap<readonly EvidenceConcept[], ConceptIndex>()
/** 词表的签名：调用方改了数组（加、删、换概念）就重建索引 */
const signature = (concepts: readonly EvidenceConcept[]) => `${concepts.length}\u0000${concepts.map((c) => `${c?.id}|${c?.status}|${(c?.broader ?? []).join(',')}|${(c?.aliases ?? []).length}|${c?.grouping === true ? 1 : 0}`).join('\u0001')}`

function indexConcepts(concepts: readonly EvidenceConcept[]): ConceptIndex {
  const sig = signature(concepts)
  const hit = indexCache.get(concepts)
  if (hit && hit.sig === sig) return hit
  const byKey = new Map<string, EvidenceConcept>()
  const byId = new Map<string, EvidenceConcept>()
  for (const c of concepts) {
    if (!c || c.status !== 'active') continue
    byId.set(c.id, c)
    if (EVIDENCE_FACET_SLOT[c.facet] === null) continue
    for (const raw of [...Object.values(c.label ?? {}), ...(c.aliases ?? [])]) {
      const k = normalizeTag(raw)
      if (k && !byKey.has(k)) byKey.set(k, c)
    }
  }
  // 泛概念：词表里有别的 active 概念把它当上位，或者词表把它标成只用来归类（0.6.6）
  const generic = new Set<string>()
  for (const c of byId.values()) { for (const b of c.broader ?? []) generic.add(b); if (c.grouping === true) generic.add(c.id) }
  const out = { sig, byKey, byId, lineage: new Map<string, Set<string>>(), generic }
  indexCache.set(concepts, out)
  return out
}

/** 概念自己加上它往上最多 3 级的上位（多上位都算） */
function lineage(id: string, idx: ConceptIndex): Set<string> {
  const hit = idx.lineage.get(id)
  if (hit) return hit
  const out = new Set<string>([id])
  let frontier = [id]
  for (let d = 0; d < MAX_DEPTH && frontier.length > 0; d++) {
    const next: string[] = []
    for (const f of frontier) for (const b of idx.byId.get(f)?.broader ?? []) if (!out.has(b)) { out.add(b); next.push(b) }
    frontier = next
  }
  idx.lineage.set(id, out)
  return out
}

const designOf = (key: string, extra: ReadonlyMap<string, EvidenceStudyDesign>): EvidenceStudyDesign | null =>
  extra.get(key) ?? FRAME_DESIGN_TAGS[key] ?? null

/** 一篇论文 → 研究框架。纯函数；词表里没有的标签进 `other`，不丢 */
export function studyFrameOf(input: StudyFrameInput, concepts: readonly EvidenceConcept[], opts: StudyFrameOptions = {}): EvidenceStudyFrame {
  const idx = indexConcepts(concepts)
  const extra = new Map(Object.entries(opts.designTags ?? {}).map(([k, v]) => [normalizeTag(k) ?? k, v]))
  const slots: Record<EvidenceFrameConceptSlot, EvidenceFrameValue[]> = { subject: [], intervention: [], comparison: [], outcome: [] }
  const other: EvidenceFrameValue[] = []
  const seen = new Map<string, EvidenceFrameValue>()
  let modelDesign: EvidenceStudyDesign | null = null
  let primaryHint = false
  const hints = new Set<string>()
  // 社区的先放，同一个键模型再提一次不重复
  const ordered = [...input.tags].sort((a, b) => (a.source === b.source ? 0 : a.source === 'community' ? -1 : 1))
  for (const t of ordered) {
    const key = normalizeTag(t.label)
    if (!key || seen.has(key)) continue
    const d = designOf(key, extra)
    // 模型建议里的设计词只用来推设计；社区把设计写成了标签时，设计另有裁决（要原文出处），这个标签只当「其他标签」
    if (d && t.source === 'model') { if (!modelDesign) modelDesign = d; continue }
    if (t.source === 'model' && FRAME_PRIMARY_HINTS.has(key)) { primaryHint = true; hints.add(key); continue }
    // 0.6.12：「vs X」表示 X 是对照（与词表里已有的「vs placebo」同一种写法）。X 本身是干预概念（如另一种药）时也进对照组
    const versus = !d && !idx.byKey.has(key) && key.startsWith('vs ') ? idx.byKey.get(key.slice(3)) ?? null : null
    const concept = d ? null : versus ?? idx.byKey.get(key) ?? null
    const value: EvidenceFrameValue = { key: versus ? key.slice(3) : key, label: versus ? String(t.label).trim().replace(/^vs\.?\s+/i, '') : String(t.label).trim(), concept_id: concept?.id ?? null, source: t.source }
    seen.set(key, value)
    const slot = versus && (versus.facet === 'intervention' || versus.facet === 'comparison') ? 'comparison' : concept ? EVIDENCE_FACET_SLOT[concept.facet] : null
    if (slot) slots[slot].push(value)
    else other.push(value)
  }
  // 0.6.7：出版物形态是综述，或标题明说是综述 / meta 分析（病历回顾除外，那是原始研究），都算二次研究
  const isReview = /review/i.test(input.publication_type ?? '') || SECONDARY_TITLE.test(input.title ?? '') && !PRIMARY_REVIEW_TITLE.test(input.title ?? '')
  let design: EvidenceStudyFrame['design'] = input.design ? { value: input.design, source: 'community' } : null
  // 出版物形态是综述时，模型从标签推出的原始研究设计不用（对照实验里一篇综述被标成横断面研究）
  if (!design && modelDesign && !(isReview && PRIMARY.has(modelDesign))) design = { value: modelDesign, source: 'model' }
  if (!design && !isReview && hints.has('cohort studies') && [...hints].some((h) => COHORT_SUPPORT.has(h))) design = { value: 'cohort', source: 'model' }
  // 0.6.9：还没有设计时，看标题里有没有明确写出的设计（综述不推原始研究设计）
  const title = input.title ?? ''
  if (!design && !isReview) { const hit = TITLE_DESIGNS.find(([re]) => re.test(title)); if (hit) design = { value: hit[1], source: 'model' } }
  if (!isReview && TITLE_PRIMARY.test(title)) primaryHint = true
  const primary = design && PRIMARY.has(design.value) ? true : (design && SECONDARY.has(design.value)) || isReview ? false : primaryHint ? true : null
  return {
    work_id: input.work_id, title: input.title ?? null, year: input.year ?? null, publication_type: input.publication_type ?? null,
    design, primary, slots, other, topic_ids: [...new Set(input.topic_ids ?? [])], rows: Math.max(0, input.rows ?? 0),
  }
}

/**
 * 社区导出的一篇作品（加上可选的模型建议）→ 研究框架。只用契约里的字段。
 * 0.6.8：社区裁决为不成立（absent）的标签，模型再建议也不进框架——人说了「不是」，就不再按模型的说法分组。
 * 模型换成同一个概念的别名或正名也一样（按概念表认；概念表里没有登记的别名引擎认不出，由提供概念表的一方维护）。
 * 只压同一个概念，不连带上位、下位概念。
 */
export function studyFrameFromCommunity(
  work: EvidenceCommunityWork, concepts: readonly EvidenceConcept[],
  opts: StudyFrameOptions & { suggestions?: ReadonlyArray<{ label: string }> } = {},
): EvidenceStudyFrame {
  const design = work.facets?.design
  const decided = design && (design.decision?.state === 'accepted' || design.decision?.state === 'confirmed') ? design.value as EvidenceStudyDesign : null
  const rejected = new Set(work.tags.filter((t) => t.state === 'absent').map((t) => normalizeTag(t.tag_key) ?? t.tag_key))
  // 被否的标签在概念表里属于哪个概念：模型换成这个概念的别名或正名再建议，也算同一个（只认概念表里登记了的写法）
  const idx = indexConcepts(concepts)
  const rejectedConcepts = new Set<string>()
  for (const k of rejected) { const c = idx.byKey.get(k); if (c) rejectedConcepts.add(c.id) }
  const isRejected = (k: string): boolean => { if (rejected.has(k)) return true; const c = idx.byKey.get(k); return !!c && rejectedConcepts.has(c.id) }
  return studyFrameOf({
    work_id: work.work_id, title: work.card?.title ?? null, year: work.card?.year ?? null, publication_type: work.card?.publication_type ?? null,
    tags: [
      ...work.tags.filter((t) => t.state === 'present').map((t) => ({ label: t.label, source: 'community' as const })),
      // 社区判了「没有」的概念，模型写成「vs X」也不再进对照（0.6.13）
      ...(opts.suggestions ?? []).filter((s) => { const k = normalizeTag(s.label); return !k || (!isRejected(k) && !(k.startsWith('vs ') && isRejected(k.slice(3)))) }).map((s) => ({ label: s.label, source: 'model' as const })),
    ],
    design: decided, topic_ids: (work.card?.topics ?? []).map((t) => t.id), rows: work.rows?.length ?? 0,
  }, concepts, opts)
}

function pairSlot(a: readonly EvidenceFrameValue[], b: readonly EvidenceFrameValue[], idx: ConceptIndex, restrictive: boolean) {
  const exact = new Set<string>()
  const broader = new Set<string>()
  const pairedA = new Set<number>()
  const pairedB = new Set<number>()
  a.forEach((x, i) => b.forEach((y, j) => {
    // 泛概念只在「研究了什么」的组（干预、对照、结局）里降为上位；研究对象是限定条件，同一个概念就是一样
    if (!restrictive && x.concept_id && x.concept_id === y.concept_id && idx.generic.has(x.concept_id)) { broader.add(x.concept_id); pairedA.add(i); pairedB.add(j); return }
    if ((x.concept_id && x.concept_id === y.concept_id) || (!x.concept_id && !y.concept_id && x.key === y.key)) { exact.add(x.concept_id ?? x.key); pairedA.add(i); pairedB.add(j); return }
    if (!x.concept_id || !y.concept_id) return
    const lx = lineage(x.concept_id, idx)
    const ly = lineage(y.concept_id, idx)
    let hit = false
    for (const c of ly) if (lx.has(c)) { broader.add(c); hit = true }
    // 限定条件：兄弟（儿童 / 成人）不算配上，只有一个是另一个的上位才算
    if (hit && (!restrictive || lx.has(y.concept_id) || ly.has(x.concept_id))) { pairedA.add(i); pairedB.add(j) }
  }))
  return { exact, broader, pairedA, pairedB }
}

/** 限定条件比较前把每个值的上位也算作这一边的值（「成人 ADHD」同时说明了「成人」）；已经有的不重复 */
function withAncestors(vs: readonly EvidenceFrameValue[], idx: ConceptIndex): EvidenceFrameValue[] {
  const have = new Set(vs.map((v) => v.concept_id).filter((x): x is string => !!x))
  const out = [...vs]
  for (const v of vs) if (v.concept_id) for (const c of lineage(v.concept_id, idx)) if (!have.has(c)) { have.add(c); out.push({ key: c, label: c, concept_id: c, source: v.source }) }
  return out
}

function alignSlot(a: readonly EvidenceFrameValue[], b: readonly EvidenceFrameValue[], idx: ConceptIndex, restrictive: boolean): { match: EvidenceFrameMatch; via: string[] } {
  if (a.length === 0 || b.length === 0) return { match: 'unknown', via: [] }
  // 限定条件：两边各剩下对不上的值 ⇒ 两项研究的对象不同。0.6.13 起连上位一起比：
  // 「儿童 + ADHD」对「成人 ADHD」，后者带着「成人」，与「儿童」两边都对不上 ⇒ none（独立评审：读摘要的模型常只给「成人 ADHD」）
  if (restrictive) {
    const ea = withAncestors(a, idx), eb = withAncestors(b, idx)
    const e = pairSlot(ea, eb, idx, true)
    if (e.pairedA.size < ea.length && e.pairedB.size < eb.length) return { match: 'none', via: [] }
  }
  const { exact, broader, pairedA, pairedB } = pairSlot(a, b, idx, restrictive)
  if (restrictive && pairedA.size < a.length && pairedB.size < b.length) return { match: 'none', via: [] }
  if (exact.size > 0) return { match: 'exact', via: [...exact].sort() }
  if (broader.size > 0) return { match: 'broader', via: [...broader].sort() }
  return { match: 'none', via: [] }
}

function termOf(key: string, idx: ConceptIndex, fallback: string): EvidenceFrameTerm {
  const c = idx.byId.get(key)
  if (!c) return { key, label: fallback }
  const labels = { ...(c.label ?? {}) }
  return { key, label: labels.en ?? Object.values(labels)[0] ?? fallback, labels }
}

function alignDesign(a: EvidenceStudyFrame, b: EvidenceStudyFrame): EvidenceFrameMatch {
  if (!a.design || !b.design) return a.primary === null || b.primary === null ? 'unknown' : a.primary === b.primary ? 'broader' : 'none'
  if (a.design.value === b.design.value) return 'exact'
  if (a.primary !== null && a.primary === b.primary) return 'broader'
  return a.primary === null || b.primary === null ? 'unknown' : 'none'
}

const names = (vs: readonly EvidenceFrameValue[]) => vs.map((v) => v.label)

/** 对齐的可调参数（`alignStudyFrames` 与 `alignStudyFramePool` 相同），缺省见 `FRAME_DEFAULTS` */
type AlignOptions = { limit?: number; minSharedTags?: number; maxShare?: number; minPoolForShare?: number }
interface AlignParams { limit: number; minShared: number; maxShare: number; minPool: number }

function alignParams(opts: AlignOptions): AlignParams {
  const finite = (x: number | undefined, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d)
  return {
    limit: Math.max(0, Math.floor(finite(opts.limit, FRAME_DEFAULTS.limit))),
    minShared: Math.max(1, Math.floor(finite(opts.minSharedTags, FRAME_DEFAULTS.minSharedTags))),
    maxShare: finite(opts.maxShare, FRAME_DEFAULTS.maxShare),
    minPool: Math.max(1, Math.floor(finite(opts.minPoolForShare, FRAME_DEFAULTS.minPoolForShare))),
  }
}

/** 同一个作品键只留一份：结果行多的、其次值多的、再按内容排序，保证与池的顺序无关。`skip` 是种子的键（逐篇对齐时池里与种子同键的不要） */
function uniqueFrames(pool: readonly EvidenceStudyFrame[], skip: string | null): EvidenceStudyFrame[] {
  const unique = new Map<string, EvidenceStudyFrame>()
  const rank = (f: EvidenceStudyFrame) => [f.rows, allValues(f).length, f.design?.source === 'community' ? 1 : 0] as const
  for (const f of pool) {
    if (!f || (skip !== null && f.work_id === skip)) continue
    const prev = unique.get(f.work_id)
    if (!prev) { unique.set(f.work_id, f); continue }
    const a = rank(f), b = rank(prev)
    const better = a[0] !== b[0] ? a[0] > b[0] : a[1] !== b[1] ? a[1] > b[1] : a[2] !== b[2] ? a[2] > b[2] : JSON.stringify(f) < JSON.stringify(prev)
    if (better) unique.set(f.work_id, f)
  }
  return [...unique.values()]
}

/** 每个主题、每个标签键出现在几篇作品上（一篇里重复的只数一次）。主题与标签键分开数 */
function documentFrequency(frames: readonly EvidenceStudyFrame[]): Map<string, number> {
  const df = new Map<string, number>()
  for (const f of frames) for (const k of new Set([...f.topic_ids.map((t) => `t\u0000${t}`), ...allValues(f).map((v) => `k\u0000${v.key}`)])) df.set(k, (df.get(k) ?? 0) + 1)
  return df
}

/** 种子 × 候选 → 三圈邻居、证据地图、缺数字的队列。纯函数；池里与种子同键的作品跳过 */
export function alignStudyFrames(
  seed: EvidenceStudyFrame, pool: readonly EvidenceStudyFrame[], concepts: readonly EvidenceConcept[],
  opts: AlignOptions = {},
): EvidenceFrameNeighborhood {
  const others = uniqueFrames(pool, seed.work_id)
  // 太常见的主题与标签不算共享：按整个池（含种子）数
  return alignSeed(seed, others, others.length + 1, documentFrequency([seed, ...others]), indexConcepts(concepts), concepts, alignParams(opts))
}

/**
 * 「算不算常见」的两个判断，整池对齐与逐个种子对齐共用同一份：`n` 与 `df` 按整个池（含种子）数。
 * `informative(键)`：池不到 `minPool` 篇，或这个键出现的比例不超过 `maxShare`。
 */
function shareTests(n: number, df: ReadonlyMap<string, number>, p: AlignParams) {
  const informative = (k: string) => n < p.minPool || (df.get(k) ?? 0) / n <= p.maxShare
  // 0.6.11：出现在太多作品上的概念（这个语料里的 ADHD）对齐时从两边拿掉——人人都有的东西不说明两篇在做同一件事
  const ubiquitous = (v: EvidenceFrameValue) => !informative(`k\u0000${v.key}`)
  return { informative, ubiquitous }
}

/**
 * 整池对齐一次：池里每个作品键各当一次种子，返回各自的邻居。结果与对每一篇调 `alignStudyFrames(那一篇, pool, concepts, opts)` 逐字相同，只是快：
 *   · 「人人都有」的统计整池只做一次（逐篇调用时每个种子都重数一遍）；
 *   · 按概念及其上位、标签键、主题建倒排索引，每个种子只与「可能进圈」的作品逐组对齐，其余的一定不是邻居，直接跳过。
 * 池里同一个作品键出现多次时先只留一份（留哪一份的规则与 `alignStudyFrames` 相同），留下的那一份当种子；
 * 返回的先后＝各作品键在池里第一次出现的先后，每一项的 `seed` 就是当种子的那一份。空池回空数组。
 * 导出一整批作品的邻居时用它；只看一篇时用 `alignStudyFrames`。
 */
export function alignStudyFramePool(
  pool: readonly EvidenceStudyFrame[], concepts: readonly EvidenceConcept[],
  opts: AlignOptions = {},
): EvidenceFrameNeighborhood[] {
  const idx = indexConcepts(concepts)
  const p = alignParams(opts)
  const frames = uniqueFrames(pool, null)
  const n = frames.length
  const df = documentFrequency(frames)
  const { informative, ubiquitous } = shareTests(n, df, p)
  // 进任何一圈的必要条件（圈的定义见 alignSeed）只有两种，候选＝满足其中之一的作品，比真正的邻居只多不少：
  //   (a) 某个内容组对到「一样」或「同一个上位」——核心、相近必有，相关的第二个条件也是它；
  //   (b) 共享至少 1 个不算常见的主题，并共享至少 minShared 个不算常见的标签键——相关的第一个条件，这里按原样数。
  // (a) 的索引键：干预、对照、结局＝去掉人人都有的值以后，每个值的概念及其上位（没解析到概念的用标签键）——两边有一个键相同 ⇔ 这一组对到一样或上位；
  //   研究对象＝完整的值的概念及其上位（没解析到概念的用标签键），去掉这一篇里人人都有的值带出来的那些——只靠它们对上的会降为 common，不算对上。
  const post = (m: Map<string, number[]>, k: string, i: number) => { const a = m.get(k); if (a) a.push(i); else m.set(k, [i]) }
  const slotPost = new Map<string, number[]>(), topicPost = new Map<string, number[]>(), keyPost = new Map<string, number[]>()
  const slotTok: string[][] = [], topicTok: string[][] = [], keyTok: string[][] = []
  for (let i = 0; i < n; i++) {
    const f = frames[i]!
    const st = new Set<string>()
    for (const slot of CONCEPT_SLOTS) {
      const vs = f.slots[slot]
      if (slot === 'subject') {
        const common = new Set(vs.filter(ubiquitous).flatMap((v) => (v.concept_id ? [v.concept_id, ...lineage(v.concept_id, idx)] : [v.key])))
        for (const v of vs) {
          if (v.concept_id) { for (const c of lineage(v.concept_id, idx)) if (!common.has(c)) st.add(`${slot}\u0000c\u0000${c}`) }
          else if (!common.has(v.key)) st.add(`${slot}\u0000k\u0000${v.key}`)
        }
      } else {
        for (const v of vs) {
          if (ubiquitous(v)) continue
          if (v.concept_id) for (const c of lineage(v.concept_id, idx)) st.add(`${slot}\u0000c\u0000${c}`)
          else st.add(`${slot}\u0000k\u0000${v.key}`)
        }
      }
    }
    const tt = [...new Set(f.topic_ids)].filter((t) => informative(`t\u0000${t}`))
    const kt = [...new Set(allValues(f).map((v) => v.key))].filter((k) => informative(`k\u0000${k}`))
    slotTok.push([...st]); topicTok.push(tt); keyTok.push(kt)
    for (const k of st) post(slotPost, k, i)
    for (const k of tt) post(topicPost, k, i)
    for (const k of kt) post(keyPost, k, i)
  }
  // 记号数组：mark[j] === i 表示 j 已是种子 i 的候选；每换一个种子不用清零
  const mark = new Int32Array(n).fill(-1), topicMark = new Int32Array(n).fill(-1), countMark = new Int32Array(n).fill(-1), count = new Int32Array(n)
  const out: EvidenceFrameNeighborhood[] = []
  for (let i = 0; i < n; i++) {
    const candidates: number[] = []
    for (const k of slotTok[i]!) for (const j of slotPost.get(k)!) if (j !== i && mark[j] !== i) { mark[j] = i; candidates.push(j) }
    if (topicTok[i]!.length > 0 && keyTok[i]!.length >= p.minShared) {
      for (const k of topicTok[i]!) for (const j of topicPost.get(k)!) topicMark[j] = i
      for (const k of keyTok[i]!) for (const j of keyPost.get(k)!) {
        if (j === i || topicMark[j] !== i || mark[j] === i) continue
        const c = countMark[j] === i ? (count[j] ?? 0) + 1 : 1
        countMark[j] = i; count[j] = c
        if (c >= p.minShared) { mark[j] = i; candidates.push(j) }
      }
    }
    // 候选按池里的先后交下去，与逐篇对齐时看到的先后一致
    candidates.sort((a, b) => a - b)
    out.push(alignSeed(frames[i]!, candidates.map((j) => frames[j]!), n, df, idx, concepts, p))
  }
  return out
}

/**
 * 一个种子对一批作品。`others` 是要与种子逐组比的作品（不含种子、作品键不重复）：逐篇对齐时是整个池，整池对齐时只是候选；
 * `n` 与 `df` 总是按整个池（含种子）数的，所以「人人都有」的判断不随 `others` 变。
 */
function alignSeed(
  seed: EvidenceStudyFrame, others: readonly EvidenceStudyFrame[], n: number, df: ReadonlyMap<string, number>,
  idx: ConceptIndex, concepts: readonly EvidenceConcept[], p: AlignParams,
): EvidenceFrameNeighborhood {
  const { limit, minShared } = p
  const { informative, ubiquitous } = shareTests(n, df, p)
  const alignInformative = (slot: EvidenceFrameConceptSlot, f: EvidenceStudyFrame): { match: EvidenceFrameMatch; via: string[] } => {
    const a = seed.slots[slot], b = f.slots[slot]
    if (slot === 'subject') {
      // 研究对象是限定条件：用完整的值比较（儿童对成人照旧是 none，再常见的年龄段也要比）；
      // 只有「一样 / 同一个上位」完全靠人人都有的概念撑起来时，才降为 common（独立评审：把年龄段也拿掉会让儿童与成人研究混进核心）
      const r = alignSlot(a, b, idx, true)
      if (r.match !== 'exact' && r.match !== 'broader') return r
      const common = new Set([...a, ...b].filter(ubiquitous).flatMap((v) => (v.concept_id ? [v.concept_id, ...lineage(v.concept_id, idx)] : [v.key])))
      return r.via.every((id) => common.has(id)) ? { match: 'common', via: r.via } : r
    }
    const a2 = a.filter((v) => !ubiquitous(v)), b2 = b.filter((v) => !ubiquitous(v))
    if ((a2.length === 0 || b2.length === 0) && a.length > 0 && b.length > 0) {
      // 两边都找：同一概念两种写法、只有一种写法人人都有时，从哪一边当种子都得算出同一个结果（邻居关系对称靠这一处）
      const id = (v: EvidenceFrameValue) => v.concept_id ?? v.key
      const sharedFrom = (x: readonly EvidenceFrameValue[], y: readonly EvidenceFrameValue[]) => x.filter((v) => ubiquitous(v) && y.some((w) => id(w) === id(v)))
      const shared = [...sharedFrom(a, b), ...sharedFrom(b, a)]
      if (shared.length > 0) return { match: 'common', via: [...new Set(shared.map((v) => v.concept_id ?? v.key))].sort() }
    }
    return alignSlot(a2, b2, idx, false)
  }
  const seedKeys = new Set(allValues(seed).map((v) => v.key))
  const seedTopics = new Set(seed.topic_ids)

  const neighbors: EvidenceFrameNeighbor[] = []
  // 内容上做同一件事（干预与结局都一样、其余已知的组也一样）的作品：不论设计，都是「缺数字队列」的来源
  const sameThing = new Set<string>()
  for (const f of others) {
    const slots: EvidenceFrameSlotAlignment[] = EVIDENCE_FRAME_SLOTS.map((slot) => {
      if (slot === 'design') return { slot, match: alignDesign(seed, f), via: [], seed: seed.design ? [seed.design.value] : [], other: f.design ? [f.design.value] : [] }
      const r = alignInformative(slot, f)
      return { slot, match: r.match, via: r.via.map((id) => termOf(id, idx, id)), seed: names(seed.slots[slot]), other: names(f.slots[slot]) }
    })
    const content = slots.filter((s) => s.slot !== 'design')
    // 「只共享人人都有的」不算知道：它不说明两篇在做同一件事
    const known = content.filter((s) => s.match !== 'unknown' && s.match !== 'common')
    const at = (slot: EvidenceFrameConceptSlot) => content.find((s) => s.slot === slot)!.match
    const sharedTopics = f.topic_ids.filter((t) => seedTopics.has(t) && informative(`t\u0000${t}`)).sort()
    const sharedTags = [...new Set(allValues(f).map((v) => v.key))].filter((k) => seedKeys.has(k) && informative(`k\u0000${k}`)).sort()
    let ring: EvidenceFrameRing | null = null
    const same = at('intervention') === 'exact' && at('outcome') === 'exact' && known.every((s) => s.match === 'exact')
    if (same) sameThing.add(f.work_id)
    // 0.6.13：核心还要求对上的干预是两边的主角——一样的干预至少占每一边干预概念的一半。列了一串干预的泛泛综述（药、运动、神经反馈）
    // 只因其中一样对上了，不进核心、进相近（独立评审：一篇这样的综述占了 6 个错配里的 3 个）。
    // 按概念数（同一概念的别名算一个）；同一边里是另一个值的上位的（「兴奋剂」之于「哌甲酯」）不计入；人人都有的不计入（与对齐一致）；
    // 原始研究不受这条限制（多臂试验里那一臂的数字照样能抽），缺数字队列也不受（照旧按「做同一件事」）
    const ivVia = new Set(content.find((s) => s.slot === 'intervention')!.via.map((t) => t.key))
    const focused = (frame: EvidenceStudyFrame) => {
      if (frame.primary === true) return true
      const ids = [...new Set(frame.slots.intervention.filter((v) => !ubiquitous(v)).map((v) => v.concept_id ?? v.key))]
      const leaves = ids.filter((id) => !ids.some((other) => other !== id && idx.byId.has(other) && lineage(other, idx).has(id)))
      return leaves.length === 0 || 2 * leaves.filter((id) => ivVia.has(id)).length >= leaves.length
    }
    // 0.6.7：核心还要求设计同档——一边原始研究、一边综述 / meta 分析的进相近（设计「不知道」不算不同档）
    if (same && slots.find((s) => s.slot === 'design')!.match !== 'none' && focused(seed) && focused(f)) ring = 'core'
    else if (same) ring = 'near'
    else if (known.length >= 2 && known.every((s) => s.match !== 'none') && (at('intervention') !== 'unknown' || at('outcome') !== 'unknown')) ring = 'near'
    else if ((sharedTopics.length >= 1 && sharedTags.length >= minShared) || known.some((s) => s.match === 'exact')) ring = 'related'
    if (!ring) continue
    neighbors.push({ work_id: f.work_id, title: f.title, year: f.year, ring, primary: f.primary, rows: f.rows, slots, shared_topics: sharedTopics, shared_tags: sharedTags })
  }
  const order: Record<EvidenceFrameRing, number> = { core: 0, near: 1, related: 2 }
  const exactCount = (x: EvidenceFrameNeighbor) => x.slots.filter((s) => s.slot !== 'design' && s.match === 'exact').length
  neighbors.sort((a, b) => order[a.ring] - order[b.ring] || exactCount(b) - exactCount(a) || (b.year ?? -1) - (a.year ?? -1) || (a.work_id < b.work_id ? -1 : a.work_id > b.work_id ? 1 : 0))
  const counts: Record<EvidenceFrameRing, number> = { core: 0, near: 0, related: 0 }
  for (const x of neighbors) counts[x.ring]++

  // 证据地图：种子与核心、相近圈里的原始研究，干预 × 结局各有几篇
  const byId = new Map(others.map((f) => [f.work_id, f]))
  const mapWorks = [seed, ...neighbors.filter((x) => x.ring !== 'related').map((x) => byId.get(x.work_id)!)].filter((f) => f.primary === true)
  // 同一个概念的不同写法（MPH / Methylphenidate）并成一行；没解析到概念的按标签键
  const axis = (slot: 'intervention' | 'outcome') => {
    const terms = new Map<string, EvidenceFrameTerm>()
    for (const f of mapWorks) for (const v of f.slots[slot]) { const k = v.concept_id ?? v.key; if (!terms.has(k)) terms.set(k, termOf(k, idx, v.label)) }
    return [...terms.values()].sort((x, y) => (x.label < y.label ? -1 : x.label > y.label ? 1 : 0))
  }
  const keysOf = (f: EvidenceStudyFrame, slot: 'intervention' | 'outcome') => new Set(f.slots[slot].map((v) => v.concept_id ?? v.key))
  const interventions = axis('intervention')
  const outcomes = axis('outcome')
  const cells = interventions.map((i) => outcomes.map((o) => mapWorks.filter((f) => keysOf(f, 'intervention').has(i.key) && keysOf(f, 'outcome').has(o.key)).length))

  const queue = [
    ...(seed.primary === true && seed.rows === 0 ? [seed.work_id] : []),
    // 内容上做同一件事的原始研究（种子是综述时它们在相近圈，照样是该去抽数字的）
    ...neighbors.filter((x) => sameThing.has(x.work_id) && x.primary === true && x.rows === 0).map((x) => x.work_id),
  ]
  const caveats: EvidenceFrameCaveat[] = []
  if (concepts.length === 0) caveats.push('no_concepts')
  const seedVals = CONCEPT_SLOTS.flatMap((s) => seed.slots[s])
  if (seedVals.length > 0 && seedVals.every((v) => v.source === 'model')) caveats.push('model_only')
  if (seed.primary === false) caveats.push('seed_is_secondary')
  if (CONCEPT_SLOTS.filter((s) => seed.slots[s].length > 0).length < 2) caveats.push('few_slots')
  return {
    seed, counts, neighbors: neighbors.slice(0, limit), truncated: Math.max(0, neighbors.length - limit),
    map: { interventions, outcomes, cells, studies: mapWorks.length }, queue, caveats,
  }
}

function allValues(f: EvidenceStudyFrame): EvidenceFrameValue[] {
  return [...CONCEPT_SLOTS.flatMap((s) => f.slots[s]), ...f.other]
}

// ── 概念词表的校验（给任何标注平台用：导出前跑一遍）──────────────────────────────
export const CONCEPT_HIERARCHY_ISSUES = ['duplicate_id', 'unknown_broader', 'cross_facet_broader', 'cycle', 'too_deep', 'ambiguous_alias'] as const
export type ConceptHierarchyIssueCode = (typeof CONCEPT_HIERARCHY_ISSUES)[number]
export interface ConceptHierarchyIssue { code: ConceptHierarchyIssueCode; concept_id: string; detail: string }

/**
 * 概念词表能不能拿来对齐研究框架：id 不重复；`broader` 指向存在的、同一分面的概念；没有环；往上不超过 3 级；
 * 一个写法（归一后）只指向一个概念，不分分面——标签不带分面，同一个词在两个分面里就分不清该进哪一组。只看 active 的概念。
 */
export function checkConceptHierarchy(concepts: readonly EvidenceConcept[]): ConceptHierarchyIssue[] {
  const issues: ConceptHierarchyIssue[] = []
  const byId = new Map<string, EvidenceConcept>()
  for (const c of concepts) {
    if (!c || c.status !== 'active') continue
    if (byId.has(c.id)) issues.push({ code: 'duplicate_id', concept_id: c.id, detail: c.id })
    else byId.set(c.id, c)
  }
  const aliasOwner = new Map<string, string>()
  for (const c of byId.values()) {
    for (const b of c.broader ?? []) {
      const p = byId.get(b)
      if (!p) issues.push({ code: 'unknown_broader', concept_id: c.id, detail: b })
      else if (p.facet !== c.facet) issues.push({ code: 'cross_facet_broader', concept_id: c.id, detail: `${b} (${p.facet})` })
    }
    for (const raw of new Set([...Object.values(c.label ?? {}), ...(c.aliases ?? [])].map((x) => normalizeTag(x)).filter((k): k is string => !!k))) {
      const k = raw
      const owner = aliasOwner.get(k)
      if (owner && owner !== c.id) issues.push({ code: 'ambiguous_alias', concept_id: c.id, detail: `${raw} → ${owner}` })
      else aliasOwner.set(k, c.id)
    }
  }
  // 最长上位链：深度优先，遇到正在走的节点就是环
  const depth = new Map<string, number>()
  const walking = new Set<string>()
  const cyclic = new Set<string>()
  const longest = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!
    if (walking.has(id)) { cyclic.add(id); return 0 }
    walking.add(id)
    let d = 0
    for (const b of byId.get(id)?.broader ?? []) if (byId.has(b)) d = Math.max(d, 1 + longest(b))
    walking.delete(id)
    depth.set(id, d)
    return d
  }
  for (const id of byId.keys()) {
    const d = longest(id)
    if (d > MAX_DEPTH) issues.push({ code: 'too_deep', concept_id: id, detail: String(d) })
  }
  for (const id of [...cyclic].sort()) issues.push({ code: 'cycle', concept_id: id, detail: id })
  return issues.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : a.concept_id < b.concept_id ? -1 : a.concept_id > b.concept_id ? 1 : 0))
}
