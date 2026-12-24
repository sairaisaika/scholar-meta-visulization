/**
 * 研究框架用的概念词表：建索引（写法 → 概念、往上几级的上位、哪些是泛概念）、把编号换成给人看的名字、导出前校验词表。
 * 不管一篇论文的标签怎么分组、两篇怎么对齐——那些在 `frames.ts`，它引这里，这里不回头引它。
 * 从入口导出的只有词表校验那四个名字（经 `frames.ts` 转出）；索引那几样是内部实现，接入方不要依赖。
 */
import type { EvidenceConcept, EvidenceFrameTerm } from './types'
import { EVIDENCE_FACET_SLOT } from './types'
import { normalizeTag } from './tags'

/** 上位最多看几级（概念词表规定 ≤ 3 级） */
const MAX_DEPTH = 3

/** 词表的索引：按写法找概念、按编号找概念、算过的上位、泛概念 */
export interface ConceptIndex {
  sig: string
  byKey: Map<string, EvidenceConcept>
  byId: Map<string, EvidenceConcept>
  lineage: Map<string, Set<string>>
  generic: Set<string>
}
const indexCache = new WeakMap<readonly EvidenceConcept[], ConceptIndex>()
/** 词表的签名：调用方改了数组（加、删、换概念）就重建索引 */
const signature = (concepts: readonly EvidenceConcept[]) => `${concepts.length}\u0000${concepts
  .map((c) => `${c?.id}|${c?.status}|${(c?.broader ?? []).join(',')}|${(c?.aliases ?? []).length}|${c?.grouping === true ? 1 : 0}`).join('\u0001')}`

export function indexConcepts(concepts: readonly EvidenceConcept[]): ConceptIndex {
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
export function lineage(id: string, idx: ConceptIndex): Set<string> {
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

/** 概念的名字（各语言的写法都带上）；词表里没有这个编号时用 `fallback` */
export function termOf(key: string, idx: ConceptIndex, fallback: string): EvidenceFrameTerm {
  const c = idx.byId.get(key)
  if (!c) return { key, label: fallback }
  const labels = { ...(c.label ?? {}) }
  return { key, label: labels.en ?? Object.values(labels)[0] ?? fallback, labels }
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
