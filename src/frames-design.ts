/**
 * 认研究设计用的写法表：哪些标签、标题里的哪些字样说明是哪种设计，或只说明是原始研究 / 二次研究。
 * 不管先看哪一样、互相矛盾时听谁的——那在 `frames.ts` 的 `studyFrameOf`。
 * 从入口导出的只有 `FRAME_DESIGN_TAGS` 与 `FRAME_PRIMARY_HINTS`（经 `frames.ts` 转出），其余是内部实现，接入方不要依赖。
 */
import type { EvidenceStudyDesign } from './types'

export const PRIMARY: ReadonlySet<EvidenceStudyDesign> = new Set(['rct', 'non_randomised_controlled', 'cohort', 'case_control', 'cross_sectional', 'case_series', 'qualitative', 'mixed_methods'])
export const SECONDARY: ReadonlySet<EvidenceStudyDesign> = new Set(['systematic_review', 'meta_analysis', 'narrative_review'])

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
export const COHORT_SUPPORT = new Set(['longitudinal studies', 'longitudinal study', 'prospective studies', 'follow up studies'])

/**
 * 标题里明确写出的设计（0.6.9），按顺序取第一个命中的。只认明确的写法；「trial」单独出现、「open-label」这类说不准随机与否的不推设计，只算原始研究。
 * 非随机要排在随机前面（「non-randomized」里也有「randomized」）。
 */
export const TITLE_DESIGNS: ReadonlyArray<[RegExp, EvidenceStudyDesign]> = [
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
export const TITLE_PRIMARY = /\b(trial|register[- ]based|registry|nationwide|population[- ]based|longitudinal|prospective|follow[- ]up study|survey)\b/i

/** 标题里明说是二次研究的写法（0.6.7）：只用来判断「是不是原始研究」，不推具体设计 */
export const SECONDARY_TITLE = /\b(systematic(?:\s+literature)?\s+review|meta-?\s?analys[ie]s|meta-?\s?regression|umbrella\s+review|scoping\s+review|narrative\s+review|literature\s+review|review\s+of\s+(?:reviews|the\s+literature)|^(?:an?\s+)?(?:(?:updated|comprehensive|critical|systematic|brief|narrative)\s+)?review\b)/i
/** 带「review」但其实是原始研究的写法：病历 / 记录回顾 */
export const PRIMARY_REVIEW_TITLE = /\b(chart|records?|medical\s+records?|case\s+notes?|file)\s+review\b/i
