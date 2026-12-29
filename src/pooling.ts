/**
 * 数值汇总的判据与计算：只看数字与设计，**不看记录从哪来、不知道有没有审核过**（REML + HKSJ + 预测区间，见 stats.ts）。
 * 内部用，不从入口导出：图谱走 ladder.ts 的 `assessPooling` / `poolEvidence`（多一道社区数字的闸），
 * 合成表（synthesis.ts）过完自己的结局、审核、独立性各道闸之后走这里。
 */
import type { EvidencePooledEstimate, EvidencePooling, EvidencePoolingSensitivity, EvidenceRecord } from './types'
import { EFFECT_METRICS, isEffectMetric, pointEstimate } from './effects'
import { isHighRiskOfBias } from './appraisal'
import { poolRandomEffects, Z_95 } from './stats'

/** 有点估计 */
export const hasEffect = (r: EvidenceRecord): boolean => pointEstimate(r.effect) !== null
/** 有点估计，也有区间（两端都有限） */
export const hasVariance = (r: EvidenceRecord): boolean =>
  hasEffect(r) && r.effect!.ci_low != null && r.effect!.ci_high != null &&
  Number.isFinite(r.effect!.ci_low) && Number.isFinite(r.effect!.ci_high)

/** 至少几项才汇总（Cochrane 10.10.4.3：预测区间建议研究数 ≥5） */
export const MIN_STUDIES_FOR_POOLING = 5

/** 数值够不够汇总：度量、方向、设计、区间、项数，逐条判，第一条不满足的就是理由。 */
export function assessNumbers(records: readonly EvidenceRecord[]): EvidencePooling {
  const withEffect = records.filter(hasEffect)
  if (withEffect.length === 0) return { allowed: false, reason: 'not_applicable', studies: 0 }
  const metrics = new Set(withEffect.map((r) => r.effect!.metric))
  // 度量不一致，或者度量未知（other，或接入方自己拼的、注册表里没有的：不知道它的分析尺度，无从合并）
  const metric: unknown = withEffect[0].effect!.metric
  if (metrics.size > 1 || !isEffectMetric(metric) || EFFECT_METRICS[metric].toAnalysis === null) {
    return { allowed: false, reason: 'mixed_metrics', studies: withEffect.length }
  }
  // 同一结局方向：每条都申报了「数值大＝好还是坏」且一致，否则同一根轴上左右的意思会互相抵消
  const orientations = new Set(withEffect.map((r) => r.effect!.higher_is_better ?? null)) // 缺字段＝没申报
  if (orientations.size !== 1 || orientations.has(null)) {
    return { allowed: false, reason: 'orientation_unclear', studies: withEffect.length }
  }
  // 研究设计一致（外部源恒为 null：全是 null 视为一致的「未知」，与站内申报的混在一起则不一致）
  if (new Set(withEffect.map((r) => r.study_type ?? null)).size > 1) {
    return { allowed: false, reason: 'mixed_designs', studies: withEffect.length }
  }
  const withVar = withEffect.filter(hasVariance)
  if (withVar.length !== withEffect.length) return { allowed: false, reason: 'no_variance', studies: withVar.length }
  if (withVar.length < MIN_STUDIES_FOR_POOLING) return { allowed: false, reason: 'too_few_studies', studies: withVar.length }
  return { allowed: true, reason: 'ok', studies: withVar.length }
}

/**
 * 能汇总时连数一起算（`EvidencePooling.estimate`）。先过 `assessNumbers`；放行后在度量的分析尺度上
 * 由 95% CI 反推标准误（(g(上限) − g(下限)) / 2·1.96），REML + HKSJ 汇总，再变换回原尺度。
 * 任何一步数不合法（比如患病率区间碰到 0 或 1、r 的区间碰到 ±1）⇒ `estimate: null`，判定照旧——不硬算。
 */
export function poolNumbers(records: readonly EvidenceRecord[]): EvidencePooling {
  const primary = poolCore(records)
  if (!primary.allowed) return primary
  // 敏感性分析（Cochrane Handbook v6.5 §10.14）：参与汇总的研究里有偏倚风险高的 ⇒ 去掉它们再判、再算一遍；主分析不变。
  // 没评过的不算高风险（不去掉）——「没评过」不是证据，也不是反证。
  const high = records.filter((r) => hasVariance(r) && isHighRiskOfBias(r.risk_of_bias))
  if (high.length === 0) return primary
  const rest = poolCore(records.filter((r) => !high.includes(r)))
  const sensitivity: EvidencePoolingSensitivity = {
    excluded: high.length, allowed: rest.allowed, reason: rest.reason, studies: rest.studies, estimate: rest.estimate ?? null,
  }
  return { ...primary, sensitivity }
}

/** 汇总判定 + 能汇总时的估计（不含敏感性分析）。 */
function poolCore(records: readonly EvidenceRecord[]): EvidencePooling {
  const decision = assessNumbers(records)
  if (!decision.allowed) return { ...decision, estimate: null }
  const used = records.filter(hasVariance)
  const metric = used[0].effect!.metric
  const spec = EFFECT_METRICS[metric]
  const g = spec.toAnalysis!
  const back = spec.fromAnalysis!
  const studies = used.map((r) => {
    const e = r.effect!
    const se = (g(e.ci_high!) - g(e.ci_low!)) / (2 * Z_95)
    return { y: g(pointEstimate(e)!), v: se * se } // hasVariance 已保证点估计有限
  })
  const res = poolRandomEffects(studies)
  if (!res) return { ...decision, estimate: null }
  const nums = [res.mu, res.ci_low, res.ci_high, res.pi_low, res.pi_high].map(back)
  if (!nums.every(Number.isFinite)) return { ...decision, estimate: null }
  const estimate: EvidencePooledEstimate = {
    method: 'reml_hksj', metric, k: res.k,
    estimate: nums[0], ci_low: nums[1], ci_high: nums[2], pi_low: nums[3], pi_high: nums[4],
    tau2: res.tau2, i2: res.i2, q: res.q, df: res.df,
  }
  return { ...decision, estimate }
}
