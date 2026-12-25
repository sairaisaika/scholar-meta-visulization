/**
 * 偏倚风险与证据确定性：转述评定的人给的判断，一个字也不替人评；没评过不等于低风险。
 */
import type { EvidenceCertainty, EvidenceCertaintyLevel, EvidenceRecord, EvidenceRiskOfBias } from '../types'
import type { EvidenceRobBand } from '../appraisal'
import { robBand, summarizeRiskOfBias } from '../appraisal'
import { formatMessage } from '../messages'
import type { PresentOptions } from './context'
import { context } from './context'

export interface RiskOfBiasView {
  assessed: boolean
  /** 跨工具对齐的风险档（取颜色用）；没评过为 null */
  band: EvidenceRobBand | null
  /** 「RoB 2：有一些担忧」；没评过是「未评估偏倚风险」 */
  label: string
  /** 「评定：本站编辑」；没评过为 null */
  source_text: string | null
}

/** 一项研究的偏倚风险：图上那一格（颜色按 band，文字永远是工具自己的判断）。没评过不等于低风险。 */
export function presentRiskOfBias(rob: EvidenceRiskOfBias | null | undefined, opts: PresentOptions = {}): RiskOfBiasView {
  const c = context(opts)
  const band = robBand(rob)
  if (!rob || !band) return { assessed: false, band: null, label: c.m.text.rob_not_assessed, source_text: null }
  return {
    assessed: true, band,
    label: formatMessage(c.m.text.rob_record, { tool: c.m.rob.tool[rob.tool], judgement: c.m.rob.judgement[rob.overall] }),
    source_text: formatMessage(c.m.text.rob_source, { source: rob.source }),
  }
}

export interface RiskOfBiasSummaryView {
  total: number
  assessed: number
  by_band: Record<EvidenceRobBand, number>
  /** 「偏倚风险（RoB 2）：低风险 3 · 有担忧 1 · 高风险 1」；一项都没评过为 null */
  text: string | null
  /** 「2 项没有评估」；全评过（或一项都没有）为 null */
  missing_text: string | null
}

export function presentRiskOfBiasSummary(records: readonly EvidenceRecord[], opts: PresentOptions = {}): RiskOfBiasSummaryView {
  const c = context(opts)
  const s = summarizeRiskOfBias(records)
  const parts = (Object.keys(s.by_band) as EvidenceRobBand[]).filter((b) => s.by_band[b] > 0).map((b) => `${c.m.rob.band[b]} ${c.int(s.by_band[b])}`)
  const missing = s.total - s.assessed
  return {
    total: s.total, assessed: s.assessed, by_band: s.by_band,
    text: s.assessed > 0
      ? formatMessage(c.m.text.rob_summary, { tools: s.tools.map((t) => c.m.rob.tool[t]).join(c.m.text.list_sep), parts: parts.join(c.m.text.parts_sep) })
      : null,
    missing_text: s.assessed > 0 && missing > 0 ? formatMessage(c.m.text.rob_missing, { n: c.int(missing) }) : null,
  }
}

/** GRADE 的符号写法：实心圈的个数就是等级。 */
const CERTAINTY_SYMBOL: Record<EvidenceCertaintyLevel, string> = { high: '⊕⊕⊕⊕', moderate: '⊕⊕⊕◯', low: '⊕⊕◯◯', very_low: '⊕◯◯◯' }

export interface CertaintyView {
  level: EvidenceCertaintyLevel
  /** 「低」 */
  label: string
  /** 「⊕⊕◯◯」 */
  symbol: string
  /** 「这个结论有多可靠（GRADE 证据确定性）：低——说的是「焦虑症状」；评定：某篇系统综述」 */
  text: string
  /** 这一档的标准含义（Balshem 2011） */
  meaning: string
  /** 「因为研究做法上可能有毛病、数字范围太宽，调低了」；没写理由为 null */
  reasons_text: string | null
  url: string | null
}

/** 一条证据确定性评级：等级、结局、谁评的、为什么——引擎只转述，一个字也不替人评。 */
export function presentCertainty(cert: EvidenceCertainty, opts: PresentOptions = {}): CertaintyView {
  const c = context(opts)
  const list = (xs: readonly string[]) => xs.join(c.m.text.list_sep)
  const reasons = [
    cert.rated_down_for?.length ? formatMessage(c.m.text.certainty_down, { list: list(cert.rated_down_for.map((d) => c.m.certainty.down[d])) }) : null,
    cert.rated_up_for?.length ? formatMessage(c.m.text.certainty_up, { list: list(cert.rated_up_for.map((u) => c.m.certainty.up[u])) }) : null,
  ].filter((x): x is string => x !== null)
  return {
    level: cert.level,
    label: c.m.certainty.level[cert.level],
    symbol: CERTAINTY_SYMBOL[cert.level],
    text: formatMessage(c.m.text.certainty, { level: c.m.certainty.level[cert.level], outcome: cert.outcome, source: cert.source }),
    meaning: c.m.certainty.meaning[cert.level],
    reasons_text: reasons.length > 0 ? reasons.join(c.m.text.clause_sep) : null,
    url: cert.url ?? null,
  }
}
