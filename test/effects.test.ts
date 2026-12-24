/**
 * 特征测试（只钉现状，不带场景标记）：效应量度量注册表 `src/effects.ts` 的直接测试——
 * 每种度量的无效应值、值域的边、分析尺度的来回，以及方向与「区间排除无效应」两条判断。
 * 以前只经过入库验形与汇总间接走到；把「同一条规则只留一处」之前先有这一份。
 */
import { EFFECT_METRICS, directionFromEffect, effectMetricsMatchContract, intervalExcludesNull, isEffectMetric, pointEstimate } from '../src/effects'
import { EVIDENCE_EFFECT_METRICS } from '../src/types'
import type { EvidenceEffectMetric } from '../src/types'

describe('特征：效应量度量注册表', () => {
  it('注册表与契约值域同源；每一项的 metric 就是它的键', () => {
    expect(effectMetricsMatchContract()).toBe(true)
    expect(Object.keys(EFFECT_METRICS)).toEqual(['smd', 'md', 'hedges_g', 'cohens_d', 'or', 'rr', 'hr', 'r', 'prevalence', 'other'])
    for (const m of EVIDENCE_EFFECT_METRICS) expect(EFFECT_METRICS[m].metric).toBe(m)
  })

  it('无效应值：差值类与相关系数是 0，比值类是 1，患病率与 other 没有', () => {
    expect(Object.fromEntries(EVIDENCE_EFFECT_METRICS.map((m) => [m, EFFECT_METRICS[m].nullValue]))).toEqual({
      smd: 0, md: 0, hedges_g: 0, cohens_d: 0, or: 1, rr: 1, hr: 1, r: 0, prevalence: null, other: null,
    })
  })

  it.each<[EvidenceEffectMetric, number[], number[]]>([
    ['smd', [-1e9, 0, 3.5], [NaN, Infinity, -Infinity]],
    ['md', [-5, 0], [NaN, Infinity]],
    ['hedges_g', [0.2], [NaN]],
    ['cohens_d', [-0.2], [Infinity]],
    ['or', [1e-9, 1, 50], [0, -1, NaN, Infinity]],
    ['rr', [0.5], [0, -0.5]],
    ['hr', [2], [0, -2]],
    ['r', [-1, 0, 1], [-1.0001, 1.0001, NaN]],
    ['prevalence', [0, 0.5, 1], [-0.0001, 1.0001, NaN]],
    ['other', [-1e9, 0, 1e9], [NaN, Infinity]],
  ])('值域 %s：边上的收、边外的不收', (metric, inside, outside) => {
    for (const x of inside) expect([metric, x, EFFECT_METRICS[metric].inDomain(x)]).toEqual([metric, x, true])
    for (const x of outside) expect([metric, x, EFFECT_METRICS[metric].inDomain(x)]).toEqual([metric, x, false])
  })

  it('分析尺度：差值类原样、比值类取对数、相关系数用 Fisher z、患病率用 logit；来回一趟还是原数；other 不能汇总', () => {
    const scale = (m: EvidenceEffectMetric, x: number) => EFFECT_METRICS[m].toAnalysis!(x)
    expect(scale('smd', -0.42)).toBe(-0.42)
    expect(scale('or', 1)).toBe(0)
    expect(scale('rr', 2)).toBeCloseTo(Math.LN2, 12)
    expect(scale('hr', 0.5)).toBeCloseTo(-Math.LN2, 12)
    expect(scale('r', 0.5)).toBeCloseTo(0.5493061443340549, 12) // atanh(0.5) = ln(3) / 2
    expect(scale('prevalence', 0.25)).toBeCloseTo(-Math.log(3), 12) // ln(0.25 / 0.75)
    for (const [m, x] of [['smd', -0.42], ['md', 3], ['hedges_g', 0.2], ['cohens_d', -0.2], ['or', 2.5], ['rr', 0.4], ['hr', 1.7], ['r', -0.3], ['prevalence', 0.12]] as Array<[EvidenceEffectMetric, number]>) {
      const spec = EFFECT_METRICS[m]
      expect(spec.fromAnalysis!(spec.toAnalysis!(x))).toBeCloseTo(x, 12)
    }
    expect(EFFECT_METRICS.other.toAnalysis).toBeNull()
    expect(EFFECT_METRICS.other.fromAnalysis).toBeNull()
    // 值域的边在分析尺度上是无穷：相关系数 ±1、患病率 0 与 1
    expect([scale('r', 1), scale('r', -1), scale('prevalence', 0), scale('prevalence', 1)]).toEqual([Infinity, -Infinity, -Infinity, Infinity])
  })

  it('isEffectMetric：只认契约里的写法（小写、不留空白）', () => {
    for (const m of EVIDENCE_EFFECT_METRICS) expect(isEffectMetric(m)).toBe(true)
    for (const x of ['SMD', ' smd', 'odds_ratio', '', null, undefined, 7, {}, ['smd'], 'toString', 'constructor']) expect([x, isEffectMetric(x)]).toEqual([x, false])
  })

  it('pointEstimate：有限的数才算', () => {
    expect(pointEstimate({ value: -0.3 })).toBe(-0.3)
    expect(pointEstimate({ value: 0 })).toBe(0)
    for (const value of [null, NaN, Infinity, -Infinity, '0.3' as unknown as number, undefined as unknown as number]) expect(pointEstimate({ value })).toBeNull()
    expect(pointEstimate(null)).toBeNull()
    expect(pointEstimate(undefined)).toBeNull()
  })

  it('directionFromEffect：点估计在无效应值的哪一边 × 数值大是好是坏；正好等于 ⇒ unclear；推不出来 ⇒ null', () => {
    const dir = (metric: EvidenceEffectMetric, value: number | null, higher_is_better: boolean | null) => directionFromEffect({ metric, value, higher_is_better })
    expect([dir('smd', 0.3, true), dir('smd', 0.3, false), dir('smd', -0.3, true), dir('smd', -0.3, false)]).toEqual(['favours', 'against', 'against', 'favours'])
    expect([dir('or', 1.5, true), dir('or', 1.5, false), dir('or', 0.5, true), dir('or', 0.5, false)]).toEqual(['favours', 'against', 'against', 'favours'])
    expect([dir('smd', 0, true), dir('or', 1, false), dir('r', 0, true)]).toEqual(['unclear', 'unclear', 'unclear'])
    // 比值类的无效应值是 1：0.9 在「小」的那一边，不是按 0 分
    expect(dir('rr', 0.9, false)).toBe('favours')
    expect([dir('smd', 0.3, null), dir('smd', null, true), dir('smd', NaN, true), dir('prevalence', 0.3, true), dir('other', 0.3, true)]).toEqual([null, null, null, null, null])
    // 度量不在注册表里（接入方自己拼的记录）⇒ null，不抛
    expect(directionFromEffect({ metric: 'zzz' as EvidenceEffectMetric, value: 0.3, higher_is_better: true })).toBeNull()
  })

  it('intervalExcludesNull：两头都在无效应值的同一侧才算排除；端点正好压在无效应值上不算；缺一头或度量没有无效应值 ⇒ null', () => {
    const ex = (metric: EvidenceEffectMetric, ci_low: number | null, ci_high: number | null) => intervalExcludesNull({ metric, ci_low, ci_high })
    expect([ex('smd', 0.1, 0.5), ex('smd', -0.5, -0.1), ex('smd', -0.1, 0.5)]).toEqual([true, true, false])
    expect([ex('smd', 0, 0.5), ex('smd', -0.5, 0)]).toEqual([false, false])
    expect([ex('or', 1.1, 2), ex('or', 0.5, 0.9), ex('or', 0.9, 1.1), ex('or', 1, 2)]).toEqual([true, true, false, false])
    expect([ex('smd', null, 0.5), ex('smd', 0.1, null), ex('prevalence', 0.1, 0.2), ex('other', 1, 2)]).toEqual([null, null, null, null])
    expect(intervalExcludesNull({ metric: 'zzz' as EvidenceEffectMetric, ci_low: 1, ci_high: 2 })).toBeNull()
  })
})
