/**
 * 效应量的内部性质表：每种度量在一句汇总里至少印几位小数、可以配哪几类结局。视图与合成表都只查这里，不各写一份。
 * 不管度量的数学性质（无效应值、值域、分析尺度）——那些在公开的注册表 `effects.ts` 里。
 * 本文件不直接进入口：只有 `effectDecimals` 由 `present.ts` 逐名转出（公开的名字与签名照旧），表与两个查表函数是内部的，接入方不要依赖。
 *
 * 表以契约里的度量联合为键：契约加了一种度量而这里没填，类型检查就失败。
 */
import type { EvidenceEffectMetric } from './types'

/** 有度量可配的结局类型（合成表语境里 `kind` 的一部分）。率、定性、复合、元数据这四类没有哪种度量可配，所以不在这里。 */
export type EffectOutcomeKind = 'continuous' | 'binary' | 'ordinal' | 'survival' | 'correlation'

export interface EffectTraits {
  /**
   * 一句汇总里至少印几位小数。比值、标准化效应量、相关系数、患病率的常规写法至少两位；
   * 原单位的均数差与 other 按区间宽度定，可以少到 0 位。
   */
  minDecimals: 0 | 2
  /** 这种度量可以配哪几类结局；配了别的，合成表报 `unsupported_kind_metric`。空表＝哪一类都不配。 */
  outcomeKinds: readonly EffectOutcomeKind[]
}

export const EFFECT_TRAITS: Record<EvidenceEffectMetric, EffectTraits> = {
  smd: { minDecimals: 2, outcomeKinds: ['continuous', 'ordinal'] },
  md: { minDecimals: 0, outcomeKinds: ['continuous', 'ordinal'] },
  hedges_g: { minDecimals: 2, outcomeKinds: ['continuous', 'ordinal'] },
  cohens_d: { minDecimals: 2, outcomeKinds: ['continuous', 'ordinal'] },
  or: { minDecimals: 2, outcomeKinds: ['binary', 'ordinal'] },
  rr: { minDecimals: 2, outcomeKinds: ['binary'] },
  hr: { minDecimals: 2, outcomeKinds: ['survival'] },
  r: { minDecimals: 2, outcomeKinds: ['correlation'] },
  prevalence: { minDecimals: 2, outcomeKinds: [] },
  other: { minDecimals: 0, outcomeKinds: [] },
}

/** 表里没有的写法（接入方自己拼的记录、对象原型上的名字）⇒ null，不抛 */
const traitsOf = (metric: string): EffectTraits | null =>
  (Object.prototype.hasOwnProperty.call(EFFECT_TRAITS, metric) ? EFFECT_TRAITS[metric as EvidenceEffectMetric] : null)

/** 这种度量至少印几位小数；不认识的度量按没有下限算。 */
export const effectMinDecimals = (metric: string): number => traitsOf(metric)?.minDecimals ?? 0

/** 这种度量能不能配这类结局；不认识的度量、没有度量可配的结局类型都是不能。 */
export const effectFitsOutcomeKind = (metric: string, kind: string): boolean =>
  (traitsOf(metric)?.outcomeKinds as readonly string[] | undefined)?.includes(kind) ?? false

/**
 * 一句汇总里点估计与各区间用的小数位：同一句话里位数不齐，读者会把位数差当成精度差（「0.949 至 2.08」）。
 * 按 95% 置信区间的宽度取，让宽度至少显出两位有效数字；比值等量至少 2 位（见上面的表）；最多 4 位。区间不是有限正宽度 ⇒ 2 位。
 */
export function effectDecimals(metric: EvidenceEffectMetric, ciLow: number, ciHigh: number): number {
  const width = ciHigh - ciLow
  const floor = effectMinDecimals(metric)
  if (!Number.isFinite(width) || width <= 0) return Math.max(2, floor)
  return Math.min(4, Math.max(floor, 1 - Math.floor(Math.log10(width))))
}
