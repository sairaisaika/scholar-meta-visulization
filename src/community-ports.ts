/**
 * 把一份验过形的社区导出装成宿主端口（纯内存、零 IO）：站内文章同形的作品行、账本结论、编辑层绑定、能进统计的结果行与记录；
 * 外加几个账本端口合一的 `mergeWorkTagSources`。
 * 不管导出怎么读进来（community-export.ts）、从哪拉来存在哪（community-refresh.ts、community-shards.ts）。
 */
import type {
  EvidenceCommunityExport, EvidenceCommunityWork, EvidenceDirection, EvidenceRecord, EvidenceRowEffectInput, EvidenceTagBinding, EvidenceVerification,
  EvidenceWorkTag,
} from './types'
import type { OnsiteArticleSource, TagBindingStore, WorkTagSource } from './ports'
import { normalizeWorkId } from './tagging'
import { intakeOutcomeRows, type SynthesisContext } from './synthesis'
import { COUNTED, VERIFICATION_RANK } from './community-shared'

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
  outcomes(workId: string, opts?: { minVerification?: EvidenceVerification }): Array<{
    id: string; effect: EvidenceRowEffectInput | null; direction: EvidenceDirection | null; context: Omit<SynthesisContext, 'record_id' | 'report_id'>
  }>
  /** 全部作品 → 记录与语境（社区来源；走 `intakeOutcomeRows` 的同一套验形） */
  records(opts?: { minVerification?: EvidenceVerification }): {
    records: EvidenceRecord[]; contexts: SynthesisContext[]; issues: Array<{ work_id: string; row: number | null; codes: string[] }>
  }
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
    // 同一篇的其他编号（别名与名片上的外部编号）：只用来和外部示例认同一篇，不进记录
    aliases: [...w.aliases, ...(c?.id ? [c.id] : [])],
  }
}
/** 带这些标签（引擎键）的、未撤稿的作品，一篇一行；`tagKeys` 为 null ⇒ 全部 */
export function communityArticles(exp: EvidenceCommunityExport, tagKeys: readonly string[] | null, min: EvidenceVerification) {
  const want = tagKeys ? new Set(tagKeys) : null
  return exp.works
    .filter((w) => !w.card?.is_retracted)
    .filter((w) => !want || presentTags(w).some((t) => want.has(t.tag_key)))
    .map((w) => article(w, min))
}

type WorkLookup = (id: string) => EvidenceCommunityWork | null

/** 作品键与别名（归一后）→ 作品；同一个键先到先得。 */
function workLookup(exp: EvidenceCommunityExport): WorkLookup {
  const byKey = new Map<string, EvidenceCommunityWork>()
  for (const w of exp.works) {
    for (const k of [w.work_id, ...w.aliases]) {
      const n = normalizeWorkId(k)
      if (n && !byKey.has(n)) byKey.set(n, w)
    }
  }
  return (id) => byKey.get(normalizeWorkId(id) ?? id) ?? null
}

/** 一篇作品里能进统计的结果行（到了最小核验档的，按行号排）→ `intakeOutcomeRows` 的 outcomes 形状。 */
function outcomeRows(w: EvidenceCommunityWork, min: EvidenceVerification): ReturnType<CommunityPorts['outcomes']> {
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
        ...(r.decision.issues?.includes('extraction_conflict') ? { extraction_conflict: true } : {}),
        ...(r.concept_ids ? { concept_ids: r.concept_ids } : {}),
        ...(c.timepoint_raw ? { timepoint_raw: c.timepoint_raw } : {}),
      },
    }
  })
}

/** 站内文章端口：带这些标签的、未撤稿的作品，一篇一行。 */
function articlesPort(
  exp: EvidenceCommunityExport, source: { label: string; license: string }, minVerification: EvidenceVerification,
): CommunityPorts['articles'] {
  const { label, license } = source
  return {
    label, license,
    async listArticles({ tagKeys }) {
      return communityArticles(exp, tagKeys ?? null, minVerification)
    },
  }
}

/** 账本结论端口：缺省只交「有」的结论，`with_negative` 时全交；查不到的作品不出现在结果里。 */
function workTagsPort(lookup: WorkLookup, tagStates: NonNullable<CommunityPortsOptions['tagStates']>): WorkTagSource {
  return {
    async forWorks(ids) {
      const out = new Map<string, readonly EvidenceWorkTag[]>()
      for (const id of ids) {
        const w = lookup(id)
        if (!w) continue
        out.set(id, tagStates === 'with_negative' ? w.tags : presentTags(w))
      }
      return out
    },
  }
}

/** 绑定端口：导出里编辑层的绑定，只读。 */
function bindingsPort(exp: EvidenceCommunityExport): TagBindingStore {
  return {
    async get(tagKey) { return exp.bindings.find((b) => b.tag_key === tagKey) ?? null },
    async listByTopic(topicId) { return exp.bindings.filter((b) => b.topic_id === topicId) },
    async put() { /* 只读：社区绑定由平台的编辑层经断言改 */ },
    async getMany(tagKeys) {
      const out = new Map<string, EvidenceTagBinding>()
      for (const k of tagKeys) { const b = exp.bindings.find((x) => x.tag_key === k); if (b) out.set(k, b) }
      return out
    },
  }
}

/** 全部作品 → 记录与语境：每篇的结果行走 `intakeOutcomeRows`，出来的记录补上数字的出处（核验档与裁决层级）。 */
function exportRecords(
  exp: EvidenceCommunityExport, source: { label: string; license: string }, outcomes: CommunityPorts['outcomes'],
  min: EvidenceVerification, retrievedAt: string | undefined,
): ReturnType<CommunityPorts['records']> {
  const { label, license } = source
  const records: EvidenceRecord[] = []
  const contexts: SynthesisContext[] = []
  const issues: Array<{ work_id: string; row: number | null; codes: string[] }> = []
  const retrieved_at = retrievedAt ?? (exp.manifest.generated_at || new Date().toISOString())
  for (const w of exp.works) {
    const rows = outcomes(w.work_id, { minVerification: min })
    const r = intakeOutcomeRows(article(w, min), rows, { source: 'community', source_label: label, license, retrieved_at })
    for (const rec of r.records) {
      const row = rows.find((x) => rec.id.endsWith(`/${x.id}`))
      const decision = row ? w.rows.find((x) => x.row_id === row.id)?.decision : undefined
      if (decision) {
        rec.data_provenance = {
          source_label: label, license, retrieved_at, locator: row?.context.locator ?? null, verification: decision.verification ?? 'single',
          decided_by: decision.decided_by,
        }
      }
      records.push(rec)
    }
    contexts.push(...r.contexts)
    for (const i of r.issues) issues.push({ work_id: w.work_id, row: i.row, codes: i.codes })
  }
  return { records, contexts, issues }
}

/** 把导出装成宿主端口。纯内存、零 IO；宿主自己负责拉文件、校哈希、缓存与定时刷新。 */
export function createCommunityPorts(exp: EvidenceCommunityExport, opts: CommunityPortsOptions = {}): CommunityPorts {
  const tagStates = opts.tagStates ?? 'present_only'
  const minVerification = opts.minVerification ?? 'double'
  const lookup = workLookup(exp)
  const outcomes: CommunityPorts['outcomes'] = (workId, o = {}) => {
    const w = lookup(workId)
    if (!w) return []
    const min = o.minVerification ?? minVerification
    return outcomeRows(w, min)
  }
  // 来源名与许可在装端口时取一次
  const source = { label: exp.manifest.label, license: exp.manifest.license }
  return {
    articles: articlesPort(exp, source, minVerification),
    workTags: workTagsPort(lookup, tagStates),
    bindings: bindingsPort(exp),
    outcomes,
    records(o = {}) {
      const min = o.minVerification ?? minVerification
      return exportRecords(exp, source, outcomes, min, opts.retrieved_at)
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
